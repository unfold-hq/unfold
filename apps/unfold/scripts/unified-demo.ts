import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createApplication } from '../src/main.ts';
import type { AppConfig } from '../src/types.ts';
import { startLocalPloeg, type LocalPloeg } from './local-ploeg.ts';
import { playAgents } from './stand-in-agent.ts';

const usage = `Usage: mise exec -- node scripts/unified-demo.ts [--smoke]
Runs Unfold with the Ploeg release scripts/unified-demo/go.mod pins, a temporary PostgreSQL and a stand-in for the agents. No model is called and nothing is spent.
Requires Go 1.26 or later and the PostgreSQL binaries initdb and postgres; PG_BIN names their directory.
UNFOLD_DEMO_PORT selects Unfold's port on 127.0.0.1 (default: an available port).
--smoke starts work, follows it to review, cancels other work and stops.
Ctrl+C stops everything and removes the temporary data.`;

const args = process.argv.slice(2);
if (args.some(arg => arg !== '--smoke' && arg !== '--help')) throw new Error('Unknown option; use --help.');
if (args.includes('--help')) console.log(usage);
else await main(args.includes('--smoke'));

function settings(ploeg: LocalPloeg, dataDir: string, port: number): AppConfig {
  return {
    mode: 'demo', dataDir, publicDir: fileURLToPath(new URL('../public', import.meta.url)), host: '127.0.0.1', port,
    repositories: [], auth: { secureCookies: false, sessionHours: 1, bootstrapName: 'admin' }, maxBudgetUsd: 4,
    ploeg: { url: ploeg.url, tokenEnv: 'UNFOLD_UNIFIED_DEMO_TOKEN', teams: ['delivery'] },
  };
}

async function main(smoke: boolean) {
  const port = Number(process.env.UNFOLD_DEMO_PORT || 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('UNFOLD_DEMO_PORT must be an integer between 0 and 65535.');
  const directory = await mkdtemp(join(tmpdir(), 'unfold-local-'));
  const stopping = new AbortController();
  const interrupted = new Promise<void>(resolve => { for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => resolve()); });
  let ploeg: LocalPloeg | undefined, app: Awaited<ReturnType<typeof createApplication>> | undefined, agents: Promise<void> | undefined;
  try {
    console.log('LOCAL DEMONSTRATION: a real Ploeg and PostgreSQL; a stand-in plays the agents. No model calls, no spend.');
    ploeg = await startLocalPloeg(directory);
    process.env.UNFOLD_UNIFIED_DEMO_TOKEN = ploeg.operatorToken;
    app = await createApplication(settings(ploeg, join(directory, 'unfold'), port));
    const { server } = app;
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
    const address = server.address();
    assert(address && typeof address === 'object');
    const url = `http://127.0.0.1:${address.port}`;
    const started: { role: string; workItemId: string }[] = [];
    agents = playAgents(ploeg, { runMs: smoke ? 1_000 : 10_000, signal: stopping.signal, claimed: (role, workItemId) => started.push({ role, workItemId }) });
    agents.catch(() => undefined);
    console.log(JSON.stringify({ event: 'unified-demo.ready', url, ploegUrl: ploeg.url, dataDir: directory, pid: process.pid, modelCalls: 0, spendUsd: 0 }));
    console.log(`Open ${url}/#now and press Start work. The stand-in takes about ten seconds per step and changes no code.\nCtrl+C stops everything and removes the temporary data.`);
    const work = smoke ? followWork(url, ploeg, started) : interrupted;
    await Promise.race([work, interrupted, ploeg.stopped, agents]);
  } catch (error) {
    if (ploeg) console.error(ploeg.log());
    throw error;
  } finally {
    stopping.abort();
    await agents?.catch(() => undefined);
    await app?.close();
    await ploeg?.stop();
    await rm(directory, { recursive: true, force: true });
    console.log(JSON.stringify({ event: 'unified-demo.stopped', removedDataDir: directory, modelCalls: 0, spendUsd: 0 }));
  }
}

async function followWork(url: string, ploeg: LocalPloeg, claimed: { role: string; workItemId: string }[]) {
  const request = async (path: string, body?: object): Promise<any> => {
    const response = await fetch(`${url}/api/ploeg/${path}`, { method: body ? 'POST' : 'GET', headers: { origin: url, 'x-unfold-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    const answer = await response.json();
    assert.ok(response.ok, `${path}: HTTP ${response.status} ${JSON.stringify(answer)}`);
    return answer;
  };
  const read = (id: string) => request(`work-items/${id}?refresh=1`);
  const until = async (id: string, holds: (detail: any) => boolean, what: string) => {
    for (const deadline = Date.now() + 30_000; ; await delay(200)) {
      const detail = await read(id);
      if (holds(detail)) return detail;
      assert.ok(Date.now() < deadline, `${what}: ${JSON.stringify([detail.item.state, detail.item.latestShift?.closeReason, detail.runs])}`);
    }
  };
  const start = (title: string, requestId: string = randomUUID()) => request('work-items', { team: 'delivery', target: 'order-service', title, brief: `${title}. Totals round half up.`, requestId });

  const options = await request('start-options');
  assert.deepEqual(options.teams.map((team: any) => [team.id, team.roles]), [['delivery', ['implementer', 'reviewer']]]);
  assert.deepEqual(options.targets, [{ key: 'order-service', repository: 'example/order-service', baseBranch: 'main' }]);

  const requestId = randomUUID();
  const { workItem } = await start('Fix the checkout rounding', requestId);
  assert.equal((await start('Fix the checkout rounding', requestId)).workItem.id, workItem.id, 'the same request starts one Work Item');
  await request(`work-items/${workItem.id}/notes`, { text: 'Keep the public function names.' });
  const reviewed = await until(workItem.id, detail => detail.item.state === 'awaiting_review', 'the work waits for a person');
  assert.deepEqual(reviewed.runs.map((run: any) => run.role).sort(), ['implementer', 'reviewer']);

  const cancelled = (await start('Refuse negative quantities')).workItem;
  await until(cancelled.id, detail => detail.item.state === 'leased', 'an agent takes the work');
  await request(`work-items/${cancelled.id}/cancel`, { reason: 'Not needed any more.' });
  await until(cancelled.id, detail => detail.item.state === 'withdrawn', 'the work is cancelled');
  await delay(2_500);
  assert.equal((await read(cancelled.id)).item.state, 'withdrawn', 'cancelled work stays cancelled');
  assert.deepEqual(claimed.map(({ role, workItemId }) => [role, workItemId]), [['implementer', workItem.id], ['reviewer', workItem.id], ['implementer', cancelled.id]]);

  const { stats, keys } = ploeg.gateway;
  assert.deepEqual({ generated: stats.generated, modelCalls: stats.modelCalls, unauthorized: stats.unauthorized, unexpected: stats.unexpected }, { generated: 3, modelCalls: 0, unauthorized: 0, unexpected: 0 });
  assert.ok([...keys.values()].every(key => key.blocked && key.key_alias.startsWith('ploeg-') && key.max_budget <= 3), 'every key is capped and blocked');
  console.log(JSON.stringify({ event: 'unified-demo.smoke-passed', ok: true, workItemId: workItem.id, checks: ['work started in Unfold runs in Ploeg', 'one request starts one Work Item', 'every planned step ran once', 'the work waits for a person', 'cancelled work never runs again', 'one capped key per Run, blocked afterwards'], modelCalls: 0, spendUsd: 0 }));
}
