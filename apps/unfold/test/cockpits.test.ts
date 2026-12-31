import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { isAction } from '../src/action-records.ts';
import { hashPassword } from '../src/auth.ts';
import { cockpitLimits, Cockpits } from '../src/cockpits.ts';
import { closeWithin } from '../src/main.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import type { User } from '../src/types.ts';
import { application, login, request } from './api-support.ts';

const person = { id: 'op', name: 'Op', role: 'operator' } as User;
const other = { id: 'other', name: 'Other', role: 'operator' } as User;
const laptop = { app: 'orca', machine: 'laptop' };
const studio = { app: 'orca', machine: 'studio' };
const work = (id = '42') => ({ workItem: { id, title: 'Show the delivery date', url: `https://unfold.example/#work/${id}` }, repository: { url: '', slug: 'acme/shop', forge: 'github' }, branch: 'agent/vik-624', baseBranch: 'main', branchExists: true, pullRequest: null, prompt: 'This is Unfold Work Item 42.' });

function setup(limits: { holdMs?: number; answerMs?: number } = {}) {
  const clock = { at: 1_000_000 };
  return { clock, cockpits: new Cockpits({ now: () => clock.at, holdMs: 5_000, answerMs: 5_000, ...limits }) };
}

test('a press reaches the poll that waits on that computer, once, and the answer reaches the person', async () => {
  const { cockpits } = setup();
  const poll = cockpits.listen(person, laptop);
  assert.deepEqual(cockpits.listening(person), [laptop]);
  const pressed = cockpits.open(person, laptop, work());
  const [handed, ...more] = await poll;
  assert.equal(more.length, 0);
  assert.deepEqual(handed.work, work());
  cockpits.settle(person, handed.id, { opened: true, workspace: ' work-item-42\n' });
  assert.deepEqual(await pressed, { id: handed.id, state: 'opened', message: '', workspace: 'work-item-42' });
  assert.deepEqual(await cockpits.listen(person, laptop, { holdMs: 1 }), [], 'an opening is handed out once');
  assert.throws(() => cockpits.settle(person, handed.id, { opened: true }), { status: 404 });
});

test('work asked between two polls waits for the next one, and is dropped after a minute', async () => {
  const { cockpits, clock } = setup({ answerMs: 5 });
  await cockpits.listen(person, laptop, { holdMs: 1 });
  assert.equal((await cockpits.open(person, laptop, work())).state, 'waiting');
  assert.deepEqual((await cockpits.listen(person, laptop, { holdMs: 1 })).map(entry => entry.work.workItem.id), ['42']);
  await cockpits.open(person, laptop, work('43'));
  clock.at += cockpitLimits.waitingMs;
  assert.deepEqual(await cockpits.listen(person, laptop, { holdMs: 1 }), []);
});

test('an app that collected work and still opens it is told apart from one that did not answer', async () => {
  const { cockpits } = setup({ answerMs: 20 });
  const poll = cockpits.listen(person, laptop);
  const slow = await cockpits.open(person, laptop, work());
  assert.equal(slow.state, 'collected');
  assert.doesNotThrow(() => cockpits.settle(person, slow.id, { opened: true }), 'a late answer is still taken');
  await poll;
});

test('an app counts as listening for a minute after its last poll', async () => {
  const { cockpits, clock } = setup();
  await assert.rejects(cockpits.open(person, laptop, work()), { status: 409, code: 'cockpit_not_listening', message: 'The app on laptop no longer listens to Unfold.' });
  await cockpits.listen(person, laptop, { holdMs: 1 });
  clock.at += cockpitLimits.listeningMs - 1;
  assert.deepEqual(cockpits.listening(person), [laptop]);
  clock.at += 1;
  assert.deepEqual(cockpits.listening(person), []);
  const held = cockpits.listen(person, studio);
  clock.at += 10 * cockpitLimits.listeningMs;
  assert.deepEqual(cockpits.listening(person), [studio], 'a poll that is still held counts whatever the clock says');
  const pressed = cockpits.open(person, studio, work());
  cockpits.settle(person, (await held)[0].id, { opened: false, message: 'No project for acme/shop.' });
  assert.deepEqual(await pressed.then(({ state, message }) => ({ state, message })), { state: 'failed', message: 'No project for acme/shop.' });
});

test('two windows of the app on one computer both wait, without releasing each other, and one of them gets the work', async () => {
  const { cockpits } = setup({ answerMs: 5 });
  let released = 0;
  const first = cockpits.listen(person, laptop).finally(() => { released++; });
  const second = cockpits.listen(person, laptop, { holdMs: 40 }).finally(() => { released++; });
  await delay(5);
  assert.equal(released, 0);
  await cockpits.open(person, laptop, work());
  assert.equal((await first).length, 1);
  assert.equal((await second).length, 0);
});

test('a poll whose app hung up gets no work, so the next poll does', async () => {
  const { cockpits } = setup({ answerMs: 5 });
  const gone = new AbortController();
  const left = cockpits.listen(person, laptop, { gone: gone.signal });
  gone.abort();
  assert.deepEqual(await left, []);
  await cockpits.open(person, laptop, work());
  assert.equal((await cockpits.listen(person, laptop, { holdMs: 1 })).length, 1);
  assert.deepEqual(await cockpits.listen(person, laptop, { gone: gone.signal }), [], 'an app that was gone already is not waited for');
});

test('one person never sees, opens on or answers for another person’s computer', async () => {
  const { cockpits } = setup({ answerMs: 30 });
  const poll = cockpits.listen(person, laptop);
  assert.deepEqual(cockpits.listening(other), []);
  await assert.rejects(cockpits.open(other, laptop, work()), { status: 409 });
  const pressed = cockpits.open(person, laptop, work());
  const [{ id }] = await poll;
  assert.throws(() => cockpits.settle(other, id, { opened: true }), { status: 404 });
  assert.throws(() => cockpits.settle(person, id, { opened: 'yes' }), { status: 400, code: 'cockpit_result' });
  assert.equal((await pressed).state, 'collected');
});

test('what one person may have waiting is bounded', async () => {
  const { cockpits } = setup({ answerMs: 5 });
  await cockpits.listen(person, laptop, { holdMs: 1 });
  await Promise.all(Array.from({ length: cockpitLimits.waitingPerPerson }, (_, index) => cockpits.open(person, laptop, work(String(index + 1)))));
  await assert.rejects(cockpits.open(person, laptop, work('99')), { status: 429, code: 'cockpit_busy' });
  for (let index = 0; index < cockpitLimits.machinesPerPerson + 5; index++) await cockpits.listen(person, { app: 'orca', machine: `m${index}` }, { holdMs: 0 });
  assert.equal(cockpits.listening(person).length, cockpitLimits.machinesPerPerson);
});

async function fakePloeg(t: TestContext) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  const bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const details = structuredClone(ploegDemo.details) as Record<string, any>;
  Object.assign(details['101'], { runs: [], shifts: [], checkpoints: [] });
  Object.assign(details['101'].item, { latestShift: null, provider: 'vikunja', externalId: '624' });
  const server = createServer((req, res) => {
    const found = /^\/api\/v1\/operator\/work-items\/(\d+)$/.exec(new URL(req.url!, 'http://fixture.invalid').pathname);
    if (req.headers.authorization !== `Bearer ${bearer}` || !found || !details[found[1]]) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...details[found[1]] }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[env]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  return { url: `http://127.0.0.1:${address.port}`, tokenEnv: env };
}

async function people(t: TestContext) {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = { ...ploeg, userTeams: { op: ['delivery'], watcher: ['delivery'], outsider: ['research'] } }; });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  for (const [id, role] of [['op', 'operator'], ['watcher', 'viewer'], ['outsider', 'operator']] as const) server.app.store.addUser({ id, name: id, role, passwordHash: await hashPassword(password) });
  return { server, op: await login(server.url, 'op', password), watcher: await login(server.url, 'watcher', password), outsider: await login(server.url, 'outsider', password) };
}

const pollPath = '/api/cockpits/opens?app=orca&machine=laptop&wait=5';

test('the button opens the branch of delivered work in the app that listens, for anyone who may read it', async t => {
  const { server, watcher } = await people(t);
  const poll = request(server.url, pollPath, watcher);
  while (!(await request(server.url, '/api/cockpits/work-items/105', watcher)).body.listening.length) await delay(5);
  const shown = await request(server.url, '/api/cockpits/work-items/105', watcher);
  assert.deepEqual(shown.body.listening, [laptop]);
  const pressed = request(server.url, '/api/cockpits/opens', { ...watcher, method: 'POST', body: { ...laptop, workItemId: '105' } });
  const [handed] = (await poll).body.opens;
  const { id, prompt, ...rest } = handed;
  assert.deepEqual(rest, {
    workItem: { id: '105', title: shown.body.work.workItem.title, url: `${server.url}/#work/105` },
    repository: { url: 'https://forge.example.invalid/example/order-service', slug: 'example/order-service', forge: 'demo' },
    branch: 'agent/demo-5', baseBranch: 'main', branchExists: true,
    pullRequest: { number: 5, url: 'https://forge.example.invalid/example/order-service/pulls/5', provider: 'forgejo' },
  });
  assert.match(prompt, /^This is Unfold Work Item 105: /);
  const answered = await request(server.url, `/api/cockpits/opens/${id}/result`, { ...watcher, method: 'POST', body: { opened: true, workspace: 'work-item-105' } });
  assert.equal(answered.status, 200, answered.text);
  assert.deepEqual((await pressed).body.open, { id, state: 'opened', message: '', workspace: 'work-item-105' });
  const actions = await request(server.url, '/api/actions', watcher);
  assert.equal(actions.body.actions.some((record: { action: string }) => record.action.includes('cockpits')), false, 'opening work changes nothing, so nothing is recorded');
});

test('work without a branch opens on a new one named after its tracker task', async t => {
  const { server, op } = await people(t);
  const { body } = await request(server.url, '/api/cockpits/work-items/101', op);
  assert.match(body.work.branch, /^own\/vik-624-/);
  assert.equal(body.work.branchExists, false);
});

test('work of another Team, unknown apps, bad names and other methods are refused', async t => {
  const { server, op, outsider } = await people(t);
  const post = (path: string, who: typeof op, body: unknown) => request(server.url, path, { ...who, method: 'POST', body });
  assert.equal((await request(server.url, '/api/cockpits/work-items/105', outsider)).status, 404);
  assert.equal((await post('/api/cockpits/opens', outsider, { ...laptop, workItemId: '105' })).status, 404);
  assert.equal((await post('/api/cockpits/opens', op, { ...laptop, workItemId: '105' })).body.error.code, 'cockpit_not_listening');
  assert.equal((await post('/api/cockpits/opens', op, { ...laptop, workItemId: '102' })).status, 409);
  assert.equal((await post('/api/cockpits/opens', op, { ...laptop, workItemId: 105 })).body.error.code, 'ploeg_id');
  assert.equal((await request(server.url, '/api/cockpits/opens?app=notepad&machine=laptop', op)).body.error.code, 'cockpit_app');
  assert.equal((await request(server.url, '/api/cockpits/opens?app=orca&machine=a%20b', op)).body.error.code, 'cockpit_machine');
  assert.equal((await post(`/api/cockpits/opens/0f0e0d0c-0b0a-4908-8706-050403020100/result`, op, { opened: true })).status, 404);
  assert.equal((await request(server.url, pollPath)).status, 401);
  for (const [method, path] of [['DELETE', '/api/cockpits/opens'], ['POST', '/api/cockpits/work-items/105'], ['GET', '/api/cockpits/opens/0f0e0d0c-0b0a-4908-8706-050403020100/result']] as const) assert.equal((await request(server.url, path, { ...op, method, ...(method === 'POST' ? { body: {} } : {}) })).status, 405, `${method} ${path}`);
});

test('a server that stops ends the polls it holds, so nothing waits for them', async t => {
  const { server, op } = await people(t);
  const poll = request(server.url, '/api/cockpits/opens?app=orca&machine=laptop&wait=25', op);
  while (!(await request(server.url, '/api/cockpits/work-items/105', op)).body.listening.length) await delay(5);
  const { cockpits } = setup({ holdMs: 60_000 });
  cockpits.close();
  assert.deepEqual(await cockpits.listen(person, laptop), []);
  assert.equal(await closeWithin(() => server.app.close(), 10_000), 'closed');
  assert.deepEqual((await poll).body, { opens: [] });
});

test('no cockpit request is an action to record', () => {
  assert.equal(isAction('POST', '/api/cockpits/opens'), false);
  assert.equal(isAction('POST', '/api/cockpits/opens/0f0e0d0c-0b0a-4908-8706-050403020100/result'), false);
});
