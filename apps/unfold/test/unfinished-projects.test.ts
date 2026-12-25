import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { website, workbench } from './project-setup-support.ts';

async function halfway(t: TestContext) {
  const bench = await workbench(t);
  bench.world.unready.add('acme/website');
  await bench.opOnGitlab({ 'acme/website': 40 });
  const made = await bench.op('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: bench.list() });
  assert.equal(made.status, 201, made.text);
  const unfinished = async (as: typeof bench.op) => (await as('GET', '/api/client-projects/unfinished')).body.projects.map((entry: any) => [entry.project.name, entry.links.repositories[0].state, entry.links.lists.map((list: any) => list.state)]);
  const { projects } = bench.app.app.connections;
  return { ...bench, id: made.body.project.id as string, unfinished, projects };
}

test('a project waits for the person who made it, and for nobody else, until it has work', async t => {
  const { world, op, admin, id, unfinished, projects } = await halfway(t);
  assert.deepEqual(await unfinished(op), [['Website', 'needs_guide', ['waiting']]]);
  assert.deepEqual(await unfinished(admin), [], 'an administrator who had no part in it is not reminded');
  world.unready.clear();
  assert.deepEqual(await unfinished(op), [['Website', 'ready', ['waiting']]]);
  projects.recordWork(id, '900', { at: new Date().toISOString(), by: 'op' });
  assert.deepEqual(await unfinished(op), []);
});

test('whoever let an agent write the guide follows it as work they handed off', async t => {
  const { op, admin, id, unfinished } = await halfway(t);
  const written = await admin('POST', `/api/client-projects/${id}/guide`, { repository: 'acme-website', usd: 20, period: 'day', guideUsd: 2 });
  assert.equal(written.status, 200, written.text);
  const { workItemId } = written.body.links.repositories[0];
  const { handoffs } = (await admin('GET', '/api/handoffs')).body;
  assert.deepEqual(handoffs.map((entry: any) => [entry.origin.kind, entry.workItem?.id]), [['guide', workItemId]]);
  assert.deepEqual((await op('GET', '/api/handoffs')).body.handoffs, []);
  const [record] = (await admin('GET', `/api/actions?target=work-item:${workItemId}`)).body.actions;
  assert.deepEqual(record?.inputs.alsoNamed, [id], 'the record is about the Work Item and still says for which project');
  assert.deepEqual((await unfinished(admin)).length, 1, 'the administrator set the guide going, so they see the project through too');
});

test('nobody is reminded of a project they left for two weeks', async t => {
  const { op, id, unfinished, projects } = await halfway(t);
  projects.save({ ...projects.project(id)!, createdAt: new Date(Date.now() - 15 * 86_400_000).toISOString() });
  assert.deepEqual(await unfinished(op), []);
});
