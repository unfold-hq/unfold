import { heldByTracker } from './terms.js';
import { trackerOf, trackerOr } from './trackers.js';

const urgentRank = 4;
const ranked = value => Number.isSafeInteger(value) && value > 0;

/**
 * The tracker's own word for a Work Item's priority. Ploeg holds a rank where a higher number is more urgent, whatever
 * way the tracker counts: ClickUp's 1 is 4 at Ploeg, and reads "urgent". Empty when the tracker set none.
 */
export function priorityWord(item) {
  if (!ranked(item?.priority)) return '';
  const scale = trackerOf(item.provider)?.priorities;
  const names = scale?.names ?? [];
  return names[scale?.oneIsHighest ? names.length - item.priority : item.priority] || `level ${item.priority}`;
}

/** Whether a person marked the task urgent, or higher, in its tracker. */
export const isUrgent = item => ranked(item?.priority) && item.priority >= urgentRank;

/** Sorts urgent Work Items before the others and leaves the rest to the next comparison. */
export const urgentFirst = (a, b) => Number(isUrgent(b)) - Number(isUrgent(a));

/** Where a person set the priority, "set in ClickUp", or '' for work that only Ploeg holds. */
export const prioritySource = item => heldByTracker(item) ? `set in ${trackerOr(item.provider)}` : '';

/** The words of the chip on an urgent Work Item, or null for any other. */
export function urgentChip(item) {
  if (!isUrgent(item)) return null;
  const word = priorityWord(item);
  const source = prioritySource(item);
  return { label: /^level \d+$/.test(word) ? 'Urgent' : `${word.charAt(0).toUpperCase()}${word.slice(1)}`, tone: 'severe', ...(source ? { title: `Priority ${source}` } : {}) };
}
