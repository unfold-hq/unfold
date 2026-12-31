import type { Calendar } from './calendar.ts';
import { statusKey, type Kind, type KindOf } from './statuses.ts';

/** One recorded move into a tracker status, oldest first. `gate` is empty when the status maps to no gate. Times are epoch microseconds. */
export interface FlowEntry { status: string; gate: string; at: number }

/** What `computeFlow` reads. Times are epoch microseconds, and null is a fact nobody reported. */
export interface FlowFacts {
  now: number;
  statuses: readonly FlowEntry[];
  trackerCreated: number | null;
  firstSeen: number;
  runsStarted: readonly number[];
  merge: number | null;
  release: number | null;
  production: { environment: string; at: number } | null;
  open: boolean;
  estimateSeconds: number | null;
  kindOf: KindOf;
  calendar: Calendar;
}

/** A length of time in elapsed and in working seconds. */
export interface FlowDuration { seconds: number; workingSeconds: number }

/** A measured stretch of a Work Item's life; `running` while it has not ended. */
export interface FlowSpan extends FlowDuration { running: boolean }

/** How long a Work Item took: a figure nobody can know yet is null, never 0. */
export interface Flow {
  leadTime: FlowSpan | null;
  cycleTime: FlowSpan | null;
  timeToStart: FlowSpan | null;
  blockedSeconds: number | null;
  blockedWorkingSeconds: number | null;
  timeToProduction: (FlowDuration & { environment: string }) | null;
  estimateSeconds: number | null;
}

type Interval = { key: string; kind: Kind; from: number; to: number };

function intervalsOf(entries: readonly FlowEntry[], now: number, kindOf: KindOf): Interval[] {
  const out: Interval[] = [];
  entries.forEach(({ status, gate, at }, index) => {
    const key = statusKey(status);
    if (key === '') return;
    const to = Math.max(at, entries[index + 1]?.at ?? now);
    const last = out.at(-1);
    if (last?.key === key) last.to = to;
    else out.push({ key, kind: kindOf(status, gate), from: at, to });
  });
  return out;
}

/** The flow figures of one Work Item (Ploeg ADR-0057); the same facts always give the same figures. */
export function computeFlow(facts: FlowFacts): Flow {
  const { calendar, now, release, merge } = facts;
  const length = (from: number, to: number): FlowDuration => ({ seconds: to > from ? Math.trunc((to - from) / 1_000_000) : 0, workingSeconds: calendar.workingSeconds(from, to) });
  const span = (from: number, to: number, running: boolean): FlowSpan => ({ ...length(from, Math.max(from, to)), running });
  const intervals = intervalsOf(facts.statuses, now, facts.kindOf);
  const blocked = intervals.filter(({ kind }) => kind === 'blocked').map(({ from, to }) => length(from, to));
  const total = (key: keyof FlowDuration) => intervals.length ? blocked.reduce((sum, time) => sum + time[key], 0) : null;
  const created = facts.trackerCreated ?? facts.firstSeen;
  const starts = [intervals.find(({ kind }) => kind === 'active')?.from, ...facts.runsStarted].filter(at => at !== undefined);
  const started = starts.length ? Math.min(...starts) : null;
  const finished = release ?? merge;
  return {
    leadTime: release !== null || facts.open ? span(created, release ?? now, release === null) : null,
    cycleTime: started !== null && (finished !== null || facts.open) ? span(started, finished ?? now, finished === null) : null,
    timeToStart: started !== null ? span(created, started, false) : facts.open ? span(created, now, true) : null,
    blockedSeconds: total('seconds'), blockedWorkingSeconds: total('workingSeconds'),
    timeToProduction: merge !== null && facts.production ? { environment: facts.production.environment, ...length(merge, facts.production.at) } : null,
    estimateSeconds: facts.estimateSeconds,
  };
}
