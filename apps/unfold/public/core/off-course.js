import { escape } from './dom.js';
import { compactDuration, dateTime } from './format.js';
const secondsSince = (since, now) => { const at = Date.parse(since ?? ''); return Number.isFinite(at) ? Math.max(0, (now - at) / 1000) : null; };
const people = many => `${many}\u00a0${many === 1 ? 'person' : 'people'}`;

/**
 * Who heard that a Run went off course, in one sentence: how many people were told, or that nobody was and why.
 * Empty while Unfold does not know.
 * @param {{ now: number, later: number, missed: number }|null|undefined} told
 */
export function toldSentence(told) {
  if (!told) return '';
  if (told.now) return `${people(told.now)} ${told.now === 1 ? 'was' : 'were'} told.`;
  if (told.later) return `Nobody was told yet. The notice to ${people(told.later)} waits, for example until their quiet hours end.`;
  if (told.missed) return `Nobody was told. The notice to ${people(told.missed)} did not arrive.`;
  return 'Nobody was told, because nobody who can see this work asked for a notice.';
}

/** Whether a Run went off course and nobody asked to hear about it. */
export const toNobody = told => Boolean(told) && !told.now && !told.later && !told.missed;
/** The link that lets a person hear about the next one. */
export const tellMe = '<a href="#settings/notifications">Tell me next time</a>';

/** What names one alert among those a person already answered in this tab. */
export const alertKey = (runId, problem) => `${runId}-${problem}`;

/**
 * The Runs of a Now response that need a person because they went off course, without the problems a person already
 * answered in this tab (`answered`, a Set of {@link alertKey}), which the next read no longer lists.
 */
export function offCourseRuns(data, answered = null) {
  return (Array.isArray(data?.offCourse) ? data.offCourse : []).map(run => ({ ...run, problems: (run?.problems ?? []).filter(each => !answered?.has(alertKey(run.runId, each.problem))) })).filter(run => run.problems.length);
}

/** How long an alert stands, as a `<time>`. */
export function lasting(problem, now) {
  const seconds = secondsSince(problem.since, now);
  return seconds === null ? '' : `<time datetime="${escape(problem.since)}" title="${escape(`Since ${dateTime(problem.since)}`)}">${escape(compactDuration(seconds))}</time>`;
}

/** The Runs of a course response whose alerts still stand, without the ones answered in this tab. */
export function strayingRuns(runs, answered = null) {
  return offCourseRuns({ offCourse: (runs ?? []).map(run => ({ runId: run.runId, told: run.told ?? null, problems: (run.alerts ?? []).filter(alert => alert.endedAt === null) })) }, answered);
}

/** The alerts a person answered in this tab, by {@link alertKey}. */
export const answeredAlerts = new Set();

/**
 * Sends what a person said about the alerts on one Run, and leaves them out from now on.
 * @param {(path: string, options: object) => Promise<object>} api
 * @param {{ workItemId: string, runId: string, problems: string[], verdict?: 'right'|'fine' }} answer
 */
export async function answerAlerts(api, { workItemId, runId, problems, verdict = 'fine' }) {
  await api(`/api/ploeg/work-items/${encodeURIComponent(workItemId)}/runs/${encodeURIComponent(runId)}/course/verdict`, { method: 'POST', body: JSON.stringify({ verdict }) });
  for (const problem of problems) answeredAlerts.add(alertKey(runId, problem));
}
