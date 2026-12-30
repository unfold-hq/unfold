import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { detail as parseDetail } from '../src/ploeg.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { hashPassword } from '../src/auth.ts';
import { ownComputerRefusals, reportLimit } from '../src/own-computer.ts';
import { application, login, request } from './api-support.ts';

const wait = { reason: 'start_from_claude_code', harness: 'own-computer', message: 'op does the implementer step on their own computer.', actsFor: 'op', handedBy: null, runId: '9001', role: 'implementer', round: 1, writes: true };
const work = { repository: { forge: 'forge.example.org', owner: 'example', repo: 'order-service' }, ref: 'main', branch: 'agent/vik-109', baseBranch: 'main', branchExists: false, title: 'Fix rounding', reference: 'VIK-109', prompt: 'Fix the rounding.', heldUntil: '2027-01-06T10:00:00Z' };

async function people(t: TestContext, { older = false } = {}) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`, bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const details = structuredClone(ploegDemo.details) as Record<string, any>;
  Object.assign(details['109'].item, { waitingForClient: wait });
  const calls: { path: string; acting?: string; body: any }[] = [], refusals: Record<string, { status: number; code: string }> = {};
  const answers: Record<string, unknown> = {
    take: { run: { id: '9001', workItemId: '109', shiftId: '31', team: 'delivery', role: 'implementer', round: 1, writes: true, actsFor: 'op' }, alreadyTaken: false, work },
    'hand-in': { runId: '9001', outcome: 'pr_opened', summary: 'Rounds half up.', stuckReason: null, pullRequest: 'https://forge.example.org/example/order-service/pulls/7' },
    'hand-back': { runId: '9001', toAgent: true },
  };
  const ploeg = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString('utf8'), path = new URL(req.url!, 'http://fixture.invalid').pathname.replace('/api/v1/operator/', '');
    if (req.headers.authorization !== `Bearer ${bearer}`) { res.writeHead(401).end(); return; }
    const send = (status: number, data: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data as object }));
    const step = /^work-items\/109\/(take|hand-in|hand-back)$/.exec(path)?.[1];
    if (step && !older) {
      calls.push({ path, acting: req.headers['x-ploeg-acting-user'] as string, body: text ? JSON.parse(text) : null });
      const refused = refusals[step];
      return refused ? send(refused.status, { error: { code: refused.code, message: `Ploeg says ${refused.code}` } }) : send(200, answers[step]);
    }
    const shown = /^work-items\/(\d+)$/.exec(path)?.[1];
    if (shown && details[shown]) return send(200, details[shown]);
    res.writeHead(404).end();
  });
  await new Promise<void>(resolve => ploeg.listen(0, '127.0.0.1', resolve));
  const address = ploeg.address(); assert(address && typeof address !== 'string');
  const server = await application('live', config => { config.ploeg = { url: `http://127.0.0.1:${address.port}`, tokenEnv: env, userTeams: { op: ['delivery'], watcher: ['delivery'], stranger: ['elsewhere'] } }; });
  t.after(async () => { await server.close(); await new Promise<void>(resolve => ploeg.close(() => resolve())); delete process.env[env]; });
  const password = randomBytes(24).toString('hex');
  for (const [id, role] of [['op', 'operator'], ['watcher', 'viewer'], ['stranger', 'operator']] as const) server.app.store.addUser({ id, name: id, role, passwordHash: await hashPassword(password) });
  const signedIn = async (id: string) => { const session = await login(server.url, id, password); return (step: string, body: unknown = {}, method = 'POST') => request(server.url, `/api/ploeg/work-items/109/${step}`, { ...session, method, ...(method === 'GET' ? {} : { body }) }); };
  return { calls, refusals, answers, server, session: await login(server.url, 'op', password), op: await signedIn('op'), watcher: await signedIn('watcher'), stranger: await signedIn('stranger') };
}

test('a Work Item says that its next step waits for a person on their own computer, and nothing about a harness when Ploeg sends none', () => {
  const data = structuredClone(ploegDemo.details['109']) as any;
  data.schemaVersion = '1.0';
  data.item.waitingForClient = wait;
  assert.equal(parseDetail(data).item.waitingForClient?.harness, 'own-computer');
  data.item.waitingForClient = { ...wait, harness: null };
  assert.equal('harness' in parseDetail(data).item.waitingForClient!, false);
});

test('a person takes the step that waits for them, hands it in and gives it back, each as themselves', async t => {
  const { op, calls, server, session } = await people(t);
  const taken = await op('take');
  assert.equal(taken.status, 200, taken.text);
  assert.deepEqual(taken.body, { run: { id: '9001', workItemId: '109', role: 'implementer', round: 1 }, alreadyTaken: false, work });
  const handedIn = await op('hand-in', { runId: '9001', report: '{"outcome":"completed"}', extra: 'dropped' });
  assert.equal(handedIn.status, 200, handedIn.text);
  assert.deepEqual(handedIn.body, { runId: '9001', outcome: 'pr_opened', summary: 'Rounds half up.', stuckReason: null, pullRequest: 'https://forge.example.org/example/order-service/pulls/7' });
  const given = await op('give-back', { toAgent: true });
  assert.deepEqual(given.body, { runId: '9001', toAgent: true });
  assert.deepEqual(calls, [
    { path: 'work-items/109/take', acting: 'op', body: {} },
    { path: 'work-items/109/hand-in', acting: 'op', body: { runId: '9001', report: '{"outcome":"completed"}' } },
    { path: 'work-items/109/hand-back', acting: 'op', body: { toAgent: true } },
  ]);
  const { body } = await request(server.url, '/api/actions', session);
  const recorded = body.actions.map((record: { action: string }) => record.action);
  for (const step of ['take', 'hand-in', 'give-back']) assert.ok(recorded.includes(`POST /api/ploeg/work-items/:id/${step}`), `${step} is an Action Record`);
});

test('viewers, people of another Team and a request in the wrong form never reach these routes of Ploeg', async t => {
  const { op, watcher, stranger, calls } = await people(t);
  assert.equal((await watcher('take')).status, 403);
  assert.equal((await stranger('take')).status, 404);
  assert.equal((await op('take', undefined, 'GET')).status, 405);
  assert.equal((await op('hand-in', { runId: 'nine' })).body.error.code, 'run_id');
  assert.equal((await op('hand-in', { report: ['no'] })).body.error.code, 'invalid_report');
  assert.equal((await op('hand-in', { report: 'x'.repeat(reportLimit + 1) })).body.error.code, 'invalid_report');
  assert.deepEqual(calls, []);
});

test('each refusal of Ploeg comes back with its status, its code and a plain sentence, never Ploeg’s own', async t => {
  const { op, refusals, answers } = await people(t);
  for (const [step, status, code] of [['take', 409, 'no_own_computer_run'], ['take', 403, 'not_your_run'], ['take', 409, 'branch_held'], ['take', 409, 'person_unknown'], ['hand-in', 409, 'nothing_pushed'], ['hand-in', 409, 'already_handed_in'], ['hand-in', 503, 'forge_unavailable']] as const) {
    refusals[step] = { status, code };
    const refused = await op(step);
    assert.deepEqual([refused.status, refused.body.error.code, refused.body.error.message], [status, code, ownComputerRefusals[code]]);
    delete refusals[step];
  }
  answers.take = { run: { id: '9001' }, work: {} };
  assert.equal((await op('take')).body.error.code, 'ploeg_response', 'an answer without a branch or a task is not passed on as work');
});

test('an older Ploeg and the demo say why there is nothing to take', async t => {
  const { op } = await people(t, { older: true });
  const refused = await op('take');
  assert.deepEqual([refused.status, refused.body.error.code], [501, 'ploeg_unsupported']);
  const demo = await application('demo');
  t.after(() => demo.close());
  const inDemo = await request(demo.url, '/api/ploeg/work-items/109/take', { method: 'POST', body: {} });
  assert.deepEqual([inDemo.status, inDemo.body.error.code], [409, 'ploeg_demo']);
});
