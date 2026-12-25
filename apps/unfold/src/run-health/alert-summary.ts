import { economicsPageBound, economicsWindows, readInsightsFacts, type EconomicsWindow, type FactsReach, type FactsSource } from '../delivery-economics.ts';
import { alertRule } from '../../public/core/course-alert.js';
import type { CorrectionStore } from '../corrections/store.ts';
import type { CourseAlert, CourseAlertStore } from './alert-store.ts';

/** One way agents went wrong in a window: how often it called a person, what people said about it, what a Team can change, and the latest Work Item it happened on. */
export type CourseProblemSummary = { problem: string; title: string; prevent: string; alerts: number; right: number; fine: number; latest: { workItemId: string; title: string; at: string } };
/**
 * The alerts about running agents in one window, the most frequent problem first. `unanswered` is how many nobody
 * judged, `unnoticed` how many Runs a person corrected although nobody was called for them.
 */
export type CourseAlertSummary = { demo: false; window: EconomicsWindow; since: string; until: string; alerts: number; runs: number; right: number; fine: number; unanswered: number; unnoticed: number; problems: CourseProblemSummary[]; truncated: boolean };
/** The demo answer: its Runs are samples, so nobody was called. */
export type DemoCourseAlertSummary = { demo: true; window: EconomicsWindow };

const said = (alerts: readonly CourseAlert[], verdict: CourseAlert['verdict']) => alerts.filter(alert => alert.verdict === verdict).length;

type Corrected = { runId: string; workItemId: string };

/** Counts the alerts per problem and the corrections nobody was called for, for the Work Items in `titles` only. `alerts` runs from the latest to the oldest. */
export function summarizeCourseAlerts(alerts: readonly CourseAlert[], corrected: readonly Corrected[], titles: ReadonlyMap<string, string>): Omit<CourseAlertSummary, 'demo' | 'window' | 'since' | 'until' | 'truncated'> {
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

/**
 * Reads what went wrong with running agents inside the window, for whoever leads the Team (Unfold ADR 0081). Only the
 * Teams in `teams` and the Work Items `reaches` accepts count, checked against Ploeg's delivery facts, which also name
 * the Work Items. Without an alert or a correction it asks Ploeg nothing.
 */
export async function readCourseAlertSummary({ alerts: raised, corrections }: { alerts: Pick<CourseAlertStore, 'since'>; corrections: Pick<CorrectionStore, 'since'> }, source: FactsSource, { window, teams, reaches, now = Date.now(), fresh = false, maxPages = economicsPageBound }: { window: EconomicsWindow; teams: readonly string[]; reaches?: FactsReach; now?: number; fresh?: boolean; maxPages?: number }): Promise<CourseAlertSummary> {
  const since = now - economicsWindows[window];
  const span = { demo: false as const, window, since: new Date(since).toISOString(), until: new Date(now).toISOString() };
  const alerts = raised.since(span.since).filter(alert => teams.includes(alert.team));
  const corrected = corrections.since(span.since).filter(correction => teams.includes(correction.team));
  if (!alerts.length && !corrected.length) return { ...span, ...summarizeCourseAlerts([], [], new Map()), truncated: false };
  const { facts, truncated } = await readInsightsFacts(source, { window, teams, reaches, now, fresh, maxPages });
  return { ...span, ...summarizeCourseAlerts(alerts, corrected, new Map(facts.map(({ workItem }) => [workItem.id, workItem.title]))), truncated };
}
