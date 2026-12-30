import { trackerOr } from './tracker-registry.js';
import { heldByTracker } from './terms.js';
import { money, plural } from './format.js';
import { waitsForOwnComputer } from './own-computer-rules.js';
import { ciState, failureReason, runFailure, parseBudgetReason, parseStuckReason, closeReasonLabel, withdrawnReason } from './states.js';
import { detailQuestions, startCheck } from './blackboard.js';
import { ownWorkStage, ownWorkWords, turnSentence } from './own-work.js';

export { parseBudgetReason, parseStuckReason, closeReasonLabel, withdrawnReason };

/**
 * Why a Work Item waits on a person, and what to do about it. `chip` is the short label, `sentence` explains it,
 * `fix` says what to change and `requeue` names the way to start again that works from every surface: assigning the
 * task to the Team again in its tracker (`trackerUrl` when known). Now and the Work Item page replace it with Try again
 * for a person who may restart work. `requeue` is empty for a reason about the Unfold session that
 * drives the Work Item, because that session's own page starts it again. `action` joins `fix` and `requeue`.
 * @typedef {object} Reason
 * @property {string} code
 * @property {string} chip
 * @property {string} sentence
 * @property {string} fix
 * @property {string} requeue
 * @property {string} action
 * @property {string} trackerUrl
 * @property {'attention' | 'severe' | 'danger' | 'live'} tone
 * @property {string} glyph
 * @property {string} [lead]
 */

/**
 * A secondary warning next to the reason, never the reason itself. `fix` is what to change in the tracker.
 * @typedef {object} Warning
 * @property {string} code
 * @property {string} chip
 * @property {string} sentence
 * @property {string} fix
 * @property {'attention'} tone
 * @property {string} glyph
 */

const trackerOf = provider => trackerOr(provider);

const copy = {
  plan_exhausted: {
    chip: 'Every Round ran, no result',
    sentence: 'Every planned Round ran, but no writer reported a pull request, or the last reviewer asked for changes and this team has no fix rounds.',
    fix: 'Open the Work Item to see whether the writer changed nothing or the reviewer still wants changes.',
  },
  nothing_changed: {
    chip: 'An answer, no change',
    sentence: 'The agent changed nothing and wrote its answer instead, so there is no pull request to review.',
    fix: 'Read the answer. If it settles the task, close the task; otherwise say in the task what is missing.',
  },
  fix_round_cap_reached: {
    chip: 'Reviewer still wants changes',
    sentence: 'The reviewer still asked for changes when the Team’s fix Rounds ran out.',
    fix: 'Read the findings. Finish the branch by hand, or tell the next attempt what must change, in the ticket or when you press Try again.',
  },
  budget_exhausted_before_fix_round: {
    chip: 'Budget ran out',
    sentence: 'The attempt’s budget had too little left to pay for another fix Round.',
    fix: 'Finish the work by hand, or raise the Team’s budget in its configuration.',
  },
  budget_exhausted: {
    chip: 'Budget ran out',
    sentence: 'The attempt’s budget could not pay for the next Round.',
    fix: 'Finish the work by hand, or raise the Team’s budget in its configuration.',
  },
  budget_held: {
    chip: 'Budget held, not spent',
    sentence: 'Ploeg stopped for lack of budget, but most of the budget was only held for Runs whose spend it had not settled yet, not spent.',
    fix: 'Find out why those Runs failed and fix that first. Raising the budget does not help while the money is only held.',
  },
  checks_not_passed: {
    chip: 'Checks did not pass',
    sentence: 'The writer opened the pull request, but the Team’s checks failed or did not finish on the commit it pushed, and no fix Round could run. The pull request stays open.',
    fix: 'Run the Team’s checks on the pull request’s branch to see which one fails. Fix the branch by hand, or fix a flaky check in the Team’s configuration.',
  },
  ci_not_finished: {
    chip: 'CI did not finish',
    sentence: 'The pull request’s CI was still running on its last commit when the repository’s wait ran out, so Ploeg did not mark it ready for review. The pull request stays open.',
    fix: 'Let CI finish on the pull request. If it often takes this long, raise ci.waitTimeout for the repository in Ploeg’s configuration.',
  },
  ci_not_passed: {
    chip: 'CI did not pass',
    sentence: 'CI on the pull request did not pass, but every failing check was cancelled or also fails on the base branch, so Ploeg sent nothing back to the writer. The pull request stays open.',
    fix: 'Open the failing checks Ploeg names. Re-run a cancelled check on the forge; fix a check that also fails on the base branch there first.',
  },
  review_failed: {
    chip: 'Reviewer kept failing',
    sentence: 'The agent reviewer failed on every try, so no agent reviewed this work, and Ploeg did not mark it ready for review.',
    fix: 'Read the reviewer’s failed Runs to see why. Review the change yourself, or fix the reviewer’s model or setup.',
  },
  credential_leak: {
    chip: 'Credential leaked',
    sentence: 'A Run leaked one of its credentials, so Ploeg stopped instead of retrying and tried to close the pull request. The history says whether that worked.',
    fix: 'Rotate the credential and read the commits on the branch before anything from it is merged.',
  },
  shared_budget_spent: {
    chip: 'Shared model budget spent',
    sentence: 'A LiteLLM budget wider than the Run’s own key, such as the Team’s, is spent, so the model gateway refused the agent and Ploeg stopped instead of retrying.',
    fix: 'Raise or reset the spent budget in LiteLLM.',
  },
  writing_run_failed_repeatedly: {
    chip: 'Writer kept failing',
    sentence: 'The writer failed three times in one Round without writing the branch, so Ploeg stopped trying.',
    fix: 'Read why the failed Runs stopped, then fix the brief or the agent setup, or pick another model.',
  },
  writing_run_killed_repeatedly: {
    chip: 'Cluster kept stopping the writer',
    sentence: 'Not the Work Item’s fault: the cluster stopped the writer before it could finish, so the work was never really tried.',
    fix: 'Look at the cluster (evictions, node pressure, image pulls), not the ticket.',
  },
  start_from_claude_code: {
    chip: 'Waits for Claude Code',
    sentence: 'The next Run has not started. It waits for the Claude Code of the person it acts for.',
    fix: 'Start it from your own Claude Code. If a machine of yours picks up Runs by itself, wait for it.',
  },
  run_on_own_computer: {
    chip: 'Waits for a computer',
    sentence: 'The next step runs on the computer of the person it acts for, and waits until they start it there.',
    fix: 'Start it in the Unfold panel of your cockpit, or with /unfold:work. Or run it on the cluster.',
  },
  person_question: {
    chip: 'Question for you',
    sentence: 'An agent asked a question only a person can answer, instead of guessing.',
    fix: 'Answer it here. The agents then go on with your answer.',
  },
  start_question: {
    chip: 'Question for you',
    sentence: 'Ploeg read the task before starting it and has a question first. No agent has run and nothing was spent.',
    fix: 'Answer it here. The work then starts, and every agent reads the question with your answer.',
  },
  start_too_big: {
    chip: 'Too big for one go',
    sentence: 'Ploeg read the task before starting it and thinks it is too big for one pull request. No agent has run and nothing was spent.',
    fix: 'Say here how to go on, for example which part to do first. The work then starts, and every agent reads your answer.',
  },
  taken_over: {
    chip: 'Taken over by a person',
    sentence: 'A person took the Run over. It stopped at a safe point, and its work is on the Work Item’s branch.',
    fix: 'Finish the change on the branch and push it, then hand it back so Ploeg continues from your commit.',
  },
  run_stuck: {
    chip: 'Agent is stuck',
    sentence: 'An agent reported that it cannot finish without a person.',
    fix: 'Read the stuck reason on that Run. Usually the ticket needs clarifying or splitting.',
    fixWithoutTicket: 'Open it to read what stopped it and to try again.',
  },
  plan_removed: {
    chip: 'Team plan removed',
    sentence: 'The Team’s plan was removed from the configuration during the attempt.',
    fix: 'Restore the plan, or move the task to another Team.',
  },
  approved_to_merge: {
    chip: 'Approved: merge it',
    sentence: 'The agent reviewers approved and the pull request is still open. Ploeg leaves the merge to you.',
    fix: 'Open the pull request, look at the change and press Merge there. Merging finishes the Work Item.',
  },
  merged_untracked: {
    chip: 'Merged',
    sentence: 'The pull request is merged, but Ploeg still holds the Work Item.',
    fix: 'Close the task in the tracker to finish it.',
  },
  pull_request_closed: {
    chip: 'Pull request closed',
    sentence: 'An agent reviewer approved, but the Work Item came back to you. Most likely someone closed the pull request without merging it.',
    fix: 'Check the pull request. Leave it closed, or try again.',
  },
  operator_failed: {
    chip: 'Session failed',
    sentence: 'The interactive Unfold session that drove this Work Item failed.',
    fix: 'Open the session and read why it failed. There you can try it again, start it over as a new session, or close this Work Item.',
  },
  stale_infrastructure: {
    chip: 'Infrastructure kept failing',
    sentence: 'Not the Work Item’s fault: the infrastructure failed so often that Ploeg stopped retrying.',
    fix: 'Look at the cluster and the model gateway, not the ticket.',
  },
  stale_attempts: {
    chip: 'Agents kept failing',
    sentence: 'The agents failed on every attempt, so Ploeg stopped retrying.',
    fix: 'Read why the failed Runs stopped, then fix the brief or the agent setup, or pick another model.',
  },
  operator_interrupted: {
    chip: 'Session interrupted',
    sentence: 'The Unfold session that drives this Work Item was interrupted. Ploeg keeps it stopped and will not retry it on its own.',
    fix: 'Open the linked session: deliver work its reviewer approved, run it again, or cancel it.',
  },
  operator_expired: {
    chip: 'Session lost contact',
    sentence: 'The Unfold session that drives this Work Item stopped renewing its lease, so Ploeg interrupted it.',
    fix: 'Open the linked session: deliver work its reviewer approved, run it again, or cancel it.',
  },
  operator_paused: {
    chip: 'Session paused',
    sentence: 'A person paused the Unfold session that drives this Work Item.',
    fix: 'Resume or cancel the linked session.',
  },
  operator_waiting_input: {
    chip: 'Session needs an answer',
    sentence: 'The Unfold session that drives this Work Item is waiting for a person to answer.',
    fix: 'Answer the question in the linked session.',
  },
  operator_stopped: {
    chip: 'Session stopped',
    sentence: 'The Unfold session that drives this Work Item stopped it. Ploeg starts it again only through that session.',
    fix: 'Open the linked session: deliver work its reviewer approved, run it again, or cancel it.',
  },
  unrecognised: {
    chip: 'Unrecognised reason',
    sentence: 'Ploeg recorded a reason code this version of Unfold does not recognise.',
    fix: 'Open the Work Item and read its history. A newer Unfold may explain this reason.',
  },
  unknown: {
    chip: 'Stopped; open for details',
    sentence: 'Ploeg stopped this Work Item without a reason Unfold recognises.',
    fix: 'Open the Work Item and read its history.',
  },
  ci_failed: {
    chip: 'CI did not pass',
    sentence: 'CI did not pass on the pull request, so it is not ready for review.',
    fix: 'Open the pull request’s checks. Run them again if they were cancelled, or fix the branch, before anyone reviews it.',
  },
  ci_running: {
    chip: 'CI running',
    sentence: 'CI is still running on the pull request. Review waits until it passes.',
    fix: 'Wait for CI to pass, then review the pull request.',
  },
  recorded: {
    chip: 'Needs a decision',
    sentence: 'Ploeg stopped this Work Item and asked a person to decide.',
    fix: 'Read what Ploeg recorded and the Work Item’s history, then decide in the tracker.',
  },
};

const planVariants = {
  no_pull_request: {
    fix: 'Check that the task says what must change and where. If the change is already there, close the task.',
  },
  changes_unresolved: {
    sentence: 'Every planned Round ran and the last reviewer still asked for changes. This Team’s plan has no fix Rounds left.',
    fix: 'Read the reviewer’s findings. Finish the branch by hand, or tell the next attempt what must change, in the ticket or when you press Try again.',
  },
};

const number = value => typeof value === 'number' && Number.isFinite(value);

const held = (spent, reserved) => number(spent) && number(reserved) && reserved > 0 && reserved >= spent;

const exactCodes = new Set(['plan_exhausted', 'nothing_changed', 'fix_round_cap_reached', 'checks_not_passed', 'ci_not_finished', 'ci_not_passed', 'review_failed', 'credential_leak', 'shared_budget_spent', 'budget_exhausted_before_fix_round', 'writing_run_failed_repeatedly', 'writing_run_killed_repeatedly', 'operator_failed', 'operator_interrupted', 'operator_expired', 'operator_paused', 'operator_waiting_input', 'start_from_claude_code', 'run_on_own_computer']);

const sessionCodes = new Set(['operator_failed', 'operator_interrupted', 'operator_expired', 'operator_paused', 'operator_waiting_input', 'operator_stopped']);

/** Whether an Unfold session drives the Work Item: its latest Shift runs on the session's `operator/` branch, so Ploeg refuses every restart but the session's own. */
export function sessionDriven(item) {
  return String(item?.latestShift?.branch ?? '').startsWith('operator/');
}

const answeredHere = new Set(['start_from_claude_code', 'run_on_own_computer', 'person_question', 'start_question', 'start_too_big', 'taken_over', 'approved_to_merge', 'merged_untracked']);

/** Whether a question to a person is why the work waits, so the next step is an answer in Unfold. */
export function asksAPerson(reason) {
  return ['person_question', 'start_question', 'start_too_big'].includes(reason?.code);
}

/** Whether the reason is about the Unfold session that drives the Work Item, so the next step happens on that session's page. */
export function sessionReason(reason) {
  return sessionCodes.has(reason?.code);
}

const reasonCode = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;

function classify(closeReason) {
  const text = String(closeReason ?? '').trim();
  const lower = text.toLowerCase();
  if (text === 'question_for_person') return { code: 'person_question', text };
  if (text === 'taken_over') return { code: 'taken_over', text };
  if (exactCodes.has(text)) return { code: text, text };
  if (lower.startsWith('budget held by unsettled runs')) return { code: 'budget_held', text };
  if (lower.startsWith('budget exhausted')) {
    const { spent, reserved } = parseBudgetReason(text);
    return { code: held(spent, reserved) ? 'budget_held' : 'budget_exhausted', text };
  }
  if (lower.startsWith('run stuck:')) return { code: 'run_stuck', text };
  if (lower === 'plan removed from configuration') return { code: 'plan_removed', text };
  if (text === 'review_approved' || text === 'pull_request_closed') return { code: 'pull_request_closed', text };
  if (reasonCode.test(text)) return { code: 'unrecognised', text };
  return { code: 'unknown', text };
}

function sentenceFor(code, text, item, demo) {
  if (code === 'budget_exhausted') {
    const { pool, spent, reserved } = parseBudgetReason(text);
    if (pool !== null) return `The attempt’s budget of ${money(pool)} could not pay for the next Round${spent !== null && !demo ? ` (spent ${money(spent)}${reserved !== null ? `, held ${money(reserved)}` : ''})` : ''}.`;
  }
  if (code === 'budget_held') {
    const { pool, spent, reserved } = parseBudgetReason(text);
    if (pool !== null && /^budget held/i.test(text)) return `Ploeg stopped because the attempt’s ${money(pool)} budget is held, not spent: ${spent > 0 ? `only ${money(spent)} was spent, and ` : ''}${money(reserved)} is still held for finished Runs whose spend Ploeg could not settle within a day.`;
    if (pool !== null) return `Ploeg stopped because the attempt’s ${money(pool)} budget could not pay for the next Round, but ${spent > 0 ? `only ${money(spent)} was spent` : 'nothing was spent'}. ${money(reserved)} was held for Runs whose spend Ploeg had not settled yet.`;
  }
  if (code === 'run_stuck') {
    const { role, round } = parseStuckReason(text);
    if (role) return `The ${role} reported that it cannot finish${round ? ` in Round ${round}` : ''} without a person.`;
  }
  if (code === 'writing_run_killed_repeatedly' && number(item.infraFailures) && item.infraFailures > 0) return `Not the Work Item’s fault: the cluster stopped the writer ${item.infraFailures} ${item.infraFailures === 1 ? 'time' : 'times'} before it could finish, so the work was never really tried.`;
  if (code === 'pull_request_closed' && text === 'pull_request_closed') return 'CI stopped this Work Item, and then someone closed its pull request without merging it.';
  if (code === 'unrecognised') return `Ploeg recorded the reason code “${text}”, which this version of Unfold does not recognise.`;
  if (code === 'unknown' && text) return /[.!?]$/.test(text) ? `Ploeg recorded: “${text}”` : `Ploeg recorded: “${text}”.`;
  return copy[code].sentence;
}

const reasonGlyphs = Object.freeze({
  plan_exhausted: 'pull-request',
  nothing_changed: 'pull-request',
  fix_round_cap_reached: 'eye',
  budget_exhausted: 'coins',
  budget_exhausted_before_fix_round: 'coins',
  budget_held: 'lock',
  checks_not_passed: 'x-circle',
  ci_not_finished: 'clock',
  ci_not_passed: 'x-circle',
  review_failed: 'eye-off',
  credential_leak: 'shield',
  shared_budget_spent: 'coins',
  writing_run_failed_repeatedly: 'x-circle',
  writing_run_killed_repeatedly: 'zap',
  start_from_claude_code: 'terminal',
  run_on_own_computer: 'terminal',
  person_question: 'help-circle',
  start_question: 'help-circle',
  start_too_big: 'help-circle',
  taken_over: 'pause-circle',
  run_stuck: 'pause-circle',
  plan_removed: 'settings',
  pull_request_closed: 'circle-slash',
  approved_to_merge: 'pull-request',
  merged_untracked: 'check-circle',
  operator_failed: 'sessions',
  operator_interrupted: 'sessions',
  operator_expired: 'sessions',
  operator_paused: 'pause-circle',
  operator_waiting_input: 'sessions',
  operator_stopped: 'sessions',
  unrecognised: 'help-circle',
  stale_infrastructure: 'zap',
  stale_attempts: 'clock',
  unknown: 'help-circle',
});

/** The glyph that tells one reason from another at a glance: by `code`, else the reason's own glyph, else `alert`. */
export function reasonGlyph(reason) {
  return reasonGlyphs[reason?.code] || reason?.glyph || 'alert';
}

function build(code, item, text = '', demo = false) {
  const entry = copy[code === 'unknown' && text ? 'recorded' : code];
  const fix = !heldByTracker(item) && entry.fixWithoutTicket || entry.fix;
  const requeue = sessionCodes.has(code) || answeredHere.has(code) ? '' : `Then assign the task to the Team again in ${trackerOf(item.provider)}.`;
  return {
    code,
    chip: code === 'unrecognised' ? `Unrecognised: ${text}` : entry.chip,
    sentence: sentenceFor(code, text, item, demo),
    fix,
    requeue,
    action: requeue && heldByTracker(item) ? `${fix} ${requeue}` : fix,
    trackerUrl: typeof item.url === 'string' ? item.url : '',
    tone: code.startsWith('stale_') ? 'severe' : 'attention',
    glyph: reasonGlyphs[code] || 'alert',
  };
}

const ownFixes = Object.freeze({
  working: { mine: 'Push the branch and open a pull request.', theirs: 'Nothing is needed from you.' },
  turn: { mine: 'Push to the same branch, then have it read again.', theirs: 'Nothing is needed from you.' },
});

function ownReason(item) {
  const words = ownWorkWords(item);
  const { mine, name } = item.ownWork;
  const fix = ownFixes[words.stage][mine ? 'mine' : 'theirs'];
  const sentence = words.stage === 'turn' ? turnSentence(item) : `${mine ? 'You do this yourself' : `${name} does this themselves`}. No agent works on it.`;
  return { code: `own_${words.stage}`, chip: words.chip, sentence, fix, requeue: '', action: fix, trackerUrl: typeof item.url === 'string' ? item.url : '', tone: words.tone, glyph: words.glyph };
}

/** Whether a reason says that a person does the Work Item themselves, so nothing of it starts again by itself. */
export const ownWorkReason = reason => /^own_(?:working|turn)$/.test(reason?.code ?? '');

/**
 * The list-level reason a Work Item waits on a person, from `latestShift.closeReason` (or a top-level
 * `closeReason`), `attempts` and `infraFailures`. It covers `needs_human` and `stale`; every other state
 * returns null. An unresolved repository is never the reason; see `routingWarning`. A free-text close reason
 * keeps the code `unknown` and reads "Needs a decision", with Ploeg's text in the sentence. A snake_case code this
 * version does not know gets the code `unrecognised` and the chip "Unrecognised: <code>". With `demo`, a budget
 * sentence names the budget but no spend, because the demo spends nothing. An `awaiting_review` Work Item gets
 * its `reviewHold`, so a pull request whose CI did not pass or still runs says so. A `needs_human` item whose `question`
 * is a typed question to a person (Now attaches it), or whose Shift closed `question_for_person` (Ploeg ADR-0121), reads
 * "Question for you". So does one Ploeg asked about before its first Run (see `startCheck`), with its own sentence. One whose pull request merged after its last Shift closed reads "Merged" whatever stopped it, except
 * a leaked credential, because starting it again would spend on work that is already in. One a person does themselves
 * says who, whatever stopped the agents before.
 * @param {object | null | undefined} item
 * @param {{ demo?: boolean }} [options]
 * @returns {Reason | null}
 */
export function listReason(item, { demo = false } = {}) {
  if (item?.state === 'awaiting_review') return reviewHold(item);
  if (!item || !['needs_human', 'stale'].includes(item.state)) return null;
  if (['working', 'turn'].includes(ownWorkStage(item))) return ownReason(item);
  if (item.state === 'stale') return build(number(item.infraFailures) && item.infraFailures >= 10 ? 'stale_infrastructure' : 'stale_attempts', item);
  const closeReason = item.latestShift?.closeReason ?? item.closeReason ?? '';
  if (mergedAfterItStopped(item) && !sessionDriven(item) && closeReason !== 'credential_leak') return build('merged_untracked', item);
  if (waitsForOwnComputer(item)) return build('run_on_own_computer', item);
  if (waitsForClaudeCode(item)) return build('start_from_claude_code', item);
  const check = startCheck(item);
  if (check) return build(check.tooBig ? 'start_too_big' : 'start_question', item);
  if (item.question?.typed === true) return build('person_question', item);
  const { code, text } = item.latestShift && !item.latestShift.closedAt && !item.closeReason ? { code: 'unknown', text: '' } : classify(closeReason);
  if (sessionDriven(item) && !sessionCodes.has(code)) return build('operator_stopped', item);
  return build(approvedCode(code, item), item, text, demo);
}

/** Whether a Work Item's next Run waits for a person's own Claude Code to start it, so nothing stopped and Ploeg decides nothing. */
export function waitsForClaudeCode(item) {
  return item?.state === 'needs_human' && Boolean(item.waitingForClient) && !waitsForOwnComputer(item);
}

function mergedAfterItStopped(item) {
  return Date.parse(item.pullRequest?.mergedAt ?? '') > Date.parse(item.latestShift?.closedAt ?? '');
}

function approvedCode(code, item) {
  if (code !== 'pull_request_closed') return code;
  if (item?.pullRequestState === 'open') return 'approved_to_merge';
  if (item?.pullRequestState === 'merged') return 'merged_untracked';
  return code;
}

/** Whether a Work Item that needs you is only waiting for you to merge: the agent reviewers approved and its pull request is still open. */
export function approvedToMerge(item) {
  return item?.state === 'needs_human' && (item.latestShift?.closeReason ?? item.closeReason) === 'review_approved' && item.pullRequestState === 'open';
}

const ciHolds = Object.freeze({ failure: 'ci_failed', error: 'ci_failed', pending: 'ci_running' });
const pullNumber = item => {
  if (number(item.pullRequest?.number)) return item.pullRequest.number;
  const match = /\/(?:pulls?|merge_requests)\/(\d+)\/?$/.exec(String(item.pullRequestUrl || item.pullRequest?.url || ''));
  return match ? Number(match[1]) : null;
};

/**
 * The names of the checks that failed or errored in a pull request's CI, as Ploeg captured it on the head commit.
 * @param {{ checks?: { context?: string, state?: string }[] } | null | undefined} ci
 * @returns {string[]}
 */
export function failingChecks(ci) {
  return (Array.isArray(ci?.checks) ? ci.checks : []).filter(check => check?.state === 'failure' || check?.state === 'error').map(check => String(check.context ?? '').trim()).filter(Boolean);
}

const namedChecks = 3;
/**
 * What ran when CI passed, in words a person can judge the change by. Few checks are named, because a single passing
 * one may be a review bot and not a test. A check that failed without holding back the merge is always named.
 * @param {{ checks?: { context?: string, state?: string }[] } | null | undefined} ci
 * @returns {string}
 */
export function passedChecksText(ci) {
  const names = (Array.isArray(ci?.checks) ? ci.checks : []).filter(check => check?.state === 'success').map(check => String(check.context ?? '').trim()).filter(Boolean);
  const optional = failingChecks(ci);
  const ran = !names.length ? '' : names.length === 1 ? `Only one check ran: ${names[0]}.` : names.length > namedChecks ? `${names.length} checks ran.` : `These checks ran: ${names.join(', ')}.`;
  return [
    ran,
    optional.length ? `Did not pass, and may fail without stopping the merge: ${optional.join(', ')}.` : '',
  ].filter(Boolean).join(' ');
}

/**
 * Why a pull request Ploeg handed over for review is not ready for a person yet, from the `ci` it carries: `ci_failed`
 * when CI did not pass on its head commit (failure or error), `ci_running` while it still runs. Null for any other
 * state, when CI passed, and when the forge reported no CI, so a missing report never invents a blocker. `lead`
 * says it in one sentence; `sentence` adds the checks that did not pass.
 * @param {{ state?: string, ci?: { state?: string, checks?: { context?: string, state?: string }[] } | null, pullRequest?: { number?: number | null, url?: string } | null, pullRequestUrl?: string, url?: string } | null | undefined} item
 * @returns {Reason | null}
 */
export function reviewHold(item) {
  const code = item?.state === 'awaiting_review' ? ciHolds[item.ci?.state] : undefined;
  if (!code) return null;
  const pull = pullNumber(item);
  const subject = pull ? `pull request #${pull}` : 'the pull request';
  const failing = failingChecks(item.ci);
  const lead = code === 'ci_failed' ? `CI did not pass on ${subject}, so it is not ready for review.` : `CI is still running on ${subject}. Review waits until it passes.`;
  const sentence = failing.length ? `${lead} Not passing: ${failing.join(', ')}.` : lead;
  const fix = copy[code].fix;
  return { code, chip: copy[code].chip, lead, sentence, fix, requeue: '', action: fix, trackerUrl: typeof item.url === 'string' ? item.url : '', tone: code === 'ci_failed' ? 'danger' : 'live', glyph: ciState(item.ci.state).glyph };
}

/**
 * Which Now group a waiting Work Item belongs to. A pull request whose CI did not pass needs you, not a review;
 * one whose CI still runs stays ready for review. A Work Item the agent reviewers approved whose pull request is still
 * open (`approvedToMerge`) is ready for review too. Every other state needs you.
 * @param {{ state?: string, ci?: { state?: string } | null }} item
 * @returns {'review' | 'needs' | 'proposed'}
 */
export function waitingGroup(item) {
  if (item?.state === 'proposed') return 'proposed';
  if (item?.state === 'awaiting_review') return reviewHold(item)?.code === 'ci_failed' ? 'needs' : 'review';
  return approvedToMerge(item) ? 'review' : 'needs';
}

/**
 * The secondary "Not routed" warning: Ploeg matched no repository for the task (`target` is null) and the item
 * is not registered by hand. Returns null when the target is known or not reported.
 * @returns {Warning | null}
 */
export function routingWarning(item) {
  if (!item || item.target !== null || item.provider === 'manual') return null;
  return { code: 'not_routed', chip: 'Not routed', sentence: 'No routing rule matched a repository, so the Run used the Team’s fallback repository. Add a repository label or a routing rule to the task.', fix: 'Add a repository label or a routing rule to the task.', tone: 'attention', glyph: 'alert' };
}

const newestFirst = (a, b) => { try { const x = BigInt(a.id), y = BigInt(b.id); return x < y ? 1 : x > y ? -1 : 0; } catch { return 0; } };

function relevantRun(detail, reason, closeReason) {
  const runs = [...(detail.runs || [])].sort(newestFirst);
  if (reason.code === 'run_stuck') {
    const { role, round } = parseStuckReason(closeReason);
    const acting = runs.filter(run => !run.shadow);
    return acting.find(run => run.outcome === 'stuck' && (!role || run.role === role) && (round === null || run.round === round)) || acting.find(run => run.outcome === 'stuck') || null;
  }
  if (['writing_run_failed_repeatedly', 'writing_run_killed_repeatedly', 'stale_attempts', 'stale_infrastructure', 'budget_held'].includes(reason.code)) return runs.find(run => run.writes && (run.outcome === 'failed' || run.failureReason)) || runs.find(run => run.outcome === 'failed' || run.failureReason) || null;
  if (['checks_not_passed', 'ci_not_finished', 'ci_not_passed'].includes(reason.code)) return runs.find(run => run.writes && (run.outcome === 'pr_opened' || run.outcome === 'pr_updated')) || null;
  if (reason.code === 'nothing_changed') return runs.find(run => run.writes && run.outcome === 'no_change_needed') || null;
  if (reason.code === 'review_failed') return runs.find(run => !run.writes && !run.shadow && (run.outcome === 'failed' || run.failureReason)) || null;
  if (Object.hasOwn(parkedCautions, reason.code)) return runs.find(run => run.outcome === 'failed' && run.failureReason === reason.code) || null;
  if (reason.code === 'unknown') return runs.find(run => run.outcome === 'stuck') || null;
  return null;
}

const pullRequestPath = /\/(?:pulls?|merge_requests)\/\d+\/?$/;

function planVariant(detail, shift) {
  const runs = (detail.runs || []).filter(run => !shift?.id || !run.shiftId || run.shiftId === shift.id);
  const readers = runs.filter(run => !run.writes && !run.shadow && run.state === 'finished').sort((a, b) => (a.round || 0) - (b.round || 0) || -newestFirst(a, b));
  if (readers.at(-1)?.verdict === 'request_changes') return { variant: 'changes_unresolved', writer: null };
  const writers = runs.filter(run => run.writes).sort(newestFirst);
  const reported = writers.some(run => run.outcome === 'pr_opened' || run.outcome === 'pr_updated')
    || (detail.checkpoints || []).some(entry => entry.prUrl)
    || runs.some(run => (run.links || []).some(link => pullRequestPath.test(String(link))));
  if (reported) return null;
  return { variant: 'no_pull_request', writer: writers[0] || null };
}

function noPullRequestSentence(writer) {
  if (!writer) return 'Every planned Round ran, but no writer ran, so there is no pull request to review.';
  if (writer.outcome === 'no_change_needed') return 'Every planned Round ran, but the writer changed nothing, so there is no pull request to review.';
  return 'Every planned Round ran, but no writer reported a pull request.';
}

const cancelledCheck = /not sent to the writer because the forge reports it cancelled/;
const baseCheck = /not sent to the writer because it also fails on the base commit/;

function ciCancelled(headline) {
  if (!headline || !cancelledCheck.test(headline) || baseCheck.test(headline)) return null;
  const sentence = /the forge cannot re-run CI/.test(headline)
    ? 'Every failing check on the pull request was cancelled, not failed, and this forge cannot re-run CI for Ploeg, so Ploeg stopped and sent nothing back to the writer. The pull request stays open.'
    : 'Every failing check on the pull request was cancelled, not failed, and still did not pass after one re-run, so Ploeg sent nothing back to the writer. The pull request stays open.';
  const fix = 'Re-run the cancelled CI run on the forge. When it passes, the pull request is ready: review and merge it yourself, or hand it back to the Team.';
  return { sentence, fix };
}

const cloneSummary = /^\s*git clone failed\.?\s*$/i;
const cloneHeadline = /— git clone failed\.?\s*$/i;
const cloneOutput = /^\s*(?:git clone failed\b|Cloning into '[^\n]*\n(?:[^\n]*\n)*?fatal: )/i;
const forgeUnreachable = /could not resolve host|resolving timed out|connection timed out|connection refused|failed to connect to|network is unreachable/i;
const forgeRefused = /authentication failed|could not read username|repository not found|returned error: 40[13]\b/i;

/**
 * Whether a stuck Run stopped because its workspace could not clone the repository, and why, from Ploeg's free text.
 * It answers only for Ploeg's own words: a Run summary that is exactly "git clone failed", a needs-human sentence that
 * ends with it, or a stuck reason that starts with it or with git's "Cloning into" followed by a `fatal:` line. An
 * agent's own prose that mentions a clone returns null. `unreachable` means the cluster could not reach the
 * repository's host, `access` that the forge refused the bot, `unknown` every other clone failure.
 * @param {{ stuckReason?: string | null, summary?: string | null } | null | undefined} run the stuck Run
 * @param {string | null | undefined} [headline] Ploeg's needs-human sentence
 * @returns {'unreachable' | 'access' | 'unknown' | null}
 */
export function cloneFailure(run, headline = '') {
  const said = String(run?.stuckReason ?? '');
  const summarised = cloneSummary.test(String(run?.summary ?? ''));
  if (!summarised && !cloneHeadline.test(String(headline ?? '')) && !cloneOutput.test(said)) return null;
  if (forgeUnreachable.test(said)) return 'unreachable';
  if (forgeRefused.test(said)) return 'access';
  return 'unknown';
}

const refusedTarget = /^target "[^"]*" is not ready: (.+)$/s;

/**
 * Why Ploeg refused to start a Run on its repository, such as one that is archived, has no `AGENTS.md` or was renamed,
 * or '' when the Run stopped for another reason. Ploeg writes this itself before the agent starts.
 * @param {{ outcome?: string | null, summary?: string | null, stuckReason?: string | null } | null | undefined} run
 * @returns {string}
 */
export function refusedRepository(run) {
  return run?.summary === 'target not ready' ? refusedTarget.exec(String(run.stuckReason ?? ''))?.[1] ?? '' : '';
}

const undeliveredSummaries = Object.freeze({
  'the writer changed the checkout but delivered none of it': 'left_behind',
  "the writer's push was refused": 'push_refused',
  'the writer pushed its branch but opened no pull request': 'no_pull_request',
  'the writer opened a pull request without a change': 'empty_pull_request',
  'the pull request targets another branch than this work': 'other_base',
});
const refusedPush = /^the writer's last push did not arrive, (the forge|Ploeg) refused it: (.+?)\. The writer (?:opened|pushed)/s;
const pushedBranch = /^the work is on branch (\S+) at commit /;
const otherBase = /pull request (\d+) \(\S*\) merges \S+ into (\S+), but this work is for (\S+?)\.(?:\s|$)/;

/**
 * How the work of a writing Run got lost on its way to a person, or null when the Run stopped for another reason. Ploeg
 * finds this after the agent ended, and its summary says which: `left_behind` never left the agent's checkout,
 * `push_refused` was refused by the forge or by Ploeg (`by`, `why`), `no_pull_request` is on `branch` without a pull
 * request, `empty_pull_request` has one without a change, and `other_base` has one (`number`) that merges into `into`
 * instead of `branch`.
 * @param {{ summary?: string | null, stuckReason?: string | null } | null | undefined} run
 * @returns {{ kind: string, by: string, why: string, branch: string, number: string, into: string } | null}
 */
export function undeliveredWork(run) {
  const summary = String(run?.summary ?? '');
  if (!Object.hasOwn(undeliveredSummaries, summary)) return null;
  const said = String(run.stuckReason ?? '');
  const [, by = '', why = ''] = refusedPush.exec(said) ?? [];
  const [, number = '', into = '', target = ''] = otherBase.exec(said) ?? [];
  return { kind: undeliveredSummaries[summary], by, why, branch: pushedBranch.exec(said)?.[1] ?? target, number, into };
}

const cloneCauses = {
  unreachable: {
    cause: 'the cluster could not reach the repository’s host',
    fix: 'Check DNS and the network from the cluster to the repository’s host, not the ticket.',
  },
  access: {
    cause: 'the forge refused the bot’s access to the repository',
    fix: 'Give the bot user read access to the repository and check the Secret reference for its token, not the ticket.',
  },
  unknown: {
    cause: 'the repository could not be cloned',
    fix: 'Read the git output on that Run and fix what stopped the clone, not the ticket.',
  },
};

const retryCautions = {
  unreachable: 'The Run fails again if the cluster still cannot reach the repository’s host.',
  access: 'Nothing changed since it failed, so the same result is likely unless the cause was fixed.',
  unknown: 'Nothing changed since it failed, so the same result is likely unless the cause was fixed.',
};

const parkedCautions = Object.freeze({
  credential_leak: 'A new attempt does not undo the leak. Rotate the credential and read the pushed commits first.',
  shared_budget_spent: 'The Run fails again until the spent budget is raised or reset in LiteLLM.',
});

/**
 * Whether a person may start the Work Item again from Unfold with Try again: its reason names a restart (`requeue`),
 * so it is not a question, a take-over, a merge that waits or a reason its driving session acts on.
 * @param {Reason | null | undefined} reason
 * @returns {boolean}
 */
export function retryable(reason) {
  return Boolean(reason?.requeue);
}

const infrastructureCodes = new Set(['writing_run_killed_repeatedly', 'stale_infrastructure']);

/** Whether the work stopped on something outside itself that stops other work as well, so that repairing it once clears the whole group. */
export const sharedCause = reason => reason?.code === 'shared_budget_spent' || infrastructureCodes.has(reason?.code);

/**
 * What the failed Runs given have in common: `infra` when every one failed on infrastructure, and the `owner` of the
 * newest one's fault. Shadow Runs and Runs that did not fail are left out. Null when none failed.
 * @param {object[] | null | undefined} runs a Work Item's Runs, newest first
 * @returns {{ infra: boolean, owner: string } | null}
 */
export function failedRunsFault(runs) {
  const faults = (runs || []).filter(run => run.outcome === 'failed' && !run.shadow).map(runFailure);
  return faults.length ? { infra: faults.every(fault => Boolean(fault?.infra)), owner: faults[0]?.owner || '' } : null;
}

/**
 * The infrastructure that has to be healthy before a new attempt can end differently, or null. Either the reason says
 * the cluster stopped the Work Item (`writing_run_killed_repeatedly`, `stale_infrastructure`), or its failed Runs all
 * failed on infrastructure (`lastFailure`, from `failedRunsFault`), whose `owner` then names the part.
 * @param {{ code?: string } | null | undefined} reason
 * @param {{ infra?: boolean, owner?: string } | null} [lastFailure]
 * @returns {{ owner: string } | null}
 */
export function infraFault(reason, lastFailure = null) {
  if (infrastructureCodes.has(reason?.code)) return { owner: 'the cluster' };
  return lastFailure?.infra ? { owner: lastFailure.owner || 'the cluster' } : null;
}

/**
 * The one sentence that warns a person before Try again that a new attempt is likely to end the same way, for Now and
 * the Work Item page alike; empty when nothing says so. A failed clone (`variant` `clone_failed`) is worded by its
 * `cause`; an agent the system killed says it needs more memory; a leaked credential and a spent shared budget, after which Ploeg never retries, say what has to happen first;
 * an infrastructure fault (`infraFault`) names the part that has to be healthy. A page that shows it makes
 * Try again the quieter button.
 * @param {{ code?: string, variant?: string | null, cause?: string | null } | null | undefined} reason
 * @param {{ infra?: boolean, owner?: string } | null} [lastFailure] what the Work Item's failed Runs have in common
 * @returns {string}
 */
export function retryCaution(reason, lastFailure = null) {
  if (reason?.variant === 'clone_failed') return retryCautions[reason.cause] || retryCautions.unknown;
  if (reason?.variant === 'repository_refused') return 'Ploeg refuses it again until the repository is repaired.';
  if (reason?.variant === 'not_delivered' && reason.cause === 'push_refused') return 'It is refused again until somebody settles the reason.';
  if (Object.hasOwn(parkedCautions, reason?.code ?? '')) return parkedCautions[reason.code];
  if (reason?.run?.failure?.retryCaution) return reason.run.failure.retryCaution;
  const infra = infraFault(reason, lastFailure);
  return infra ? `Not the Work Item’s fault. Trying again is likely to fail the same way until ${infra.owner} is healthy, so check Status first.` : '';
}

function cloneFailed(kind, run) {
  const { cause, fix } = cloneCauses[kind];
  const who = run?.role ? `the ${run.role}’s Run` : 'the Run';
  const sentence = `Not the Work Item’s fault: ${cause}, so ${who} stopped${run?.round ? ` in Round ${run.round}` : ''} before any agent work was tried. It asks you nothing, and an answer cannot fix it.`;
  return { sentence, fix };
}

function notDelivered({ kind, by, why, branch, number, into }, run) {
  const who = run.role ? `The ${run.role}` : 'The agent';
  const round = run.round ? ` in Round ${run.round}` : '';
  if (kind === 'push_refused') return {
    sentence: `${who} made a change${round}, but ${why ? `${by} refused it: ${why.replace(/[.\s]+$/, '')}` : 'it was refused'}. There is nothing new to review.`,
    fix: 'Show that reason to whoever manages the repository. Either they change the rule, or you say on the task how to meet it.',
  };
  if (kind === 'no_pull_request') return {
    sentence: `${who} put its change${round} on ${branch ? `branch ${branch}` : 'its branch'} but opened no pull request, so there is nothing to review yet.`,
    fix: 'A new attempt goes on from that branch. You can also open the pull request yourself.',
  };
  if (kind === 'other_base') return {
    sentence: `${number ? `Pull request #${number}` : 'The pull request'} merges into ${into || 'another branch'}, but this work is for ${branch || 'the branch of the task'}.`,
    fix: `Point the pull request at ${branch || 'that branch'}, or finish it yourself.`,
  };
  if (kind === 'empty_pull_request') return {
    sentence: `${who} opened a pull request${round} without a change in it.`,
    fix: 'When the code already does what the task asks, close the pull request and the task. Otherwise say on the task what is missing.',
  };
  return {
    sentence: `${who} changed the code${round} but never handed the change in, so there is nothing new to review. A new attempt makes the change again.`,
    fix: 'Nothing on the task has to change.',
  };
}

function repositoryRefused(why, run) {
  const who = run.role ? `the ${run.role}` : 'the agent';
  const sentence = `Ploeg did not start ${who}${run.round ? ` in Round ${run.round}` : ''}: ${why.replace(/[.\s]+$/, '')}. It asks you nothing, and an answer cannot fix it.`;
  return { sentence, fix: 'Repair the repository on the forge, or correct it in Ploeg’s configuration.' };
}

function agentFailed(failure, run) {
  const who = run.role ? `The ${run.role}’s Run` : 'The Run';
  const sentence = `${who} stopped${run.round ? ` in Round ${run.round}` : ''}: ${failure.label.replace(/^The /, 'the ')}. It asks you nothing, and an answer cannot fix it.`;
  return { sentence, fix: failure.next || failure.action };
}

const budgetCodes = new Set(['budget_exhausted', 'budget_exhausted_before_fix_round', 'budget_held']);

function heldDetail(detail, shift, reason) {
  const runs = (detail.runs || []).filter(run => !shift?.id || run.shiftId === shift.id);
  const failures = runs.map(run => failureReason(run.failureReason)).filter(Boolean);
  const infra = failures.filter(meta => meta.infra);
  const { pool, spent, reserved } = parseBudgetReason(shift?.closeReason ?? '');
  const cause = infra.length ? infra[0] : failures[0];
  const parts = [reason.sentence];
  if (cause) parts.push(`${plural(failures.length, 'Run')} failed first: ${cause.label.replace(/^The /, 'the ')}${infra.length && infra.length === failures.length ? ', which is infrastructure, not the agent' : ''}.`);
  const now = shift?.reservedUsd;
  if (number(now) && number(reserved) && number(pool) && number(spent) && now < reserved) parts.push(now > 0 ? `Ploeg has since released part of that hold: ${money(now)} is still held.` : `Ploeg has since released that hold, so ${money(Math.max(0, pool - spent))} of the budget is free again.`);
  const fix = cause ? `${cause.next || cause.action} The budget itself was not the problem.` : reason.fix;
  return { sentence: parts.join(' '), fix, action: `${fix} ${reason.requeue}` };
}

/** Whether every writing Run of the attempt ended without a change, so its pull request is the one an earlier attempt left. */
function changedNothing(detail, shift) {
  const writers = (detail.runs || []).filter(entry => entry.writes && !entry.shadow && (!shift?.id || entry.shiftId === shift.id));
  return writers.length > 0 && writers.every(entry => entry.outcome === 'no_change_needed');
}

const killedWriters = (detail, shift) => (detail.runs || []).filter(entry => entry.writes && (!shift?.id || entry.shiftId === shift.id) && failureReason(entry.failureReason)?.infra).length;

/**
 * The detail-level reason: the list reason, with the same `code` and `chip` as every list shows, refined with what the
 * detail shows. It carries Ploeg's own sentence from the latest `work_item.needs_human` event as a quote (`headline`,
 * null when absent; always null for `plan_exhausted`, whose Ploeg sentence reads as if the work were ready to
 * merge, and for the budget reasons and a failed clone, whose Ploeg sentence only repeats Unfold's) and, for stuck or failing Runs, the matching Run (`run`: its id, Role, Round, `text` from its stuck reason or
 * summary, and its failure reason meta). For `plan_exhausted` it tells the two causes apart with `variant`
 * (`no_pull_request`: no writer reported one; `changes_unresolved`: the last reviewer asked for changes), which
 * changes the sentence and the fix but not the chip. For `budget_held` it names the failure that came first and
 * whether Ploeg has released the hold since, and points the fix at that failure instead of the budget. For `ci_not_passed`
 * whose every named check was cancelled it sets `variant` `ci_cancelled` and points the fix at re-running CI. For `run_stuck`
 * whose Run could not clone the repository (`cloneFailure`) it sets `variant` `clone_failed`: the sentence says the Work Item
 * is not at fault and no agent work was tried, and the fix points at the network or the bot's access; `cause` is then
 * `unreachable`, `access` or `unknown` (null for every other reason). A `run_stuck` Run that carries a failure reason did not
 * ask for a person: its harness broke. It sets `variant` `agent_failed`, and the sentence and the fix come from that failure. A Run
 * Ploeg refused to start on its repository (`refusedRepository`) sets `variant` `repository_refused`, and the sentence says why.
 * A writing Run whose change never reached a person (`undeliveredWork`) sets `variant` `not_delivered` and its kind as `cause`. `caution` is the `retryCaution` of a reason that
 * names a restart, read with the failed Runs of the latest Shift, and empty otherwise. Returns null unless the item is
 * `needs_human` or `stale`.
 */
export function detailReason(detail) {
  const item = detail?.item;
  if (!item) return null;
  const shift = detail.shifts?.[0] ?? item.latestShift ?? null;
  const typed = item.state === 'needs_human' && detailQuestions(detail).some(entry => entry.to === 'person' && entry.waitingForPerson);
  let reason = listReason({ ...item, latestShift: shift, ...(typed ? { question: { typed: true } } : {}) }, { demo: Boolean(detail.demo) });
  if (!reason) return null;
  const event = (detail.events || []).find(entry => entry.action === `work_item.${item.state}` && entry.detail?.reason);
  let headline = event ? String(event.detail.reason) : null;
  const closeReason = shift?.closeReason ?? '';
  const run = relevantRun(detail, reason, closeReason);
  if (reason.code === 'writing_run_killed_repeatedly' && !(number(item.infraFailures) && item.infraFailures > 0)) {
    const killed = killedWriters(detail, shift);
    if (killed > 1) reason = { ...reason, sentence: sentenceFor(reason.code, '', { ...item, infraFailures: killed }) };
  }
  if ((reason.code === 'unknown' || reason.code === 'operator_stopped') && headline) {
    const recorded = classify(headline);
    if (reason.code === 'operator_stopped' ? sessionCodes.has(recorded.code) : recorded.code !== 'unknown') { reason = build(recorded.code, item, recorded.text, Boolean(detail.demo)); headline = null; }
  }
  if (reason.code === 'pull_request_closed' && headline && /a person is asked to merge/i.test(headline) && !/closed without merging/i.test(headline)) {
    reason = build('approved_to_merge', item, closeReason, Boolean(detail.demo));
    headline = null;
  }
  if (reason.code === 'approved_to_merge' && changedNothing(detail, shift)) reason = { ...reason, sentence: 'The last attempt changed nothing, and the agent reviewers approved the pull request as it already was. Changes you asked for are not in it.' };
  if (budgetCodes.has(reason.code) || ['merged_untracked', 'start_from_claude_code', 'run_on_own_computer'].includes(reason.code) || ownWorkReason(reason) || startCheck(item)) headline = null;
  if (reason.code === 'writing_run_failed_repeatedly') {
    headline = null;
    const sentence = `${run?.role ? `The ${run.role}` : 'The writer'} failed three times ${run?.round ? `in Round ${run.round}` : 'in one Round'} without writing the branch, so Ploeg stopped trying.`;
    const fix = runFailure(run)?.next || reason.fix;
    reason = { ...reason, sentence, fix, action: `${fix} ${reason.requeue}` };
  }
  if (reason.code === 'shared_budget_spent' && run?.failureReason === reason.code) reason = { ...reason, sentence: `${runFailure(run).label}, so the model gateway refused the agent and Ploeg stopped instead of retrying.` };
  if (reason.code === 'budget_held') reason = { ...reason, ...heldDetail(detail, shift, reason) };
  let variant = null;
  const fault = reason.code === 'writing_run_killed_repeatedly' ? runFailure(run) : null;
  if (fault?.remedy) {
    variant = 'forge_fault';
    headline = null;
    const count = number(item.infraFailures) && item.infraFailures > 0 ? item.infraFailures : killedWriters(detail, shift);
    reason = { ...reason, sentence: `Not the Work Item’s fault: ${fault.label.replace(/^The /, 'the ')}${count > 1 ? ` ${count} times` : ''}, so the work was never really tried.`, fix: fault.remedy, action: `${fault.remedy} ${reason.requeue}` };
  }
  const cancelled = reason.code === 'ci_not_passed' ? ciCancelled(headline) : null;
  if (cancelled) {
    variant = 'ci_cancelled';
    reason = { ...reason, ...cancelled, action: `${cancelled.fix} ${reason.requeue}` };
  }
  const clone = reason.code === 'run_stuck' ? cloneFailure(run, headline) : null;
  if (clone) {
    variant = 'clone_failed';
    headline = null;
    const refined = cloneFailed(clone, run);
    reason = { ...reason, ...refined, action: `${refined.fix} ${reason.requeue}` };
  }
  const refusal = reason.code === 'run_stuck' && !clone ? refusedRepository(run) : '';
  if (refusal) {
    variant = 'repository_refused';
    headline = null;
    const refined = repositoryRefused(refusal, run);
    reason = { ...reason, ...refined, action: `${refined.fix} ${reason.requeue}` };
  }
  const failure = reason.code === 'run_stuck' && !clone && !refusal ? runFailure(run) : null;
  if (failure) {
    variant = 'agent_failed';
    headline = null;
    const refined = agentFailed(failure, run);
    reason = { ...reason, ...refined, action: `${refined.fix} ${reason.requeue}` };
  }
  const undelivered = reason.code === 'run_stuck' && !clone && !refusal && !failure ? undeliveredWork(run) : null;
  if (undelivered) {
    variant = 'not_delivered';
    headline = null;
    const refined = notDelivered(undelivered, run);
    reason = { ...reason, ...refined, action: `${refined.fix} ${reason.requeue}` };
  }
  if (reason.code === 'plan_exhausted') {
    headline = null;
    const found = planVariant(detail, shift);
    if (found) {
      variant = found.variant;
      const entry = planVariants[variant];
      const sentence = variant === 'no_pull_request' ? noPullRequestSentence(found.writer) : entry.sentence;
      reason = { ...reason, sentence, fix: entry.fix, action: `${entry.fix} ${reason.requeue}` };
    }
  }
  const refined = {
    ...reason,
    variant,
    cause: clone ?? undelivered?.kind ?? null,
    headline,
    run: run ? { id: run.id, role: run.role, round: run.round, text: run.stuckReason || run.summary || '', failure: runFailure(run) } : null,
  };
  const attempt = (detail.runs || []).filter(entry => !shift?.id || !entry.shiftId || entry.shiftId === shift.id).sort(newestFirst);
  return { ...refined, caution: retryable(refined) ? retryCaution(refined, failedRunsFault(attempt)) : '' };
}

/**
 * The one grouping rule for Needs you, on Now and on Work: Work Items whose reason chip (what the row reads) is shared by at
 * least two items form a group under that reason, the largest group first and ties in the order their first item
 * appears; every other item stays a flat row with its own reason chip, before the groups and in the order given.
 * An item Unfold does not group by state (for example `stale`) is read as a Needs-you item.
 * @param {object[]} items
 * @param {{ demo?: boolean }} [options]
 * @returns {{ key: string, reason: Reason, grouped: boolean, items: object[] }[]}
 */
export function needsYouBlocks(items, { demo = false } = {}) {
  const buckets = new Map();
  for (const item of items || []) {
    const reason = listReason(item, { demo }) || listReason({ ...item, state: 'needs_human' }, { demo });
    const key = reason.chip;
    if (!buckets.has(key)) buckets.set(key, { key, reason, items: [], index: buckets.size });
    buckets.get(key).items.push(item);
  }
  const all = [...buckets.values()];
  const singles = (items || []).map(item => all.find(bucket => bucket.items.length === 1 && bucket.items[0] === item)).filter(Boolean).map(bucket => ({ key: bucket.key, reason: bucket.reason, grouped: false, items: bucket.items }));
  const groups = all.filter(bucket => bucket.items.length > 1).sort((a, b) => b.items.length - a.items.length || a.index - b.index).map(bucket => ({ key: bucket.key, reason: bucket.reason, grouped: true, items: bucket.items }));
  return [...singles, ...groups];
}
