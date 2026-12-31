import { accountParts } from '../public/core/writer-account.js';
import { taskOf, type PloegDetail, type PloegRun, type PloegState } from './ploeg.ts';

/** The days an update can look back over, and the days it looks back over when nobody chose. */
export const updateDays = Object.freeze({ least: 1, most: 31, usual: 7 });
/** The most Work Items one update reads, newest first. */
export const updateReads = 60;

/** One Work Item in an update: its title, and in `note` what a person outside the team needs to know about it, or nothing. */
export type UpdateEntry = { id: string; title: string; note: string };
/**
 * What there is to tell about a project to somebody outside it: what was done and what was taken out again in the last `days`, and what now waits for
 * an answer, stands still, is being checked or is in progress. It carries no price, repository, link or account name.
 */
export type ProjectUpdate = { name: string; days: number; since: string; until: string; done: UpdateEntry[]; undone: UpdateEntry[]; asked: UpdateEntry[]; stopped: UpdateEntry[]; review: UpdateEntry[]; working: UpdateEntry[]; truncated: boolean; unread: number };

const newestFirst = (a: PloegRun, b: PloegRun) => Number(b.id) - Number(a.id);
const spaced = (text: string) => text.replace(/\s+/g, ' ').trim();

const byAPerson = ({ ownWork }: PloegDetail['item']) => Boolean(ownWork && !ownWork.handedOverAt);

function change(detail: PloegDetail): string {
  if (byAPerson(detail.item)) return '';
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

const pullRequestKey = ({ item }: PloegDetail, number: number | null | undefined) => `${item.target?.owner}/${item.target?.repo}#${number}`;

/** Every Work Item whose own change took another one out again, by the pull request that did it. */
function undoings(details: readonly PloegDetail[]): Map<string, PloegDetail> {
  const undoing = new Set(details.filter(detail => detail.revertedBy).map(detail => pullRequestKey(detail, detail.revertedBy!.number)));
  return new Map(details.map(detail => [pullRequestKey(detail, detail.item.pullRequest?.number), detail] as const).filter(([key]) => undoing.has(key)));
}

const furthestFirst: PloegState[] = ['done', 'awaiting_review', 'leased', 'queued', 'needs_human', 'stale'];
const behind = ({ item }: PloegDetail) => { const place = furthestFirst.indexOf(item.state); return place < 0 ? furthestFirst.length : place; };

/** One Work Item per task: of the versions several agents make, the one that is furthest, in the place of the first of them. */
function perTask(details: readonly PloegDetail[]): PloegDetail[] {
  const tasks = new Map<string, PloegDetail>();
  for (const detail of details) {
    const held = tasks.get(taskOf(detail.item));
    if (!held || behind(detail) < behind(held)) tasks.set(taskOf(detail.item), detail);
  }
  return [...tasks.values()];
}

/** Sorts what Ploeg says about a project's Work Items into an update over the `days` before `now`. Work that was withdrawn or only proposed stays out, and a task that several agents build is told once. Work a person does themselves is in progress, also between two reviews. A change that was taken out again is told once, under its own title, with what the work that took it out reported. */
export function projectUpdate(name: string, details: readonly PloegDetail[], { days, now, truncated = false, unread = 0 }: { days: number; now: string; truncated?: boolean; unread?: number }): ProjectUpdate {
  const since = new Date(Date.parse(now) - days * 86_400_000).toISOString();
  const update: ProjectUpdate = { name, days, since, until: now, done: [], undone: [], asked: [], stopped: [], review: [], working: [], truncated, unread };
  const undoing = undoings(details);
  const inPeriod = (at: string) => Date.parse(at) >= Date.parse(since);
  for (const detail of perTask(details)) {
    const { id, title, state, pullRequest, updatedAt } = detail.item;
    const entry = (note: string): UpdateEntry => ({ id, title: spaced(title), note });
    if (state === 'done' && detail.revertedBy) {
      const by = undoing.get(pullRequestKey(detail, detail.revertedBy.number));
      if (inPeriod(detail.revertedBy.mergedAt ?? updatedAt)) update.undone.push(entry(by ? change(by) : ''));
    }
    else if (state === 'done') { if (inPeriod(pullRequest?.mergedAt ?? updatedAt) && !undoing.has(pullRequestKey(detail, pullRequest?.number))) update.done.push(entry(change(detail))); }
    else if (byAPerson(detail.item) && state === 'needs_human') update.working.push(entry(''));
    else if (state === 'awaiting_review') update.review.push(entry(change(detail)));
    else if (state === 'needs_human' || state === 'stale') { const asks = question(detail); if (asks) update.asked.push(entry(asks)); else update.stopped.push(entry(whyStopped(detail))); }
    else if (state === 'queued' || state === 'leased') update.working.push(entry(''));
  }
  return update;
}
