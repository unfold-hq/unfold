import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { PloegClient } from '../src/ploeg.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { configuration } from './api-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };
const head = 'a'.repeat(40);

async function connected(t: TestContext) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const ready = structuredClone(ploegDemo.details['105']);
  const stopped = structuredClone(ploegDemo.details['101']);
  ready.item.pullRequest = { ...ready.item.pullRequest!, url: 'https://forge.example/pulls/5', number: 5, headSha: head };
  const ci = { state: 'success' };
  const writer = { problem: 'Totals round differently.', solution: 'One rounding rule serves the cart and the invoice.' };
  const seen: string[] = [];
  const held: { path: string; release: () => void }[] = [];
  let hold = '';
  const facts = () => ({
    workItem: { ...ready.item, externalRef: '', trackerCreatedAt: null, estimateSeconds: null, externalScope: '', admittedAt: null, epics: [], withdrawals: [] },
    activityAt: ready.item.updatedAt, shifts: [], liveUsage: [],
    runs: [{ id: '50', workItemId: '105', shiftId: null, role: 'build', round: 1, writes: true, state: 'finished', startedAt: ready.item.createdAt, finishedAt: ready.item.updatedAt, outcome: 'pr_opened', links: [], authorizedUsd: 0, usage: null, ...writer }],
    pullRequests: [{ id: '9', forge: 'forgejo', owner: 'org', repo: 'shop', number: 5, url: 'https://forge.example/pulls/5', state: 'open', headSha: head, openedAt: ready.item.createdAt, firstSeenAt: ready.item.createdAt, commitStatus: { state: ci.state, headSha: head, capturedAt: ready.item.updatedAt, checks: [] } }],
  });
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://ploeg.example');
    const path = url.pathname.replace('/api/v1/operator/', '');
    seen.push(`${path}${url.search}`);
    const state = url.searchParams.get('state');
    const answers: Record<string, object> = {
      teams: { teams: ploegDemo.teams.filter(team => team.id === ready.item.team) },
      'work-items': { items: [ready.item, stopped.item].filter(item => item.state === state), nextCursor: null },
      'work-items/105': ready, 'work-items/101': stopped, 'work-items/105/facts': { facts: facts() },
      facts: { facts: [], nextBefore: null }, runs: { runs: [], nextBefore: null }, 'route-refusals': { refusals: [] }, steer: {},
    };
    const send = () => res.writeHead(answers[path] ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...answers[path] }));
    if (hold && path === hold) held.push({ path, release: send }); else send();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); delete process.env[env]; });
  const ploeg = new PloegClient({ ...configuration('/unused', 'live'), ploeg: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, tokenEnv: env } });
  const reads = (path: string) => seen.filter(entry => entry.split('?')[0] === path).length;
  const row = async (fresh = false) => (await ploeg.now(admin, fresh)).waiting.find(entry => entry.id === '105')!;
  return { ploeg, ready, stopped, ci, writer, seen, held, reads, row, holdBack(path: string) { hold = path; } };
}

test('two people who open Now at the same moment have Ploeg read each thing once', async t => {
  const { ploeg, seen } = await connected(t);
  const [first, second] = await Promise.all([ploeg.now(admin), ploeg.now({ ...admin, id: 'other' })]);
  assert.deepEqual(first.waiting.map(entry => entry.id), ['105', '101']);
  assert.deepEqual(second.waiting, first.waiting);
  assert.deepEqual(seen.filter((path, index) => seen.indexOf(path) !== index && path !== 'facts?limit=1'), [], 'no read is repeated');
});

test('Now takes the writer’s account from the delivery facts, without reading the Work Item', async t => {
  const { reads, row } = await connected(t);
  assert.equal((await row()).change, 'One rounding rule serves the cart and the invoice.');
  assert.equal(reads('work-items/105/facts'), 1);
  assert.equal(reads('work-items/105'), 0);
});

test('Now keeps what it read of a row until the Work Item or its pull request changes, or a person asks again', async t => {
  const { ploeg, ready, ci, reads, row } = await connected(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  assert.equal((await row()).ci?.state, 'success');
  t.mock.timers.tick(10_000);
  ci.state = 'failure';
  assert.equal((await row()).ci?.state, 'success', 'the same Work Item is not read again within half a minute');
  assert.deepEqual([reads('work-items/105/facts'), reads('work-items/101')], [1, 1]);
  assert.equal((await row(true)).ci?.state, 'failure', 'a refresh reads it');
  ready.item.updatedAt = new Date(Date.parse(ready.item.updatedAt) + 1000).toISOString();
  ci.state = 'success';
  t.mock.timers.tick(10_000);
  assert.equal((await row()).ci?.state, 'success', 'a Work Item that changed is read again');
  ci.state = 'failure';
  t.mock.timers.tick(30_000);
  assert.equal((await row()).ci?.state, 'failure', 'CI that finishes without another change shows within half a minute');
  ci.state = 'success';
  await ploeg.operatorCall(admin, 'steer', { method: 'POST', body: {} });
  assert.equal((await row()).ci?.state, 'success', 'an action of a person has everything read again');
});

test('a read that was under way when a person acted is not given to anyone who asks after it', async t => {
  const { ploeg, held, reads, holdBack } = await connected(t);
  holdBack('teams');
  const before = ploeg.teams(admin);
  while (!held.length) await new Promise(resolve => setImmediate(resolve));
  await ploeg.operatorCall(admin, 'steer', { method: 'POST', body: {} });
  holdBack('');
  await ploeg.teams(admin);
  assert.equal(reads('teams'), 2);
  held[0].release();
  await before;
  await ploeg.teams(admin);
  assert.equal(reads('teams'), 2, 'the later answer is the one that is kept');
});
