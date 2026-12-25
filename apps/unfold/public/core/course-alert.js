import { countingHits } from './checks.js';
import { checkFadeSeconds } from './run-health.js';

/**
 * When a problem on a Run's course is worth calling a person for: something is wrong with what the agent does, and a
 * person can change it. `level` is how far off course it must be, in percent, `seconds` for how long, and `hits` how
 * often the decider must have said so in the last ten minutes, because one remark is often a passing thought. `ask` is
 * what to do now, `prevent` what a Team can change so that it happens less. The list is in the order a person should
 * hear them. A problem that is not here never calls anybody: silence, pace, time and budget end in Ploeg's own stop,
 * which already asks for a person, and a change without a test or by a reviewer is for whoever reviews the work.
 */
export const alertRules = Object.freeze([
  Object.freeze({ problem: 'tripwire', level: 100, title: 'Did something an agent should not do', ask: 'Look at what it did. If you did not expect it, stop it.', prevent: 'Say in the repository’s AGENTS.md what an agent must leave alone.' }),
  Object.freeze({ problem: 'already_done', hits: 1, title: 'Thinks the work is already done', ask: 'Check whether it exists already. If it does, cancel the work; if not, tell the agent what is still missing.', prevent: 'Check for finished or double work before you hand a task over.' }),
  Object.freeze({ problem: 'off_brief', hits: 2, title: 'Works on something the task does not ask for', ask: 'Read what it wrote. If this is not the task, tell it what is.', prevent: 'Say in the task what does not belong to it.' }),
  Object.freeze({ problem: 'judge', level: 100, title: 'Is off the task, says the AI judge', ask: 'Read what it wrote. If this is not the task, tell it what is.', prevent: 'Say in the task what does not belong to it.' }),
  Object.freeze({ problem: 'asks_for_help', hits: 2, title: 'Says it is stuck or needs a person', ask: 'Read what it is missing, then give it that.', prevent: 'Put the access, the examples and the decisions in the task before an agent starts.' }),
  Object.freeze({ problem: 'repeat', level: 100, seconds: 180, title: 'Runs the same command again and again', ask: 'Look at what the command says. The agent may miss something only you can fix.', prevent: 'Try the command where the agent runs, and write the one that works in the repository’s AGENTS.md.' }),
  Object.freeze({ problem: 'churn', level: 100, title: 'Goes round in circles', ask: 'It keeps changing and testing without getting there. Give it a hint, or stop it.', prevent: 'Make the task smaller, and say how to test the result.' }),
  Object.freeze({ problem: 'first_change', level: 100, title: 'Has not changed anything yet', ask: 'The task may be unclear. Say what should change, or stop it.', prevent: 'Name the screen or the file where the work starts.' }),
  Object.freeze({ problem: 'overstay', level: 100, title: 'Keeps reading without doing anything', ask: 'The task may be unclear. Say where to start, or stop it.', prevent: 'Name the screen or the file where the work starts.' }),
].map((rule, order) => Object.freeze({ order, seconds: 0, hits: 0, ...rule })));

const byProblem = new Map(alertRules.map(rule => [rule.problem, rule]));
const time = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };

/** The rule of one problem; null for a problem that never calls anybody. */
export function alertRule(problem) { return byProblem.get(problem) ?? null; }

function fromHits(rule, checks, ownWorkFrom, now) {
  const fresh = countingHits(checks, ownWorkFrom).filter(hit => hit.check === rule.problem).map(hit => time(hit.at)).filter(at => at !== null && now - at < checkFadeSeconds * 1000);
  return fresh.length >= rule.hits ? { reason: '', since: Math.min(...fresh) } : null;
}

function fromCourse(rule, problems, now) {
  const found = problems.find(problem => problem.key === rule.problem && problem.open && problem.level >= rule.level);
  if (!found) return null;
  const since = Math.max(time(found.from) ?? now, time(found.peakAt) ?? now);
  return now - since >= rule.seconds * 1000 ? { reason: found.reason, since } : null;
}

/**
 * The problems of a running Run a person should hear about now, the most pressing first. Nothing while the Run is not
 * judged yet, and nothing for a finished Run: what it did is for the review.
 * @param {{ course: object, checks?: object[], now: number }} input `course` is a `runCourse` result or one the course
 *   route answered, `checks` the decider's hits on this Run.
 * @returns {{ problem: string, title: string, ask: string, reason: string, since: number }[]} `reason` is the measured
 *   fact, empty when the decider said it; `since` is when it reached the level that calls a person.
 */
export function courseAlerts({ course, checks = [], now }) {
  if (!course?.running || course.share === null) return [];
  return alertRules.flatMap(rule => {
    const found = rule.hits ? fromHits(rule, checks, time(course.ownWorkFrom), now) : fromCourse(rule, course.problems, now);
    return found ? [{ problem: rule.problem, title: rule.title, ask: rule.ask, ...found }] : [];
  });
}

/**
 * The remark of the decider that made one alert call a person: the first from `since` on, or the second for a problem
 * that needs two. It stays the same while later remarks come in. Null for a problem that was measured, not read.
 * @template {{ check: string, score: number, at: string, verdict?: string|null }} Hit
 * @param {{ problem: string, since: string }} alert
 * @param {readonly Hit[]} hits The decider's hits on the alert's Run.
 * @returns {Hit|null}
 */
export function remarkBehind({ problem, since }, hits) {
  const needed = alertRule(problem)?.hits;
  if (!needed) return null;
  const from = time(since) ?? 0;
  const said = countingHits(hits).filter(hit => hit.check === problem && (time(hit.at) ?? 0) >= from).sort((a, b) => time(a.at) - time(b.at));
  return said[needed - 1] ?? said.at(-1) ?? null;
}
