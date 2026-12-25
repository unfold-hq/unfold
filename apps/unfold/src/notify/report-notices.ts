import type { User } from '../types.ts';
import { noticeTitle, routed, type NotificationMessage } from './triggers.ts';

/** A report an administrator still has to act on: who made it, since when it waits and whether it stops that person. */
export type WaitingReport = { id: string; title: string; reporterId: string; since: string; blocks: boolean };
/**
 * What happened to a report that its reporter has not seen: somebody `answered` it or asks a `question`, the work on it
 * is over and only the reporter can `check` it, or it is `done`, live in the version that runs (`shipped`), `declined`
 * or `closed` without more.
 */
export type ReportNewsKind = 'answered' | 'question' | 'check' | 'done' | 'shipped' | 'declined' | 'closed';
/** One piece of news about a person's own report, and since when it is true. */
export type ReportNews = { id: string; title: string; kind: ReportNewsKind; at: string };
/** What the notifier reads from Unfold's reports. */
export type NotifyReports = { waiting(): WaitingReport[]; news(user: User): ReportNews[] };

/** How long a report may wait before the administrators are told although it stops nobody. */
export const lateAfterMs = 86_400_000;
const maxNamed = 3;

const newsHeadlines: Record<ReportNewsKind, string> = {
  answered: 'Your report has an answer',
  question: 'There is a question about your report',
  check: 'Is it there now?',
  done: 'What you reported is done',
  shipped: 'What you reported is fixed and live',
  declined: 'What you reported will not happen',
  closed: 'Your report was closed',
};

/** The route that opens the person's own reports with this one in view. */
export const ownReportRoute = (id: string) => `your-reports/${encodeURIComponent(id)}`;
const deskRoute = (id: string) => `reports/${encodeURIComponent(id)}`;

/** Whether a report has waited so long that the administrators hear of it. */
export const isLate = (report: WaitingReport, now: number): boolean => now - Date.parse(report.since) >= lateAfterMs;

/** The notice to an administrator that somebody cannot go on and reported it. It interrupts, as an agent's question does. */
export function blockedReportMessage(report: WaitingReport, baseUrl?: string): NotificationMessage {
  return { trigger: 'report', title: 'Somebody is stuck and reported it', body: noticeTitle(report.title), ...routed(baseUrl, deskRoute(report.id)), tag: `report-${report.id}`, urgent: true, subject: { kind: 'report', id: report.id } };
}

/** The one notice a day to an administrator about every report that waits longer than a day, the longest wait first. */
export function lateReportsMessage(reports: readonly WaitingReport[], baseUrl?: string): NotificationMessage {
  const more = reports.length - maxNamed;
  return {
    trigger: 'report', title: reports.length === 1 ? 'A report waits longer than a day for an answer' : `${reports.length} reports wait longer than a day for an answer`,
    body: [...reports.slice(0, maxNamed).map(report => noticeTitle(report.title)), ...(more > 0 ? [`and ${more} more`] : [])].join('\n'),
    ...routed(baseUrl, reports.length === 1 ? deskRoute(reports[0].id) : 'reports'), tag: 'reports-late', subject: { kind: 'late-reports' },
  };
}

/** The notice to a reporter about their own report: what happened, their own title, and a link to their reports. The answer itself stays in Unfold. */
export function ownReportMessage(news: ReportNews, baseUrl?: string): NotificationMessage {
  return { trigger: 'report', title: newsHeadlines[news.kind], body: noticeTitle(news.title), ...routed(baseUrl, ownReportRoute(news.id)), tag: `my-report-${news.id}`, about: 'own_report', subject: { kind: 'own-report', id: news.id, news: news.kind } };
}
