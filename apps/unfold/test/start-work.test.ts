import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { StartWork, isStartWorkRoute, type StartPloeg } from '../src/start-work.ts';
import { StartPermissions } from '../src/start-permissions.ts';
import { actionContext } from '../src/action-records.ts';
import { hashPassword } from '../src/auth.ts';
import type { PloegWorkTarget } from '../src/ploeg-connection-api.ts';
import { PloegError, type PloegAdmission, type PloegConnectionRepository, type PloegTeam } from '../src/ploeg.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import type { User } from '../src/types.ts';
import { application, login, request } from './api-support.ts';

const cap = { usd: 20, period: 'day' as const, periodEnd: '2026-12-25T00:00:00Z', remainingUsd: 12.5 };
const repository = (key: string, fields: Partial<PloegConnectionRepository> = {}): PloegConnectionRepository => ({ key, label: key, forge: 'forgejo', owner: 'example', repo: key, baseBranch: 'main', readiness: 'ready', reason: '', lastForgeEventAt: null, boards: [], ...fields });
const team = (id: string, fields: Partial<PloegTeam> = {}): PloegTeam => ({ id, paused: false, queueDepth: 0, roles: [{ id: 'implementer', queueDepth: 0 }, { id: 'reviewer', queueDepth: 0 }], assignees: [], pinnedScopes: [], ...fields });
const operator = { id: 'op', name: 'op', role: 'operator' } as User;
const written = { team: 'delivery', target: 'order-service', title: 'Round half up', brief: 'Make totals round half up.', requestId: 'unfold-start-test-1' };

function fakeClient(fields: { teams?: PloegTeam[]; repositories?: PloegConnectionRepository[]; supported?: boolean; computers?: boolean } = {}) {
  const admitted: PloegAdmission[] = [];
  const client: StartPloeg = {
    isDemo: false,
    runsOnComputers: () => fields.computers ?? false,
    teams: async () => fields.teams ?? [team('delivery', { spendCap: cap })],
    connections: async () => ({ demo: false, supported: fields.supported ?? true, checkedAt: null, eventWindowDays: 30, repositories: fields.repositories ?? [repository('order-service')], boards: [], unrouted: [], fetchedAt: '2026-12-24T10:00:00Z' }),
    admitWorkItem: async (_user, admission) => { admitted.push(admission); return { id: '109', team: admission.team, state: 'queued', shiftId: null, budgetUsd: 5, poolUsd: null, created: true, replayed: false }; },
  };
  return { client, admitted };
}

const everything = { reachesWorkItem: () => true };
const noProjects = { startable: () => [], started: async () => ({ stored: [], failed: [] }) };
const noAgents = { startable: () => [], choices: () => [] };
const noneRegistered = async () => [];
const starting = (ploeg: StartPloeg, tenants: ConstructorParameters<typeof StartWork>[0]['tenants'] = everything, registered: ConstructorParameters<typeof StartWork>[0]['registered'] = noneRegistered) => new StartWork({ ploeg, tenants, projects: noProjects, agents: noAgents, placements: { standing: () => ({}), trying: () => [] }, registered, permissions: new StartPermissions(new DatabaseSync(':memory:')), prepared: { started: () => undefined } });
const refusal = (code: string, status: number) => (error: unknown) => { assert.equal((error as PloegError).code, code); assert.equal((error as PloegError).status, status); return true; };

test('the options name each Team with its Roles and spend cap, and only ready repositories the person reaches', async () => {
  const { client } = fakeClient({ teams: [team('delivery', { spendCap: cap }), team('research', { spendCap: null }), team('older')], repositories: [repository('order-service'), repository('market-research', { readiness: 'not_ready' }), repository('other-client')] });
  const service = starting(client, { reachesWorkItem: (_user, target) => target?.repo !== 'other-client' });
  const options = await service.options(operator);
  assert.deepEqual(options.teams, [{ id: 'delivery', roles: ['implementer', 'reviewer'], spendCap: cap }, { id: 'research', roles: ['implementer', 'reviewer'], spendCap: null }, { id: 'older', roles: ['implementer', 'reviewer'] }], 'a cap Ploeg does not report stays apart from no cap');
  assert.deepEqual(options.targets, [{ key: 'order-service', repository: 'example/order-service', baseBranch: 'main' }]);
  assert.equal(options.message, '');
});

test('the options say why there is nothing to choose', async () => {
  const message = async (fields: Parameters<typeof fakeClient>[0]) => (await starting(fakeClient(fields).client, everything).options(operator)).message;
  assert.match(await message({ teams: [] }), /no Team/);
  assert.match(await message({ supported: false, repositories: [] }), /cannot list its repositories/);
  assert.match(await message({ repositories: [repository('market-research', { readiness: 'not_ready' })] }), /no ready repository/);
});

test('a repository registered at runtime is offered beside the configured ones, and a Ploeg that cannot list them offers the configured ones', async () => {
  const registered = (key: string, fields: Partial<PloegWorkTarget> = {}): PloegWorkTarget => ({ key, source: 'runtime', state: 'active', forge: 'gitlab', repository: `example/group/${key}`, branch: 'main', readiness: 'ready', reason: '', prepareAvailable: false, ...fields });
  const offered = async (targets: () => Promise<PloegWorkTarget[]>) => (await starting(fakeClient().client, { reachesWorkItem: (_user, target) => target?.repo !== 'group/other-client' }, targets).options(operator)).targets;
  const added = [registered('shop'), registered('unprepared', { readiness: 'not_ready' }), registered('removed', { state: 'removed' }), registered('other-client'), registered('order-service', { source: 'static' })];
  assert.deepEqual(await offered(async () => added), [{ key: 'order-service', repository: 'example/order-service', baseBranch: 'main' }, { key: 'shop', repository: 'example/group/shop', baseBranch: 'main' }]);
  assert.deepEqual((await offered(async () => { throw new PloegError(501, 'ploeg_unsupported', 'older'); })).map(target => target.key), ['order-service']);
});

test('work never starts in a repository outside what the person reaches, for a viewer, or from an editor or an AI client without the confirmation of the person', async () => {
  const { client, admitted } = fakeClient({ repositories: [repository('order-service'), repository('other-client')] });
  const service = starting(client, { reachesWorkItem: (_user, target) => target?.repo !== 'other-client' });
  await assert.rejects(service.start(operator, { ...written, target: 'other-client' }), refusal('unknown_target', 404));
  await assert.rejects(service.start(operator, { ...written, target: 'never-registered' }), refusal('unknown_target', 404));
  await assert.rejects(service.start({ ...operator, role: 'viewer' }, written), refusal('forbidden', 403));
  for (const scope of ['editor', 'mcp'] as const) await assert.rejects(actionContext.run({ via: scope, confirmation: null, scope }, () => service.start(operator, written)), refusal('confirmation_required', 403));
  assert.deepEqual(admitted, [], 'a refused start reaches Ploeg');
  const admission = { requestId: 'unfold-start-test-1', team: 'delivery', target: 'order-service', title: 'Round half up', description: 'Make totals round half up.' };
  await actionContext.run({ via: 'browser', confirmation: null, scope: 'browser' }, () => service.start(operator, written));
  await actionContext.run({ via: 'mcp:Claude 1.0', confirmation: `n1:${'a'.repeat(64)}`, scope: 'mcp' }, () => service.start(operator, written));
  assert.deepEqual(admitted, [admission, admission]);
});

test('a person starts work with an agent the Team offers, under a permission too, and never with another', async () => {
  const roles = [{ id: 'implementer', queueDepth: 0, agents: [{ key: 'openhands', standard: true, qualified: true }, { key: 'claude-code', standard: false, qualified: true }, { key: 'acp/goose', standard: false, qualified: false }] }];
  const { client, admitted } = fakeClient({ teams: [team('delivery', { roles }), team('research')] });
  const service = starting(client);
  assert.deepEqual((await service.options(operator)).teams.map(entry => entry.agents), [{ own: ['OpenHands'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps: [] }], most: 1 }, undefined]);
  await service.start(operator, { ...written, agent: 'claude-code' });
  await service.start(operator, { ...written, agent: '' });
  assert.deepEqual(admitted.map(entry => entry.harness), ['claude-code', undefined]);
  for (const fields of [{ agent: 'acp/goose' }, { agent: 'openhands' }, { agent: 7 }, { team: 'research', agent: 'claude-code' }]) await assert.rejects(service.start(operator, { ...written, ...fields }), refusal('unknown_agent', 404), JSON.stringify(fields));
  assert.equal(admitted.length, 2, 'a refused start reaches Ploeg');
});

const choosing = { id: 'implementer', queueDepth: 0, agents: ['openhands', 'claude-code', 'acp/opencode', 'acp/pi'].map(key => ({ key, standard: key === 'openhands', qualified: true })) };

test('the step that changes code goes to the computer of the person who starts it, where Unfold and Ploeg both let it', async () => {
  const roles = [{ id: 'planner', round: 1, writes: false, queueDepth: 0, maxBudgetUsd: 1 }, { id: 'implementer', round: 2, writes: true, queueDepth: 0, maxBudgetUsd: 3 }].map(role => ({ ...role, skills: [], tools: [], model: 'glm-5.3-flash', models: ['glm-5.3-flash'], agents: [{ key: 'openhands', standard: true, qualified: true, ownComputer: true as const }, { key: 'claude-code', standard: false, qualified: true }] }));
  const teams = [team('delivery', { roles, roleChoices: true, maxVersions: 3 })];
  const { client, admitted } = fakeClient({ teams, computers: true });
  const connected = starting(client), apart = starting(fakeClient({ teams }).client);
  const offers = async (service: StartWork) => (await service.options(operator)).teams[0].steps!.map(({ role, harnesses }) => [role, harnesses.filter(({ ownComputer }) => ownComputer).map(({ key }) => key)]);
  assert.deepEqual(await offers(connected), [['planner', ['openhands']], ['implementer', ['openhands']]]);
  assert.deepEqual(await offers(apart), [['planner', []], ['implementer', []]], 'without a way to the gateway nothing is offered');
  await connected.start(operator, { ...written, runsOn: 'own-computer' });
  assert.deepEqual(admitted.map(entry => entry.roles), [[{ role: 'implementer', runsOn: 'own-computer' }]]);
  await connected.start(operator, written);
  assert.equal(admitted[1].roles, undefined, 'the cluster unless the person says otherwise');
  for (const [service, fields, code, status] of [
    [connected, { runsOn: 'the-moon' }, 'start_input', 400],
    [connected, { runsOn: 'own-computer', agent: 'claude-code' }, 'own_computer_not_offered', 409],
    [connected, { runsOn: 'own-computer', agent: '', versions: ['claude-code'] }, 'own_computer_versions', 409],
    [apart, { runsOn: 'own-computer' }, 'own_computer_not_offered', 409],
  ] as const) await assert.rejects(service.start(operator, { ...written, ...fields }), refusal(code, status), JSON.stringify(fields));
  assert.equal(admitted.length, 2, 'a refused start reaches Ploeg');
});

test('every agent a person chooses builds the same task in a Work Item of its own', async () => {
  const { client, admitted } = fakeClient({ teams: [team('delivery', { roles: [choosing], maxVersions: 3 })] });
  const started = await starting(client).start(operator, { ...written, agent: '', versions: ['claude-code', 'acp/opencode'] });
  const [first, ...others] = admitted;
  assert.deepEqual([first.harness, first.versionOf], [undefined, undefined]);
  const { requestId, ...same } = first;
  assert.deepEqual(others, [
    { ...same, requestId: `${requestId}-claude-code`, harness: 'claude-code', versionOf: started.workItem.id },
    { ...same, requestId: `${requestId}-acp-opencode`, harness: 'acp/opencode', versionOf: started.workItem.id },
  ]);
  assert.deepEqual(started.versions!.map(version => [version.agent, version.name, 'workItem' in version]), [['claude-code', 'Claude Code', true], ['acp/opencode', 'OpenCode', true]]);
});

test('an agent Ploeg refuses says so and leaves the others at work, and one that is not offered starts nothing', async () => {
  const { client, admitted } = fakeClient({ teams: [team('delivery', { roles: [choosing], maxVersions: 3 }), team('research', { roles: [choosing] })] });
  const admit = client.admitWorkItem;
  client.admitWorkItem = async (user, admission) => {
    if (admission.harness === 'claude-code') throw new PloegError(422, 'harness_not_allowed', 'Not any more.');
    return admit(user, admission);
  };
  const started = await starting(client).start(operator, { ...written, versions: ['claude-code', 'acp/opencode'] });
  assert.deepEqual(started.versions!.map(version => 'error' in version ? version.error : version.workItem.state), ['Not any more.', 'queued']);
  admitted.length = 0;
  for (const [fields, code, status] of [
    [{ versions: 'claude-code' }, 'start_input', 400], [{ versions: ['acp/goose'] }, 'unknown_agent', 404], [{ versions: [''], agent: 'claude-code' }, 'unknown_agent', 404],
    [{ versions: ['claude-code', 'acp/opencode', 'acp/pi'] }, 'too_many_versions', 409], [{ team: 'research', versions: ['claude-code'] }, 'too_many_versions', 409],
  ] as const) await assert.rejects(starting(client).start(operator, { ...written, ...fields }), refusal(code, status), JSON.stringify(fields));
  assert.deepEqual(admitted, [], 'a refused start reaches Ploeg');
});

test('listing Work Items stays with the Ploeg views', () => {
  assert.equal(isStartWorkRoute('GET', '/api/ploeg/work-items'), false);
  assert.equal(isStartWorkRoute('POST', '/api/ploeg/work-items'), true);
  assert.equal(isStartWorkRoute('GET', '/api/ploeg/start-options'), true);
  assert.equal(isStartWorkRoute('POST', '/api/ploeg/work-items/109/context'), false);
});

async function fakePloeg(t: TestContext, registered: object[] = [], teams: object[] = ploegDemo.teams) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const admissions: { actor: string; body: Record<string, string> }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const send = (status: number, data: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    const path = new URL(req.url!, 'http://fixture.invalid').pathname.replace('/api/v1/operator/', '');
    if (path === 'teams') return send(200, { teams });
    if (path === 'connections') return send(200, { generatedAt: '2026-12-24T10:00:00Z', checkedAt: null, eventWindowDays: 30, repositories: [repository('order-service')], boards: [] });
    if (path === 'targets') return send(200, { targets: registered });
    if (path !== 'work-items' || req.method !== 'POST') return res.writeHead(404).end();
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body.harness === 'acp/qwen-code') return send(422, { error: { code: 'harness_not_allowed', message: 'Harness acp/qwen-code is not in the allowlist of any Role of team delivery. Allowed: implementer: openhands.' } });
    const earlier = admissions.find(entry => entry.body.requestId === body.requestId);
    if (earlier && JSON.stringify(earlier.body) !== JSON.stringify(body)) return send(409, { error: { code: 'request_conflict', message: 'different body' } });
    admissions.push({ actor: String(req.headers['x-ploeg-actor']), body });
    return send(earlier ? 200 : 201, { workItem: { id: '109', team: 'delivery', state: 'queued', shiftId: null, budgetUsd: 5, poolUsd: null }, created: !earlier, replayed: Boolean(earlier) });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[env]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  return { config: { url: `http://127.0.0.1:${address.port}`, tokenEnv: env }, admissions };
}

test('the agents Ploeg lists for a Team are offered, sent as Ploeg names them, and a refusal says what to do', async t => {
  const listed = (key: string, fields: object = {}) => ({ key, name: key.split('/')[0], profile: key.split('/')[1] ?? null, qualification: 'qualified', default: false, observedVersion: null, ...fields });
  const role = (id: string, ...harnesses: object[]) => ({ id, queueDepth: 0, harness: { name: 'openhands', profile: null }, harnesses });
  const own = listed('openhands', { default: true });
  const ploeg = await fakePloeg(t, [], [{ id: 'delivery', paused: false, queueDepth: 0, roles: [role('implementer', own, listed('claude-code'), listed('acp/qwen-code'), listed('acp/goose', { qualification: 'unqualified' })), role('reviewer', own)] }]);
  const server = await application('live', config => { config.ploeg = { ...ploeg.config, userTeams: { op: ['delivery'] } }; });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  server.app.store.addUser({ id: 'op', name: 'op', role: 'operator', passwordHash: await hashPassword(password) });
  const { cookie } = await login(server.url, 'op', password);
  const keeps = [{ role: 'reviewer', name: 'OpenHands' }];
  assert.deepEqual((await request(server.url, '/api/ploeg/start-options', { cookie })).body.teams[0].agents, { own: ['OpenHands'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps }, { key: 'acp/qwen-code', name: 'Qwen Code', keeps }], most: 1 });
  const start = (agent: string) => request(server.url, '/api/ploeg/work-items', { method: 'POST', cookie, body: { ...written, agent } });
  assert.equal((await start('claude-code')).status, 201);
  assert.equal(ploeg.admissions[0].body.harness, 'claude-code');
  const refused = await start('acp/qwen-code');
  assert.deepEqual([refused.status, refused.body.error], [422, { code: 'harness_not_allowed', message: 'That Team does not offer this agent any more. Choose another one, or leave the choice to the Team.' }]);
});

test('an operator starts work without a ticket: Ploeg admits it as them, a retry replays it, and the action is recorded', async t => {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = { ...ploeg.config, userTeams: { op: ['delivery'], watcher: ['delivery'] } }; });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  for (const [id, role] of [['op', 'operator'], ['watcher', 'viewer']] as const) server.app.store.addUser({ id, name: id, role, passwordHash: await hashPassword(password) });
  const op = await login(server.url, 'op', password);
  const watcher = await login(server.url, 'watcher', password);
  const send = (cookie: string, body: object) => request(server.url, '/api/ploeg/work-items', { method: 'POST', cookie, body });

  const options = await request(server.url, '/api/ploeg/start-options', op);
  assert.equal(options.status, 200, options.text);
  assert.deepEqual(options.body.teams.map((entry: { id: string }) => entry.id), ['delivery']);
  assert.deepEqual(options.body.targets.map((entry: { key: string }) => entry.key), ['order-service']);
  assert.equal((await request(server.url, '/api/ploeg/start-options', watcher)).status, 403);
  assert.equal((await send(watcher.cookie, written)).status, 403);

  const empty = await send(op.cookie, { ...written, brief: '  ' });
  assert.deepEqual([empty.status, empty.body.error.code], [400, 'start_input']);
  const outside = await send(op.cookie, { ...written, team: 'research' });
  assert.deepEqual([outside.status, outside.body.error.code], [403, 'team_forbidden']);
  assert.equal(ploeg.admissions.length, 0, 'a refused start reaches Ploeg');

  const started = await send(op.cookie, written);
  assert.equal(started.status, 201, started.text);
  assert.equal(started.body.workItem.id, '109');
  assert.equal(ploeg.admissions[0].actor, 'op');
  const again = await send(op.cookie, written);
  assert.deepEqual([again.status, again.body.workItem.id, again.body.workItem.replayed], [200, '109', true]);
  const changed = await send(op.cookie, { ...written, brief: 'Something else.' });
  assert.deepEqual([changed.status, changed.body.error.code], [409, 'request_conflict']);

  const ready = await request(server.url, '/api/prepared-starts', { method: 'POST', cookie: op.cookie, body: { ...written, title: 'Round half down' } });
  assert.equal(ready.status, 201, ready.text);
  const { id: prepared } = ready.body.start;
  assert.equal((await request(server.url, '/api/prepared-starts', { method: 'POST', cookie: watcher.cookie, body: written })).status, 403);
  assert.equal((await request(server.url, `/api/prepared-starts/${prepared}`, watcher)).status, 404);
  assert.equal((await request(server.url, '/api/prepared-starts', op)).body.starts.length, 1);
  assert.equal((await send(op.cookie, { ...written, prepared })).status, 200);
  assert.deepEqual([(await request(server.url, '/api/prepared-starts', op)).body.starts, (await request(server.url, `/api/prepared-starts/${prepared}`, op)).body.start.workItemId], [[], '109'], 'what was pressed no longer waits, and its link leads to the Work Item');

  const actions = await request(server.url, '/api/actions', op);
  const recorded = actions.body.actions.filter((record: { action: string }) => record.action === 'POST /api/ploeg/work-items');
  assert.deepEqual(recorded.map((record: { outcome: string; target: object | null }) => [record.outcome, record.target]), [['done', { kind: 'work-item', id: '109' }], ['refused', null], ['done', { kind: 'work-item', id: '109' }], ['done', { kind: 'work-item', id: '109' }], ['refused', null], ['refused', null]], 'a start names the Work Item it made, so its person can follow it');
  assert.equal((await request(server.url, '/api/ploeg/work-items', { method: 'DELETE', cookie: op.cookie, body: {} })).status, 405);
});

test('work starts from Unfold in a repository that was added on screen, and the project form can choose it', async t => {
  const ploeg = await fakePloeg(t, [{ key: 'shop', source: 'runtime', state: 'active', forge: 'gitlab', repository: 'example/group/shop', branch: 'main', readiness: { state: 'ready', reasons: [], reason: '', prepareAvailable: false } }]);
  const server = await application('live', config => { config.ploeg = { ...ploeg.config, userTeams: { op: ['delivery'] } }; });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  server.app.store.addUser({ id: 'op', name: 'op', role: 'operator', passwordHash: await hashPassword(password) });
  const op = await login(server.url, 'op', password);
  const { body } = await request(server.url, '/api/ploeg/connections', op);
  assert.deepEqual([body.repositories, body.registered].map((entries: { key: string }[]) => entries.map(entry => entry.key)), [['order-service'], ['shop']]);
  const started = await request(server.url, '/api/ploeg/work-items', { method: 'POST', cookie: op.cookie, body: { ...written, target: 'shop' } });
  assert.equal(started.status, 201, started.text);
  assert.equal(ploeg.admissions[0].body.target, 'shop');
});
