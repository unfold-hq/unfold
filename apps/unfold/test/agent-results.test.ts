import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentResults, readAgentResults, type ResultsSource, type Score } from '../src/agent-results.ts';
import type { FactsPullRequest, FactsRun, WorkItemFacts } from '../src/cards/facts.ts';
import type { PloegTeam } from '../src/ploeg.ts';
import type { User } from '../src/types.ts';

const now = Date.parse('2026-12-29T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const operator: User = { id: 'user', name: 'operator', role: 'operator' };
let lastRun = 0;

function run(role: string, round: number, extra: Partial<FactsRun> = {}): FactsRun {
  return { id: String(++lastRun), shiftId: '1', role, round, writes: role === 'builder', state: 'finished', startedAt: minutesAgo(1000 - round * 100), finishedAt: minutesAgo(990 - round * 100), outcome: role === 'builder' ? 'pr_opened' : 'no_change_needed', links: [], authorizedUsd: 3, usage: { costUsd: 0.5 }, harness: 'openhands', model: 'glm-5.3-flash', ...extra };
}
const builds = (round: number, extra: Partial<FactsRun> = {}) => run('builder', round, extra);
const reviews = (round: number, verdict: 'approve' | 'request_changes' | '', extra: Partial<FactsRun> = {}) => run('reviewer', round, { harness: 'claude-code', model: 'kimi-k3', ...(verdict ? { verdict } : {}), ...extra });

const pull = (extra: Partial<FactsPullRequest> = {}): FactsPullRequest => ({ ...{ id: '1', shiftId: '1', state: 'open', author: 'ploeg-bot', mergedAt: null, openedAt: minutesAgo(900), firstSeenAt: minutesAgo(900), reviews: [], events: [], reverts: [] } as unknown as FactsPullRequest, ...extra });
const merged = (minutes = 10, extra: Partial<FactsPullRequest> = {}) => pull({ state: 'merged', mergedAt: minutesAgo(minutes), ...extra });
const shift = (id: string, opened: number, closed: number | null) => ({ id, openedAt: minutesAgo(opened), closedAt: closed === null ? null : minutesAgo(closed) }) as WorkItemFacts['shifts'][number];

let lastItem = 0;
function task(runs: FactsRun[], { pullRequests = [merged()], shifts = [shift('1', 1100, 100)], team = 'delivery', repo = 'orders' }: { pullRequests?: FactsPullRequest[]; shifts?: WorkItemFacts['shifts']; team?: string; repo?: string } = {}): WorkItemFacts {
  return { workItem: { id: String(++lastItem), team, target: { forge: 'github', owner: 'acme', repo, baseBranch: 'main' } }, runs, shifts, pullRequests, liveUsage: [], botLogins: ['ploeg-bot'], truncated: { runs: false } } as unknown as WorkItemFacts;
}

const pair = (facts: WorkItemFacts[], role: string) => agentResults(facts, now).pairs.filter(entry => entry.role === role);
const counted = ({ tasks, right, waiting }: Score) => ({ tasks, right, waiting });

test('a builder is right the first time when the next step sends nothing back, whatever a person does later', () => {
  const askedFor = [{ reviewer: 'person', state: 'changes_requested', headSha: null, receivedAt: minutesAgo(50) }];
  const [builder] = pair([
    task([builds(0), reviews(1, 'approve')]),
    task([builds(0), reviews(1, 'approve')], { pullRequests: [merged(10, { reviews: askedFor })] }),
    task([builds(0), reviews(1, 'request_changes'), builds(2), reviews(3, 'approve')]),
    task([builds(0), reviews(1, '')], { pullRequests: [pull()] }),
  ], 'builder');
  assert.deepEqual(counted(builder), { tasks: 3, right: 2, waiting: 1 });
  assert.deepEqual(pair([task([builds(0, { harness: 'own-computer' }), reviews(1, 'approve')])], 'builder'), [], 'a step a person did on their own computer is no result of an agent');
});

test('the last step is judged by what people do up to the merge', () => {
  const reviewed = [builds(0), reviews(1, 'approve')];
  const event = (kind: string, actor: string, minutes: number) => [{ kind, actor, at: minutesAgo(minutes), state: null, headSha: null }];
  const outcome = (facts: WorkItemFacts) => counted(pair([facts], 'reviewer')[0]);
  const right = { tasks: 1, right: 1, waiting: 0 }, wrong = { tasks: 1, right: 0, waiting: 0 }, waiting = { tasks: 0, right: 0, waiting: 1 }, unknown = { tasks: 0, right: 0, waiting: 0 };
  assert.deepEqual(outcome(task(reviewed)), right, 'merged as it was');
  assert.deepEqual(outcome(task([builds(0), reviews(1, 'request_changes'), builds(2), reviews(3, 'approve')])), right, 'the builder needed a second round, the reviewer did not');
  assert.deepEqual(outcome(task(reviewed, { pullRequests: [merged(10, { events: event('push', 'person', 60) })] })), wrong, 'a person pushed before the merge');
  assert.deepEqual(outcome(task(reviewed, { pullRequests: [merged(10, { events: event('push', 'person', 5) })] })), right, 'a push after the merge is something else');
  assert.deepEqual(outcome(task(reviewed, { pullRequests: [merged(10, { events: event('push', 'ploeg-bot', 60) })] })), right, 'agents push too');
  assert.deepEqual(outcome(task(reviewed, { shifts: [shift('1', 1100, 100), shift('2', 90, null)], pullRequests: [pull()] })), wrong, 'the work went back to the agents');
  assert.deepEqual(outcome(task(reviewed, { pullRequests: [pull()] })), waiting, 'nobody merged it yet');
  assert.deepEqual(outcome(task(reviewed, { pullRequests: [pull({ state: 'closed' })] })), unknown, 'closed without a merge says nothing');
  assert.deepEqual(outcome(task([builds(0), reviews(1, 'request_changes')], { shifts: [shift('1', 1100, 100), shift('2', 90, null)] })), unknown, 'the reviewer never approved');
});

test('an agent whose work a person finished was not right the first time, and one that only read a person’s pull request is judged by the merge', () => {
  const own = (facts: WorkItemFacts, startedMinutesAgo: number) => { facts.workItem.ownWork = { startedAt: minutesAgo(startedMinutesAgo), handedOverAt: null }; return facts; };
  const outcome = (facts: WorkItemFacts) => counted(pair([facts], 'reviewer')[0]);
  assert.deepEqual(outcome(own(task([builds(0), reviews(1, 'approve')]), 200)), { tasks: 1, right: 0, waiting: 0 }, 'a person took over after the review');
  assert.deepEqual(outcome(own(task([reviews(1, 'approve')], { shifts: [shift('1', 1100, 100), shift('2', 90, 50)] }), 1050)), { tasks: 1, right: 1, waiting: 0 }, 'a second reading of their own pull request is no repair');
});

test('a step between two others is judged by the step after it, not by an earlier one that runs again', () => {
  const tests = (round: number, verdict: string) => run('tester', round, { verdict, model: 'qwen' });
  const facts = [task([builds(0), tests(1, 'approve'), reviews(2, 'request_changes'), builds(3), tests(4, 'request_changes'), builds(5), tests(6, 'approve'), reviews(7, 'approve')])];
  assert.deepEqual(['builder', 'tester', 'reviewer'].map(role => counted(pair(facts, role)[0])), [{ tasks: 1, right: 1, waiting: 0 }, { tasks: 1, right: 0, waiting: 0 }, { tasks: 1, right: 1, waiting: 0 }]);
});

test('a step that reads the task before anything is built is not judged by what is said about the change', () => {
  const plans = (extra: Partial<FactsRun> = {}) => run('tests', 0, { model: 'qwen', startedAt: minutesAgo(1050), finishedAt: minutesAgo(1045), ...extra });
  const facts = [task([plans(), builds(1), reviews(2, 'request_changes'), builds(3), reviews(4, 'approve')]), task([plans({ outcome: 'stuck' }), builds(1), reviews(2, 'approve')])];
  const [tests] = pair(facts, 'tests');
  assert.deepEqual([counted(tests), tests.unjudged, tests.seconds], [{ tasks: 0, right: 0, waiting: 0 }, 2, 300]);
  assert.deepEqual([counted(pair(facts, 'builder')[0]), pair(facts, 'builder')[0].unjudged], [{ tasks: 2, right: 1, waiting: 0 }, 0]);
});

test('an agent that gave up was not right, and a machine that failed says nothing about the agent', () => {
  const [builder] = pair([
    task([builds(0, { outcome: 'stuck' })], { pullRequests: [] }),
    task([builds(0, { outcome: 'failed', failureReason: 'timeout' })], { pullRequests: [] }),
    task([builds(0, { outcome: 'failed', failureReason: 'infra_node' }), builds(0, { startedAt: minutesAgo(950) }), reviews(1, 'approve')]),
    task([builds(0, { outcome: 'yielded' })], { pullRequests: [] }),
    task([builds(0, { state: 'running', finishedAt: null, outcome: null })], { pullRequests: [] }),
    task([builds(0, { startedAt: null, outcome: null, usage: null })], { pullRequests: [] }),
  ], 'builder');
  assert.deepEqual(counted(builder), { tasks: 3, right: 1, waiting: 0 });
});

test('time and cost are what a task typically took on the step, with its repairs, and an unknown cost is left out', () => {
  const took = (round: number, minutes: number, costUsd: number | null) => builds(round, { startedAt: minutesAgo(1000 - round * 100), finishedAt: minutesAgo(1000 - round * 100 - minutes), usage: costUsd === null ? null : { costUsd } });
  const [builder] = pair([
    task([took(0, 10, 1), reviews(1, 'request_changes'), took(2, 20, 2), reviews(3, 'approve')]),
    task([took(0, 6, 0.5), reviews(1, 'approve')]),
    task([took(0, 40, null), reviews(1, 'approve')]),
  ], 'builder');
  assert.equal(builder.seconds, 30 * 60);
  assert.equal(builder.costUsd, 1.75);
});

test('a harness counts with each of its models, an agent with each of its versions, and a second opinion not at all', () => {
  const strong = { harness: 'claude-code', model: 'claude-sonnet-5-6', agent: 'ag-1@2' };
  const { agents, pairs } = agentResults([
    task([builds(0, strong), reviews(1, 'approve')]),
    task([builds(0, { ...strong, agent: 'ag-1@1' }), reviews(1, 'approve'), reviews(1, 'request_changes', { shadow: true, role: 'second-reviewer' })]),
    task([builds(0, { harness: 'claude-code' }), reviews(1, 'approve')]),
    task([builds(0, { model: undefined }), reviews(1, 'approve')]),
  ], now);
  assert.deepEqual(agents.map(({ agent, version, role, tasks }) => [agent, version, role, tasks]), [['ag-1', 2, 'builder', 1], ['ag-1', 1, 'builder', 1]]);
  assert.deepEqual(pairs.filter(entry => entry.role !== 'reviewer').map(({ harness, model, tasks }) => [harness, model, tasks]), [['claude-code', 'claude-sonnet-5-6', 2], ['claude-code', 'glm-5.3-flash', 1]]);
});

const nobody = { agents: [], pairs: [] };
function source(facts: WorkItemFacts[], extra: Partial<ResultsSource> = {}): ResultsSource {
  return {
    ploeg: { isDemo: false, teams: async () => [{ id: 'delivery' }, { id: 'docs' }] as PloegTeam[], factsPage: async () => ({ facts, nextBefore: null }) },
    reach: { reachedTenants: () => ['default'] }, projects: { project: id => id === 'cp-1' ? { id, tenant: 'default' } as never : undefined, workIds: () => new Set([facts[0]?.workItem.id]) },
    tenants: { workItemOwner: target => ({ tenant: target?.repo === 'elsewhere' ? 'other' : 'default' }), reachesWorkItem: (_user, target) => target?.repo !== 'hidden' }, demo: () => nobody, now: () => now, ...extra,
  };
}
const ask = (from: ResultsSource, query: string) => readAgentResults(from, operator, new URLSearchParams(query));

test('results hold one Team, one Tenant and only work the person may see', async () => {
  const done = [builds(0), reviews(1, 'approve')];
  const facts = [task(done), task(done), task(done, { team: 'docs' }), task(done, { repo: 'elsewhere' }), task(done, { repo: 'hidden' })];
  const tasks = async (query: string) => (await ask(source(facts), query)).pairs.find(entry => entry.role === 'builder')?.tasks;
  assert.equal(await tasks('team=delivery'), 2);
  assert.equal(await tasks('team=delivery&tenant=default&project=cp-1'), 1);
  assert.equal(await tasks('team=docs'), 1);
  for (const query of ['team=nobody', 'team=delivery&project=cp-2', 'team=delivery&tenant=other']) await assert.rejects(ask(source(facts), query), { status: 400, code: 'agent_invalid' });
});

test('a trial counts in every project it holds for, also in the results of one', async () => {
  const tried = [builds(0), reviews(1, 'approve'), reviews(1, 'approve', { shadow: true, trial: 'tr-000000000001' })];
  const facts = [task(tried), task(tried), task(tried, { repo: 'hidden' }), task(tried, { repo: 'elsewhere' })];
  const trials = async (query: string) => (await ask(source(facts), query)).trials;
  assert.deepEqual(await trials('team=delivery'), [{ trial: 'tr-000000000001', tasks: 2, compared: 2, same: 2, merged: 0 }]);
  assert.deepEqual(await trials('team=delivery&project=cp-1'), await trials('team=delivery'));
});

test('results say when Ploeg is too old to name the agent of a Run', async () => {
  const names = async (facts: WorkItemFacts[]) => (await ask(source(facts), 'team=delivery')).namesAgents;
  assert.deepEqual([await names([task([builds(0)])]), await names([task([builds(0, { agent: '' })])]), await names([])], [false, true, true]);
});

test('the demo gives its examples and reads no facts', async () => {
  const examples = { agents: [], pairs: [{ harness: 'openhands', model: 'glm-5.3-flash', role: 'reviewer', tasks: 8, right: 6, waiting: 0, unjudged: 0, seconds: 300, costUsd: null }] };
  const demo = source([], { demo: () => examples, ploeg: { isDemo: true, teams: async () => [{ id: 'delivery' }] as PloegTeam[], factsPage: async () => assert.fail('no facts in the demo') } });
  assert.deepEqual(await ask(demo, 'team=delivery'), { demo: true, days: 30, fewest: 5, truncated: false, namesAgents: true, trials: [], ...examples });
});
