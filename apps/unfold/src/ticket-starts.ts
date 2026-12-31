import { runFailure } from '../public/core/states.js';
import { slowStartSeconds } from '../public/core/slow-start.js';
import type { PloegRunRow } from './ploeg.ts';

/** `budget` is work Ploeg holds back on purpose, because the next Run would take the Team over its spend cap. */
export type TicketStartState = 'ok' | 'degraded' | 'down' | 'budget' | 'idle';
export type TicketItem = { id: string; title: string };
/** Whether one Team's agents start on its Work Items: `reason` says what Ploeg's Runs show, `next` what an administrator checks, and `last` when the newest Run started or failed or since when work waits. */
export type TeamStarts = { team: string; state: TicketStartState; reason: string; next: string; last: { event: 'started' | 'failed' | 'waited'; at: string } | null; items: TicketItem[] };
/** Whether agents start on the Work Items of the reader's Teams, the worst Team first. */
export type TicketStarts = { state: TicketStartState; teams: TeamStarts[] };
/** A Work Item that waits for a worker, with how many seconds it has waited and, once Ploeg asks for one, the Role it waits for. */
export type WaitingTicket = TicketItem & { seconds: number; role?: string };
/** Work Items the Team's spend cap holds back, with why and what an administrator can do. */
export type CappedTickets = { reason: string; next: string; items: TicketItem[] };

const dayMs = 86_400_000;
const freshFailureMs = 2 * 3_600_000;
const repeated = 2;
const longestProofMs = 15 * 60_000;
const order: Record<TicketStartState, number> = { down: 0, degraded: 1, budget: 2, idle: 3, ok: 4 };
const workersAdvice = 'An administrator checks the Team’s workers in the cluster. A missing Secret, an image that cannot be pulled, a full cluster, a suspended CronJob or a KEDA scaler that does not read Ploeg’s current database keeps them from starting. A worker pod from before the repair holds the Team’s place, and so does one on a node that is gone, so delete it.';

const time = (value: string | null) => value === null ? 0 : Date.parse(value);

const sharedBudgetSpent = (run: { failureReason?: string | null }) => run.failureReason === 'shared_budget_spent';

/** Whether a finished Run failed on the machine, the forge, the model gateway or a spent model budget it shares with other work, instead of on the agent's work. */
export function failedToWork(run: { failureReason?: string | null }): boolean {
  const failure = runFailure({ failureReason: run.failureReason }) as { infra?: boolean } | null;
  return failure?.infra === true || sharedBudgetSpent(run);
}

const duration = (run: PloegRunRow) => run.startedAt === null ? 0 : time(run.finishedAt) - time(run.startedAt);

/**
 * The newest finished Runs of a Team that failed in a row on infrastructure, newest first; empty once a Run worked after
 * them or works now. A Run that is still going proves that only once it has lasted longer than the failed ones did: an
 * agent whose model stopped answering keeps trying for minutes before its Run fails, so there is nearly always one going.
 */
export function failuresInARow(running: PloegRunRow[], finished: PloegRunRow[], now: number): PloegRunRow[] {
  const newest = finished.slice().sort((a, b) => time(b.finishedAt) - time(a.finishedAt));
  const worked = newest.findIndex(run => !failedToWork(run));
  const failed = worked < 0 ? newest : newest.slice(0, worked);
  if (!failed.length) return failed;
  const proof = failed.length < repeated ? 0 : Math.min(longestProofMs, Math.max(...failed.map(duration)));
  return running.some(run => time(run.startedAt) > time(failed[0].finishedAt) && now - time(run.startedAt) >= proof) ? [] : failed;
}

/** How many seconds ago a Run of this Role, or of any Role, last worked: 0 while one runs, and Infinity when none did in the last day. */
export function quietSeconds(running: PloegRunRow[], finished: PloegRunRow[], now: number, role?: string): number {
  const counts = (run: PloegRunRow) => role === undefined || run.role === role;
  return running.some(counts) ? 0 : Math.min(...finished.filter(run => counts(run) && now - time(run.finishedAt) < dayMs).map(run => (now - time(run.finishedAt)) / 1000), Infinity);
}

function itemsOf(runs: PloegRunRow[]): TicketItem[] {
  return [...new Map(runs.map(run => [run.workItemId, { id: run.workItemId, title: run.workItemTitle }])).values()];
}

/**
 * Whether a Team's agents start on its Work Items. Two or more failures in a row on infrastructure stop the Team when
 * they hit more than one Work Item in the last two hours, and are a warning otherwise. One Run that a spent shared model
 * budget stopped is a warning already, because the next one is refused too. Work that waits longer than
 * `slowStartSeconds` counts only when no Run of the Role it waits for ran in that time, because a busy Role makes work
 * wait too. That stops the Team, and is a warning while its other Roles work: each Role has workers of its own. `summary` is what the newest failed Run reported: Ploeg's Run list leaves it out, and it names the forge.
 */
export function teamStarts(input: { team: string; running: PloegRunRow[]; finished: PloegRunRow[]; waiting: WaitingTicket[]; capped?: CappedTickets | null; summary?: string; now: Date }): TeamStarts {
  const { team, running, finished, waiting, capped, summary } = input;
  const now = input.now.getTime();
  const recent = finished.filter(run => now - time(run.finishedAt) < dayMs);
  const failed = failuresInARow(running, recent, now);
  const cause = (run: PloegRunRow) => runFailure({ failureReason: run.failureReason, summary }) as { label: string; next: string; remedy?: string };
  if (failed.length >= repeated || failed.some(sharedBudgetSpent)) {
    const items = itemsOf(failed);
    const meta = cause(failed[0]);
    const stopped = items.length > 1 && now - time(failed[0].finishedAt) < freshFailureMs;
    return { team, state: stopped ? 'down' : 'degraded', reason: `${meta.label}. The last ${failed.length === 1 ? 'Run' : `${failed.length} Runs`} failed, and none has worked since.`, next: meta.remedy ?? meta.next, last: { event: 'failed', at: failed[0].finishedAt! }, items };
  }
  if (capped && !running.length) return { team, state: 'budget', reason: capped.reason, next: capped.next, last: null, items: capped.items };
  const quietFor = (role?: string) => quietSeconds(running, recent, now, role);
  const stuck = waiting.map(item => ({ ...item, seconds: Math.min(item.seconds, quietFor(item.role)) })).filter(item => item.seconds > slowStartSeconds);
  if (stuck.length) {
    const othersWork = quietFor() <= slowStartSeconds;
    const roles = [...new Set(stuck.map(item => item.role))].join(' and the ');
    const subject = stuck.length > 1 ? 'Tickets wait' : 'A ticket waits';
    return {
      team, state: othersWork ? 'degraded' : 'down',
      reason: othersWork ? `${subject} for the ${roles}, but no such worker has started. The Team’s other agents work.` : `${subject}, but no worker has started.`,
      next: workersAdvice, last: { event: 'waited', at: new Date(now - Math.max(...stuck.map(item => item.seconds)) * 1000).toISOString() }, items: stuck.map(({ id, title }) => ({ id, title })),
    };
  }
  const started = [...running, ...recent.filter(run => !failedToWork(run))].map(run => run.startedAt).filter(at => at !== null).sort().at(-1);
  if (started) return { team, state: 'ok', reason: 'Agents start on its tickets.', next: '', last: { event: 'started', at: started }, items: [] };
  return failed.length
    ? { team, state: 'idle', reason: `${cause(failed[0]).label}. No Run has worked in the last 24 hours.`, next: '', last: { event: 'failed', at: failed[0].finishedAt! }, items: itemsOf(failed) }
    : { team, state: 'idle', reason: 'No Run in the last 24 hours, so there is nothing recent to go on.', next: '', last: null, items: [] };
}

/** Orders Teams with the worst first. The whole is as bad as its worst Team, and proven as soon as one Team's agents start. */
export function ticketStarts(teams: TeamStarts[]): TicketStarts {
  const sorted = teams.slice().sort((a, b) => order[a.state] - order[b.state] || a.team.localeCompare(b.team));
  const worst = sorted[0]?.state ?? 'idle';
  return { state: worst === 'idle' && sorted.some(team => team.state === 'ok') ? 'ok' : worst, teams: sorted };
}
