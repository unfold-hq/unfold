import { escape } from '../../core/dom.js';
import { answeredNotResumed, waitingQuestion } from '../../core/blackboard.js';
import { askedForChanges, askedForChangesFate, askedForChangesTitle } from '../../core/session-outcome.js';
import { runFailure } from '../../core/states.js';
import { heldByTracker } from '../../core/terms.js';
import { trackerOr } from '../../core/trackers.js';
import { questionTitle } from './question.js';
import { drivingSession } from './records.js';

const byVariant = Object.freeze({
  clone_failed: 'The agent could not get the code',
  agent_failed: 'An agent failed',
  repository_refused: 'Ploeg does not work on this repository yet',
  not_delivered: 'The agent’s change was never handed in',
  forge_fault: 'The forge failed, not the work',
  ci_cancelled: 'CI was cancelled',
  no_pull_request: 'The agents finished without a change',
  changes_unresolved: 'The reviewer still wants changes',
});

const byCode = Object.freeze({
  plan_exhausted: 'The agents finished without a result',
  nothing_changed: 'The agent has an answer for you',
  fix_round_cap_reached: 'The reviewer still wants changes',
  budget_exhausted_before_fix_round: 'The budget ran out',
  budget_exhausted: 'The budget ran out',
  budget_held: 'The budget is held, not spent',
  checks_not_passed: 'The checks did not pass',
  ci_not_finished: 'CI did not finish in time',
  ci_not_passed: 'CI did not pass',
  review_failed: 'The agent reviewer kept failing',
  credential_leak: 'An agent leaked a credential',
  shared_budget_spent: 'The shared model budget is spent',
  writing_run_failed_repeatedly: 'The agent that writes kept failing',
  writing_run_killed_repeatedly: 'The cluster kept stopping the agent',
  start_from_claude_code: 'It waits for Claude Code',
  taken_over: 'A person took it over',
  run_stuck: 'An agent is stuck and needs you',
  plan_removed: 'The plan of this Team was removed',
  approved_to_merge: 'Ready to merge',
  merged_untracked: 'Merged, but not finished in Ploeg',
  pull_request_closed: 'The pull request was closed',
  operator_failed: 'The session failed',
  operator_interrupted: 'The session was interrupted',
  operator_expired: 'The session lost contact',
  operator_paused: 'The session is paused',
  operator_waiting_input: 'The session needs an answer',
  operator_stopped: 'The session stopped',
  stale_infrastructure: 'The infrastructure kept failing',
  stale_attempts: 'The agents kept failing',
  unrecognised: 'It stopped, for a reason Unfold does not know',
  unknown: 'It stopped, for a reason Unfold does not know',
});

/** Why a Work Item waits for a person, as the sentence that opens its page. */
export const stoppedHead = reason => byVariant[reason.variant] ?? byCode[reason.code] ?? reason.chip;

function lastRunFailed(detail) {
  const last = [...(detail.runs || [])].filter(run => run.finishedAt).sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt))[0];
  const failure = last ? runFailure(last) : null;
  if (!failure) return '';
  const role = (last.role || 'agent').replace(/^./, letter => letter.toUpperCase());
  return `${role}: ${failure.label.charAt(0).toLowerCase()}${failure.label.slice(1)}. The log below shows where.`;
}

function why(detail, reason, sessions) {
  const sentBack = reason.code === 'operator_failed' ? askedForChanges(drivingSession(detail, sessions)) : null;
  return sentBack ? `${askedForChangesTitle(sentBack)}. ${askedForChangesFate(drivingSession(detail, sessions))}` : reason.sentence;
}

function answerStanding({ item }, reason, tone) {
  const task = item.awaitsAnswerTaken && heldByTracker(item) ? ` Then the task in ${trackerOr(item.provider)} is finished too.` : '';
  return { head: stoppedHead(reason), tone, subHtml: escape(`It changed nothing, so there is no pull request. Does this settle the task?${task}`) };
}

/**
 * Where a Work Item stands that stopped for a person, as the options of `standing`: what happened as its first
 * sentence, and why under it. An agent's question is that sentence itself.
 * @param {object} detail
 * @param {object} reason Why a person has to decide.
 * @param {object[]} [sessions] The Unfold sessions, for work one of them drives.
 * @returns {{ head: string, tone: string, subHtml: string }}
 */
export function stoppedStanding(detail, reason, sessions = []) {
  const tone = reason.tone || 'attention';
  const question = waitingQuestion(detail, reason);
  if (question?.typed) return { head: questionTitle(question), tone, subHtml: question.beforeStart ? escape(reason.sentence) : '' };
  if (reason.code === 'person_question' && answeredNotResumed(detail).length) return { head: 'The question has an answer, but the work did not go on', tone, subHtml: '' };
  if (reason.code === 'nothing_changed') return answerStanding(detail, reason, tone);
  const personal = reason.code === 'unknown' || reason.code === 'operator_failed';
  const said = escape(why(detail, reason, sessions));
  const failed = question || reason.variant ? '' : escape(lastRunFailed(detail));
  return { head: stoppedHead(reason), tone, subHtml: [personal ? `<span data-private>${said}</span>` : said, failed].filter(Boolean).join(' ') };
}
