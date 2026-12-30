import type { TestContext } from 'node:test';
import { application, login, request } from './api-support.ts';
import { forgeAndClone, plugin } from './orca-support.ts';
import { openTasks, ploegWithOwnWork } from './own-work-support.ts';
import { credential } from './ploeg-actions-support.ts';

/** Unfold with a Vikunja List and a Ploeg that keeps own work, in front of a real clone. */
export async function atWork(t: TestContext) {
  const filed: Record<string, unknown>[] = [];
  const code = await forgeAndClone(t), ploeg = await ploegWithOwnWork(t), tracker = await openTasks(t, filed);
  const server = await application('live', config => {
    config.ploeg = ploeg.config;
    config.taskSources = [{ id: 'board', name: 'Board', provider: 'vikunja', baseUrl: tracker, project: '42', repositoryId: 'order-service', token: 'unused', executionOwner: 'ploeg' }];
  });
  t.after(() => server.close());
  const me = server.app.store.getUserByName('admin')!.id;
  const vault = { value: JSON.stringify({ server: server.url, user: 'admin', demo: false, token: credential(server, me) }) as string | null, async read() { return this.value; }, async write(next: string) { this.value = next; }, async forget() { this.value = null; } };
  const made = await request(server.url, '/api/client-projects', { ...await login(server.url), method: 'POST', body: { name: 'Shop', team: 'delivery', targets: ['order-service'] } });
  const started = await plugin(t, code.orca, { vault, run: code.run }), project = String(made.body.project.id);
  const work = async () => (await started.ask('project', { id: project })).groups.flatMap(({ rows }) => rows).map(({ id, title, holder, where }) => ({ id, title, by: holder.by, where }));
  return { ...code, ...started, ploeg, me, project, work, filed };
}
