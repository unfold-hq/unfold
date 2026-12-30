import { PloegError, type PloegClient, type PloegDetail, type PloegRun, type PloegState, type PloegVersion } from './ploeg.ts';
import type { RunCardPlay } from './cards/assemble.ts';
import { agentName, runAgentName } from './start-agents.ts';
import type { User } from './types.ts';
import type { VersionChoice } from './version-choice.ts';

/** The pull request of a version: where it stands on the forge, what its checks say and how much it changes. What Ploeg does not report is null. */
export type VersionPullRequest = { url: string; number: number | null; state: string | null; checks: string | null; files: number | null; additions: number | null; deletions: number | null };
/**
 * One version of a task as people compare it with the others. `agent` made it; `kept` are the Roles that worked with
 * another agent. `onTrial` says that a trial made it, not a person who asked for it. `costUsd` is null until Ploeg reports a cost, and `settled` says whether time and cost can still grow.
 * `chosen` names who chose it to go on with, by name, and when. `choosable` says that somebody can choose it now.
 */
export type WorkVersion = {
  workItemId: string; agent: string; onTrial: boolean; state: PloegState; closeReason: string | null; kept: { role: string; name: string }[];
  startedAt: string | null; workSeconds: number; rounds: number; runs: number; costUsd: number | null; settled: boolean; pullRequest: VersionPullRequest | null;
  chosen: VersionChoice | null; choosable: boolean;
};
/**
 * Every version of one task, the oldest first; `versions` is empty for a task that one agent builds. `canChoose` says
 * whether the reader may choose the one to go on with; null when this Ploeg takes no choice and a merge decides.
 */
export type WorkVersions = { versions: WorkVersion[]; canChoose: boolean | null; unread: number; demo: boolean; fetchedAt: string };

type Reads = Pick<PloegClient, 'detail' | 'card'>;

const secondsOf = ({ startedAt, finishedAt }: PloegRun, now: number) => startedAt ? Math.max(0, ((finishedAt ? Date.parse(finishedAt) : now) - Date.parse(startedAt)) / 1000) : 0;
/** Who did a Run, as people know it: the agent somebody made with its harness, or the harness alone. */
const madeBy = (run: PloegRun) => run.agent ? `${run.agent.name} (${runAgentName(run) || 'harness not reported'})` : runAgentName(run);
const distinct = (names: string[]) => [...new Set(names.filter(Boolean))];

function costOf({ shifts, runs }: PloegDetail): number | null {
  const reported = runs.filter(run => run.costStatus !== 'unknown' && run.usage?.costUsd !== undefined);
  const spent = shifts.reduce((total, shift) => total + shift.spentUsd, 0);
  return reported.length || spent ? Math.max(spent, reported.reduce((total, run) => total + run.usage!.costUsd!, 0)) : null;
}

function pullRequestOf({ item }: PloegDetail, plays: RunCardPlay[]): VersionPullRequest | null {
  const play = plays.find(entry => entry.number === item.pullRequest?.number) ?? plays.at(-1);
  const url = item.pullRequest?.url || play?.url;
  if (!url) return null;
  return { url, number: item.pullRequest?.number ?? play?.number ?? null, state: play?.state || null, checks: play?.ci?.state || null, files: play?.changedFiles ?? null, additions: play?.additions ?? null, deletions: play?.deletions ?? null };
}

/** Why Ploeg withdrew it: what the withdrawal itself says, or how its last Shift closed when that event is not at hand. */
function endedBy({ item, shifts, events }: PloegDetail): string | null {
  const withdrawal = item.state === 'withdrawn' ? events.filter(event => event.action === 'work_item.withdrawn').toSorted((one, other) => Date.parse(one.at) - Date.parse(other.at)).at(-1) : undefined;
  const said = withdrawal?.detail.reason;
  return typeof said === 'string' && said ? said : shifts.toSorted((one, other) => one.openedAt.localeCompare(other.openedAt)).at(-1)?.closeReason || null;
}

/** A version Ploeg or a person stopped can be chosen again; one that ended because the whole task was taken back cannot. */
const comesBack = new Set(['another_version_chosen', 'withdrawn_by_operator']);
const canBeChosen = ({ pullRequest, state, chosen, closeReason }: WorkVersion) => Boolean(pullRequest) && state !== 'done' && (state === 'withdrawn' ? comesBack.has(closeReason ?? '') : !chosen);

function versionOf(detail: PloegDetail, plays: RunCardPlay[], onTrial: boolean, chosenBefore: VersionChoice | null, now: number): WorkVersion {
  const { item } = detail;
  const runs = detail.runs.filter(run => run.startedAt);
  const chosen = item.harness ? agentName(item.harness) : distinct(runs.filter(run => run.writes).map(madeBy)).join(' with ');
  const kept = item.harness ? runs.map(run => ({ role: run.role, name: madeBy(run) })).filter(({ name }) => name && name !== chosen) : [];
  return {
    workItemId: item.id, agent: chosen, onTrial, state: item.state, closeReason: endedBy(detail),
    kept: [...new Map(kept.map(entry => [`${entry.role} ${entry.name}`, entry])).values()],
    startedAt: runs.map(run => run.startedAt!).toSorted()[0] ?? null, workSeconds: Math.round(runs.reduce((total, run) => total + secondsOf(run, now), 0)),
    rounds: new Set(runs.map(run => `${run.shiftId}:${run.round}`)).size, runs: runs.length, costUsd: costOf(detail),
    settled: detail.runs.every(run => run.state === 'finished' && run.costStatus !== 'unknown'), pullRequest: pullRequestOf(detail, plays),
    chosen: chosenBefore, choosable: false,
  };
}

/**
 * Reads every version of the task of `id` for the comparison on its page (Ploeg ADR-0215). A version the person does
 * not reach, or that Ploeg could not read now, is counted in `unread` and left out. The checks and the size of a change
 * come from Ploeg's delivery facts, so they are unknown without those.
 */
export async function workVersions(ploeg: Reads, user: User, id: string, { fresh = false, now = Date.now(), nameOf = () => undefined }: { fresh?: boolean; now?: number; nameOf?: (id: string) => string | undefined } = {}): Promise<WorkVersions> {
  const asked = await ploeg.detail(user, id, fresh);
  const read = async ({ workItemId, trial, choice }: PloegVersion): Promise<WorkVersion | null> => {
    const [detail, plays] = await Promise.all([
      workItemId === id ? asked : ploeg.detail(user, workItemId, fresh).catch(unless), ploeg.card(user, workItemId, fresh).then(({ card }) => card.plays, () => []),
    ]);
    return detail && versionOf(detail, plays, trial, choice && { ...choice, by: nameOf(choice.by) ?? choice.by }, now);
  };
  const found = await Promise.all((asked.versions ?? []).map(read));
  const canChoose = asked.item.awaitsChoice === undefined ? null : user.role !== 'viewer' && !asked.demo;
  const known = found.filter(version => version !== null);
  const undecided = asked.item.awaitsChoice || !known.some(({ state, pullRequest }) => state === 'done' && pullRequest?.state === 'merged');
  const versions = canChoose && undecided ? known.map(version => ({ ...version, choosable: canBeChosen(version) })) : known;
  return { versions, canChoose, unread: found.length - versions.length, demo: Boolean(asked.demo), fetchedAt: asked.fetchedAt ?? new Date(now).toISOString() };
}

function unless(error: unknown): null {
  if (error instanceof PloegError) return null;
  throw error;
}
