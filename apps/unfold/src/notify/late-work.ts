import { plural } from '../../public/core/format.js';
import { morningOf } from './mornings.ts';
import { noticeTitle, routed, workItemRoute, type NotificationMessage } from './triggers.ts';

/** A Work Item that waits for a person, with the moment it last changed. */
export type WaitingWork = { id: string; title: string; state: 'awaiting_review' | 'needs_human' | 'stale'; since: string };

const dayMs = 24 * 60 * 60 * 1000;
const reminderHour = 9;
const maxNamed = 3;
const freeDays = new Set(['Sat', 'Sun']);
const waitsFor: Record<WaitingWork['state'], string> = { awaiting_review: 'for a review', needs_human: 'for an answer or a decision', stale: 'because agents kept failing' };

/** One line of a notice about work that waits: its title, for what and, from a day on, how many days. */
export function waitedFor(item: WaitingWork, now: number): string {
  const days = Math.floor((now - Date.parse(item.since)) / dayMs);
  return `${noticeTitle(item.title)}: ${days ? plural(days, 'day') : 'waits'} ${waitsFor[item.state]}`;
}

/** The date of this working day in `timeZone` once it is nine in the morning there, and null at any other moment. */
export function reminderDue(at: number, timeZone: string): string | null {
  const morning = morningOf(at, timeZone, reminderHour);
  return morning && !freeDays.has(morning.weekday) ? morning.date : null;
}

/**
 * The one notice of a working day about work that waited longer than a day for a person, the longest wait first. The
 * notice of the moment itself is sent once, so without this one work that nobody picked up then would wait unseen.
 * Null when nothing waits that long.
 */
export function lateWorkMessage(work: readonly WaitingWork[], date: string, now: number, baseUrl?: string): NotificationMessage | null {
  const waited = (item: WaitingWork) => now - Date.parse(item.since);
  const late = work.filter(item => waited(item) >= dayMs).sort((a, b) => waited(b) - waited(a));
  if (!late.length) return null;
  const more = late.length - maxNamed;
  return {
    trigger: 'late_work', title: late.length === 1 ? 'A piece of work waits longer than a day' : `${late.length} pieces of work wait longer than a day`,
    body: [...late.slice(0, maxNamed).map(item => waitedFor(item, now)), ...(more > 0 ? [`and ${more} more`] : [])].join('\n'),
    ...routed(baseUrl, late.length === 1 ? workItemRoute(late[0].id) : 'now'), tag: `late-work-${date}`,
  };
}
