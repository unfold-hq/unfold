import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { actionContext, type ActionContext } from '../src/action-records.ts';
import { LineStore, type LabelLine } from '../src/agent-lines.ts';
import { TrialStore } from '../src/agent-trials.ts';
import { PlacementDesk, PlacementStore, placementsRoute, standsOn, type BoundList } from '../src/agent-placements.ts';
import { AgentStore, type Agent } from '../src/agent-store.ts';
import { agentSteps } from '../src/agents.ts';
import type { ClientProject } from '../src/integration-store.ts';
import { PloegError, type PloegTeam } from '../src/ploeg.ts';
import { chosenLabels, chosenRoles, type LabelChoice, type RoleChoice } from '../src/ploeg-role-choices.ts';
import { HttpPloegConnectionApi } from '../src/ploeg-connection-api.ts';
import type { User } from '../src/types.ts';

const at = '2026-12-29T10:00:00.000Z';
const kim: User = { id: 'kim', name: 'Kim', role: 'operator' };
const viewer: User = { id: 'vera', name: 'Vera', role: 'viewer' };
const harnesses = [{ key: 'openhands', qualification: 'qualified', standard: true, qualified: true }, { key: 'claude-code', qualification: 'qualified', standard: false, qualified: true }];
const role = (id: string, round: number, writes: boolean) => ({ id, queueDepth: 0, round, writes, maxBudgetUsd: 3, model: 'glm', models: ['glm', 'kimi'], agents: harnesses, skills: null, tools: null });
const team = { id: 'delivery', paused: false, queueDepth: 0, assignees: [], pinnedScopes: [], roleChoices: true, handOver: true, rolesByLabel: true, trials: true, roles: [role('builder', 1, true), role('reviewer', 2, false)] } as unknown as PloegTeam;
const steps = agentSteps(team);
const project = (id: string, fields: Partial<ClientProject> = {}): ClientProject => ({ id, tenant: 'default', slug: id, name: id, isDefault: false, createdAt: at, createdBy: 'Kim', team: 'delivery', ...fields });

function world(t: TestContext, { demo = false, teams = [team] }: { demo?: boolean; teams?: PloegTeam[] } = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const agents = new AgentStore(db), store = new PlacementStore(db), lines = new LineStore(db), trials = new TrialStore(db);
  const make = (name: string, fields: Partial<Agent> = {}) => agents.create({ tenant: 'default', name, harness: 'claude-code', model: 'kimi', instructions: '', skills: null, tools: null, maxBudgetUsd: null, maxMinutes: null, whenStuck: '', createdAt: at, createdBy: 'Kim', updatedAt: at, updatedBy: 'Kim', ...fields });
  const projects = new Map([project('cp-shop'), project('cp-many', { versions: ['claude-code'] }), project('cp-other', { tenant: 'other' })].map(entry => [entry.id, entry]));
  const lists: BoundList[] = [];
  const sent: { list: string; roles: RoleChoice[]; byLabel?: LabelChoice[] }[] = [];
  const refuse = { error: undefined as PloegError | undefined };
  const desk = new PlacementDesk({
    store, lines, trials, agents, now: () => at, ploeg: { isDemo: demo, teams: async () => teams },
    reach: { enforced: false, reachedTenants: () => ['default'], mayEdit: user => user.role !== 'viewer' },
    projects: { project: id => projects.get(id), list: tenant => [...projects.values()].filter(entry => entry.tenant === tenant) },
    lists: () => ({
      boundLists: async () => lists,
      assignList: async (_user, list, { roles, byLabel }) => {
        if (refuse.error) throw refuse.error;
        sent.push({ list: list.id, roles, ...(byLabel.length ? { byLabel } : {}) });
        list.roles = chosenRoles(roles).roles ?? [];
        list.byLabel = list.byLabel && chosenLabels(byLabel);
      },
    }),
  });
  const place = (project: string, step: string, agent: string | null, user = kim) => desk.place(user, { project, team: 'delivery', role: step, agent });
  const list = (id: string, project: string, versions: string[] = []) => { const bound: BoundList = { id, tracker: 'clickup', name: id, tenant: 'default', project, team: 'delivery', versions, roles: [], byLabel: [] }; lists.push(bound); return bound; };
  const standing = (project: string) => (desk.standing(project, steps).delivery ?? []).map(entry => `${entry.role} ${entry.agent}@${entry.version}`);
  const write = (project: string, written: unknown, user = kim) => desk.writeLines(user, { project, team: 'delivery', lines: written });
  const tryOut = (project: string, step: string, asked: Record<string, unknown>, user = kim) => desk.tryOut(user, { project, team: 'delivery', role: step, ...asked });
  return { desk, agents, store, lines, trials, tryOut, write, make, place, list, sent, refuse, standing };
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
  const binding: Record<string, unknown> = { id: '7', team: 'delivery', default: 'shop', allow: ['docs'], statuses: { done: 'Closed' }, label: null, harness: null, versions: [], roles: [], revision: '17', state: 'active', scope: { id: '1' } };
  const api = new HttpPloegConnectionApi(async (_user, path, options) => { calls.push([path, options]); return options ? { binding } : { bindings: [binding] }; });
  await api.assign(kim, 'delivery', '7', { roles: [{ role: 'builder', model: 'kimi' }], byLabel: [{ label: 'text', roles: [{ role: 'builder', model: 'glm' }] }] });
  assert.deepEqual(calls[1], ['teams/delivery/tracker-bindings/7', { method: 'PUT', ifMatch: '"17"', slow: true, body: { default: 'shop', allow: ['docs'], statuses: { done: 'Closed' }, versions: [], roles: [{ role: 'builder', model: 'kimi' }] } }]);
  binding.rolesByLabel = [];
  await api.assign(kim, 'delivery', '7', { roles: [], byLabel: [{ label: 'text', roles: [{ role: 'builder', model: 'glm' }] }] });
  assert.deepEqual((calls[3] as [string, { body: unknown }])[1].body, { default: 'shop', allow: ['docs'], statuses: { done: 'Closed' }, versions: [], roles: [], rolesByLabel: [{ label: 'text', roles: [{ role: 'builder', model: 'glm' }] }] }, 'only a Ploeg whose Lists have the field gets it');
  await assert.rejects(api.assign(kim, 'delivery', '8', { roles: [], byLabel: [] }), code('binding_not_found'));
});

const names = (byLabel: LabelChoice[] | undefined) => byLabel?.map(({ label, roles }) => [label, ...roles.map(({ role: step, agent }) => `${step} ${agent?.name}`)]);

test('tickets with a label get the agents of the first line that fits: those of the project, then those of every project', async t => {
  const { make, place, write, list, sent, desk, agents } = world(t);
  const house = make('House builder'), strong = make('Strong builder'), careful = make('Careful reviewer');
  list('src-shop', 'cp-shop'); list('src-many', 'cp-many', ['claude-code']); list('src-old', 'cp-shop').byLabel = null;
  await place('', 'builder', house.id);
  sent.length = 0;
  const everywhere: LabelLine[] = [{ label: 'payments', agents: { builder: strong.id, reviewer: careful.id } }, { label: 'text', agents: { builder: house.id } }];
  const { tenants, lists } = await write('', everywhere);
  assert.deepEqual(tenants[0].lines, [{ project: '', team: 'delivery', lines: everywhere }]);
  assert.deepEqual(lists?.map(({ follows }) => follows), [true, true, true]);
  assert.deepEqual(sent.map(entry => [entry.list, entry.roles.length, names(entry.byLabel)]), [
    ['src-shop', 1, [['payments', 'builder Strong builder', 'reviewer Careful reviewer'], ['text', 'builder House builder']]],
    ['src-many', 0, [['payments', 'reviewer Careful reviewer']]],
  ], 'where several harnesses build each task nobody else does, and an older Ploeg gets no lines');
  await write('cp-shop', [{ label: 'Text', agents: { reviewer: careful.id } }]);
  assert.deepEqual(names(sent.at(-1)?.byLabel), [['Text', 'reviewer Careful reviewer'], ['payments', 'builder Strong builder', 'reviewer Careful reviewer']]);
  agents.save({ ...strong, version: 2 });
  assert.deepEqual((await desk.following(kim))?.filter(entry => !entry.follows).map(entry => entry.id), ['src-shop'], 'a later version of an agent on a line');
  await write('cp-shop', []);
  assert.deepEqual((await desk.list(kim)).tenants[0].lines.map(entry => entry.project), ['']);
  const before = sent.length;
  await write('', everywhere.toReversed());
  assert.deepEqual([sent.length, names(sent.at(-2)?.byLabel)?.map(([label]) => label)], [before + 1, ['payments', 'text']]);
  assert.deepEqual(names(sent.at(-1)?.byLabel)?.map(([label]) => label), ['text', 'payments'], 'another order is another choice');
});

test('a line names a label once and somebody who can do the step, and only from the browser of somebody who may', async t => {
  const { make, write, agents, lines } = world(t);
  const strong = make('Strong builder'), other = make('Codex builder', { harness: 'codex' });
  const line = (label: unknown, chosen: unknown = { builder: strong.id }) => ({ label, agents: chosen });
  for (const wrong of ['payments', [line(' ')], [line('repo/shop')], [line('two\nlines')], [line('x'.repeat(201))], [line('text', {})], [line('text', { builder: '' })], [null], [line('Text'), line(' text ')], Array.from({ length: 21 }, (_, index) => line(`label ${index}`))]) await assert.rejects(write('', wrong), code('line_invalid'));
  await assert.rejects(write('', [line('text', { builder: other.id })]), code('agent_unfit'));
  await assert.rejects(write('', [line('text', { builder: 'ag-gone' })]), code('agent_not_found'));
  await assert.rejects(write('', [line('text', { tester: strong.id })]), code('agent_invalid'));
  await assert.rejects(write('cp-other', [line('text')]), code('agent_invalid'));
  await assert.rejects(write('', [line('text')], viewer), code('forbidden'));
  await actionContext.run({ scope: 'mcp' } as ActionContext, () => assert.rejects(write('', [line('text')]), code('browser_only')));
  assert.deepEqual(lines.list('default'), []);
  await write('', [line(' text '), line('payments')]);
  agents.save({ ...strong, harness: 'codex', version: 2 });
  await write('', [line('text')]);
  assert.deepEqual(lines.list('default')[0].lines, [{ label: 'text', agents: { builder: strong.id } }], 'an agent that stood there may stay while another line changes');
});

test('an agent that is gone leaves every line, and a line that names nobody goes with it', async t => {
  const { make, write, lines, desk, list, sent } = world(t);
  const strong = make('Strong builder'), careful = make('Careful reviewer');
  await write('', [{ label: 'payments', agents: { builder: strong.id, reviewer: careful.id } }, { label: 'text', agents: { builder: strong.id } }]);
  await write('cp-shop', [{ label: 'security', agents: { builder: strong.id } }]);
  lines.forgetAgent(strong.id);
  assert.deepEqual(lines.list('default'), [{ project: '', team: 'delivery', lines: [{ label: 'payments', agents: { reviewer: careful.id } }] }]);
  list('src-shop', 'cp-shop');
  await desk.bringLists(kim);
  assert.deepEqual(names(sent.at(-1)?.byLabel), [['payments', 'reviewer Careful reviewer']]);
  const answer = await placementsRoute(desk, { method: 'PUT', path: '/api/agent-placements/lines', user: kim, body: async () => ({ project: '', team: 'delivery', lines: [] }) });
  assert.deepEqual([answer.status, lines.list('default')], [200, []]);
  await assert.rejects(placementsRoute(desk, { method: 'POST', path: '/api/agent-placements/lines', user: kim, body: async () => ({}) }), code('method'));
});

test('a Ploeg that cannot tell tickets with a label apart gets no lines', async t => {
  const { make, write, list, sent } = world(t, { teams: [{ ...team, rolesByLabel: undefined }] });
  const strong = make('Strong builder');
  list('src-shop', 'cp-shop');
  await write('', [{ label: 'payments', agents: { builder: strong.id } }]);
  assert.deepEqual(sent, []);
});

test('an agent is tried next to who does a step: work of every project gets it, until somebody stops it or puts it there', async t => {
  const { desk, make, place, tryOut, list, sent, agents, trials } = world(t);
  const house = make('House builder'), strong = make('Strong builder', { instructions: 'Think first.' }), careful = make('Careful reviewer');
  list('src-shop', 'cp-shop'); list('src-many', 'cp-many', ['claude-code']);
  await place('', 'builder', house.id);
  sent.length = 0;
  const { tenants, lists } = await tryOut('', 'builder', { agent: strong.id });
  const [trial] = tenants[0].trials;
  assert.deepEqual([trial.agent, trial.tasks, trial.role, lists?.every(({ follows }) => follows)], [strong.id, 5, 'builder', true]);
  assert.deepEqual(sent, [{ list: 'src-shop', roles: [{ role: 'builder', harness: 'claude-code', model: 'kimi', agent: { ref: `${house.id}@1`, name: 'House builder' }, trial: { ref: trial.id, tasks: 5, harness: 'claude-code', model: 'kimi', agent: { ref: `${strong.id}@1`, name: 'Strong builder' }, instructions: 'Think first.' } }] }], 'where several harnesses build each task nobody is tried');
  await tryOut('', 'reviewer', { agent: careful.id });
  assert.deepEqual(sent.slice(1).map(entry => [entry.list, entry.roles.map(({ role: step, agent, trial: tried }) => [step, agent?.name, tried?.agent?.name])]), [
    ['src-shop', [['builder', 'House builder', 'Strong builder'], ['reviewer', undefined, 'Careful reviewer']]], ['src-many', [['reviewer', undefined, 'Careful reviewer']]],
  ], 'next to who the Team has too');
  const before = sent.length;
  assert.deepEqual((await desk.following(kim))?.map(({ follows }) => follows), [true, true]);
  agents.save({ ...strong, version: 2 });
  assert.deepEqual((await desk.following(kim))?.map(({ follows }) => follows), [false, true], 'a later version of the agent on trial');
  await desk.bringLists(kim);
  assert.deepEqual([sent.length, sent.at(-1)?.roles[0].trial?.agent?.ref, sent.at(-1)?.roles[0].trial?.ref], [before + 1, `${strong.id}@2`, trial.id]);
  await place('', 'builder', careful.id);
  assert.equal(trials.list('default').length, 2, 'the trial goes on next to somebody else');
  await place('', 'builder', strong.id);
  assert.deepEqual(trials.list('default').map(entry => entry.role), ['reviewer'], 'an agent that does the step is no longer tried there');
  await desk.place(kim, { project: '', team: 'delivery', places: [{ role: 'builder', agent: house.id, trial: trial.id }] });
  assert.equal(sent.at(-1)?.roles[0].trial?.ref, trial.id, 'Undo brings the trial back with the tasks it had');
  assert.deepEqual((await tryOut('', 'builder', { agent: null })).tenants[0].trials.map(entry => entry.role), ['reviewer']);
  assert.equal(sent.at(-1)?.roles[0].trial, undefined);
  assert.equal((await tryOut('', 'builder', { trial: trial.id })).tenants[0].trials[0].id, trial.id);
});

test('a project that chose somebody itself has no trial of every project, and may have its own', async t => {
  const { desk, make, place, tryOut } = world(t);
  const house = make('House builder'), strong = make('Strong builder');
  const tried = (project: string) => desk.trying(project, steps).map(({ step, agent }) => `${step.role} ${agent.name}`);
  await tryOut('', 'builder', { agent: strong.id });
  assert.deepEqual([tried(''), tried('cp-shop')], [['builder Strong builder'], ['builder Strong builder']]);
  await place('cp-shop', 'builder', '');
  assert.deepEqual([tried(''), tried('cp-shop')], [['builder Strong builder'], []], 'also when it left the step to the Team');
  await tryOut('cp-shop', 'builder', { agent: house.id });
  assert.deepEqual(tried('cp-shop'), ['builder House builder']);
});

test('only an agent that can do the step next to another is tried, by somebody who may, with a Ploeg that can', async t => {
  const { make, place, tryOut } = world(t);
  const house = make('House builder'), other = make('Codex builder', { harness: 'codex' });
  await place('', 'builder', house.id);
  await assert.rejects(tryOut('', 'builder', { agent: house.id }), code('agent_invalid'));
  await assert.rejects(tryOut('', 'builder', { agent: other.id }), code('agent_unfit'));
  await assert.rejects(tryOut('', 'builder', { trial: 'tr-000000000000' }), code('trial_gone'));
  await assert.rejects(tryOut('', 'reviewer', { agent: house.id }, viewer), code('forbidden'));
  await actionContext.run({ scope: 'mcp' } as ActionContext, () => assert.rejects(tryOut('', 'reviewer', { agent: house.id }), code('browser_only')));
  const uncapped = world(t, { teams: [{ ...team, roles: [{ ...role('builder', 1, true), maxBudgetUsd: undefined }, { ...role('reviewer', 2, false), maxBudgetUsd: undefined }] } as unknown as PloegTeam] }), one = uncapped.make('One');
  await assert.rejects(uncapped.tryOut('', 'reviewer', { agent: one.id }), code('agent_unfit'), 'a step that only reads needs a limit');
  assert.equal((await uncapped.tryOut('', 'builder', { agent: one.id })).tenants[0].trials.length, 1);
  const older = world(t, { teams: [{ ...team, trials: undefined }] }), two = older.make('Two');
  await assert.rejects(older.tryOut('', 'builder', { agent: two.id }), code('agent_unfit'));
  const route = (method: string) => placementsRoute(uncapped.desk, { method, path: '/api/agent-placements/trials', user: kim, body: async () => ({ project: '', team: 'delivery', role: 'builder', agent: null }) });
  assert.deepEqual(((await route('PUT')).body as { tenants: { trials: unknown[] }[] }).tenants[0].trials, []);
  await assert.rejects(route('POST'), code('method'));
});
