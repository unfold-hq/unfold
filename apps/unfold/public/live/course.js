import { icon } from '../core/icons.js';
import { healthMeta } from '../core/run-health.js';
import { trendWords } from '../core/run-course.js';
import { clock, cx, escape, inSentence, r, span } from './parts.js';

const shownProblems = 4;
const stayedOnCourse = 90;
const mostlyOnCourse = 70;
const percent = share => `${share}\u00a0%`;
const sentence = text => `${text}${/[.!?…]$/.test(text) ? '' : '.'}`;
const trendGlyphs = Object.freeze({ new: 'alert', worse: 'chevron-down', easing: 'chevron-up', steady: 'minus', gone: 'check', open: 'pause-circle' });
const toneOf = share => share === null ? 'neutral' : share === 0 ? 'danger' : share < 100 ? 'attention' : 'success';

/**
 * What the course of a Run says in words. While it works, the worst problem still open decides: one that is new or
 * grows means the Run is drifting, one that shrinks that it is coming back.
 */
export function courseWord({ share, trend, running, problems = [] }) {
  if (share === null) return 'Too early to say';
  if (share === 100) return running ? 'On course' : 'Ended on course';
  if (!running) return share === 0 ? 'Ended off track' : 'Ended off its line';
  if (share === 0) return 'Off track';
  const moving = problems.find(problem => problem.open)?.trend ?? trend;
  if (moving === 'worse' || moving === 'new') return 'Drifting off course';
  return moving === 'easing' ? 'Coming back on course' : 'Off its line';
}

const readingWords = Object.freeze({
  active: 'A decider reads everything the agent writes against the task.',
  flag_off: 'Nobody reads what the agent writes against the task: the progress checks are off for this Team.',
  no_decider: 'Nobody reads what the agent writes against the task: this Unfold has no decider.',
  off: '',
});

function watchers({ reading, judging, demo }) {
  if (demo) return 'Sample course: the demo runs no agents.';
  return [readingWords[reading] ?? '', judging ? 'An AI judge also weighs the work against the task, at most every ten minutes.' : ''].filter(Boolean).join(' ');
}

function gauge(share) {
  return `<svg class="lv-course-gauge" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="lv-course-gauge-track" x="0" y="0" width="100" height="6"></rect>${share ? `<rect class="lv-course-gauge-fill" x="0" y="0" width="${r(share)}" height="6"></rect>` : ''}</svg>`;
}

function laneRow(lane) {
  return `<li class="${cx('lv-course-lane', `lv-tone-${toneOf(lane.share)}`)}"><span class="lv-course-lane-name">${escape(lane.label)}</span><span class="lv-course-lane-share">${lane.share === null ? 'Not known' : percent(lane.share)}</span>${gauge(lane.share)}</li>`;
}

function whenOf(problem) {
  const from = clock(problem.from);
  if (problem.to === null || clock(problem.to) === from) return problem.to === null ? `since ${from}` : `at ${from}`;
  return `${from} to ${clock(problem.to)}`;
}

function whyOf(problem) {
  const wrote = problem.run.state === 'running' ? '' : problem.run.course.alerts?.findLast(alert => alert.problem === problem.key)?.wrote;
  return wrote ? `The agent wrote: <q data-private>${escape(wrote)}</q>` : escape(sentence(problem.reason));
}

function runOf({ run }, runs, attempts) {
  if (runs < 2) return '';
  return `${attempts > 1 ? `Attempt ${run.attempt}, ` : ''}Run ${run.n} · ${run.role} · `;
}

function problemRow(problem, runs, attempts) {
  const { trend, open } = problem;
  const meta = healthMeta(problem.health);
  const off = open ? `${percent(problem.level)} off ${problem.run.state === 'running' ? 'now' : 'at the end'}${problem.peak > problem.level ? `, ${percent(problem.peak)} at worst` : ''}` : `${percent(problem.peak)} off at worst`;
  const times = problem.times > 1 ? `, ${problem.times} times` : '';
  return `<li class="${cx('lv-course-problem', open ? 'is-open' : 'is-gone', `lv-tone-${open ? meta.tone : 'neutral'}`)}"><span class="lv-course-problem-mark" aria-hidden="true">${icon(open ? meta.glyph : 'check')}</span><span class="lv-course-problem-text"><strong class="lv-course-problem-name">${escape(problem.label)}</strong><span class="lv-course-problem-why">${whyOf(problem)}</span></span><span class="lv-course-problem-figures"><span class="lv-course-problem-head"><span class="lv-course-problem-off">${off}</span><span class="lv-course-problem-trend">${icon(trendGlyphs[trend])}${escape(trendWords[trend])}</span></span><span class="lv-course-problem-when">${escape(`${runOf(problem, runs, attempts)}${whenOf(problem)}${times}`)}</span></span></li>`;
}

function problemList(problems, runs, attempts) {
  if (!problems.length) return '';
  const shown = problems.slice(0, shownProblems);
  const rest = problems.slice(shownProblems);
  return `<div class="lv-course-problems"><h3 class="lv-overline">Problems on the way</h3><ol class="lv-course-problem-list">${shown.map(problem => problemRow(problem, runs, attempts)).join('')}</ol>${rest.length ? `<details class="lv-course-more"><summary>${rest.length} more</summary><ol class="lv-course-problem-list">${rest.map(problem => problemRow(problem, runs, attempts)).join('')}</ol></details>` : ''}</div>`;
}

function remarkLine(remarks) {
  if (!remarks.length) return '';
  const said = remarks.map(remark => `<strong>${escape(remark.label)}</strong> (${escape(whenOf(remark))})`).join(', ');
  return `<p class="lv-course-remarks">For whoever reviews it: ${said}. This does not take the agent off its course.</p>`;
}

/**
 * How the whole flight went, from the course of every Run that was judged: the average on-course share weighted by the
 * time each was judged, the lowest moment, and how long was judged. Null when no Run was.
 * @param {object[]} runs `liveModel().runs`.
 * @returns {{ average: number, seconds: number, lowest: object|null, judged: number }|null}
 */
export function courseOverall(runs) {
  const judged = runs.filter(run => run.course && run.course.average !== null);
  if (!judged.length) return null;
  const seconds = judged.reduce((sum, run) => sum + run.course.judgedSeconds, 0);
  const average = Math.round(judged.reduce((sum, run) => sum + run.course.average * run.course.judgedSeconds, 0) / seconds);
  const lowest = judged.filter(run => run.course.lowest).map(run => ({ ...run.course.lowest, run })).reduce((low, each) => !low || each.share < low.share ? each : low, null);
  return { average, seconds, lowest, judged: judged.length };
}

function currentHead(run) {
  const { course } = run;
  const lowest = course.lowest && course.lowest.share < (course.share ?? 101) ? `Lowest ${percent(course.lowest.share)} at ${clock(course.lowest.at)}, ${inSentence(course.lowest.label)}.` : '';
  const checks = course.checks.judged ? `${course.checks.fine} of ${course.checks.judged} checks fine.` : '';
  return {
    share: course.share, tone: course.share === null ? 'neutral' : healthMeta(course.health).tone === 'neutral' ? toneOf(course.share) : healthMeta(course.health).tone, word: courseWord(course),
    note: course.share === null ? sentence(course.reason || 'Nothing could be judged yet') : [checks, lowest].filter(Boolean).join(' '),
  };
}

const heightMeans = `The height of the plane is its course: ${percent(100)} at the top, where no check sees it go wrong, and ${percent(0)} at the red dotted line, where a check calls it off track.`;
const shareMeans = `The percentage on a Run is how low its course went: none when no check saw it go wrong, ${percent(0)} when a check called it off track.`;

const onlyTheTask = 'This is about keeping to the task. Whether the change is right is for the review.';

/** What the average course of a finished flight says in words. */
function averageWord(average) {
  if (average >= stayedOnCourse) return 'Stayed on course';
  return average >= mostlyOnCourse ? 'Mostly on course' : 'Often off its course';
}

function landedHead(runs, overall, { toReview }) {
  if (!overall) {
    const reasons = [...new Set(runs.map(run => run.course?.reason).filter(Boolean))];
    return { share: null, tone: 'neutral', word: 'No course is known', note: sentence(reasons[0] ?? 'Nothing could be judged') };
  }
  const { average, seconds, lowest, judged } = overall;
  const over = `${span(seconds)} judged over ${judged} ${judged === 1 ? 'Run' : 'Runs'}.`;
  return {
    share: average, tone: average >= stayedOnCourse ? 'success' : 'attention', word: averageWord(average),
    note: [over, lowest ? `Lowest ${percent(lowest.share)} at ${clock(lowest.at)}, ${inSentence(lowest.label)}.` : 'No check complained.', toReview ? onlyTheTask : ''].filter(Boolean).join(' '),
  };
}

/**
 * How well the work keeps its course, in numbers and words (Unfold ADR 0080). While a Run works: how far it is on
 * course now and whether it drifts or comes back, its two lanes (inside the lines, moving forward) and every problem
 * on the way with its share off course, its reason, its time and which way it moves, and one line with what whoever
 * reviews the change should know, which Look here first repeats once the work waits for a review. Once nothing runs it stays, as
 * the average over every Run with the lowest moment and the problems of all Runs, the worst first; while a pull request
 * is open it adds that the course says nothing about whether the change is right. The last line says
 * what the plane's height means, or in a narrow container, where the flight is a list, what the percentage on a Run
 * means, and who reads the work against the task.
 * @param {object} model A `liveModel` result with a `course`.
 * @param {{ id?: string }} [options]
 * @returns {string} '' without a course or before the first Run started.
 */
export function coursePanel(model, { id = `lv-course-${model.id}` } = {}) {
  const flown = model.runs.filter(run => run.course);
  if (!model.course || !flown.length) return '';
  const current = model.running?.course ? model.running : null;
  const head = current ? currentHead(current) : landedHead(flown, courseOverall(flown), { toReview: Boolean(model.pullRequest) && !model.landed && model.state !== 'withdrawn' });
  const mine = (current ? [current] : flown).flatMap(run => run.course.problems.map(problem => ({ ...problem, run })));
  const problems = current ? mine : mine.sort((a, b) => b.peak - a.peak || b.peakAt - a.peakAt);
  const missing = current ? current.course.checks.missing : [];
  const foot = [watchers(model.course), missing.length ? `Not judged: ${missing.join('; ')}.` : ''].filter(Boolean).join(' ');
  return `<section class="${cx('lv-course', `lv-tone-${head.tone}`)}" aria-labelledby="${escape(id)}"><div class="lv-course-top"><div class="lv-course-now"><h2 class="lv-overline" id="${escape(id)}">Course</h2><p class="lv-course-figure">${head.share === null ? '' : `<span class="lv-course-share">${percent(head.share)}</span> `}<span class="lv-course-word">${escape(head.word)}</span></p><p class="lv-course-note">${escape(head.note)}</p></div>${current ? `<ul class="lv-course-lanes">${current.course.lanes.map(laneRow).join('')}</ul>` : ''}</div>${problemList(problems, current ? 1 : flown.length, model.attempts.length)}${current ? remarkLine(current.course.remarks) : ''}<p class="lv-course-foot"><span class="lv-course-as-flight">${heightMeans}</span><span class="lv-course-as-list">${shareMeans}</span> ${escape(foot)}</p></section>`;
}
