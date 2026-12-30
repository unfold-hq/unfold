import { blockersOf } from './blockers.js';
import { budgetWaitOf } from './budget-wait.js';
import { roleWaitOf } from './role-wait.js';
import { administrator } from './administrators.js';

/** How long work may wait for a worker, in seconds, before a screen stops saying that nothing is needed. */
export const slowStartSeconds = 10 * 60;

/** What a person can do about work that waits longer than `slowStartSeconds`. */
export const slowStartAdvice = () => `If no other work of this Team is running, ask ${administrator()} to check the Team’s workers.`;

const moment = value => { const ms = Date.parse(String(value ?? '')); return Number.isFinite(ms) ? ms : null; };

/** The Runs of a Work Item that wait for a worker while none runs, or an empty list. */
export function waitingRuns(detail) {
  const runs = detail?.runs || [];
  if (detail?.item?.state !== 'leased' || runs.some(run => run.state === 'running')) return [];
  return runs.filter(run => run.state === 'pending');
}

/**
 * How many seconds a Work Item has waited for a worker, or null when no worker is what it waits for: a Run runs, another
 * task comes first, a person starts the Run from their own agent, the Team's budget is used up, the Team's agent of that
 * Role works on something else, Ploeg retries it later on purpose, or its state asks for no worker.
 * Ploeg gives a waiting Run no time of its own, so the wait counts from the newest event that queued the work or opened
 * its Round.
 */
export function workerWait(detail, now) {
  const item = detail?.item;
  if (!item) return null;
  const queued = item.state === 'queued' || item.state === 'ingested';
  if (!queued && !waitingRuns(detail).length) return null;
  if (blockersOf(item).length || item.waitingForClient || budgetWaitOf(item) || roleWaitOf(item)) return null;
  const later = moment(item.nextEligibleAt);
  if (later !== null && later > now) return null;
  const asked = (detail.events || []).filter(entry => entry.action === 'work_item.queued' || entry.action === 'round.opened').map(entry => moment(entry.at)).filter(at => at !== null);
  const since = asked.length ? Math.max(...asked) : moment(item.updatedAt) ?? moment(item.createdAt);
  return since === null ? null : Math.max(0, Math.round((now - since) / 1000));
}
