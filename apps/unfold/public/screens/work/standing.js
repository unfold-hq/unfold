import { escape } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { plural } from '../../core/format.js';
import * as ui from '../../core/ui.js';
import { workItemState, verdict as verdictMeta, runFailure, displayState } from '../../core/states.js';
import { waitsForOwnComputer } from '../../core/own-computer.js';
import { asksItsPerson, ownWorkWords, turnSentence } from '../../core/own-work.js';
import { filmBeingMade } from '../../core/change-proof.js';
import { placeWord } from '../../core/queue-line.js';
import { roleWaitOf } from '../../core/role-wait.js';
import { waitingRuns } from '../../core/slow-start.js';
import { waitsForForge } from '../../core/connection-words.js';
import { betweenRuns } from './records.js';
import { yourTurn, approvedOwnWork } from './review.js';
import { unfundedSentence } from './waiting.js';

/**
 * Summarises Ploeg's answer to a cancel: `withdrawn`, `stoppedRuns`, `cancelledRuns` and `keysBlocked` as plain
 * lines, with a tone and glyph per line in `items`. A field Ploeg did not send (null) reads "not reported", never
 * zero. `keysBlocked: false` means money can still be spent until Ploeg's sweep blocks the keys, so the summary
 * takes the attention tone.
 */
export function cancelSummary(result) {
  if (result.demo) {
    const line = result.message || 'This is the demo. Nothing runs, so nothing was stopped.';
    return { tone: 'neutral', title: 'Nothing was cancelled', lines: [line], items: [{ text: line, tone: 'neutral', glyph: 'circle-dashed' }] };
  }
  const title = result.withdrawn === true ? 'Cancelled. Ploeg withdrew the Work Item.' : result.withdrawn === false ? `Nothing was running. The Work Item stays ${workItemState(result.state).label}.` : 'Ploeg answered, but did not say whether it withdrew the Work Item.';
  const counted = (value, noun) => value === null || value === undefined ? { text: `${noun}: not reported`, tone: 'neutral', glyph: 'circle-dashed' } : { text: `${noun}: ${value}`, tone: 'success', glyph: 'check' };
  const items = [counted(result.stoppedRuns, 'Runs stopped'), counted(result.cancelledRuns, 'Runs cancelled before they started')];
  items.push(result.keysBlocked === true ? { text: 'Model keys blocked.', tone: 'success', glyph: 'check' } : result.keysBlocked === false ? { text: 'Ploeg has not confirmed the model key block yet. Its sweep retries it.', tone: 'attention', glyph: 'alert' } : { text: 'Model key block: not reported.', tone: 'neutral', glyph: 'circle-dashed' });
  if (result.message) items.push({ text: result.message, tone: 'neutral', glyph: 'info' });
  const tone = result.keysBlocked === false ? 'attention' : result.withdrawn === true ? 'success' : 'neutral';
  return { tone, title, lines: items.map(entry => entry.text), items };
}

export function cancelResultMarkup(model) {
  const result = model.cancelResult;
  if (!result) return '';
  if (result.error) return `<div class="work-cancel-result" id="work-cancel-result" tabindex="-1" role="alert">${ui.callout({ tone: 'danger', title: 'Ploeg did not cancel this Work Item', body: `<p>${escape(result.error)}</p>` })}</div>`;
  const summary = cancelSummary(result);
  return `<div class="work-cancel-result" id="work-cancel-result" tabindex="-1" role="status">${ui.callout({ tone: summary.tone, title: summary.title, body: `<ul class="work-cancel-lines">${summary.items.map(entry => `<li data-tone="${entry.tone}">${icon(entry.glyph)}<span>${escape(entry.text)}</span></li>`).join('')}</ul>` })}</div>`;
}

/** The headline of the status panel: the item's state, with what the review shows about it. */
function statusHeadline(detail, reason, plan) {
  const item = detail.item;
  const state = workItemState(displayState(item, detail.events));
  const own = ownWorkWords(item);
  if (own) return asksItsPerson(item) ? turnSentence(item) : approvedOwnWork(detail) && own.stage === 'reading' ? 'Approved by Ploeg’s reader. CI still has to finish.' : item.state === 'awaiting_review' && plan?.hold ? plan.hold.lead : own.chip;
  if (reason) return `${state.heading || state.label} · ${reason.chip}`;
  if (item.state === 'awaiting_review' && plan?.hold) return plan.hold.lead;
  if (item.state === 'awaiting_review' && plan) {
    const { review } = plan;
    const verdict = review.verdict === null ? null : verdictMeta(review.verdict);
    const where = review.pullRequestNumber ? plan.request.short : review.branch ? `branch ${review.branch}` : 'the pull request';
    const verdictText = verdict ? verdict.short.toLowerCase() : 'no agent verdict';
    const rounds = review.rounds ? ` after ${plural(review.rounds, 'Round')}` : '';
    return `${state.heading || state.label} · ${verdictText[0].toUpperCase() + verdictText.slice(1)} ${where}${rounds}`;
  }
  const running = (detail.runs || []).filter(run => run.state === 'running');
  if (item.state === 'leased' && running.length === 1) {
    const [run] = running;
    return `The ${run.role || 'agent'} is at work${run.round ? ` · Round ${run.round}` : ''}`;
  }
  if (item.state === 'leased' && running.length) return `${running.length} agents are at work`;
  if (unfundedSentence(detail)) return 'Waiting for budget';
  const forge = waitsForForge(detail);
  if (forge) return `Waiting for ${forge}`;
  const waiting = waitingRuns(detail);
  const behind = waiting.length ? roleWaitOf(item) : null;
  if (behind) return `Waiting for the ${behind.role}${waiting[0].round ? ` · Round ${waiting[0].round}` : ''}`;
  if (waiting.length) return `Waiting for a worker · ${waiting[0].role || 'Agent'}${waiting[0].round ? ` in Round ${waiting[0].round}` : ''}`;
  if (betweenRuns(detail)) return 'Between Runs';
  return [state.heading || state.label, placeWord(item)].filter(Boolean).join(' · ');
}

function whatStopped(detail) {
  const last = [...(detail.runs || [])].filter(run => run.finishedAt).sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt))[0];
  const failure = last ? runFailure(last) : null;
  return failure ? escape(`${(last.role || 'agent').replace(/^./, letter => letter.toUpperCase())}: ${failure.label.charAt(0).toLowerCase()}${failure.label.slice(1)}. The log below shows where.`) : '';
}

export function clearState(detail, { reason, plan, sendsBack, landed, changeProof }) {
  const { item } = detail;
  if (item.state === 'proposed') return { head: 'Waiting for your approval', sub: 'An agent proposed this work. Nothing runs until a person approves it.', tone: 'review' };
  const standing = displayState(item, detail.events);
  if (standing === 'rejected' || standing === 'reverted') return { head: standing === 'rejected' ? 'Rejected' : 'Reverted', sub: '', tone: 'neutral' };
  if (landed) return { head: 'Merged', sub: 'Nothing is needed from you.', tone: 'success' };
  if (waitsForOwnComputer(item)) return { head: 'Waits for the person who does this step', sub: '', tone: 'attention' };
  const own = ownWorkWords(item);
  if (own && item.state !== 'awaiting_review') return { head: statusHeadline(detail, null, null), sub: '', tone: own.tone };
  if (reason) return { head: reason.code === 'approved_to_merge' ? 'Ready to merge' : `Stopped: ${reason.chip.charAt(0).toLowerCase()}${reason.chip.slice(1)}`, sub: reason.code === 'approved_to_merge' ? '' : whatStopped(detail), tone: reason.tone || 'attention' };
  if (item.state === 'leased' && betweenRuns(detail) && filmBeingMade(changeProof)) return { head: 'Almost ready: the film of the change is being made', sub: 'The agents are done and the checks passed. You are asked to review when the film is ready.', tone: 'live' };
  if (item.state !== 'awaiting_review') return null;
  const failed = plan.hold?.code === 'ci_failed';
  return { head: failed ? 'Not ready: the checks did not pass' : plan.hold ? 'Almost ready: the checks are still running' : own?.stage === 'open' && item.ownWork.mine ? own.chip : 'Ready for your review', sub: yourTurn(detail, plan, sendsBack), tone: failed ? 'danger' : 'review' };
}
