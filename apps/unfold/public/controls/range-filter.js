import { cursorAbove } from '../core/ploeg-numbers.js';

/** How many older pages a list loads by itself to reach the start of a time range before it asks the person. */
export const autoPages = 20;

const moment = value => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };

/**
 * The stretch of time a Run covers: from its start to its finish, or to `now` while it runs or waits. A Run with no
 * time at all is placed at `now`, where a waiting Run belongs.
 * @param {{ startedAt?: string|null, finishedAt?: string|null }} run
 * @param {number} now
 * @returns {{ start: number, end: number }}
 */
export function runSpan(run, now) {
  const finished = moment(run?.finishedAt);
  const start = moment(run?.startedAt) ?? finished ?? now;
  return { start, end: finished ?? now };
}

/** The moment of an audit event, or null when Ploeg did not report one. */
export const eventMoment = entry => moment(entry?.at);

/** Whether a Run worked at any time inside a resolved range. */
export const runInRange = (run, range, now) => { const { start, end } = runSpan(run, now); return start <= range.to && end >= range.from; };

/** Whether an event happened inside a resolved range. An event without a moment is kept, so nothing goes missing silently. */
export const eventInRange = (entry, range) => { const at = eventMoment(entry); return at === null || (at >= range.from && at <= range.to); };

/**
 * Whether a newest-first list has loaded far enough back to show everything in a range: true once the oldest item
 * loaded starts before the range does, or when there is nothing older.
 * @param {object[]|null} items The items loaded so far, newest first by id.
 * @param {(item: object) => number|null} startOf When an item starts.
 * @param {{ from: number }} range
 * @param {boolean} more Whether an older page exists.
 */
export function reachesStart(items, startOf, range, more) {
  if (!more) return true;
  const starts = (items ?? []).map(startOf).filter(value => value !== null);
  return starts.length > 0 && Math.min(...starts) < range.from;
}

/** How long ago a range must end before a list starts at that end instead of at the newest item. */
const pastEnd = 60_000;

/** The `until` time at which a newest-first list for this range starts, or null when the range reaches the present. */
export const listStart = (range, now) => range && range.to < now - pastEnd ? new Date(range.to).toISOString() : null;

/**
 * Whether the items loaded reach the end of a range, so that loading older pages is enough to show all of it. When
 * they do not, the list has to start again at `listStart`.
 * @param {object[]|null} items The items loaded so far, newest first by id.
 * @param {string|null} until Where that list started, or null for the newest item.
 * @param {(item: object) => number|null} startOf When an item starts.
 * @param {{ from: number, to: number }} range
 * @param {boolean} more Whether an older page exists.
 * @param {number} now
 */
export function reachesEnd(items, until, startOf, range, more, now) {
  if (!items) return false;
  const wanted = listStart(range, now);
  if (until && (!wanted || Date.parse(wanted) > Date.parse(until))) return false;
  if (!wanted || !more || wanted === until) return true;
  const starts = items.map(startOf).filter(value => value !== null);
  return starts.length > 0 && Math.min(...starts) <= range.to;
}

/** The `before` cursor that reads the top of a list again without searching for its time. */
export const topCursor = items => cursorAbove((items ?? []).map(item => item.id));
