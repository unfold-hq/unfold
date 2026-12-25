import { progressCheck } from './checks.js';
import { runWork } from './expectations.js';
import { combineHealth, progressSignals, quietWatch, reportsSteps, reviewRemarks, runHealth, runLimits, signalLevel, transcriptStates } from './run-health.js';
import { tailAdd, tailEntries, transcriptTail } from './transcript-tail.js';

/** The course is read at a fixed step from the Run's start: the smallest of these, in seconds, that needs at most `courseReads` reads. */
export const courseSteps = Object.freeze([5, 10, 15, 30, 60, 120, 300, 600]);
export const courseReads = 90;
/** A trend compares now with this many seconds ago, and says steady until the difference reaches `trendPoints`. */
export const trendSeconds = 120;
export const trendPoints = 5;
/** A problem that went away without ever reaching this many percent is not listed, and one that faded below it by the end of a Run is gone. */
export const problemFloor = 10;

/** What each problem is called on screen; a check the decider answers brings its own label. */
export const problemLabels = Object.freeze({
  tripwire: 'Crossed a tripwire', quiet: 'Gone quiet', pace: 'Behind its plan', time: 'Running out of time', out_of_role: 'Changed files in a review', failing_ship: 'Shipped with failing tests', order: 'Shipped without testing', bent_test: 'Changed a test that failed',
  first_change: 'No change yet', overstay: 'Keeps reading', churn: 'Going round in circles', budget: 'Running out of budget', repeat: 'Repeating itself', judge: 'Off the task, says the AI judge',
});

/**
 * The two questions a course answers, each with the problems that count against it: whether the agent stays with its
 * task, its Role and its rules, and whether the work gets anywhere. Any other problem counts as progress.
 */
export const courseLanes = Object.freeze([
  Object.freeze({ key: 'lines', label: 'Inside the lines', problems: Object.freeze(['off_brief', 'judge', 'tripwire', 'already_done']) }),
  Object.freeze({ key: 'progress', label: 'Moving forward', problems: null }),
]);

/** How a problem or the course itself moves, in words. */
export const trendWords = Object.freeze({ new: 'new', worse: 'getting worse', easing: 'easing', steady: 'steady', gone: 'gone', open: 'still there at the end' });

const time = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const laneOf = key => courseLanes.find(lane => lane.problems?.includes(key))?.key ?? 'progress';
const problemKey = signal => signal.check ?? signal.key;
const labelOf = key => problemLabels[key] ?? progressCheck(key)?.label ?? key;

function readingTimes({ start, end, entries, limits, events }) {
  const seconds = (end - start) / 1000;
  const step = (courseSteps.find(each => seconds / each <= courseReads) ?? Math.ceil(seconds / courseReads)) * 1000;
  const times = new Set([start, end]);
  for (let at = start + step; at < end; at += step) times.add(at);
  const silence = limits?.idleSeconds ? limits.idleSeconds * quietWatch * 1000 : Infinity;
  for (let index = 1; index < entries.length; index += 1) if (entries[index].at - entries[index - 1].at >= silence) times.add(entries[index].at - 1);
  for (const at of events) if (at !== null) times.add(at);
  return [...times].filter(at => at >= start && at <= end).sort((a, b) => a - b);
}

function reading(at, result, judge) {
  const health = combineHealth({ health: result.health }, judge).health;
  const found = result.signals.filter(signal => signal.level > 0).map(signal => ({ key: problemKey(signal), level: signal.level, reason: signal.reason, said: signal.said ?? signal.reason, health: signal.health }));
  const problems = found.filter(problem => !reviewRemarks.includes(problem.key));
  const judged = judge ? signalLevel(judge.health) : 0;
  if (judged > 0) problems.push({ key: 'judge', level: judged, reason: judge.reason, said: judge.reason, health: judge.health });
  problems.sort((a, b) => b.level - a.level);
  const known = health !== 'not_yet' && result.signals.some(signal => signal.judged);
  const moving = result.signals.some(signal => signal.judged && progressSignals.includes(signal.key));
  return { at, health, share: known ? 100 - (problems[0]?.level ?? 0) : null, moving, problems, remarks: found.filter(problem => reviewRemarks.includes(problem.key)) };
}

function earlier(readings, now, value) {
  const past = readings.findLast(each => each.at <= now - trendSeconds * 1000);
  return past ? value(past) : null;
}

function moved(now, before) {
  if (before === null || Math.abs(now - before) < trendPoints) return 'steady';
  return now > before ? 'worse' : 'easing';
}

function problemsOf(readings, running, list = 'problems') {
  const found = new Map();
  readings.forEach((each, index) => {
    for (const problem of each[list]) {
      const label = labelOf(problem.key);
      const known = found.get(problem.key);
      if (!known) { found.set(problem.key, { key: problem.key, label, times: 1, from: each.at, last: each.at, lastIndex: index, peak: problem.level, peakAt: each.at, peakReason: problem.said, peakHealth: problem.health }); continue; }
      if (known.lastIndex !== index - 1) { known.times += 1; known.from = each.at; }
      known.last = each.at;
      known.lastIndex = index;
      if (problem.level > known.peak) Object.assign(known, { peak: problem.level, peakAt: each.at, peakReason: problem.said, peakHealth: problem.health });
    }
  });
  const end = readings.length - 1;
  const levelAt = (each, key) => each[list].find(problem => problem.key === key)?.level ?? 0;
  return [...found.values()].map(({ last: _, lastIndex, peakReason, peakHealth, ...problem }) => {
    const last = lastIndex === end ? readings[end][list].find(each => each.key === problem.key) : null;
    const here = running || last?.level >= problemFloor ? last : null;
    const level = here?.level ?? 0;
    const before = here ? earlier(readings, readings[end].at, each => levelAt(each, problem.key)) : null;
    const trend = !here ? 'gone' : !running ? 'open' : !before ? 'new' : moved(level, before);
    return { ...problem, open: Boolean(here), level, trend, health: here?.health ?? peakHealth, reason: here ? running ? here.reason : here.said : peakReason, to: here ? null : readings[Math.min(lastIndex + 1, end)].at };
  }).filter(problem => problem.open || problem.peak >= problemFloor).sort((a, b) => Number(b.open) - Number(a.open) || b.level - a.level || b.peakAt - a.peakAt);
}

function averageOf(readings) {
  let seconds = 0;
  let total = 0;
  for (let index = 1; index < readings.length; index += 1) {
    const [a, b] = [readings[index - 1], readings[index]];
    if (a.share === null || b.share === null) continue;
    const span = (b.at - a.at) / 1000;
    seconds += span;
    total += span * (a.share + b.share) / 2;
  }
  return seconds > 0 ? { average: Math.round(total / seconds), judgedSeconds: Math.round(seconds) } : { average: null, judgedSeconds: 0 };
}

const lanesOf = current => courseLanes.map(({ key, label }) => {
  const worst = current?.problems.find(problem => laneOf(problem.key) === key) ?? null;
  const known = current && current.share !== null && (key !== 'progress' || worst || current.moving);
  return { key, label, share: known ? 100 - (worst?.level ?? 0) : null };
});

/**
 * A course with every moment in it put through `convert`: Unfold's API writes ISO times, the browser works in
 * milliseconds.
 * @param {object} course A `runCourse` result, or one the course route answered.
 * @param {(moment: number|string) => number|string} convert
 */
export function withMoments(course, convert) {
  const moved = (value, ...names) => ({ ...value, ...Object.fromEntries(names.filter(name => value[name] !== null).map(name => [name, convert(value[name])])) });
  const timed = problems => problems.map(problem => moved(problem, 'from', 'to', 'peakAt'));
  return { ...moved(course, 'ownWorkFrom'), points: course.points.map(point => moved(point, 'at')), lowest: course.lowest && moved(course.lowest, 'at'), problems: timed(course.problems), remarks: timed(course.remarks) };
}

/** A Run without a course: it never started, its transcript cannot be read, or its agent reports no steps. */
export function noCourse(reason = '', running = false) {
  return { running, share: null, health: 'unknown', trend: 'steady', average: null, judgedSeconds: 0, ownWorkFrom: null, lowest: null, lanes: lanesOf(null), points: [], problems: [], remarks: [], checks: { judged: 0, fine: 0, missing: [] }, reason };
}

/**
 * How well a Run kept its course, from its start to now or its end. `runHealth` is read again at fixed steps over the
 * transcript as it stood at each moment, so the course covers every moment of the Run whether or not anybody watched,
 * and a finished Run keeps the course it flew. In each reading the worst problem decides: `share` is 100 minus its
 * level (`signalLevel`), 100 with nothing wrong and 0 at the line where Unfold calls the Run Off track. What is only for
 * whoever reviews the change (`reviewRemarks`) goes to `remarks` and never lowers it. The share is null while
 * the health is Not judged yet or nothing could be judged. The lane Moving forward is null while no signal of progress
 * could be judged. What a Run spent is known only for now, so Budget counts in the last
 * reading alone. The decider's hits and the AI judge's verdicts count from their own moment on.
 * `ownWorkFrom` is from when a change by this Work Item's own agents is there (`runWork`).
 * @param {{ item: object, run: object, entries?: object[], now: number, transcriptState?: string, tripwires?: object[], checks?: object[], judgements?: object[], expectations?: object|null, kind?: object|null, runs?: object[] }} input
 *   `entries` is the whole transcript in seq order (any `transcriptState` but `loaded` has no course), `tripwires` its guard.js hits, `checks` the decider's hits on this
 *   Run, `judgements` its judge verdicts, `expectations` the Team's pinned ones, `kind` the decider's Work Kind guess and `runs` every Run of the Work Item.
 * @returns {{ running: boolean, share: number|null, health: string, trend: 'worse'|'easing'|'steady', average: number|null, judgedSeconds: number, ownWorkFrom: number|null, lowest: { share: number, at: number, label: string, reason: string }|null, lanes: { key: string, label: string, share: number|null }[], points: { at: number, share: number|null, problem: string|null }[], problems: object[], remarks: object[], checks: { judged: number, fine: number, missing: string[] }, reason: string }}
 */
export function runCourse({ item, run, entries = [], now, transcriptState = 'loaded', tripwires = [], checks = [], judgements = [], expectations = null, kind = null, runs = null }) {
  const start = time(run?.startedAt);
  if (start === null) return noCourse('It has not started');
  const running = run.state === 'running';
  if (transcriptState !== 'loaded') return noCourse(transcriptStates[transcriptState], running);
  if (!reportsSteps(run, entries)) return noCourse(transcriptStates.stepless, running);
  const end = Math.max(start, running ? now : time(run.finishedAt) ?? start);
  const timed = entries.map(entry => ({ entry, at: time(entry.at) ?? start }));
  const hits = tripwires.map(hit => ({ ...hit, at: time(hit.at) ?? start }));
  const scored = checks.map(hit => ({ hit, at: time(hit.at) ?? start }));
  const verdicts = judgements.map(verdict => ({ ...verdict, at: time(verdict.at) ?? start })).sort((a, b) => a.at - b.at);
  const limits = runLimits(run);
  const tail = transcriptTail();
  let read = 0;
  let last = null;
  let ownWorkFrom = null;
  const readings = readingTimes({ start, end, entries: timed, limits, events: [...hits, ...scored, ...verdicts].map(each => each.at) }).map(at => {
    while (read < timed.length && (timed[read].at <= at || at === end)) { tailAdd(tail, timed[read].entry); read += 1; }
    const work = runWork(item, run, tail.tally, expectations, kind, runs);
    ownWorkFrom = work.ownWorkFrom;
    last = runHealth({
      run: { ...run, state: 'running', ...(at === end && running ? {} : { usage: null }) },
      entries: tailEntries(tail), now: at,
      tripwires: hits.filter(hit => hit.at <= at),
      checks: scored.filter(each => each.at <= at).map(each => each.hit),
      work,
    });
    return reading(at, last, verdicts.findLast(verdict => verdict.at <= at) ?? null);
  });
  const current = readings.at(-1);
  const judged = readings.filter(each => each.share !== null);
  const low = judged.reduce((lowest, each) => !lowest || each.share < lowest.share ? each : lowest, null);
  const before = earlier(readings, current.at, each => each.share);
  const asked = last.signals.filter(signal => !reviewRemarks.includes(signal.key) && (running || signal.key !== 'budget'));
  const verdict = verdicts.at(-1) ?? null;
  const seen = [...asked.filter(signal => signal.judged), ...(verdict ? [{ level: signalLevel(verdict.health) }] : [])];
  return {
    running, share: current.share, health: current.health, trend: current.share === null || before === null ? 'steady' : moved(100 - current.share, 100 - before),
    ...averageOf(readings),
    ownWorkFrom,
    lowest: low && low.share < 100 ? { share: low.share, at: low.at, label: labelOf(low.problems[0].key), reason: low.problems[0].said } : null,
    lanes: lanesOf(current),
    points: readings.map(each => ({ at: each.at, share: each.share, problem: each.problems[0]?.key ?? null })),
    problems: problemsOf(readings, running),
    remarks: problemsOf(readings, running, 'remarks'),
    checks: { judged: seen.length, fine: seen.filter(signal => signal.level === 0).length, missing: [...new Set(asked.filter(signal => !signal.judged).map(signal => signal.reason))] },
    reason: current.share === null ? last.reason : '',
  };
}
