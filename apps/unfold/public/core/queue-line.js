import { blockersOf } from './blockers.js';
import { budgetWaitOf } from './budget-wait.js';
import { language } from './language.js';
import { busyWith, roleWaitOf } from './role-wait.js';
import { heldByTracker } from './terms.js';
import { trackerOr } from './trackers.js';

const suffixes = { one: 'st', two: 'nd', few: 'rd', other: 'th' };
const ordinalRules = new Intl.PluralRules('en', { type: 'ordinal' });
const ordinal = count => language === 'nl' ? `${count}e` : `${count}${suffixes[ordinalRules.select(count)]}`;
const nameOf = task => `“${task.title || `Work Item ${task.workItemId}`}”`;

/**
 * Where a queued Work Item stands in its Team's line, as Unfold's server worked it out from Ploeg, or null when it waits
 * for another task, for budget or for something Unfold does not know.
 * @param {{ state?: string, queuePlace?: { place: number, ahead: { workItemId: string, title: string }[] } } | null | undefined} item
 */
export function queuePlaceOf(item) {
  return item?.state === 'queued' && item.queuePlace?.place > 0 && !blockersOf(item).length && !budgetWaitOf(item) ? item.queuePlace : null;
}

/** "Next in line" or "3rd in line"; empty when the place is not known. */
export function placeWord(item) {
  const line = queuePlaceOf(item);
  return !line ? '' : line.place === 1 ? 'Next in line' : `${ordinal(line.place)} in line`;
}

function startsFirst({ place, ahead }, name) {
  const unnamed = place - 1 - ahead.length;
  const names = [...ahead.map(name), ...(unnamed > 0 ? [`${unnamed} ${ahead.length ? 'other ' : ''}${unnamed === 1 ? 'task' : 'tasks'}`] : [])];
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `${list} ${place === 2 ? 'starts' : 'start'} first.`;
}

/** Whether known work of the same Team explains why a queued Work Item has not started. */
export const othersFirst = item => Boolean(queuePlaceOf(item) && (item.queuePlace.place > 1 || roleWaitOf(item)));

/** Says what a queued Work Item with a known place waits for; `name` words one task that comes before it. */
export function placeReason(item, name = nameOf) {
  const line = queuePlaceOf(item);
  if (!line) return '';
  if (line.place > 1) return startsFirst(line, name);
  const busy = roleWaitOf(item);
  return busy ? `The Team’s ${busy.role} works on ${busyWith(busy, name)} first.` : 'It starts when a worker of the Team is free.';
}

/** How a person lets a queued Work Item start sooner; empty for the first in line. */
export function placeAdvice(item) {
  if (!(queuePlaceOf(item)?.place > 1)) return '';
  return heldByTracker(item) ? `To let it start sooner, raise its priority in ${trackerOr(item.provider)}: the highest priority starts first, then the oldest.` : 'The highest priority starts first, then the oldest.';
}
