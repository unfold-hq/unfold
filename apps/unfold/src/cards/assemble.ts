import { micros, rfc3339Micros } from './go.ts';
import type { FactsPullRequest, FactsRun, FactsUsage, WorkItemFacts } from './facts.ts';
import { computeFlow, type Flow } from './flow.ts';
import type { CardRules } from './settings.ts';
import { timelineOf, type Timeline } from './timeline.ts';

/** The first deploy of one environment that carried a merge commit. */
export type RunCardDeployment = { environment: string; firstDeployedAt: string; sha: string; url: string };
/** One pull request of the Work Item. A figure the forge did not report is absent. */
export type RunCardPlay = {
  number: number; url: string; state: string; branch: string; headSha: string; mergeCommitSha: string; mergedAt: string | null; mergedBy: string; closedAt: string | null;
  additions?: number; deletions?: number; changedFiles?: number; ci: { state: string; checks: { context: string; state: string }[]; headSha: string; capturedAt: string } | null;
  reviews: { reviewer: string; state: string; receivedAt: string; headSha: string }[]; deployments: RunCardDeployment[]; timeline: Timeline | null;
};
/** One Role of the Runs that started, with what they reported. */
export type RunCardRole = { role: string; writes: boolean; runs: number; costUsd?: number; inputTokens?: number; outputTokens?: number };
/** Every started Run added up. `usageComplete` is false when a Run did not report its cost or tokens. */
export type RunCardTotals = {
  costStatus: 'observed' | 'reserved' | 'not_reported'; usageComplete: boolean; authorizedUsd: number; runs: number; failedRuns: number; rounds: number; shifts: number;
  costUsd?: number; inputTokens?: number; outputTokens?: number; runSeconds?: number;
};
/** What the Work Item used so far while a Run is running (Ploeg ADR-0049): what finished Runs recorded plus the gateway's running total. A figure Ploeg could not read is absent. */
export type RunCardLive = { runningRuns: number; observedAt: string; runSeconds: number; usageComplete: boolean; costUsd?: number; inputTokens?: number; outputTokens?: number };
/** When the latest merge reached the release environment (`deploy`), or the merge itself when the repository reports no deploys (`merge`). */
export type RunCardRelease = { at: string; source: 'deploy' | 'merge'; environment: string };
/** The delivery facts of one Work Item put together for reading: its pull requests, Runs, deploys and times. An unknown value is absent, null or empty, never zero. */
export type RunCard = {
  workItemId: string; title: string; team: string; target: { forge: string; owner: string; repo: string } | null; state: 'withdrawn' | 'drafting' | 'in_review' | 'merged' | 'closed';
  steward: { name: string; source: 'merged_by' | 'approver' } | null; roles: RunCardRole[]; plays: RunCardPlay[]; totals: RunCardTotals; deployments: RunCardDeployment[];
  release: RunCardRelease | null; live: RunCardLive | null; flow?: Flow; demo: boolean;
};

const playLimit = 50;
const statusLimit = 500;
const usageKeys = ['costUsd', 'inputTokens', 'outputTokens'] as const;
type Started = FactsRun & { startedAt: string };

const stamp = (value: string) => rfc3339Micros(micros(value));
const maybeStamp = (value: string | null) => value === null ? null : stamp(value);
const seconds = (from: string, to: number) => Math.max(0, Math.trunc((to - micros(from)) / 1e6));
const repoOf = (pr: FactsPullRequest) => `${pr.owner}/${pr.repo}`;
const oldestFirst = <T>(at: (entry: T) => string) => (a: T, b: T) => micros(at(a)) - micros(at(b));

const secret = /\b[0-9a-f]{48}\b|\b(?:sk-[A-Za-z0-9_-]{8,}|Bearer [A-Za-z0-9._~+/=-]{8,})/giu;
const withoutKeys = (text: string) => text.replace(secret, '[redacted]');

function plainUrl(value: string | null): string {
  if (!value || !URL.canParse(value)) return '';
  const { protocol, username, password } = new URL(value);
  return /^https?:$/.test(protocol) && !username && !password ? withoutKeys(value.replace(/[?#].*$/s, '')) : '';
}

function playOf(pr: FactsPullRequest, facts: WorkItemFacts, human: (login: string) => boolean): RunCardPlay {
  const status = pr.commitStatus;
  const deployments = [...pr.deployments].sort(oldestFirst(entry => entry.firstDeployedAt)).map(({ environment, firstDeployedAt, sha, url }) => ({ environment, firstDeployedAt: stamp(firstDeployedAt), sha, url: plainUrl(url) }));
  return {
    number: pr.number, url: plainUrl(pr.url), state: pr.state ?? '', branch: pr.branch ?? facts.shifts.find(shift => shift.id === pr.shiftId)?.branch ?? '',
    headSha: pr.headSha ?? '', mergeCommitSha: pr.mergeCommitSha ?? '', mergedAt: maybeStamp(pr.mergedAt), mergedBy: pr.mergedBy ?? '', closedAt: maybeStamp(pr.closedAt),
    ...(pr.additions === null ? {} : { additions: pr.additions }), ...(pr.deletions === null ? {} : { deletions: pr.deletions }), ...(pr.changedFiles === null ? {} : { changedFiles: pr.changedFiles }),
    ci: status && { state: status.state, checks: status.checks, headSha: status.headSha, capturedAt: stamp(status.capturedAt) },
    reviews: [...pr.reviews].sort(oldestFirst(review => review.receivedAt)).map(({ reviewer, state, receivedAt, headSha }) => ({ reviewer, state: state ?? 'commented', receivedAt: stamp(receivedAt), headSha: headSha ?? '' })),
    deployments, timeline: timelineOf(pr, human),
  };
}

function stateOf(facts: WorkItemFacts, plays: readonly RunCardPlay[]): RunCard['state'] {
  if (facts.workItem.state === 'withdrawn') return 'withdrawn';
  if (!plays.length) return 'drafting';
  if (plays.some(play => play.state === 'open' || play.state === '')) return 'in_review';
  const merged = plays.at(-1)!.state === 'merged' || (facts.workItem.state === 'done' && plays.some(play => play.state === 'merged'));
  return merged ? 'merged' : 'closed';
}

function stewardOf(plays: readonly RunCardPlay[], human: (login: string) => boolean): RunCard['steward'] {
  const merged = plays.findLast(play => play.state === 'merged' && human(play.mergedBy));
  if (merged) return { name: merged.mergedBy, source: 'merged_by' };
  const approval = plays.flatMap(play => play.reviews).filter(review => review.state === 'approved' && human(review.reviewer)).sort(oldestFirst(review => review.receivedAt)).at(-1);
  return approval ? { name: approval.reviewer, source: 'approver' } : null;
}

/** The usage of several Runs added up; a figure no Run reported is absent. */
function usageOf(reports: readonly (FactsUsage | null)[]): { sums: Pick<FactsUsage, typeof usageKeys[number]>; complete: boolean } {
  const reported = usageKeys.map(key => [key, reports.flatMap(usage => usage?.[key] ?? [])] as const);
  return { sums: Object.fromEntries(reported.filter(([, values]) => values.length).map(([key, values]) => [key, values.reduce((sum, value) => sum + value, 0)])), complete: reported.every(([, values]) => values.length === reports.length) };
}

function rolesOf(runs: readonly Started[]): RunCardRole[] {
  const groups = new Map<string, Started[]>();
  for (const run of runs) groups.set(`${run.role}\u0000${run.writes}`, [...groups.get(`${run.role}\u0000${run.writes}`) ?? [], run]);
  return [...groups.values()].map(group => ({ role: group[0]!.role, writes: group[0]!.writes, runs: group.length, ...usageOf(group.map(run => run.usage)).sums }));
}

function totalsOf(facts: WorkItemFacts, runs: readonly Started[]): RunCardTotals {
  const { sums, complete } = usageOf(runs.map(run => run.usage));
  const finished = runs.filter(run => run.finishedAt !== null);
  const holds = facts.runBudgetHolds?.filter(hold => hold.reservedUsd > 0).map(hold => hold.runId);
  const heldShifts = facts.shifts.filter(shift => shift.reservedUsd > 0).map(shift => shift.id);
  const held = runs.some(run => holds ? holds.includes(run.id) : (run.shiftId !== null && heldShifts.includes(run.shiftId)) || (run.state === 'running' && run.authorizedUsd > 0));
  return {
    costStatus: held ? 'reserved' : sums.costUsd === undefined ? 'not_reported' : 'observed', usageComplete: complete, authorizedUsd: runs.reduce((sum, run) => sum + run.authorizedUsd, 0),
    runs: runs.length, failedRuns: runs.filter(run => run.state === 'finished' && (run.outcome === 'failed' || run.outcome === 'stuck')).length,
    rounds: new Set(runs.filter(run => run.shiftId !== null).map(run => `${run.shiftId}:${run.round}`)).size, shifts: facts.shifts.length,
    ...sums, ...(finished.length ? { runSeconds: finished.reduce((sum, run) => sum + seconds(run.startedAt, micros(run.finishedAt!)), 0) } : {}),
  };
}

function liveOf(facts: WorkItemFacts, runs: readonly Started[], now: number): RunCardLive | null {
  const running = runs.filter(run => run.state === 'running' && run.finishedAt === null);
  if (!running.length) return null;
  const readings = new Map(facts.liveUsage.map(reading => [reading.runId, reading]));
  const read = running.every(run => (readings.get(run.id)?.costUsd ?? -1) >= 0);
  const { sums, complete } = usageOf(runs.map(run => readings.get(run.id) ?? run.usage));
  const observed = running.flatMap(run => readings.get(run.id)?.observedAt ?? []).sort(oldestFirst(at => at)).at(-1);
  return {
    runningRuns: running.length, observedAt: observed ? stamp(observed) : rfc3339Micros(now), usageComplete: read && complete,
    runSeconds: runs.reduce((sum, run) => sum + seconds(run.startedAt, run.finishedAt === null ? now : micros(run.finishedAt)), 0), ...(read ? sums : {}),
  };
}

/** Puts the delivery facts of one Work Item together (Unfold ADR-0115). Links and names with a key in them are cleaned here, because an agent or a forge wrote them. */
export function assembleCard(facts: WorkItemFacts, rules: CardRules, now = Date.now() * 1000): RunCard {
  const { workItem: item } = facts;
  const bots = new Set([...rules.bots, ...facts.botLogins].map(login => login.toLowerCase()));
  const human = (login: string) => login !== '' && !bots.has(login.toLowerCase());
  const pullRequests = [...facts.pullRequests].sort((a, b) => a.number - b.number || Number(BigInt(a.id) - BigInt(b.id))).slice(0, playLimit);
  const plays = pullRequests.map(pr => playOf(pr, facts, human));
  const runs = facts.runs.filter((run): run is Started => run.startedAt !== null);
  const state = stateOf(facts, plays);
  const merged = pullRequests.filter(pr => pr.state === 'merged').sort((a, b) => micros(a.mergedAt ?? '1970-01-01T00:00:00Z') - micros(b.mergedAt ?? '1970-01-01T00:00:00Z')).at(-1);
  const environment = merged ? rules.releaseEnvironment(repoOf(merged)) : '';
  const deployed = merged?.deployments.find(deployment => deployment.environment === environment);
  const reportsDeploys = merged && facts.deployEnvironments.some(entry => entry.forge === merged.forge && `${entry.owner}/${entry.repo}`.toLowerCase() === repoOf(merged).toLowerCase() && entry.environment === environment);
  const release: RunCardRelease | null = deployed ? { at: stamp(deployed.firstDeployedAt), source: 'deploy', environment } : merged?.mergedAt && !reportsDeploys ? { at: stamp(merged.mergedAt), source: 'merge', environment } : null;
  const gateOf = rules.gateOf(item.provider, item.externalScope ?? '');
  const flow = rules.flow ? computeFlow({
    now, statuses: facts.statusTransitions.slice(-statusLimit).map(({ status, gate, at }) => ({ status, gate: gate ?? gateOf(status) ?? '', at: micros(at) })),
    trackerCreated: item.trackerCreatedAt === null ? null : micros(item.trackerCreatedAt), firstSeen: micros(item.createdAt), runsStarted: runs.map(run => micros(run.startedAt)),
    merge: merged?.mergedAt ? micros(merged.mergedAt) : null, release: release ? micros(release.at) : null, production: deployed ? { environment, at: micros(deployed.firstDeployedAt) } : null,
    open: state !== 'withdrawn' && state !== 'closed', estimateSeconds: item.estimateSeconds, kindOf: rules.kindOf(item.provider, item.externalScope ?? ''), calendar: rules.calendar(item.team),
  }) : undefined;
  const deployments = plays.flatMap(play => play.deployments).sort(oldestFirst(entry => entry.firstDeployedAt)).filter((entry, index, all) => all.findIndex(other => other.environment === entry.environment) === index);
  return {
    workItemId: item.id, title: withoutKeys(item.title), team: item.team, target: item.target?.owner && item.target.repo ? { forge: item.target.forge, owner: item.target.owner, repo: item.target.repo } : null,
    state, steward: stewardOf(plays, human), roles: rolesOf(runs), plays, totals: totalsOf(facts, runs), deployments, release, live: liveOf(facts, runs, now), ...(flow ? { flow } : {}), demo: false,
  };
}
