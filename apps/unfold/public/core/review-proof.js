import { listed, plural, time } from './format.js';
import { passedChecksText } from './reasons.js';

const inSentence = label => label.charAt(0).toLowerCase() + label.slice(1);
const sentence = text => `${text}${/[.!?…]$/.test(text) ? '' : '.'}`;

function checksRow({ hold, failing, ci, merged }) {
  const row = { key: 'checks', about: 'Checks' };
  if (ci?.state === 'success') return { ...row, tone: 'success', answer: 'All passed', evidence: passedChecksText(ci) };
  if (merged) return { ...row, tone: 'neutral', answer: 'Not known', evidence: 'No result of the checks was recorded.' };
  if (hold?.code === 'ci_failed') return { ...row, tone: 'danger', answer: 'Did not pass', evidence: failing.length ? `${listed(failing)} failed. ${hold.fix}` : hold.fix };
  if (hold?.code === 'ci_running') return { ...row, tone: 'attention', answer: 'Still running', evidence: hold.fix };
  return { ...row, tone: 'neutral', answer: 'Not known', evidence: 'Nothing shows that tests ran on this change.' };
}

function reviewerRow({ review, merged }) {
  const row = { key: 'reviewer', about: 'Agent reviewer', runId: review.lastReader?.id ?? null };
  const left = review.findings.some(entry => entry.runId === review.lastReader?.id);
  if (review.verdict === 'approve') return { ...row, tone: 'success', answer: 'Approved', evidence: `Another agent read the change.${merged ? '' : ' You still decide.'}` };
  if (review.verdict === 'request_changes') return { ...row, tone: 'attention', answer: 'Asked for changes', evidence: merged ? 'It was merged all the same.' : 'Read what it found before you merge.' };
  if (!review.lastReader) return { ...row, tone: 'neutral', answer: 'None', evidence: 'No other agent read this change.' };
  if (review.lastReader.outcome === 'no_change_needed') return { ...row, tone: 'neutral', answer: 'Gave no verdict', evidence: left ? 'It wrote down what it found but did not approve or refuse.' : 'It reported that nothing needs to change, but did not approve.' };
  return { ...row, tone: 'attention', answer: left ? 'Gave no verdict' : 'Did not review it', evidence: left ? 'It wrote down what it found but did not approve or refuse.' : review.lastReader.outcome === 'failed' ? 'The reviewer kept failing, so nobody read this change yet.' : 'The reviewer stopped without a review, so nobody read this change yet.' };
}

function courseRow({ runs }) {
  const row = { key: 'course', about: 'Kept to the task' };
  const judged = runs.filter(run => run.course && run.course.average !== null);
  if (!judged.length) return { ...row, tone: 'neutral', answer: 'Not known', evidence: 'Nothing watched the agents while they worked.' };
  const problems = judged.flatMap(run => (run.course.problems ?? []).map(problem => ({ ...problem, role: run.role, runId: run.id }))).sort((a, b) => a.from - b.from);
  if (!problems.length) return { ...row, tone: 'success', answer: 'Yes', evidence: 'No check saw an agent go wrong on the way.' };
  const open = problems.filter(problem => problem.open);
  const named = (open.length ? open : problems).slice(0, 3).map(problem => `${inSentence(problem.label)} at ${time(problem.from)}`);
  const rest = (open.length ? open : problems).length - named.length;
  const evidence = sentence(`${listed([...named, ...(rest > 0 ? [`${rest} more`] : [])])}`);
  const runId = (open[0] ?? problems[0]).runId;
  if (open.length) return { ...row, tone: 'attention', runId, answer: `Ended with ${plural(open.length, 'open problem')}`, evidence: evidence[0].toUpperCase() + evidence.slice(1) };
  return { ...row, tone: 'success', runId, answer: `Yes, after ${plural(problems.length, 'hiccup')}`, evidence: `${evidence[0].toUpperCase()}${evidence.slice(1)} ${problems.length === 1 ? 'It was' : 'All were'} over before the end.` };
}

function mergeRow({ merge, merged, after, fits }) {
  const row = { key: 'merge', about: 'Merge' };
  if (merged) return { ...row, tone: 'success', answer: 'Merged', evidence: '' };
  if (merge.key === 'clean' && after) return { ...row, tone: 'attention', answer: 'Another change goes first', evidence: `${merge.title}, but it conflicts with another open change that goes in before it.` };
  if (merge.key === 'clean') return { ...row, tone: 'success', answer: 'Can go in', evidence: `${merge.title}.${fits ? ` ${fits.title}.` : ''}` };
  if (merge.key === 'conflicted') return { ...row, tone: 'attention', answer: 'Cannot go in yet', evidence: `${merge.title}. ${merge.detail}` };
  if (merge.key === 'offer') return { ...row, tone: 'attention', answer: 'Waits for your choice', evidence: merge.detail };
  if (merge.key === 'draft') return { ...row, tone: 'attention', answer: 'Still a draft', evidence: merge.detail };
  return { ...row, tone: 'neutral', answer: 'Not known', evidence: 'Whether it conflicts with other work was not reported.' };
}

/**
 * What speaks for and against a change, as four answers a reviewer needs before the diff: did the checks pass, what did
 * the agent reviewer say, did the agents keep to the task, and can it be merged. Each has a tone, one short answer
 * and the evidence for it. What nobody reported reads "Not known", never as good or bad.
 * @param {object} facts
 * @param {object} facts.review The review projection of the Work Item (`ploegReview`).
 * @param {object|null} [facts.hold] What holds the review back, such as failing CI.
 * @param {string[]} [facts.failing] The names of the checks that failed.
 * @param {object|null} [facts.ci] The CI result of the pull request.
 * @param {object} facts.merge The merge state (`mergeStateView`).
 * @param {boolean} [facts.after] Whether another open change goes in first (`goesAfter`).
 * @param {object|null} [facts.fits] What to say when it fits beside every open change (`fitsWords`).
 * @param {object[]} [facts.runs] `liveModel().runs`, each with its course.
 * @param {boolean} [facts.merged] Whether the change was merged.
 * @returns {{ key: string, about: string, tone: string, answer: string, evidence: string, runId?: string|null }[]}
 */
export function reviewProof({ review, hold = null, failing = [], ci = null, merge, after = false, fits = null, runs = [], merged = false }) {
  return [checksRow({ hold, failing, ci, merged }), reviewerRow({ review, merged }), courseRow({ runs }), mergeRow({ merge, merged, after, fits })];
}
