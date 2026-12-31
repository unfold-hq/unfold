import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/auth.ts';
import { ownWork, ownWorkAnswer, seenBy, waitsOnReader } from '../src/ploeg-own-work.ts';
import { ownWorkRefusals } from '../public/core/own-work.js';
import { application, login, request } from './api-support.ts';
import { ownPullRequest, ploegWithOwnWork } from './own-work-support.ts';

const people = { anna: 'operator', ben: 'operator', watcher: 'viewer', stranger: 'operator' } as const;

async function setup(t: TestContext, options: { older?: boolean } = {}) {
  const ploeg = await ploegWithOwnWork(t, options);
  const server = await application('live', config => {
    config.ploeg = { ...ploeg.config, userTeams: { anna: ['delivery'], ben: ['delivery'], watcher: ['delivery'], stranger: ['elsewhere'] } };
    config.taskSources = [
      { id: 'board', name: 'Board', provider: 'vikunja', baseUrl: 'https://tasks.example.org/api/v1', project: '42', repositoryId: 'order-service', token: 'unused', executionOwner: 'ploeg' },
      { id: 'elsewhere', name: 'Elsewhere', provider: 'vikunja', baseUrl: 'https://tasks.example.org/api/v1', project: '43', repositoryId: 'order-service', token: 'unused', executionOwner: 'interactive' },
    ];
  });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  const as: Record<string, (path: string, body?: unknown, method?: string) => ReturnType<typeof request>> = {};
  for (const [id, role] of Object.entries(people)) {
    server.app.store.addUser({ id, name: id === 'anna' ? 'Anna' : id, role, passwordHash: await hashPassword(password) });
    const session = await login(server.url, id === 'anna' ? 'Anna' : id, password);
    as[id] = (path, body, method = body === undefined ? 'GET' : 'POST') => request(server.url, `/api/ploeg/${path}`, { ...session, method, ...(body === undefined ? {} : { body }) });
  }
  return { ploeg, server, as };
}

test('own work is read defensively, and the reader sees whose it is by name', () => {
  const sent = { by: 'anna', branch: 'own/x', startedAt: '2026-12-30T08:00:00Z', pullRequest: { number: 57, url: 'javascript:alert(1)' }, reviewWhenOpened: 'yes', reviewRequestedAt: 'soon', handedOverAt: null, canReview: true };
  const read = ownWork(sent)!;
  assert.deepEqual([read.pullRequest, read.reviewWhenOpened, read.reviewRequestedAt, read.name, read.mine], [null, false, null, 'anna', false]);
  for (const missing of ['by', 'branch', 'startedAt']) assert.equal(ownWork({ ...sent, [missing]: undefined }), null, `own work without ${missing}`);
  const known = (id: string) => id === 'anna' ? 'Anna' : undefined;
  assert.deepEqual([seenBy(read, 'anna', known).mine, seenBy(read, 'ben', known).name], [true, 'Anna']);
  assert.equal(ownWorkAnswer({ ownWork: { ...sent, team: 'delivery', state: 'needs_human' } }), null, 'an answer without a Work Item is not passed on');
});

test('own work waits on nobody while its person works, on everybody once their pull request is open, and on its person after a review', () => {
  const own = (mine: boolean, fields = {}) => ({ ...ownWork({ by: 'anna', branch: 'own/x', startedAt: '2026-12-30T08:00:00Z', ...fields })!, mine });
  const waits = (state: string, fields = {}) => [true, false].map(mine => waitsOnReader({ state, ownWork: own(mine, fields) }));
  assert.deepEqual(waits('needs_human'), [false, false]);
  assert.deepEqual(waits('needs_human', { pullRequest: ownPullRequest }), [true, false]);
  assert.deepEqual(waits('awaiting_review', { pullRequest: ownPullRequest }), [false, true]);
  assert.deepEqual(waits('needs_human', { handedOverAt: '2026-12-30T09:00:00Z' }), [true, true], 'once agents took it over it waits like any other');
  assert.equal(waitsOnReader({ state: 'needs_human' }), true);
});

test('the form starts on the Team and repository of the board, and offers those of the person otherwise', async t => {
  const { as } = await setup(t);
  const all = (await as.anna('own-work/options')).body;
  assert.deepEqual([all.demo, all.teams, all.team, all.target, all.message], [false, ['delivery'], 'delivery', '', '']);
  assert.ok(all.targets.length > 1, 'every repository Ploeg knows');
  const board = (await as.anna('own-work/options?source=board')).body;
  assert.deepEqual([board.team, board.target, board.targets.map((entry: { key: string }) => entry.key)], ['delivery', 'order-service', ['order-service']]);
  assert.equal((await as.anna('own-work/options?source=nowhere')).body.error.code, 'source_not_found');
  assert.match((await as.stranger('own-work/options')).body.message ?? '', /no Team yet/);
  assert.equal((await as.watcher('own-work/options')).status, 403);
});

test('own work that names a project stands there, and a project nobody may use starts nothing', async t => {
  const { as, ploeg, server } = await setup(t);
  const admin = await login(server.url), project = (await request(server.url, '/api/client-projects', { ...admin, method: 'POST', body: { name: 'Shop' } })).body.project.id;
  const refused = await as.anna('own-work', { requestId: 'r1', task: { source: 'board', id: '1505' }, project: 'cp-unknown' });
  assert.deepEqual([refused.status, ploeg.calls.length], [404, 0]);
  await as.anna('own-work', { requestId: 'r2', task: { source: 'board', id: '1505' }, project });
  await as.anna('own-work', { requestId: 'r3', title: 'Round half up', target: 'order-service', project });
  const { work } = (await request(server.url, `/api/client-projects/${project}`, admin)).body;
  assert.deepEqual(work.map(({ id, list, startedBy }: Record<string, string>) => [id, list, startedBy]).sort(), [['900', 'Board', 'Anna'], ['901', '', 'Anna']]);
});

test('a person takes on a task, a stopped Work Item and new work, each under their own name', async t => {
  const { as, ploeg, server } = await setup(t);
  const task = await as.anna('own-work', { requestId: 'r1', task: { source: 'board', id: '1505' }, branch: 'anna/half-up', reviewWhenOpened: true });
  assert.equal(task.status, 201, task.text);
  assert.deepEqual({ ...task.body, workItem: task.body.workItem.id }, { workItem: '900', team: 'delivery', branch: 'anna/half-up', repository: 'example/order-service', baseBranch: 'main', created: true, replayed: false });
  assert.match(task.body.workItem.url, /\/#work\/900$/);
  const stopped = await as.anna('own-work', { requestId: 'r2', workItemId: '109' });
  assert.equal(stopped.status, 200, stopped.text);
  const fresh = await as.anna('own-work', { requestId: 'r3', title: ' Round half up ', brief: 'Totals.', target: 'order-service' });
  assert.equal(fresh.status, 201, fresh.text);
  assert.deepEqual(ploeg.calls.map(({ path, actor, body }) => ({ path, actor, body })), [
    { path: 'own-work', actor: 'anna', body: { requestId: 'r1', branch: 'anna/half-up', reviewWhenOpened: true, team: 'delivery', target: 'order-service', task: { connection: 'vikunja', externalId: '1505' } } },
    { path: 'own-work', actor: 'anna', body: { requestId: 'r2', workItemId: '109' } },
    { path: 'own-work', actor: 'anna', body: { requestId: 'r3', team: 'delivery', target: 'order-service', title: 'Round half up', description: 'Totals.' } },
  ]);
  const recorded = server.app.store.actionRecords({ userId: 'anna', limit: 10 }).map(record => record.action);
  assert.equal(recorded.filter(action => action === 'POST /api/ploeg/own-work').length, 3, 'each start is an Action Record');
});

test('what cannot be taken on is refused before Ploeg is asked', async t => {
  const { as, ploeg } = await setup(t);
  const code = async (who: string, body: object) => (await as[who]('own-work', body)).body.error.code;
  assert.equal(await code('watcher', { title: 'X', target: 'order-service' }), 'forbidden');
  assert.equal(await code('anna', {}), 'own_work_input');
  assert.equal(await code('anna', { title: 'X' }), 'own_work_target', 'Unfold does not guess a repository');
  assert.equal(await code('anna', { title: 'X', target: 'not-connected' }), 'unknown_target');
  assert.equal(await code('anna', { title: 'X', target: 'order-service', team: 'research' }), 'team_forbidden');
  assert.equal(await code('anna', { title: 'X'.repeat(201), target: 'order-service' }), 'own_work_input');
  assert.equal(await code('anna', { task: { source: 'nowhere', id: '1' } }), 'source_not_found');
  assert.equal(await code('anna', { task: { source: 'board', id: '../1' } }), 'own_work_input');
  assert.equal(await code('anna', { workItemId: 'nine' }), 'ploeg_id');
  assert.equal(await code('stranger', { title: 'X', target: 'order-service' }), 'own_work_nowhere');
  assert.equal((await as.anna('own-work')).status, 405);
  assert.equal((await as.anna('work-items/109/own-work/pull-request', { number: 0 })).body.error.code, 'invalid_pull_request');
  assert.equal((await as.anna('work-items/109/own-work/review', { budgetUsd: -1 })).body.error.code, 'invalid_budget');
  assert.equal((await as.watcher('work-items/109/own-work/finish', {})).status, 403);
  assert.deepEqual(ploeg.calls, []);
});

test('the person names their pull request, has it read, hands it over or finishes it, and the page and Now follow', async t => {
  const { as, ploeg } = await setup(t);
  await as.anna('own-work', { workItemId: '109' });
  const now = async (who: string) => { const { body } = await as[who]('now?refresh=1'); const has = (rows: { id: string }[]) => rows.some(row => row.id === '109'); return { waiting: has(body.waiting), own: has(body.own), active: has(body.active) }; };
  const page = async (who: string) => (await as[who]('work-items/109?refresh=1')).body.item.ownWork;
  assert.deepEqual([(await page('anna')).mine, (await page('ben')).mine, (await page('ben')).name], [true, false, 'Anna']);
  assert.deepEqual([await now('anna'), await now('ben')], [{ waiting: false, own: true, active: false }, { waiting: false, own: true, active: false }]);

  const named = await as.anna('work-items/109/own-work/pull-request', { number: 57 });
  assert.deepEqual([named.status, named.body.ownWork.pullRequest.number, named.body.ownWork.state], [200, 57, 'awaiting_review']);
  assert.deepEqual([(await now('anna')).waiting, (await now('ben')).waiting], [false, true], 'an open pull request waits for the others');

  assert.equal((await as.anna('work-items/109/own-work/review', { budgetUsd: 1.5 })).body.ownWork.state, 'queued');
  assert.deepEqual(await now('anna'), { waiting: false, own: true, active: false });
  assert.deepEqual(await now('ben'), { waiting: false, own: false, active: true });

  ploeg.details['109'].item.state = 'needs_human';
  assert.deepEqual([(await now('anna')).waiting, (await now('ben')).waiting], [true, false], 'after the review it is the turn of its person');

  assert.ok((await as.anna('work-items/109/own-work/hand-over', {})).body.ownWork.handedOverAt);
  assert.deepEqual(ploeg.calls.slice(1).map(({ path, body }) => [path, body]), [
    ['work-items/109/own-work/pull-request', { number: 57 }], ['work-items/109/own-work/review', { budgetUsd: 1.5 }], ['work-items/109/own-work/hand-over', {}],
  ]);
  await as.anna('own-work', { workItemId: '108' });
  assert.equal((await as.anna('work-items/108/own-work/finish', {})).body.ownWork.state, 'done');
});

test('each refusal of Ploeg keeps its status and code and gets a plain sentence', async t => {
  const { as, ploeg } = await setup(t);
  for (const [step, status, code] of [['start', 409, 'agents_work_on_it'], ['start', 409, 'another_persons_work'], ['review', 409, 'no_pull_request'], ['pull-request', 409, 'pull_request_from_fork'], ['finish', 409, 'not_own_work']] as const) {
    ploeg.refusals[step] = { status, code };
    const refused = await (step === 'start' ? as.anna('own-work', { workItemId: '109' }) : as.anna(`work-items/109/own-work/${step}`, { number: 57 }));
    assert.deepEqual([refused.status, refused.body.error.code, refused.body.error.message], [status, code, ownWorkRefusals[code]]);
    delete ploeg.refusals[step];
  }
});

test('an older Ploeg and the demo say why nobody can take work on', async t => {
  const { as } = await setup(t, { older: true });
  const refused = await as.anna('own-work', { workItemId: '109' });
  assert.deepEqual([refused.status, refused.body.error.code], [501, 'ploeg_own_work_unsupported']);
  const demo = await application('demo');
  t.after(() => demo.close());
  const inDemo = await request(demo.url, '/api/ploeg/own-work', { method: 'POST', body: { workItemId: '109' } });
  assert.deepEqual([inDemo.status, inDemo.body.error.code], [409, 'ploeg_demo']);
});
