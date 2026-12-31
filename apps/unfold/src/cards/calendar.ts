/** One team's working calendar as configuration writes it; every field is optional and falls back to `DEFAULT_HOURS`. Mirrors Ploeg's `flow.Hours`. */
export interface Hours {
  timezone?: string;
  days?: readonly string[] | null;
  start?: string;
  end?: string;
  holidays?: readonly string[] | null;
}

/** The calendar of a team that configures none: Monday to Friday, 09:00 to 17:00 in Europe/Amsterdam, without holidays. */
export const DEFAULT_HOURS: Readonly<{ timezone: string; days: readonly string[]; start: string; end: string }> = Object.freeze({
  timezone: 'Europe/Amsterdam',
  days: Object.freeze(['mon', 'tue', 'wed', 'thu', 'fri']),
  start: '09:00',
  end: '17:00',
});

/** The most holidays one calendar may list. */
export const MAX_HOLIDAYS = 1000;

const WEEKDAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const OFFSET_CACHE_LIMIT = 50000;

interface Zone {
  name: string;
  utc: boolean;
  format: Intl.DateTimeFormat;
  offsets: Map<number, number>;
}

const zones = new Map<string, Zone>();

function loadZone(name: string): Zone | null {
  const cached = zones.get(name);
  if (cached) return cached;
  if (name === 'Local' || !/^[A-Za-z]/.test(name)) return null;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-US', { timeZone: name, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  } catch {
    return null;
  }
  const zone: Zone = { name, utc: format.resolvedOptions().timeZone === 'UTC', format, offsets: new Map() };
  zones.set(name, zone);
  return zone;
}

const ZONE_UTC = loadZone('UTC')!;

function utcWall(year: number, month: number, day: number, hour: number, minute: number, second: number): number {
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, day);
  at.setUTCHours(hour, minute, second, 0);
  return at.getTime();
}

function offsetAt(zone: Zone, at: number): number {
  if (zone.utc) return 0;
  const whole = Math.floor(at / 1000) * 1000;
  const cached = zone.offsets.get(whole);
  if (cached !== undefined) return cached;
  const parts: Record<string, number> = {};
  for (const part of zone.format.formatToParts(whole)) if (part.type !== 'literal') parts[part.type] = Number(part.value);
  const offset = utcWall(parts.year!, parts.month!, parts.day!, parts.hour!, parts.minute!, parts.second!) - whole;
  if (zone.offsets.size >= OFFSET_CACHE_LIMIT) zone.offsets.clear();
  zone.offsets.set(whole, offset);
  return offset;
}

function wallClock(zone: Zone, year: number, month: number, day: number, hour: number, minute: number): number {
  const local = utcWall(year, month, day, hour, minute, 0);
  return (local - offsetAt(zone, local - offsetAt(zone, local))) * 1000;
}

function localDate(zone: Zone, at: number): { year: number; month: number; day: number; weekday: number } {
  const ms = Math.floor(at / 1000);
  const local = new Date(ms + offsetAt(zone, ms));
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate(), weekday: local.getUTCDay() };
}

function civil(year: number, month: number, day: number): number {
  return year * 10000 + month * 100 + day;
}

function clock(text: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(text);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) throw new Error(`${JSON.stringify(text)} is not HH:MM`);
  return Number(match[1]) * 60 + Number(match[2]);
}

function holidayKey(text: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > new Date(utcWall(year, month + 1, 0, 0, 0, 0)).getUTCDate()) return null;
  return civil(year, month, day);
}

/** Counts working time: the seconds of a span inside the working hours of a working day that is not a holiday, in its zone. Build one with `newCalendar`; `new Calendar()` is Go's zero value, which counts nothing. */
export class Calendar {
  readonly #zone: Zone | null;
  readonly #days: readonly boolean[];
  readonly #start: number;
  readonly #end: number;
  readonly #holidays: ReadonlySet<number>;

  /** Wraps validated parts; prefer `newCalendar`. Without arguments it is the zero calendar. */
  constructor(parts?: { zone: string; days: readonly boolean[]; start: number; end: number; holidays: ReadonlySet<number> }) {
    this.#zone = parts ? loadZone(parts.zone) : null;
    this.#days = parts ? [...parts.days] : [false, false, false, false, false, false, false];
    this.#start = parts?.start ?? 0;
    this.#end = parts?.end ?? 0;
    this.#holidays = new Set(parts?.holidays ?? []);
  }

  /** Whole seconds between `from` and `to` in working hours, 0 when `to` is not after `from`. A day's hours are the wall-clock hours of its own date, so a daylight saving change inside them shortens or lengthens that day by the real elapsed time. */
  workingSeconds(from: number, to: number): number {
    const zone = this.#zone;
    const start = from;
    const stop = to;
    if (zone === null || !(stop > start)) return 0;
    let { year, month, day } = localDate(zone, start);
    let total = 0;
    for (;;) {
      const dayStart = wallClock(zone, year, month, day, 0, 0);
      if (!(dayStart < stop)) break;
      if (this.#days[localDate(zone, dayStart).weekday] && !this.#holidays.has(civil(year, month, day))) {
        let open = wallClock(zone, year, month, day, Math.trunc(this.#start / 60), this.#start % 60);
        let shut = wallClock(zone, year, month, day, Math.trunc(this.#end / 60), this.#end % 60);
        if (open < start) open = start;
        if (shut > stop) shut = stop;
        if (shut > open) total += shut - open;
      }
      const next = localDate(zone, wallClock(zone, year, month, day + 1, 0, 0));
      if (civil(next.year, next.month, next.day) > civil(year, month, day)) ({ year, month, day } = next);
      else ({ year, month, day } = localDate(ZONE_UTC, utcWall(year, month, day + 1, 0, 0, 0) * 1000));
    }
    return Math.trunc(total / 1_000_000);
  }
}

/** Validates `hours`, fills what it leaves out from `DEFAULT_HOURS` and builds its calendar; throws with Ploeg's message when invalid. */
export function newCalendar(hours: Hours = {}): Calendar {
  const timezone = hours.timezone || DEFAULT_HOURS.timezone;
  const days = hours.days ?? DEFAULT_HOURS.days;
  const start = hours.start || DEFAULT_HOURS.start;
  const end = hours.end || DEFAULT_HOURS.end;
  const holidays = hours.holidays ?? [];
  if (loadZone(timezone) === null) throw new Error(`timezone ${JSON.stringify(timezone)} is not an IANA zone name`);
  if (days.length === 0) throw new Error('days: name at least one working day');
  const working = [false, false, false, false, false, false, false];
  for (const name of days) {
    const weekday = (WEEKDAY_NAMES as readonly string[]).indexOf(name);
    if (weekday < 0) throw new Error(`days: ${JSON.stringify(name)} is not one of mon, tue, wed, thu, fri, sat, sun`);
    if (working[weekday]) throw new Error(`days: ${JSON.stringify(name)} is listed twice`);
    working[weekday] = true;
  }
  let open: number;
  let shut: number;
  try {
    open = clock(start);
  } catch (error) {
    throw new Error(`start: ${(error as Error).message}`);
  }
  try {
    shut = clock(end);
  } catch (error) {
    throw new Error(`end: ${(error as Error).message}`);
  }
  if (open >= shut) throw new Error(`start ${start} must come before end ${end}`);
  if (holidays.length > MAX_HOLIDAYS) throw new Error(`holidays: at most ${MAX_HOLIDAYS} dates, got ${holidays.length}`);
  const keys = new Set<number>();
  for (const date of holidays) {
    const key = holidayKey(date);
    if (key === null) throw new Error(`holidays: ${JSON.stringify(date)} is not a YYYY-MM-DD date`);
    if (keys.has(key)) throw new Error(`holidays: ${JSON.stringify(date)} is listed twice`);
    keys.add(key);
  }
  return new Calendar({ zone: timezone, days: working, start: open, end: shut, holidays: keys });
}
