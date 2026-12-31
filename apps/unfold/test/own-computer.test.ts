import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { detail as parseDetail } from '../src/ploeg.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { hashPassword } from '../src/auth.ts';
import { actionContext } from '../src/action-records.ts';
import { OwnComputer, ownComputerRefusals } from '../src/own-computer.ts';
import type { User } from '../src/types.ts';
import { application, login, request } from './api-support.ts';

const wait = { reason: 'start_from_claude_code', harness: 'openhands', runsOn: 'own-computer', message: 'The implementer step runs on the computer of op.', actsFor: 'op', handedBy: null, runId: '9001', role: 'implementer', round: 1, writes: true };
const pod = JSON.parse(await readFile(new URL('./fixtures/computer-run-pod.json', import.meta.url), 'utf8'));
const session = { id: 'b'.repeat(32), ticket: 'c'.repeat(64), claimBy: '2026-12-30T11:00:00Z' };

async function people(t: TestContext, { older = false, connected = true } = {}) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`, bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const details = structuredClone(ploegDemo.details) as Record<string, any>;
  Object.assign(details['109'].item, { waitingForClient: wait });
  const calls: { path: string; acting?: string }[] = [], refusals: Record<string, { status: number; code: string }> = {};
  const answers: Record<string, unknown> = {
    'computer-run': { run: { id: '9001', workItemId: '109', shiftId: '31', team: 'delivery', role: 'implementer', round: 1, writes: true, actsFor: 'op' }, harness: 'openhands', model: 'glm-5.3-flash', session, pod, inside: 'for Ploeg only' },
    'computer-run/to-cluster': { runId: '9001' },
  };
  const ploeg = createServer(async (req, res) => {
    for await (const chunk of req) void chunk;
    const path = new URL(req.url!, 'http://fixture.invalid').pathname.replace('/api/v1/operator/', '');
    if (req.headers.authorization !== `Bearer ${bearer}`) { res.writeHead(401).end(); return; }
    const send = (status: number, data: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data as object }));
    const step = /^work-items\/109\/(computer-run(?:\/to-cluster)?)$/.exec(path)?.[1];
    if (step && !older) {
      calls.push({ path, acting: req.headers['x-ploeg-acting-user'] as string });
      const refused = refusals[step];
      return refused ? send(refused.status, { error: { code: refused.code, message: `Ploeg says ${refused.code}` } }) : send(200, answers[step]);
    }
    const shown = /^work-items\/(\d+)$/.exec(path)?.[1];
    if (shown && details[shown]) return send(200, details[shown]);
    res.writeHead(404).end();
  });
  await new Promise<void>(resolve => ploeg.listen(0, '127.0.0.1', resolve));
  const address = ploeg.address(); assert(address && typeof address !== 'string');
  const server = await application('live', config => { config.ploeg = { url: `http://127.0.0.1:${address.port}`, tokenEnv: env, userTeams: { op: ['delivery'], watcher: ['delivery'], stranger: ['elsewhere'] }, ...(connected ? { computerGateway: 'http://gateway.example.test:8085' } : {}) }; });
  t.after(async () => { await server.close(); await new Promise<void>(resolve => ploeg.close(() => resolve())); delete process.env[env]; });
  const password = randomBytes(24).toString('hex');
  for (const [id, role] of [['op', 'operator'], ['watcher', 'viewer'], ['stranger', 'operator']] as const) server.app.store.addUser({ id, name: id, role, passwordHash: await hashPassword(password) });
  const signedIn = async (id: string) => { const signed = await login(server.url, id, password); return (step: string, method = 'POST') => request(server.url, `/api/ploeg/work-items/109/${step}`, { ...signed, method, ...(method === 'GET' ? {} : { body: {} }) }); };
  return { calls, refusals, answers, server, signed: await login(server.url, 'op', password), op: await signedIn('op'), watcher: await signedIn('watcher'), stranger: await signedIn('stranger') };
}

test('a Work Item says that its next step waits for the computer of its person, and nothing about it on the cluster', () => {
  const data = structuredClone(ploegDemo.details['109']) as any;
  data.schemaVersion = '1.0';
  data.item.waitingForClient = wait;
  const parsed = parseDetail(data).item.waitingForClient;
  assert.deepEqual([parsed?.runsOn, parsed?.harness], ['own-computer', 'openhands']);
  data.item.waitingForClient = { ...wait, runsOn: 'the-moon' };
  assert.equal('runsOn' in parseDetail(data).item.waitingForClient!, false);
});

test('the person gets the pod the cluster would start and the ticket of this one Run, as themselves, and can give the step to the cluster', async t => {
  const { op, calls, server, signed } = await people(t);
  const started = await op('computer-run');
  assert.equal(started.status, 200, started.text);
  assert.deepEqual(started.body, { run: { id: '9001', workItemId: '109', role: 'implementer', round: 1 }, harness: 'openhands', model: 'glm-5.3-flash', session, pod, relay: '/api/ploeg/computer' });
  const moved = await op('computer-run/to-cluster');
  assert.deepEqual([moved.status, moved.body], [200, { runId: '9001' }]);
  assert.deepEqual(calls, [{ path: 'work-items/109/computer-run', acting: 'op' }, { path: 'work-items/109/computer-run/to-cluster', acting: 'op' }]);
  const { body, text } = await request(server.url, '/api/actions', signed);
  const recorded = body.actions.map((record: { action: string }) => record.action);
  for (const step of ['computer-run', 'computer-run/to-cluster']) assert.ok(recorded.includes(`POST /api/ploeg/work-items/:id/${step}`), `${step} is an Action Record`);
  assert.doesNotMatch(text, new RegExp(session.ticket), 'the ticket stays out of the records');
});

test('viewers, people of another Team and an AI client never get a Run', async t => {
  const { op, watcher, stranger, calls } = await people(t);
  assert.equal((await watcher('computer-run')).status, 403);
  assert.equal((await stranger('computer-run')).status, 404);
  assert.equal((await op('computer-run', 'GET')).status, 405);
  const service = new OwnComputer({ isDemo: false, detail: async () => ({}), operatorCall: async () => { throw new Error('Ploeg was asked'); }, computerRelayFor: () => '/api/ploeg/computer' });
  await assert.rejects(actionContext.run({ via: 'mcp:Claude 1.0', confirmation: null, scope: 'mcp' }, () => service.start({ id: 'op', name: 'op', role: 'operator' } as User, '109')), (error: any) => error.code === 'own_computer_only');
  assert.deepEqual(calls, []);
});

test('each refusal of Ploeg comes back with its status, its code and a plain sentence, never Ploeg’s own', async t => {
  const { op, refusals, answers } = await people(t);
  for (const [step, status, code] of [['computer-run', 422, 'own_computer_not_offered'], ['computer-run', 409, 'no_computer_run'], ['computer-run', 409, 'already_running'], ['computer-run', 409, 'team_full'], ['computer-run', 403, 'not_your_run'], ['computer-run/to-cluster', 409, 'person_unknown']] as const) {
    refusals[step] = { status, code };
    const refused = await op(step);
    assert.deepEqual([refused.status, refused.body.error.code, refused.body.error.message], [status, code, ownComputerRefusals[code]]);
    delete refusals[step];
  }
  const whole = answers['computer-run'] as object;
  for (const missing of [{ pod: {} }, { session: { ...session, ticket: 'short' } }, { run: {} }]) {
    answers['computer-run'] = { ...whole, ...missing };
    assert.equal((await op('computer-run')).body.error.code, 'ploeg_response', `${JSON.stringify(missing)} starts nothing`);
  }
});

test('an Unfold without the way to the gateway, an older Ploeg and the demo each say why nothing starts here', async t => {
  const apart = await people(t, { connected: false });
  const off = await apart.op('computer-run');
  assert.deepEqual([off.status, off.body.error.code], [409, 'own_computer_off']);
  assert.deepEqual(apart.calls, [], 'no ticket is made that nobody can use');
  assert.equal((await apart.op('computer-run/to-cluster')).status, 200, 'the cluster stays within reach');
  const { op } = await people(t, { older: true });
  const refused = await op('computer-run');
  assert.deepEqual([refused.status, refused.body.error.code], [501, 'ploeg_unsupported']);
  const demo = await application('demo');
  t.after(() => demo.close());
  const inDemo = await request(demo.url, '/api/ploeg/work-items/109/computer-run/to-cluster', { method: 'POST', body: {} });
  assert.deepEqual([inDemo.status, inDemo.body.error.code], [409, 'ploeg_demo']);
});
