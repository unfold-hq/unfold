import { trackerName } from './trackers.js';

/**
 * The tracker tasks a queued Work Item waits for, as Ploeg last read them from the tracker (Ploeg ADR-0123). While it
 * lists one, no Run starts, however many workers are free.
 * @param {{ state?: string, waitingFor?: { externalId: string, title: string, workItemId: string | null }[] } | null | undefined} item
 */
export function blockersOf(item) {
  return item?.state === 'queued' && Array.isArray(item.waitingFor) ? item.waitingFor : [];
}

const nameOf = blocker => blocker.title ? `“${blocker.title}”` : `task ${blocker.externalId}`;

/** Names what a queued Work Item waits for, such as “Collect the details” and 2 other tasks; empty when it waits for no task. */
export function blockerNames(item) {
  const [first, ...rest] = blockersOf(item);
  if (!first) return '';
  return rest.length ? `${nameOf(first)} and ${rest.length === 1 ? '1 other task' : `${rest.length} other tasks`}` : nameOf(first);
}

/** Says when a Work Item that waits for another task starts; empty when it waits for no task. */
export function blockedSentence(item) {
  const names = blockerNames(item);
  const many = blockersOf(item).length > 1;
  return names ? `It starts when ${names} ${many ? 'are' : 'is'} done in ${trackerName(item.provider) || 'the tracker'}.` : '';
}
