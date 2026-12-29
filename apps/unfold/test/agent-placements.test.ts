import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { actionContext, type ActionContext } from '../src/action-records.ts';
import { PlacementDesk, PlacementStore, placementsRoute, standsOn, type BoundList } from '../src/agent-placements.ts';
import { AgentStore, type Agent } from '../src/agent-store.ts';
import { agentSteps } from '../src/agents.ts';
import type { ClientProject } from '../src/integration-store.ts';
import { PloegError, type PloegTeam } from '../src/ploeg.ts';
import { chosenRoles, type RoleChoice } from '../src/ploeg-role-choices.ts';
import { HttpPloegConnectionApi } from '../src/ploeg-connection-api.ts';
import type { User } from '../src/types.ts';

const at = '2026-12-29T10:00:00.000Z';
const kim: User = { id: 'kim', name: 'Kim', role: 'operator' };
const viewer: User = { id: 'vera', name: 'Vera', role: 'viewer' };
const harnesses = [{ key: 'openhands', qualification: 'qualified', standard: true, qualified: true }, { key: 'claude-code', qualification: 'qualified', standard: false, qualified: true }];
const role = (id: string, round: number, writes: boolean) => ({ id, queueDepth: 0, round, writes, maxBudgetUsd: 3, model: 'glm', models: ['glm', 'kimi'], agents: harnesses, skills: null, tools: null });
const team = { id: 'delivery', paused: false, queueDepth: 0, assignees: [], pinnedScopes: [], roleChoices: true, handOver: true, roles: [role('builder', 1, true), role('reviewer', 2, false)] } as unknown as PloegTeam;
const steps = agentSteps(team);
const project = (id: string, fields: Partial<ClientProject> = {}): ClientProject => ({ id, tenant: 'default', slug: id, name: id, isDefault: false, createdAt: at, createdBy: 'Kim', team: 'delivery', ...fields });

function world(t: TestContext, { demo = false, teams = [team] }: { demo?: boolean; teams?: PloegTeam[] } = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const agents = new AgentStore(db), store = new PlacementStore(db);
  const make = (name: string, fields: Partial<Agent> = {}) => agents.create({ tenant: 'default', name, harness: 'claude-code', model: 'kimi', instructions: '', skills: null, tools: null, maxBudgetUsd: null, maxMinutes: null, whenStuck: '', createdAt: at, createdBy: 'Kim', updatedAt: at, updatedBy: 'Kim', ...fields });
  const projects = new Map([project('cp-shop'), project('cp-many', { versions: ['claude-code'] }), project('cp-other', { tenant: 'other' })].map(entry => [entry.id, entry]));
  const lists: BoundList[] = [];
  const sent: { list: string; roles: RoleChoice[] }[] = [];
  const refuse = { error: undefined as PloegError | undefined };
  const desk = new PlacementDesk({
    store, agents, now: () => at, ploeg: { isDemo: demo, teams: async () => teams },
    reach: { enforced: false, reachedTenants: () => ['default'], mayEdit: user => user.role !== 'viewer' },
    projects: { project: id => projects.get(id), list: tenant => [...projects.values()].filter(entry => entry.tenant === tenant) },
    lists: () => ({
      boundLists: async () => lists,
      assignList: async (_user, list, roles) => {
        if (refuse.error) throw refuse.error;
        sent.push({ list: list.id, roles });
        list.roles = chosenRoles(roles).roles ?? [];
      },
    }),
  });
  const place = (project: string, step: string, agent: string | null, user = kim) => desk.place(user, { project, team: 'delivery', role: step, agent });
  const list = (id: string, project: string, versions: string[] = []) => { const bound: BoundList = { id, tracker: 'clickup', name: id, tenant: 'default', project, team: 'delivery', versions, roles: [] }; lists.push(bound); return bound; };
  const standing = (project: string) => (desk.standing(project, steps).delivery ?? []).map(entry => `${entry.role} ${entry.agent}@${entry.version}`);
  return { desk, agents, store, make, place, list, sent, refuse, standing };
}

const code = (expected: string) => (error: unknown) => { assert.equal((error as { code?: string }).code, expected, String(error)); return true; };

test('a project keeps the agents of every project until it chooses its own', async t => {
  const { make, place, standing, desk } = world(t);
  const house = make('House builder'), strong = make('Strong builder'), careful = make('Careful reviewer');
  await place('', 'builder', house.id);
  await place('', 'reviewer', careful.id);
  assert.deepEqual([standing(''), standing('cp-shop')], [[`builder ${house.id}@1`, `reviewer ${careful.id}@1`], [`builder ${house.id}@1`, `reviewer ${careful.id}@1`]]);
  await place('cp-shop', 'builder', strong.id);
  await place('cp-shop', 'reviewer', '');
  assert.deepEqual(standing('cp-shop'), [`builder ${strong.id}@1`], 'a project can leave a step to its Team');
  assert.deepEqual(standing('').length, 2, 'and nothing changes for the others');
  await place('cp-shop', 'reviewer', null);
  assert.deepEqual(standing('cp-shop'), [`builder ${strong.id}@1`, `reviewer ${careful.id}@1`]);
  const { tenants } = await desk.list(kim);
  assert.deepEqual(tenants[0].placements.map(entry => [entry.project, entry.role, entry.agent]), [['', 'builder', house.id], ['', 'reviewer', careful.id], ['cp-shop', 'builder', strong.id]]);
  assert.deepEqual(tenants[0].projects, [{ id: 'cp-shop', name: 'cp-shop', team: 'delivery', shared: false }, { id: 'cp-many', name: 'cp-many', team: 'delivery', shared: true }]);
  assert.deepEqual(standsOn(tenants[0].placements, '', 'research'), new Map(), 'another Team has its own steps');
});

test('only an agent that can do the step stands on it, and only from the browser of somebody who may', async t => {
  const { make, place, standing, agents } = world(t);
  const other = make('Codex builder', { harness: 'codex' }), house = make('House builder'), foreign = make('Elsewhere', { tenant: 'other' });
  await assert.rejects(place('', 'builder', other.id), code('agent_unfit'));
  await assert.rejects(place('', 'builder', foreign.id), code('agent_not_found'));
  await assert.rejects(place('', 'tester', house.id), code('agent_invalid'));
  await assert.rejects(place('cp-other', 'builder', house.id), code('agent_invalid'));
  await assert.rejects(place('', 'builder', house.id, viewer), code('forbidden'));
  await actionContext.run({ scope: 'mcp' } as ActionContext, () => assert.rejects(place('', 'builder', house.id), code('browser_only')));
  await place('', 'builder', house.id);
  agents.save({ ...house, harness: 'codex', version: 2 });
  assert.deepEqual(standing(''), [], 'an agent that can no longer do its step leaves the step to the Team');
});

test('several steps change as one: all of them or none, and the Lists get it once', async t => {
  const { make, desk, standing, list, sent } = world(t);
  const house = make('House builder'), careful = make('Careful reviewer'), other = make('Codex builder', { harness: 'codex' });
  const change = (places: unknown) => desk.place(kim, { project: '', team: 'delivery', places });
  await assert.rejects(change([{ role: 'builder', agent: house.id }, { role: 'reviewer', agent: other.id }]), code('agent_unfit'));
  for (const wrong of [[], [{ role: 'builder', agent: house.id }, { role: 'builder', agent: null }], [null], [{ role: 'tester', agent: '' }]]) await assert.rejects(change(wrong), code('agent_invalid'));
  assert.deepEqual(standing(''), []);
  list('src-shop', 'cp-shop');
  await change([{ role: 'builder', agent: house.id }, { role: 'reviewer', agent: careful.id }]);
  assert.deepEqual(standing(''), [`builder ${house.id}@1`, `reviewer ${careful.id}@1`]);
  assert.deepEqual(sent.map(entry => entry.roles.map(({ role }) => role)), [['builder', 'reviewer']]);
});

test('the tasks of a List get the agents that stand there, and a later version of them too', async t => {
  const { make, place, list, sent, agents, desk } = world(t);
  const house = make('House builder', { instructions: 'Watch the cents.' }), careful = make('Careful reviewer');
  list('src-shop', 'cp-shop'); list('src-many', 'cp-many', ['claude-code']); list('src-old', 'cp-shop').roles = null;
  const { lists } = await place('', 'builder', house.id);
  assert.deepEqual(sent, [{ list: 'src-shop', roles: [{ role: 'builder', harness: 'claude-code', model: 'kimi', agent: { ref: `${house.id}@1`, name: 'House builder' }, instructions: 'Watch the cents.' }] }], 'several harnesses build the tasks of the other project');
  assert.deepEqual(lists?.map(entry => [entry.id, entry.follows]), [['src-shop', true], ['src-many', true], ['src-old', true]]);
  await place('', 'reviewer', careful.id);
  assert.deepEqual(sent.slice(1).map(entry => [entry.list, entry.roles.map(({ role: step }) => step)]), [['src-shop', ['builder', 'reviewer']], ['src-many', ['reviewer']]]);
  agents.save({ ...house, instructions: 'Watch every cent.', version: 2 });
  assert.deepEqual((await desk.following(kim))?.filter(entry => !entry.follows).map(entry => entry.id), ['src-shop']);
  await desk.bringLists(kim);
  assert.equal(sent.at(-1)?.roles[0].agent?.ref, `${house.id}@2`);
  const before = sent.length;
  await desk.bringLists(kim);
  assert.equal(sent.length, before, 'a List that follows is left alone');
});

test('the tasks of a List get who goes on when an agent gets stuck, and a later choice or version of that one too', async t => {
  const { make, place, list, sent, agents, desk } = world(t);
  const strong = make('Strong builder'), house = make('House builder', { whenStuck: strong.id });
  list('src-shop', 'cp-shop');
  await place('', 'builder', house.id);
  const next = () => sent.at(-1)?.roles[0].whenStuck?.agent?.ref;
  assert.equal(next(), `${strong.id}@1`);
  assert.deepEqual((await desk.following(kim))?.map(entry => entry.follows), [true]);
  agents.save({ ...strong, instructions: 'Look again.', version: 2 });
  assert.deepEqual((await desk.following(kim))?.map(entry => entry.follows), [false]);
  await desk.bringLists(kim);
  assert.equal(next(), `${strong.id}@2`);
  agents.save({ ...house, whenStuck: '' });
  await desk.bringLists(kim);
  assert.deepEqual([sent.length, next()], [3, undefined]);
});

test('a List that cannot follow keeps its agents and says why', async t => {
  const { make, place, list, refuse, desk } = world(t);
  const house = make('House builder');
  list('src-shop', 'cp-shop');
  refuse.error = new PloegError(403, 'forbidden', 'Only an administrator changes the agents of this List.');
  assert.deepEqual((await place('', 'builder', house.id)).lists, [{ id: 'src-shop', name: 'src-shop', project: 'cp-shop', follows: false, text: 'Only an administrator changes the agents of this List. Its tasks still get the agents they had.' }]);
  refuse.error = undefined;
  assert.deepEqual((await placementsRoute(desk, { method: 'POST', path: '/api/agent-placements/lists', user: kim, body: async () => ({}) })).body, { lists: [{ id: 'src-shop', name: 'src-shop', project: 'cp-shop', follows: true, text: '' }] });
});

test('an agent or a project that is gone stands nowhere, and an older Ploeg or the demo has no Lists to bring along', async t => {
  const { make, place, store, standing, desk } = world(t, { demo: true });
  const house = make('House builder');
  await place('', 'builder', house.id);
  await place('cp-shop', 'builder', house.id);
  store.forgetProject('cp-shop');
  assert.deepEqual(store.list('default').map(entry => entry.project), ['']);
  store.forgetAgent(house.id);
  assert.deepEqual([store.list('default'), standing('')], [[], []]);
  assert.deepEqual((await desk.list(kim)).lists, []);
  const older = world(t, { teams: [{ ...team, roleChoices: undefined }] });
  await assert.rejects(older.place('', 'builder', older.make('House builder').id), code('agent_invalid'));
});

test('Ploeg gets the rest of a binding back as it was, with the revision that was read', async () => {
  const calls: unknown[] = [];
  const binding = { id: '7', team: 'delivery', default: 'shop', allow: ['docs'], statuses: { done: 'Closed' }, label: null, harness: null, versions: [], roles: [], revision: '17', state: 'active', scope: { id: '1' } };
  const api = new HttpPloegConnectionApi(async (_user, path, options) => { calls.push([path, options]); return options ? { binding } : { bindings: [binding] }; });
  await api.assign(kim, 'delivery', '7', [{ role: 'builder', model: 'kimi' }]);
  assert.deepEqual(calls[1], ['teams/delivery/tracker-bindings/7', { method: 'PUT', ifMatch: '"17"', slow: true, body: { default: 'shop', allow: ['docs'], statuses: { done: 'Closed' }, versions: [], roles: [{ role: 'builder', model: 'kimi' }] } }]);
  await assert.rejects(api.assign(kim, 'delivery', '8', []), code('binding_not_found'));
});
