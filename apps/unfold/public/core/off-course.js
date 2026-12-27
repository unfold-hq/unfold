import { escape } from './dom.js';
import { icon } from './icons.js';
import { button, callout, count, listRow } from './ui.js';
import { compactDuration, dateTime } from './format.js';
import { healthMeta } from './run-health.js';

const secondsSince = (since, now) => { const at = Date.parse(since ?? ''); return Number.isFinite(at) ? Math.max(0, (now - at) / 1000) : null; };
const sentence = text => text ? `${text}${/[.!?]$/.test(text) ? '' : '.'}` : '';
/** What the agent wrote that raised an alert, quoted. */
export const words = (wrote, element, className) => wrote ? `<${element} class="${className}" dir="auto">It wrote: “${escape(wrote)}”</${element}>` : '';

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

/** How far a running Run is on course, in words: "On course 84 %". */
export function bearingWord(share) { return `On course ${share}\u00a0%`; }

/** The fact a running Run's row shows about its course, toned once a check complains; '' while nothing could be judged. */
export function bearingFact(bearing) {
  if (!bearing) return '';
  const { tone } = healthMeta(bearing.health);
  return `<span class="now-bearing"${bearing.share < 100 ? ` data-tone="${tone}"` : ''}>${escape(bearingWord(bearing.share))}</span>`;
}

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

function row(run, now) {
  const [problem, ...rest] = run.problems;
  const title = run.workItemTitle || `Work Item ${run.workItemId}`;
  const facts = [escape(run.team), escape(run.role), run.round ? `Round ${escape(run.round)}` : '', run.share === null ? '' : escape(bearingWord(run.share)), run.told?.now ? escape(`${people(run.told.now)} told`) : ''].filter(Boolean).map(fact => `<span>${fact}</span>`).join('');
  const also = rest.length ? `<span class="now-why now-wrap">Also: ${escape(rest.map(each => each.title.toLowerCase()).join('; '))}.</span>` : '';
  const meta = `<span class="now-facts"><span class="now-facts-list">${facts}</span></span><span class="now-why now-wrap now-why-fix"><strong>${escape(problem.title)}.</strong> ${escape(problem.ask)}</span>${words(problem.wrote, 'span', 'now-why now-wrap now-wrote')}${also}`;
  const href = `#work/${encodeURIComponent(run.workItemId)}`;
  const link = listRow({ href, id: `now-row-c-${run.runId}`, tone: 'danger', lead: icon('alert'), title, meta, trail: `<span class="now-when"><span class="now-when-label">For </span>${lasting(problem, now)}</span>`, data: { nowRow: true } });
  const look = button({ id: `now-course-look-${run.runId}`, label: 'Look', icon: 'eye', size: 'sm', href, ariaLabel: `Look at “${title}”` });
  const fine = button({ id: `now-course-fine-${run.runId}`, label: 'It is fine', icon: 'check', size: 'sm', variant: 'ghost', action: 'now-course-fine', data: { id: run.workItemId, run: run.runId }, ariaLabel: `The agent on “${title}” is fine` });
  return `<li class="now-item now-off-course" data-insight="now.row.off-course">${link}<div class="now-item-actions" data-primary><span class="now-action-primary">${look}</span><span class="now-action-links">${fine}</span></div></li>`;
}

function untoldNote(runs) {
  const untold = runs.filter(run => toNobody(run.told)).length;
  if (!untold) return '';
  const which = runs.length === 1 ? 'this' : untold === runs.length ? 'these' : `${untold} of these`;
  return `<p class="now-untold">Nobody was told about ${which}, because nobody who can see the work asked for a notice. ${tellMe}</p>`;
}

/**
 * The first card on Now: the running agents that go off course and need a person, each with what is wrong, for how long
 * and what to do (Unfold ADR 0081). Empty when none does, so it costs nobody a glance.
 * @param {object} data A `GET /api/ploeg/now` response.
 * @param {{ now?: number, answered?: Set<string>|null }} [options]
 * @returns {string}
 */
export function offCourseCard(data, { now = Date.now(), answered = null } = {}) {
  const runs = offCourseRuns(data, answered);
  if (!runs.length) return '';
  return `<section class="card flush now-card now-waiting now-course" aria-labelledby="now-course-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="now-course-title">Going off course${count(runs.length, { tone: 'danger' })}</h2></div></header><div class="card-body"><ul class="list now-list" aria-labelledby="now-course-title">${runs.map(run => row(run, now)).join('')}</ul></div>${untoldNote(runs)}</section>`;
}

/** The Runs of a course response whose alerts still stand, without the ones answered in this tab. */
export function strayingRuns(runs, answered = null) {
  return offCourseRuns({ offCourse: (runs ?? []).map(run => ({ runId: run.runId, told: run.told ?? null, problems: (run.alerts ?? []).filter(alert => alert.endedAt === null) })) }, answered);
}

/**
 * The box at the top of a Work Item whose running agent went off course: what is wrong, for how long, the measured
 * fact or the agent's own words, what to do, who was told, and the ways to do it. `correct` is the page's button that corrects the agent, when
 * the person can, and `actions` its other ones, such as a note.
 * @param {{ runId: string, told?: { now: number, later: number, missed: number }|null, alerts?: object[] }[]} runs The runs of a course answer.
 * @param {{ workItemId: string, now?: number, answered?: Set<string>|null, busy?: boolean, correct?: string, actions?: string[] }} options
 * @returns {string}
 */
export function offCourseBox(runs, { workItemId, now = Date.now(), answered = null, busy = false, correct = '', actions = [] }) {
  return strayingRuns(runs, answered).map(({ runId, told, problems: [first, ...rest] }) => {
    const also = rest.length ? `<p>Also: ${escape(rest.map(alert => alert.title.toLowerCase()).join('; '))}.</p>` : '';
    const fine = button({ label: 'It is fine', icon: 'check', variant: 'ghost', size: 'sm', action: 'work-course-fine', disabled: busy, data: { id: workItemId, run: runId } });
    const look = button({ label: 'See what it does', icon: 'eye', size: 'sm', action: 'work-run', data: { id: runId } });
    return `<section class="work-off-course" aria-label="Going off course">${callout({ tone: 'danger', icon: 'alert', title: `The agent ${first.title.charAt(0).toLowerCase()}${first.title.slice(1)}`, body: `<p>For ${lasting(first, now)} now. ${escape([sentence(first.reason), first.ask].filter(Boolean).join(' '))}</p>${words(first.wrote, 'p', 'work-off-course-wrote')}${also}${told ? `<p class="work-off-course-told">${escape(toldSentence(told))}${toNobody(told) ? ` ${tellMe}` : ''}</p>` : ''}`, actions: [correct, look, ...actions, fine].filter(Boolean) })}</section>`;
  }).join('');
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
