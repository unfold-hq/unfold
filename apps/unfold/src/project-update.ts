import { accountParts } from '../public/core/writer-account.js';
import type { PloegDetail, PloegRun } from './ploeg.ts';

/** The days an update can look back over, and the days it looks back over when nobody chose. */
export const updateDays = Object.freeze({ least: 1, most: 31, usual: 7 });
/** The most Work Items one update reads, newest first. */
export const updateReads = 60;

/** One Work Item in an update: its title, and in `note` what a person outside the team needs to know about it, or nothing. */
export type UpdateEntry = { id: string; title: string; note: string };
/**
 * What there is to tell about a project to somebody outside it: what was done in the last `days`, and what now waits for
 * an answer, stands still, is being checked or is in progress. It carries no price, repository, link or account name.
 */
export type ProjectUpdate = { name: string; days: number; since: string; until: string; done: UpdateEntry[]; asked: UpdateEntry[]; stopped: UpdateEntry[]; review: UpdateEntry[]; working: UpdateEntry[]; truncated: boolean; unread: number };

const newestFirst = (a: PloegRun, b: PloegRun) => Number(b.id) - Number(a.id);
const spaced = (text: string) => text.replace(/\s+/g, ' ').trim();

function change(detail: PloegDetail): string {
  const reported = detail.runs.filter(run => run.writes && run.solution.trim()).sort(newestFirst)[0];
  return reported ? spaced(accountParts(reported.solution).plain) : '';
}

function question(detail: PloegDetail): string {
  const waiting = (detail.questions ?? []).filter(entry => entry.waitingForPerson && !entry.answer).map(entry => spaced(entry.text));
  return waiting.length ? waiting.join(' ') : spaced(detail.item.premiseCheck?.question ?? '');
}

function whyStopped(detail: PloegDetail): string {
  const last = [...detail.runs].sort(newestFirst)[0];
  return last?.outcome === 'stuck' ? spaced(last.stuckReason) : '';
}

/** Sorts what Ploeg says about a project's Work Items into an update over the `days` before `now`. Work that was withdrawn or only proposed stays out. */
export function projectUpdate(name: string, details: readonly PloegDetail[], { days, now, truncated = false, unread = 0 }: { days: number; now: string; truncated?: boolean; unread?: number }): ProjectUpdate {
  const since = new Date(Date.parse(now) - days * 86_400_000).toISOString();
  const update: ProjectUpdate = { name, days, since, until: now, done: [], asked: [], stopped: [], review: [], working: [], truncated, unread };
  for (const detail of details) {
    const { id, title, state, pullRequest, updatedAt } = detail.item;
    const entry = (note: string): UpdateEntry => ({ id, title: spaced(title), note });
    if (state === 'done') { if (Date.parse(pullRequest?.mergedAt ?? updatedAt) >= Date.parse(since)) update.done.push(entry(change(detail))); }
    else if (state === 'awaiting_review') update.review.push(entry(change(detail)));
    else if (state === 'needs_human' || state === 'stale') { const asks = question(detail); if (asks) update.asked.push(entry(asks)); else update.stopped.push(entry(whyStopped(detail))); }
    else if (state === 'queued' || state === 'leased') update.working.push(entry(''));
  }
  return update;
}
