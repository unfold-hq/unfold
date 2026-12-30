import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { answerTaken, answerTakenRefused } from '../src/answer-taken.ts';
import { hashPassword } from '../src/auth.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { detail as parseDetail } from '../src/ploeg.ts';
import { application, login, request } from './api-support.ts';

const path = '/api/ploeg/work-items/109/take-answer';

const answered = (fields: object = {}) => {
  const detail = structuredClone(ploegDemo.details['109']) as any;
  detail.item = { ...detail.item, state: 'needs_human', awaitsAnswerTaken: true, ...fields };
  return detail;
};

async function installation(t: TestContext) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`, bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const detail = answered();
  const asked: { path: string; method: string | undefined; actor: unknown }[] = [];
  const answer = { refusal: null as { status: number; code: string } | null, body: { workItemId: '109', state: 'done', by: 'op', taskDone: true, replayed: false } as object };
  const server = createServer(async (req, res) => {
    for await (const _ of req);
    const at = new URL(req.url!, 'http://fixture.invalid').pathname.replace('/api/v1/operator/', '');
    const send = (status: number, data: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    if (req.headers.authorization !== `Bearer ${bearer}`) return res.writeHead(401).end();
    if (at === 'work-items/109/take-answer') {
      asked.push({ path: at, method: req.method, actor: req.headers['x-ploeg-actor'] });
      if (answer.refusal) return answer.refusal.code ? send(answer.refusal.status, { error: { code: answer.refusal.code, message: 'Ploeg’s own words' } }) : res.writeHead(answer.refusal.status).end();
      detail.item = { ...detail.item, state: 'done', awaitsAnswerTaken: false };
      return send(200, { answerTaken: answer.body });
    }
    if (at === 'work-items/109') return send(200, detail);
    return res.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[env]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  const unfold = await application('live', config => { config.ploeg = { url: `http://127.0.0.1:${address.port}`, tokenEnv: env, userTeams: { op: ['delivery'], watcher: ['delivery'] } } as typeof config.ploeg; });
  t.after(() => unfold.close());
  const password = randomBytes(24).toString('hex');
  for (const [id, name, role] of [['op', 'Robin', 'operator'], ['watcher', 'Watcher', 'viewer']] as const) unfold.app.store.addUser({ id, name, role, passwordHash: await hashPassword(password) });
  return { url: unfold.url, op: await login(unfold.url, 'Robin', password), watcher: await login(unfold.url, 'Watcher', password), asked, answer };
}

test('a person finishes a Work Item with the answer its agent gave, as themselves', async t => {
  const { url, op, asked } = await installation(t);
  const taken = await request(url, path, { ...op, method: 'POST', body: {} });
  assert.equal(taken.status, 200, taken.text);
  assert.deepEqual(taken.body, { answerTaken: { workItemId: '109', state: 'done', by: 'op', taskDone: true, replayed: false } });
  assert.deepEqual(asked, [{ path: 'work-items/109/take-answer', method: 'POST', actor: 'op' }]);
  const actions = await request(url, '/api/actions', op);
  assert.ok(actions.body.actions.some((record: any) => record.action === 'POST /api/ploeg/work-items/:id/take-answer' && record.target?.id === '109'));
});

test('a viewer cannot take an answer, and reading the address does nothing', async t => {
  const { url, op, watcher, asked } = await installation(t);
  assert.equal((await request(url, path, { ...watcher, method: 'POST', body: {} })).status, 403);
  assert.equal((await request(url, path, op)).status, 405);
  assert.equal(asked.length, 0);
});

test('an answer Ploeg refuses says why, and an older Ploeg names the other ways', async t => {
  const { url, op, answer } = await installation(t);
  const refused = async (status: number, code: string) => { answer.refusal = { status, code }; const { status: given, body } = await request(url, path, { ...op, method: 'POST', body: {} }); return [given, body.error.code]; };
  assert.deepEqual(await refused(409, 'no_answer_to_take'), [409, 'no_answer_to_take']);
  assert.deepEqual(await refused(404, 'not_found'), [404, 'ploeg_not_found']);
  assert.deepEqual(await refused(404, ''), [501, 'ploeg_answer_taken_unsupported']);
  assert.match(answerTakenRefused(405, '')?.message ?? '', /Finish the task in its tracker, or cancel this work/);
  assert.equal(answerTakenRefused(503, 'unavailable'), null);
  answer.refusal = null;
  answer.body = { workItemId: '110', state: 'done' };
  assert.equal((await request(url, path, { ...op, method: 'POST', body: {} })).status, 502, 'an answer about other work is not taken for this one');
});

test('the demo finishes nothing and says so', async t => {
  const unfold = await application('demo');
  t.after(() => unfold.close());
  const password = randomBytes(24).toString('hex');
  unfold.app.store.addUser({ id: 'op', name: 'Robin', role: 'operator', passwordHash: await hashPassword(password) });
  const op = await login(unfold.url, 'Robin', password);
  const { status, body } = await request(unfold.url, path, { ...op, method: 'POST', body: {} });
  assert.deepEqual([status, body.error.code], [409, 'ploeg_demo']);
});

test('a detail says that it waits for somebody to take its answer, and what Ploeg answers is read with care', () => {
  assert.equal(parseDetail({ schemaVersion: '1.0', ...answered() }).item.awaitsAnswerTaken, true);
  assert.equal('awaitsAnswerTaken' in parseDetail({ schemaVersion: '1.0', ...answered({ awaitsAnswerTaken: 'yes' }) }).item, false);
  assert.deepEqual(answerTaken({ workItemId: 109, state: 'done', by: 7 }, '109'), { workItemId: '109', state: 'done', by: null, taskDone: false, replayed: false });
  for (const odd of [null, 'done', {}, { workItemId: '110', state: 'done' }, { workItemId: '109', state: 'needs_human' }]) assert.equal(answerTaken(odd, '109'), null);
});
