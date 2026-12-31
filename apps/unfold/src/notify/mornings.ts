/**
 * The date (`2026-12-21`) and weekday (`Mon`) in `timeZone` once it is `hour` there, and null earlier on that day, for a
 * notice that comes in the morning of the person who gets it.
 */
export function morningOf(at: number, timeZone: string, hour: number): { date: string; weekday: string } | null {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(part => [part.type, part.value]));
  return Number(parts.hour) < hour ? null : { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday };
}
