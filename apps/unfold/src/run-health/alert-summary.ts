import { economicsPageBound, economicsWindows, readInsightsFacts, type EconomicsWindow, type FactsReach, type FactsSource } from '../delivery-economics.ts';
import { alertRule } from '../../public/core/course-alert.js';
import type { CorrectionStore } from '../corrections/store.ts';
import { retentionDays } from '../notify/service.ts';
import type { Told } from '../notify/store.ts';
import type { CourseAlert, CourseAlertStore } from './alert-store.ts';
import { watchLimits } from './alerts.ts';

/** One way agents went wrong in a window: how often it called a person, what people said about it, what a Team can change, and the latest Work Item it happened on. */
export type CourseProblemSummary = { problem: string; title: string; prevent: string; alerts: number; right: number; fine: number; latest: { workItemId: string; title: string; at: string } };
/**
 * The alerts about running agents in one window, the most frequent problem first. `unanswered` is how many nobody
 * judged, `unnoticed` how many Runs a person corrected although nobody was called for them, and `untold` how many Runs
 * went off course since `untoldSince` without anybody having asked for a notice: notices are kept shorter than alerts.
 */
export type CourseAlertSummary = { demo: false; window: EconomicsWindow; since: string; until: string; alerts: number; runs: number; right: number; fine: number; unanswered: number; unnoticed: number; untold: number; untoldSince: string; problems: CourseProblemSummary[]; truncated: boolean };
/** The demo answer: its Runs are samples, so nobody was called. */
export type DemoCourseAlertSummary = { demo: true; window: EconomicsWindow };

const said = (alerts: readonly CourseAlert[], verdict: CourseAlert['verdict']) => alerts.filter(alert => alert.verdict === verdict).length;

type Corrected = { runId: string; workItemId: string };

/** Counts the alerts per problem and the corrections nobody was called for, for the Work Items in `titles` only. `alerts` runs from the latest to the oldest. */
export function summarizeCourseAlerts(alerts: readonly CourseAlert[], corrected: readonly Corrected[], titles: ReadonlyMap<string, string>): Omit<CourseAlertSummary, 'demo' | 'window' | 'since' | 'until' | 'untold' | 'untoldSince' | 'truncated'> {
  const reached = alerts.filter(alert => titles.has(alert.workItemId));
  const problems = [...new Set(reached.map(alert => alert.problem))].map(problem => {
    const of = reached.filter(alert => alert.problem === problem);
    const [latest] = of as [CourseAlert, ...CourseAlert[]];
    const rule = alertRule(problem);
    return {
      problem, title: rule?.title ?? problem, prevent: rule?.prevent ?? '', alerts: of.length, right: said(of, 'right'), fine: said(of, 'fine'),
      latest: { workItemId: latest.workItemId, title: titles.get(latest.workItemId)!, at: latest.raisedAt },
    };
  });
  const noticed = new Set(reached.map(alert => alert.runId));
  return {
    alerts: reached.length, runs: noticed.size, right: said(reached, 'right'), fine: said(reached, 'fine'), unanswered: said(reached, null),
    unnoticed: new Set(corrected.filter(entry => titles.has(entry.workItemId) && !noticed.has(entry.runId)).map(entry => entry.runId)).size,
    problems: problems.sort((a, b) => b.alerts - a.alerts || a.title.localeCompare(b.title)),
  };
}

/** Counts the Runs in `titles` that went off course between `from` and `to` while nobody had asked for a notice. `alerts` runs from the latest to the oldest. */
export function untoldRuns(alerts: readonly CourseAlert[], titles: ReadonlyMap<string, string>, told: ReadonlyMap<string, Told>, { from, to }: { from: string; to: string }): number {
  const first = new Map(alerts.filter(alert => titles.has(alert.workItemId)).map(alert => [alert.runId, alert.raisedAt]));
  return [...first].filter(([runId, at]) => at >= from && at <= to && !told.has(runId)).length;
}

/**
 * Reads what went wrong with running agents inside the window, for whoever leads the Team (Unfold ADR 0081). Only the
 * Teams in `teams` and the Work Items `reaches` accepts count, checked against Ploeg's delivery facts, which also name
 * the Work Items. Without an alert or a correction it asks Ploeg nothing.
 */
export async function readCourseAlertSummary({ alerts: raised, corrections, told }: { alerts: Pick<CourseAlertStore, 'since'>; corrections: Pick<CorrectionStore, 'since'>; told: (since: string) => ReadonlyMap<string, Told> }, source: FactsSource, { window, teams, reaches, now = Date.now(), fresh = false, maxPages = economicsPageBound }: { window: EconomicsWindow; teams: readonly string[]; reaches?: FactsReach; now?: number; fresh?: boolean; maxPages?: number }): Promise<CourseAlertSummary> {
  const since = now - economicsWindows[window];
  const span = { demo: false as const, window, since: new Date(since).toISOString(), until: new Date(now).toISOString() };
  const alerts = raised.since(span.since).filter(alert => teams.includes(alert.team));
  const corrected = corrections.since(span.since).filter(correction => teams.includes(correction.team));
  const kept = { from: new Date(Math.max(since, now - retentionDays * 86_400_000)).toISOString(), to: new Date(now - watchLimits.noticeMs).toISOString() };
  if (!alerts.length && !corrected.length) return { ...span, ...summarizeCourseAlerts([], [], new Map()), untold: 0, untoldSince: kept.from, truncated: false };
  const { facts, truncated } = await readInsightsFacts(source, { window, teams, reaches, now, fresh, maxPages });
  const titles = new Map(facts.map(({ workItem }) => [workItem.id, workItem.title]));
  return { ...span, ...summarizeCourseAlerts(alerts, corrected, titles), untold: untoldRuns(alerts, titles, told(kept.from), kept), untoldSince: kept.from, truncated };
}
