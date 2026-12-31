import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { actionContext, type ActionContext } from '../src/action-records.ts';
import { AgentStore, type Agent } from '../src/agent-store.ts';
import { AgentDesk, agentLimits, agentSteps, roleChoice, stepName, unfitFor, type AgentStep } from '../src/agents.ts';
import { Auth, hashPassword } from '../src/auth.ts';
import { PlacementStore } from '../src/agent-placements.ts';
import { LineStore } from '../src/agent-lines.ts';
import { demoModels, seedDemoAgents } from '../src/demo-agents.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { chosenRoles, runMadeAgent } from '../src/ploeg-role-choices.ts';
import type { Membership } from '../src/tenancy.ts';
import type { AppConfig, User } from '../src/types.ts';
import { application, login, request } from './api-support.ts';

type App = Awaited<ReturnType<typeof application>>;
type Json = Record<string, any>;

const harness = (key: string, fields: object = {}) => ({ key, name: key.split('/')[0], profile: key.split('/')[1] ?? null, qualification: 'qualified', default: false, observedVersion: null, ...fields });
const review = { id: 'skl_review', key: 'review', name: 'Code review', contents: ['read-a-diff', 'find-risks'] };
const php = { id: 'skl_php', key: 'php', name: 'PHP', contents: ['drupal'] };
const browser = { id: 'mcp_browser', key: 'browser', name: 'Browser', contents: ['open', 'click'] };
const servedTeam = {
  id: 'delivery', paused: null, queueDepth: 0, roleChoices: true, handOver: true, trials: true, maxVersions: 6,
  roles: [
    { id: 'reviewer', queueDepth: 0, round: 2, writes: false, maxBudgetUsd: 1, defaultModel: 'claude-opus', models: ['claude-opus', 'qwen3-coder'], harnesses: [harness('claude-code', { default: true }), harness('acp/opencode')], skills: [review], tools: [] },
    { id: 'builder', queueDepth: 0, round: 1, writes: true, maxBudgetUsd: 3, defaultModel: 'qwen3-coder', models: ['qwen3-coder', 'devstral'], harnesses: [harness('openhands', { default: true }), harness('acp/opencode'), harness('acp/pi', { qualification: 'unqualified' })], skills: [php], tools: [browser] },
    { id: 'mover', queueDepth: 0, round: null, writes: null, maxBudgetUsd: null, defaultModel: null, models: null, harnesses: null, skills: [], tools: [] },
  ],
};
const step = (fields: Partial<AgentStep> = {}): AgentStep => ({ team: 'delivery', role: 'builder', name: 'Build', round: 1, writes: true, maxBudgetUsd: 3, harness: 'openhands', model: 'qwen3-coder', harnesses: [{ key: 'openhands', name: 'OpenHands' }, { key: 'acp/opencode', name: 'OpenCode' }], models: ['qwen3-coder', 'devstral'], skills: [php], tools: [browser], handOver: true, byLabel: false, trials: true, ...fields });
const agent = (fields: Partial<Agent> = {}): Agent => ({ id: 'ag-0123456789ab', tenant: 'default', name: 'Careful builder', version: 3, whenStuck: '', harness: 'acp/opencode', model: 'devstral', instructions: '', skills: null, tools: null, maxBudgetUsd: null, maxMinutes: null, createdAt: '', createdBy: '', updatedAt: '', updatedBy: '', ...fields });
const builder = { name: 'Careful builder', harness: 'acp/opencode', model: 'devstral', instructions: 'Write the test first.', skills: [php.id], tools: [], maxBudgetUsd: 1.5, maxMinutes: 45 };
const repository = (key: string) => ({ key, label: key, forge: 'forgejo', owner: 'example', repo: key, baseBranch: 'main', readiness: 'ready', reason: '', lastForgeEventAt: null, boards: [] });

async function fakePloeg(t: TestContext, teams: object[] = [servedTeam]) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const admissions: Json[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const send = (status: number, data: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    const path = new URL(req.url!, 'http://fixture.invalid').pathname.replace('/api/v1/operator/', '');
    if (path === 'teams') return send(200, { teams });
    if (path === 'connections') return send(200, { generatedAt: '2026-12-29T10:00:00Z', checkedAt: null, eventWindowDays: 30, repositories: [repository('order-service')], boards: [] });
    if (path !== 'work-items' || req.method !== 'POST') return res.writeHead(404).end();
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    admissions.push(body);
    return send(201, { workItem: { id: String(109 + admissions.length), team: body.team, state: 'queued', shiftId: null, budgetUsd: 5, poolUsd: null }, created: true, replayed: false });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[env]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  return { admissions, connect: (config: AppConfig, userTeams: Record<string, string[]>) => { config.ploeg = { url: `http://127.0.0.1:${address.port}`, tokenEnv: env, userTeams }; } };
}

async function person(app: App, id: string, role: User['role'], memberships?: Membership[]): Promise<string> {
  if (memberships) {
    app.app.store.addUser({ id, name: id, role, passwordHash: '', memberships });
    return new Auth(app.app.store, app.config).issue({ id, name: id, role }).cookie.split(';')[0];
  }
  const password = randomBytes(24).toString('hex');
  app.app.store.addUser({ id, name: id, role, passwordHash: await hashPassword(password) });
  return (await login(app.url, id, password)).cookie;
}

const call = (app: App, cookie: string) => async (method: string, path: string, body?: object) => { const answer = await request(app.url, path, { method, cookie, ...(body ? { body } : {}) }); return { status: answer.status, body: answer.body as Json }; };
const start = { team: 'delivery', target: 'order-service', title: 'Round half up', brief: 'Make totals round half up.', requestId: 'unfold-start-agents-1' };

test('a step has the name of what it does, and says why an agent cannot do it', () => {
  assert.deepEqual(['builder', 'implementer', 'tester', 'reviewer', 'planner', 'code-mover'].map(stepName), ['Build', 'Build', 'Test', 'Review', 'Plan', 'Code mover']);
  assert.equal(unfitFor(agent(), step()), '');
  assert.equal(unfitFor(agent({ model: '' }), step({ models: [] })), '', 'an agent without a model of its own works with the one of the step');
  assert.equal(unfitFor(agent({ harness: 'claude-code' }), step()), 'The Team does not offer Claude Code for this step.');
  assert.equal(unfitFor(agent({ model: 'claude-opus' }), step()), 'The Team does not offer the model claude-opus for this step.');
});

test('Ploeg gets what an agent brings to a step, never more than the step has', () => {
  assert.deepEqual(roleChoice(agent(), step(), []), { role: 'builder', harness: 'acp/opencode', model: 'devstral', agent: { ref: 'ag-0123456789ab@3', name: 'Careful builder' } }, 'what the agent leaves open stays with the step');
  assert.deepEqual(roleChoice(agent({ model: '', instructions: 'Read the diff twice.', skills: [review.id, php.id], tools: [], maxBudgetUsd: 1.5, maxMinutes: 45 }), step(), []), {
    role: 'builder', harness: 'acp/opencode', agent: { ref: 'ag-0123456789ab@3', name: 'Careful builder' }, instructions: 'Read the diff twice.', skills: [php.id], tools: [], maxBudgetUsd: 1.5, maxMinutes: 45,
  });
  assert.equal(roleChoice(agent({ maxBudgetUsd: 8 }), step(), []).maxBudgetUsd, undefined, 'the cap of the step holds when it is lower');
  assert.equal(roleChoice(agent({ maxBudgetUsd: 8 }), step({ maxBudgetUsd: null }), []).maxBudgetUsd, 8);
  assert.equal(roleChoice(agent({ skills: [php.id] }), step({ skills: null }), []).skills, undefined, 'an installation without skills is not asked about them');
});

test('an agent hands a stuck step over to the one a person chose, where that one can do it and Ploeg takes it', () => {
  const strong = agent({ id: 'ag-00000000000b', name: 'Strong builder', version: 7, model: 'qwen3-coder', instructions: 'Read what stopped the other one.', whenStuck: 'ag-0123456789ab' });
  const first = agent({ whenStuck: strong.id }), all = [first, strong];
  const { whenStuck, ...own } = roleChoice(first, step(), all);
  assert.deepEqual(own, roleChoice(agent(), step(), all));
  assert.deepEqual(whenStuck, { harness: 'acp/opencode', model: 'qwen3-coder', agent: { ref: 'ag-00000000000b@7', name: 'Strong builder' }, instructions: 'Read what stopped the other one.' }, 'who goes on has nobody after it');
  for (const [why, choice] of [['cannot do the step', roleChoice(first, step({ models: ['devstral'] }), all)], ['is gone', roleChoice(first, step(), [first])], ['is not taken by an older Ploeg', roleChoice(first, step({ handOver: false }), all)]] as const) assert.equal('whenStuck' in choice, false, why);
});

test('the steps of a Team are the Roles of its plan in order, with what each can work with', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'] }));
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { status, body } = await op('GET', '/api/agents');
  assert.equal(status, 200);
  assert.equal(body.message, '');
  assert.deepEqual(body.tenants, [{ tenant: 'default', mayEdit: true, agents: [] }]);
  assert.deepEqual(body.steps[0], step(), 'an unqualified harness is left out');
  assert.deepEqual(body.steps.slice(1), [step({ role: 'reviewer', name: 'Review', round: 2, writes: false, maxBudgetUsd: 1, harness: 'claude-code', model: 'claude-opus', harnesses: [{ key: 'claude-code', name: 'Claude Code' }, { key: 'acp/opencode', name: 'OpenCode' }], models: ['claude-opus', 'qwen3-coder'], skills: [review], tools: [] })]);
  assert.deepEqual(agentSteps({ ...ploegDemo.teams[0], roleChoices: undefined }), []);
});

test('agents stay readable without a Ploeg that takes them, and the answer says why there are no steps', async t => {
  const { roleChoices: _, ...older } = servedTeam;
  const ploeg = await fakePloeg(t, [older]);
  const reasons = [[{ op: [] }, /access to no Team/], [{ op: ['delivery'] }, /cannot put an agent on a step yet/]] as const;
  for (const [teams, reason] of reasons) {
    const app = await application('live', config => ploeg.connect(config, { op: [...teams.op] }));
    t.after(() => app.close());
    const op = call(app, await person(app, 'op', 'operator'));
    assert.equal((await op('POST', '/api/agents', builder)).status, 201);
    const { status, body } = await op('GET', '/api/agents');
    assert.deepEqual([status, body.steps, body.tenants[0].agents.length], [200, [], 1]);
    assert.match(body.message, reason);
  }
});

test('a person makes, changes and removes an agent; other settings are a new version and another name is not', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const made = await op('POST', '/api/agents', builder);
  assert.equal(made.status, 201);
  const { id, createdAt, updatedAt, ...rest } = made.body.agent;
  assert.match(id, /^ag-[0-9a-f]{12}$/);
  assert.equal(createdAt, updatedAt);
  assert.deepEqual(rest, { ...builder, whenStuck: '', tenant: 'default', version: 1, createdBy: 'op', updatedBy: 'op' });
  const path = `/api/agents/${id}`;
  assert.deepEqual([(await op('PATCH', path, { name: 'Test first' })).body.agent.version, (await op('PATCH', path, { instructions: '' })).body.agent.version, (await op('PATCH', path, { instructions: '' })).body.agent.version], [1, 2, 2]);
  const { agent: now } = (await op('PATCH', path, { skills: null, maxBudgetUsd: null })).body;
  assert.deepEqual([now.name, now.version, now.skills, now.maxBudgetUsd, now.tools, now.maxMinutes], ['Test first', 3, null, null, [], 45], 'what the change does not name stays');
  assert.equal((await op('PATCH', path, { updatedAt, model: 'qwen3-coder' })).body.error.code, 'agent_changed');
  assert.equal((await op('POST', '/api/agents', { ...builder, name: 'TEST first' })).body.error.code, 'agent_name_taken');
  assert.deepEqual((await op('DELETE', path)).body, { removed: id, lists: [] });
  assert.equal((await op('PATCH', path, { name: 'Back' })).body.error.code, 'agent_not_found');
  assert.equal((await op('POST', '/api/agents', { ...builder, name: 'Test first' })).status, 201, 'the name of a removed agent is free');
  const versions = app.app.store.db.prepare('SELECT version FROM agent_versions WHERE agent_id=? ORDER BY version').all(id).map(row => row.version);
  assert.deepEqual(versions, [1, 2, 3], 'every version stays, so results keep saying which agent they are about');
});

test('who goes on when an agent gets stuck is another agent of the same Tenant, and no new version', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const strong = (await op('POST', '/api/agents', { ...builder, name: 'Strong builder' })).body.agent;
  const { agent: first } = (await op('POST', '/api/agents', { ...builder, whenStuck: strong.id })).body, path = `/api/agents/${first.id}`;
  const set = async (whenStuck: unknown) => { const { status, body } = await op('PATCH', path, { whenStuck }); return status === 200 ? [body.agent.whenStuck, body.agent.version] : [status, body.error.code]; };
  assert.equal(first.whenStuck, strong.id);
  assert.deepEqual([await set(''), await set(strong.id), await set(null), await set(first.id), await set('ag-ffffffffffff')], [['', 1], [strong.id, 1], ['', 1], [400, 'agent_invalid'], [400, 'agent_invalid']]);
  await set(strong.id);
  await op('DELETE', `/api/agents/${strong.id}`);
  assert.deepEqual((await op('GET', '/api/agents')).body.tenants[0].agents.map((entry: Agent) => [entry.name, entry.whenStuck, entry.version]), [['Careful builder', '', 1]], 'a person is asked again once that agent is gone');
});

test('an agent needs a name and a harness, and every other value stays within what Ploeg takes', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const refused: [Json, RegExp][] = [
    [{ name: '' }, /Give the agent a name/], [{ name: 'x'.repeat(81) }, /at most 80/], [{ harness: '' }, /Choose the harness/], [{ harness: 'rm -rf' }, /Choose the harness/], [{ model: 'a b' }, /Choose a model/],
    [{ instructions: 'x'.repeat(4001) }, /at most 4,000/], [{ instructions: 'bell\u0007' }, /not text/], [{ skills: 'php' }, /Choose the skills/], [{ tools: ['no spaces please'] }, /Choose the tools/],
    [{ maxBudgetUsd: 0.05 }, /between \$0\.10/], [{ maxMinutes: 4 }, /between 5 and 1,440/], [{ maxMinutes: 7.5 }, /whole number/], [{ tenant: 'elsewhere' }, /Choose a Tenant/],
  ];
  for (const [fields, message] of refused) {
    const { status, body } = await op('POST', '/api/agents', { ...builder, ...fields });
    assert.deepEqual([status, body.error.code], [400, 'agent_invalid'], JSON.stringify(fields).slice(0, 60));
    assert.match(body.error.message, message);
  }
  const { body } = await op('POST', '/api/agents', { name: '  Plain   one ', harness: 'claude-code' });
  assert.deepEqual([body.agent.name, body.agent.model, body.agent.skills, body.agent.maxMinutes], ['Plain one', '', null, null]);
  assert.equal((await op('PUT', '/api/agents', {})).status, 405);
});

test('a viewer reads agents and changes none, and nobody reaches those of another Tenant', async t => {
  const app = await application('live', config => { config.tenancy = { enforce: true }; });
  t.after(() => app.close());
  const member = (tenant: string, role: 'developer' | 'viewer' = 'developer'): Membership[] => [{ kind: 'tenant', tenant, role }];
  const ann = call(app, await person(app, 'ann', 'operator', member('alpha'))), bob = call(app, await person(app, 'bob', 'operator', member('beta'))), vic = call(app, await person(app, 'vic', 'viewer', member('alpha', 'viewer')));
  const { agent: made } = (await ann('POST', '/api/agents', { ...builder, tenant: 'alpha' })).body;
  assert.deepEqual((await vic('GET', '/api/agents')).body.tenants, [{ tenant: 'alpha', mayEdit: false, agents: [made] }]);
  assert.equal((await vic('PATCH', `/api/agents/${made.id}`, { name: 'Mine' })).status, 403);
  assert.deepEqual((await bob('GET', '/api/agents')).body.tenants, [{ tenant: 'beta', mayEdit: true, agents: [] }]);
  assert.equal((await bob('DELETE', `/api/agents/${made.id}`)).body.error.code, 'agent_not_found');
  assert.equal((await bob('POST', '/api/agents', { ...builder, tenant: 'alpha' })).body.error.code, 'agent_invalid');
});

test('only the browser changes agents, because they do what the settings say', () => {
  const desk = new AgentDesk({ store: new AgentStore(new DatabaseSync(':memory:')), reach: { enforced: false, reachedTenants: () => ['default'], mayEdit: () => true }, tenants: { workItemOwner: () => undefined }, ploeg: { isDemo: false, teams: async () => [] } });
  const op = { id: 'op', name: 'op', role: 'operator' } as User;
  const as = (scope: ActionContext['scope']) => actionContext.run({ via: 'x', confirmation: null, scope }, () => desk.create(op, builder));
  assert.throws(() => as('mcp'), { code: 'browser_only' });
  assert.throws(() => as('editor'), { code: 'browser_only' });
  assert.equal(as('browser').version, 1);
  for (let made = 1; made < agentLimits.perTenant; made += 1) desk.create(op, { ...builder, name: `Agent ${made}` });
  assert.throws(() => desk.create(op, { ...builder, name: 'One more' }), { code: 'agents_full' });
});

test('while tenancy is enforced an agent works only in the repositories of its own Tenant', () => {
  const store = new AgentStore(new DatabaseSync(':memory:'));
  const op = { id: 'op', name: 'op', role: 'operator' } as User;
  const ready = ['alpha', 'beta'].map(key => ({ key: `${key}-site`, repository: { ...repository(`${key}-site`), owner: key } as never }));
  const desk = (enforced: boolean) => new AgentDesk({ store, reach: { enforced, reachedTenants: () => ['alpha', 'beta'], mayEdit: (_user, tenant) => tenant === 'alpha' }, tenants: { workItemOwner: target => ({ tenant: target?.owner ?? '' }) as never }, ploeg: { isDemo: false, teams: async () => [] } });
  const made = desk(true).create(op, { ...builder, tenant: 'alpha' });
  assert.deepEqual(desk(true).startable(op, ready).map(entry => entry.targets), [['alpha-site']]);
  assert.deepEqual(desk(false).startable(op, ready).map(entry => entry.targets), [['alpha-site', 'beta-site']]);
  const chosen = [{ role: 'builder', agent: made.id, version: 1 }];
  assert.throws(() => desk(true).choices(desk(true).startable(op, ready), [step()], 'beta-site', chosen), { code: 'agent_not_found' });
  assert.equal(desk(true).choices(desk(true).startable(op, ready), [step()], 'alpha-site', chosen).length, 1);
});

test('starting work puts the chosen agents on their steps and leaves the other steps to the Team', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'] }));
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { agent: made } = (await op('POST', '/api/agents', builder)).body;
  const { body: options } = await op('GET', '/api/ploeg/start-options');
  assert.deepEqual(options.agents, [{ id: made.id, version: 1, name: 'Careful builder', harness: 'acp/opencode', model: 'devstral', targets: ['order-service'] }]);
  assert.deepEqual(options.teams[0].steps.map((entry: AgentStep) => [entry.name, entry.harness, entry.model]), [['Build', 'openhands', 'qwen3-coder'], ['Review', 'claude-code', 'claude-opus']]);
  const steps = [{ role: 'builder', agent: made.id, version: 1 }];
  assert.equal((await op('POST', '/api/ploeg/work-items', { ...start, steps })).status, 201);
  assert.deepEqual(ploeg.admissions[0].roles, [{ role: 'builder', harness: 'acp/opencode', model: 'devstral', agent: { ref: `${made.id}@1`, name: 'Careful builder' }, instructions: 'Write the test first.', skills: [php.id], tools: [], maxBudgetUsd: 1.5, maxMinutes: 45 }]);
  assert.equal((await op('POST', '/api/ploeg/work-items', { ...start, requestId: 'unfold-start-agents-2', steps: [] })).status, 201);
  assert.equal('roles' in ploeg.admissions[1], false);
});

test('work starts with the agents that stand on the steps, unless the person chooses for this one task', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'] }));
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { agent: made } = (await op('POST', '/api/agents', builder)).body;
  assert.equal((await op('PUT', '/api/agent-placements', { project: '', team: 'delivery', role: 'builder', agent: made.id })).status, 200);
  assert.deepEqual((await op('GET', '/api/ploeg/start-options')).body.standing, { delivery: [{ role: 'builder', agent: made.id, version: 1 }] });
  const sent = async (fields: object) => { assert.equal((await op('POST', '/api/ploeg/work-items', { ...start, requestId: `unfold-start-standing-${ploeg.admissions.length}`, ...fields })).status, 201); return ploeg.admissions.at(-1)!; };
  assert.deepEqual((await sent({})).roles?.map((role: Json) => role.agent.ref), [`${made.id}@1`]);
  assert.equal((await sent({ steps: [] })).roles, undefined, 'the person leaves every step to the Team');
  assert.deepEqual([(await sent({ agent: 'acp/opencode' })).roles, ploeg.admissions.at(-1)!.harness], [undefined, 'acp/opencode'], 'the harness somebody names builds');
  const { project } = (await op('POST', '/api/client-projects', { name: 'Shop', team: 'delivery' })).body;
  const offered = async () => (await op('GET', '/api/ploeg/start-options')).body.projects.find((entry: Json) => entry.id === project.id);
  const before = await offered();
  await op('PUT', '/api/agent-placements', { project: project.id, team: 'delivery', role: 'builder', agent: '' });
  const after = await offered();
  assert.deepEqual([before.standing.delivery.length, after.standing], [1, {}]);
  assert.notEqual(before.revision, after.revision, 'who asked before the change has to look again');
  assert.equal((await op('POST', '/api/ploeg/work-items', { ...start, project: project.id, projectRevision: before.revision })).body.error.code, 'project_changed');
  assert.equal((await sent({ project: project.id, projectRevision: after.revision })).roles, undefined);
});

test('work a person starts from the browser takes the agent on trial along, unless they choose somebody else for the step', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'] }));
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { agent: usual } = (await op('POST', '/api/agents', builder)).body, { agent: fresh } = (await op('POST', '/api/agents', { ...builder, name: 'Fresh builder' })).body;
  const tryIt = async (agent: string | null) => { assert.equal((await op('PUT', '/api/agent-placements/trials', { team: 'delivery', role: 'builder', agent })).status, 200); };
  const sent = async (fields: object = {}) => { assert.equal((await op('POST', '/api/ploeg/work-items', { ...start, requestId: `unfold-start-trial-${ploeg.admissions.length}`, ...fields })).status, 201); return ploeg.admissions.at(-1)!.roles?.map((role: Json) => [role.agent?.name, role.trial?.agent.name]); };
  await tryIt(fresh.id);
  assert.deepEqual((await op('GET', '/api/ploeg/start-options')).body.trying, { delivery: [{ role: 'builder', agent: fresh.id, tasks: 5 }] });
  assert.deepEqual(await sent(), [[undefined, 'Fresh builder']], 'next to what the Team has');
  await op('PUT', '/api/agent-placements', { team: 'delivery', role: 'builder', agent: usual.id });
  assert.deepEqual(await sent(), [['Careful builder', 'Fresh builder']]);
  assert.deepEqual(await sent({ steps: [{ role: 'builder', agent: usual.id, version: 1 }] }), [['Careful builder', 'Fresh builder']], 'also when the form names the usual agent');
  assert.deepEqual(await sent({ steps: [{ role: 'builder', agent: fresh.id, version: 1 }] }), [['Fresh builder', undefined]]);
  assert.equal(await sent({ steps: [] }), undefined, 'the person leaves the step to the Team this time');
  assert.equal(await sent({ agent: 'acp/opencode' }), undefined, 'the person names another harness');
  await tryIt(null);
  assert.deepEqual(await sent(), [['Careful builder', undefined]]);
});

test('starting work refuses an agent that is gone, changed, on an unknown step or on one it cannot do', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'] }));
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { agent: made } = (await op('POST', '/api/agents', builder)).body;
  const begin = async (steps: unknown, more: object = {}) => { const { status, body } = await op('POST', '/api/ploeg/work-items', { ...start, steps, ...more }); return [status, body.error?.code, body.error?.message]; };
  const on = (fields: object = {}) => ({ role: 'builder', agent: made.id, version: 1, ...fields });
  assert.deepEqual((await begin([on({ role: 'reviewer' })])).slice(0, 2), [409, 'agent_unfit']);
  assert.match(String((await begin([on({ role: 'reviewer' })]))[2]), /Careful builder cannot do the step Review\. The Team does not offer the model devstral/);
  assert.deepEqual((await begin([on({ role: 'mover' })])).slice(0, 2), [400, 'agent_invalid'], 'a Role outside the plan is no step');
  assert.deepEqual((await begin([on(), on()])).slice(0, 2), [400, 'agent_invalid']);
  assert.deepEqual((await begin('builder')).slice(0, 2), [400, 'agent_invalid']);
  assert.deepEqual((await begin([on({ agent: 'ag-ffffffffffff' })])).slice(0, 2), [404, 'agent_not_found']);
  assert.deepEqual((await begin([on()], { versions: ['acp/opencode'] })).slice(0, 2), [409, 'step_shared']);
  await op('PATCH', `/api/agents/${made.id}`, { instructions: 'Keep it small.' });
  assert.deepEqual((await begin([on()])).slice(0, 2), [409, 'agent_changed']);
  assert.equal(ploeg.admissions.length, 0, 'nothing started');
});

test('every version of a task has the same agent on a step that only reads', async t => {
  const ploeg = await fakePloeg(t);
  const app = await application('live', config => ploeg.connect(config, { op: ['delivery'] }));
  t.after(() => app.close());
  const op = call(app, await person(app, 'op', 'operator'));
  const { agent: reader } = (await op('POST', '/api/agents', { name: 'Reader', harness: 'claude-code', model: 'claude-opus' })).body;
  const { status, body } = await op('POST', '/api/ploeg/work-items', { ...start, versions: ['acp/opencode'], steps: [{ role: 'reviewer', agent: reader.id, version: 1 }] });
  assert.deepEqual([status, body.versions.length], [201, 1]);
  assert.deepEqual(ploeg.admissions.map(admission => [admission.harness, admission.roles[0].agent.name]), [[undefined, 'Reader'], ['acp/opencode', 'Reader']]);
});

test('the demo shows example agents that its steps can take, and seeds none again after somebody removed them', () => {
  const at = '2026-12-29T10:00:00.000Z';
  const database = new DatabaseSync(':memory:');
  try {
    const agents = new AgentStore(database), placements = new PlacementStore(database), lines = new LineStore(database);
    seedDemoAgents(agents, placements, lines, at);
    const made = agents.list('default');
    assert.deepEqual(made.map(({ name }) => name), ['House builder', 'Strong builder', 'Careful reviewer']);
    const steps = ploegDemo.teams.flatMap(agentSteps);
    assert.deepEqual(steps.map(({ name, writes }) => [name, writes]), [['Build', true], ['Review', false]]);
    for (const agent of made) assert.ok(steps.some(step => !unfitFor(agent, step)), agent.name);
    const names = demoModels.flatMap(({ names }) => names);
    for (const step of steps) assert.ok(step.models.every(model => names.includes(model)));
    assert.deepEqual(placements.list('default').map(({ project, role, agent }) => [project, role, made.find(({ id }) => id === agent)?.name]), [['', 'reviewer', 'Careful reviewer']]);
    assert.deepEqual(lines.list('default').flatMap(place => place.lines.map(line => [place.project, line.label, Object.entries(line.agents).map(([role, id]) => [steps.some(step => step.role === role && step.byLabel), made.find(agent => agent.id === id)?.name])])), [['', 'payments', [[true, 'Strong builder']]]]);
    for (const agent of made) agents.remove(agent.id, at);
    seedDemoAgents(agents, placements, lines, at);
    assert.deepEqual(agents.list('default'), []);
  } finally { database.close(); }
});

test('a Work Item says what people chose for its steps, and reads nothing it does not know', () => {
  assert.deepEqual(chosenRoles([
    { role: 'builder', harness: 'claude-code', model: 'glm', agent: { ref: 'ag-0123456789ab@3', name: 'House builder' }, instructions: 'Keep it small.' },
    { role: 'reviewer', harness: null, model: null, agent: { ref: 'somebody-else', name: 'Other' } }, { harness: 'openhands' }, 'builder',
  ]), { roles: [{ role: 'builder', harness: 'claude-code', model: 'glm', agent: { id: 'ag-0123456789ab', version: 3, name: 'House builder' } }, { role: 'reviewer', harness: null, model: null, agent: null }] });
  assert.deepEqual([chosenRoles([]), chosenRoles(undefined), chosenRoles('builder')], [{}, {}, {}]);
  assert.deepEqual(runMadeAgent({ ref: 'ag-000000000001@3', name: 'Careful reviewer' }), { agent: { id: 'ag-000000000001', version: 3, name: 'Careful reviewer' } });
  assert.deepEqual([null, undefined, { ref: 'somebody-else', name: 'x' }, { ref: 'ag-000000000001@3', name: '' }].map(runMadeAgent), [{}, {}, {}, {}], 'a Run without an agent of Unfold names none');
});
