import type { FactsRun, WorkItemFacts } from './cards/facts.ts';
import type { AgentReach } from './agents.ts';
import { at, changedByPeople, doneByPerson, economicsWindows, median, neverStarted, ranByPerson, readInsightsFacts, runSpend, type FactsSource } from './delivery-economics.ts';
import { trialCounts, type TrialCount } from './agent-trials.ts';
import type { ClientProjects } from './integration-store.ts';
import type { PloegClient } from './ploeg.ts';
import { TaskError } from './task-providers/shared.ts';
import type { TenantScope } from './tenant-scope.ts';
import { defaultTenant } from './tenancy.ts';
import type { User } from './types.ts';

const { readBeforeBuild } = await import(new URL('../public/core/early-read.js', import.meta.url).href) as { readBeforeBuild(run: FactsRun, item: Pick<WorkItemFacts, 'runs' | 'truncated'>): boolean };

/** Below this many judged tasks a result is shown as too few to say anything. */
export const fewestTasks = 5;
/** How many days back the results look. */
export const resultDays = economicsWindows['30d'] / 86_400_000;

/**
 * How the work on one step went. `tasks` were judged, and `right` of them were right the first time; `waiting` are done
 * and not judged yet. A step that reads the task before anything is built is judged by nobody: there `tasks` is 0 and
 * `unjudged` counts what was done. `seconds` and `costUsd` are what one of the `tasks`, or of the `unjudged` ones,
 * typically took on this step (the median), repairs included, or null when no task says.
 */
export type Score = { tasks: number; right: number; waiting: number; unjudged: number; seconds: number | null; costUsd: number | null };
/** How one version of an agent did on one step. */
export type AgentScore = Score & { agent: string; version: number; role: string };
/** How a harness with a model did on one step, whoever chose them. */
export type PairScore = Score & { harness: string; model: string; role: string };
/**
 * The results of one Team, in every project of a Tenant or in one. `truncated` says that older work was left out, and
 * `namesAgents` is false while Ploeg is too old to say which agent did a Run. `trials` counts the whole Tenant, also for
 * one project, because a trial takes its tasks from every project it holds for.
 */
export type AgentResults = { demo: boolean; days: number; fewest: number; truncated: boolean; namesAgents: boolean; agents: AgentScore[]; pairs: PairScore[]; trials: TrialCount[] };

const machineFailures = new Set(['infra_node', 'infra_llm', 'lease_lost', 'shared_budget_spent']);
const gaveUp = new Set(['stuck', 'failed']);

const finishedByAgent = (run: FactsRun): boolean => run.state === 'finished' && !run.shadow && !ranByPerson(run) && !neverStarted(run) && Boolean(run.outcome) && run.outcome !== 'yielded' && !machineFailures.has(run.failureReason ?? '');

type Judgement = 'right' | 'sent back' | 'waiting' | 'cannot say' | 'before the change';

function byPeople(run: FactsRun, item: WorkItemFacts, now: number): Judgement {
  const own = item.runs.filter(other => other.shiftId === run.shiftId && other.role === run.role && finishedByAgent(other)).sort((a, b) => a.round - b.round);
  if (own.at(-1)?.verdict === 'request_changes') return 'cannot say';
  const from = Math.max(...own.map(other => at(other.finishedAt) ?? 0));
  const pulls = item.pullRequests.filter(pr => pr.shiftId !== null), merged = pulls.map(pr => at(pr.mergedAt)).filter(ms => ms !== null);
  const until = merged.length ? Math.min(...merged) : now;
  const readForPerson = doneByPerson(item, at(run.startedAt) ?? from);
  const takenOver = !readForPerson && doneByPerson(item, until);
  const startedAgain = !readForPerson && item.shifts.some(shift => { const opened = at(shift.openedAt); return shift.id !== run.shiftId && opened !== null && opened > from && opened <= until; });
  if (takenOver || startedAgain || pulls.some(pr => changedByPeople(pr, item, from, until))) return 'sent back';
  if (merged.length) return 'right';
  return pulls.some(pr => pr.state !== 'closed') || item.shifts.some(shift => shift.id === run.shiftId && !shift.closedAt) ? 'waiting' : 'cannot say';
}

/**
 * Whether a Run was right the first time: the next step that gives a verdict sent nothing back. Nobody comes after the
 * last step, so there it is that no person changed anything before the merge. An agent that got stuck or failed was not.
 * What follows a Run that read the task before anything was built is about the change, so it does not judge that Run.
 */
export function judged(run: FactsRun, item: WorkItemFacts, now: number): Judgement {
  if (readBeforeBuild(run, item)) return 'before the change';
  if (gaveUp.has(run.outcome ?? '')) return 'sent back';
  const beside = item.runs.filter(other => other.shiftId === run.shiftId && !other.shadow);
  const firstRound = (role: string) => Math.min(...beside.filter(other => other.role === role).map(other => other.round));
  const verdicts = beside.filter(other => other.round > run.round && other.verdict && firstRound(other.role) > firstRound(run.role));
  if (!verdicts.length) return byPeople(run, item, now);
  const next = Math.min(...verdicts.map(other => other.round));
  return verdicts.some(other => other.round === next && other.verdict === 'request_changes') ? 'sent back' : 'right';
}

type Work = { tasks: number; seconds: number[]; costs: number[] };
type Tally = { judged: Work; early: Work; right: number; waiting: number };
const noWork = (): Work => ({ tasks: 0, seconds: [], costs: [] });

function count(tally: Tally, runs: FactsRun[], item: WorkItemFacts, now: number): void {
  const [first] = runs.toSorted((a, b) => (at(a.startedAt) ?? 0) - (at(b.startedAt) ?? 0));
  const judgement = judged(first, item, now);
  if (judgement === 'cannot say') return;
  if (judgement === 'waiting') { tally.waiting++; return; }
  const work = judgement === 'before the change' ? tally.early : tally.judged;
  work.tasks++;
  if (judgement === 'right') tally.right++;
  const times = runs.map(run => [at(run.startedAt), at(run.finishedAt)]), spend = runs.map(run => runSpend(run, item));
  if (times.every(([from, to]) => from && to)) work.seconds.push(times.reduce((sum, [from, to]) => sum + to! - from!, 0) / 1000);
  if (spend.every(({ status }) => status === 'settled')) work.costs.push(spend.reduce((sum, { usd }) => sum + usd!, 0));
}

function scores<Key>(facts: WorkItemFacts[], now: number, keyOf: (run: FactsRun) => Key | null): (Key & Score)[] {
  const tallies = new Map<string, { key: Key; tally: Tally }>();
  for (const item of facts) {
    const work = new Map<string, FactsRun[]>();
    for (const run of item.runs) {
      const key = finishedByAgent(run) ? keyOf(run) : null;
      if (!key) continue;
      const name = JSON.stringify(key);
      if (!tallies.has(name)) tallies.set(name, { key, tally: { judged: noWork(), early: noWork(), right: 0, waiting: 0 } });
      work.set(name, [...work.get(name) ?? [], run]);
    }
    for (const [name, runs] of work) count(tallies.get(name)!.tally, runs, item, now);
  }
  return [...tallies.values()].map(({ key, tally: { judged, early, right, waiting } }) => {
    const unjudged = judged.tasks || waiting ? 0 : early.tasks, { seconds, costs } = unjudged ? early : judged;
    const time = median(seconds), cost = median(costs);
    return { ...key, tasks: judged.tasks, right, waiting, unjudged, seconds: time === null ? null : Math.round(time), costUsd: cost === null ? null : Math.round(cost * 1e6) / 1e6 };
  });
}

const agentPattern = /^(.{1,128})@([1-9][0-9]{0,8})$/;
const agentKey = ({ agent, role }: FactsRun) => { const [, id, version] = agentPattern.exec(agent ?? '') ?? []; return id ? { agent: id, version: Number(version), role } : null; };
const pairKey = ({ harness, model, role }: FactsRun) => harness && model ? { harness, model, role } : null;

/** What the agents, and each harness with a model, did in `facts`, as of `now`. */
export function agentResults(facts: WorkItemFacts[], now: number): Pick<AgentResults, 'agents' | 'pairs'> { return { agents: scores(facts, now, agentKey), pairs: scores(facts, now, pairKey) }; }

/** What the results are read with. `demo` stands in for them where no agent ran. */
export type ResultsSource = { ploeg: Pick<PloegClient, 'teams' | 'isDemo'> & FactsSource; reach: Pick<AgentReach, 'reachedTenants'>; projects: Pick<ClientProjects, 'project' | 'workIds'>; tenants: Pick<TenantScope, 'workItemOwner' | 'reachesWorkItem'>; demo: () => Pick<AgentResults, 'agents' | 'pairs'>; now?: () => number };

/** Reads how agents did on the steps of one Team, for work the person may see: in every project of a Tenant, or in `project`. */
export async function readAgentResults({ ploeg, reach, projects, tenants, demo, now = Date.now }: ResultsSource, user: User, query: URLSearchParams): Promise<AgentResults> {
  const project = query.get('project') ?? '', tenant = query.get('tenant') || defaultTenant, team = query.get('team') ?? '';
  if (!reach.reachedTenants(user).includes(tenant) || project && projects.project(project)?.tenant !== tenant) throw new TaskError(400, 'agent_invalid', 'Choose a project from the list, or every project.');
  if (!(await ploeg.teams(user)).some(entry => entry.id === team)) throw new TaskError(400, 'agent_invalid', 'Choose one of your Teams.');
  const answer = { demo: ploeg.isDemo, days: resultDays, fewest: fewestTasks, truncated: false, namesAgents: true };
  if (ploeg.isDemo) return { ...answer, trials: [], ...demo() };
  const at = now(), started = project ? projects.workIds(project) : null;
  const { facts: all, truncated } = await readInsightsFacts(ploeg, {
    window: '30d', teams: [team], now: at,
    reaches: ({ workItem }) => tenants.workItemOwner(workItem.target)?.tenant === tenant && tenants.reachesWorkItem(user, workItem.target),
  });
  const facts = started ? all.filter(({ workItem }) => started.has(workItem.id)) : all;
  const runs = facts.flatMap(entry => entry.runs);
  return { ...answer, truncated: truncated || facts.some(entry => entry.truncated.runs), namesAgents: !runs.length || runs.some(({ agent }) => agent !== undefined), ...agentResults(facts, at), trials: trialCounts(all) };
}

/** Whether a request asks for the results of the agents. */
export const isResultsRoute = (path: string): boolean => path === '/api/agent-results';
