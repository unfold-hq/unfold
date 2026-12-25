import { plural } from '../../public/core/format.js';
import { waitedFor, type WaitingWork } from './late-work.ts';
import { morningOf } from './mornings.ts';
import { refuse, validTimeZone } from './preferences.ts';
import { routed, workItemRoute, type NotificationMessage } from './triggers.ts';

/** A person who is away: `until` is the first day they are back (`YYYY-MM-DD`) where they are, in `timeZone`. */
export type Away = { until: string; timeZone: string };

/** The hour of the first day back from which a person is told again. */
export const backHour = 8;
/** The most days ahead a first day back may lie. */
export const mostAwayDays = 366;
const dayMs = 86_400_000;
const maxNamed = 5;
const today = (at: number, timeZone: string) => morningOf(at, timeZone, 0)!.date;

/** Whether the person is away at `at`: until eight in the morning of their first day back. */
export function isAway(away: Away | undefined, at: number): boolean {
  if (!away) return false;
  const date = today(at, away.timeZone);
  return date < away.until || (date === away.until && morningOf(at, away.timeZone, backHour) === null);
}

/** Reads the body of an away period. Refuses a day that is no date, today or earlier, or more than a year ahead, and an unknown time zone. */
export function parseAway(raw: unknown, at: number): Away {
  const { until, timeZone } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (!validTimeZone(timeZone)) return refuse(400, 'notify_time_zone', 'Choose a time zone such as Europe/Amsterdam.');
  const moment = typeof until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(until) ? Date.parse(`${until}T00:00:00Z`) : Number.NaN;
  const real = !Number.isNaN(moment) && new Date(moment).toISOString().slice(0, 10) === until;
  if (!real || String(until) <= today(at, timeZone) || moment - at > mostAwayDays * dayMs) return refuse(400, 'notify_away', 'Choose your first day back: a day after today, at most a year ahead.');
  return { until: String(until), timeZone };
}

/** The one notice of the first morning back: what waits now, the longest wait first, and that notices go on. `news` counts what is new about the person's own reports. */
export function backMessage(work: readonly WaitingWork[], news: number, until: string, now: number, baseUrl?: string): NotificationMessage {
  const waiting = [...work].sort((one, other) => one.since.localeCompare(other.since));
  const more = waiting.length - maxNamed;
  return {
    trigger: 'late_work', title: `Welcome back: ${waiting.length ? `${plural(waiting.length, 'piece of work waits', 'pieces of work wait')} in your Teams` : 'nothing waits'}`,
    body: [...waiting.slice(0, maxNamed).map(item => waitedFor(item, now)), ...(more > 0 ? [`and ${more} more`] : []), ...(news ? [`${plural(news, 'answer')} to what you reported`] : []), 'You get your notices again from now on.'].join('\n'),
    ...routed(baseUrl, waiting.length === 1 ? workItemRoute(waiting[0].id) : 'now'), tag: `back-${until}`,
  };
}
