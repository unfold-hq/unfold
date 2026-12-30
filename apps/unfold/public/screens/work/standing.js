import { callout, factChecks, stack, standing } from '../../components/index.js';
import { filmBeingMade } from '../../core/change-proof.js';
import { escape } from '../../core/dom.js';
import { finishedByItsPerson, whoDoesIt } from '../../core/own-work.js';
import { closeReasonLabel, displayState, runFailure, withdrawnReason, workItemState } from '../../core/states.js';
import { heldByTracker } from '../../core/terms.js';
import { trackerName } from '../../core/trackers.js';
import { mergedChange } from '../../core/undo.js';
import { currentMove, healthTone, healthWarning, liveSentence, moveWords } from '../../live/parts.js';
import { correctionStanding, offCourseStanding } from './course.js';
import { betweenRuns, latestShift, viewerOf } from './records.js';
import { linkButton, quote, trackerTarget } from './parts.js';
import { ownComputerLine, ownComputerStanding, ownWorkHistory, ownWorkStanding, takeOverHistory, takeOverStanding } from './person.js';
import { approvedOwnWork, yourTurn } from './review.js';
import { revertLink, undoOffer } from './undo.js';
import { choiceHeading } from './versions.js';
import { waitsFor } from './waiting.js';

/**
 * Summarises Ploeg's answer to a cancel: `withdrawn`, `stoppedRuns`, `cancelledRuns` and `keysBlocked` as plain
 * lines, each `ok`, wrong or not reported. A field Ploeg did not send (null) reads "not reported", never
 * zero. `keysBlocked: false` means money can still be spent until Ploeg's sweep blocks the keys, so the summary
 * takes the attention tone.
 */
export function cancelSummary(result) {
  if (result.demo) return { tone: 'neutral', title: 'Nothing was cancelled', lines: [{ text: result.message || 'This is the demo. Nothing runs, so nothing was stopped.', ok: null }] };
  const title = result.withdrawn === true ? 'Cancelled. Ploeg withdrew the Work Item.' : result.withdrawn === false ? `Nothing was running. The Work Item stays ${workItemState(result.state).label}.` : 'Ploeg answered, but did not say whether it withdrew the Work Item.';
  const counted = (value, noun) => value === null || value === undefined ? { text: `${noun}: not reported`, ok: null } : { text: `${noun}: ${value}`, ok: true };
  const keys = result.keysBlocked === true ? { text: 'Model keys blocked.', ok: true } : result.keysBlocked === false ? { text: 'Ploeg has not confirmed the model key block yet. Its sweep retries it.', ok: false } : { text: 'Model key block: not reported.', ok: null };
  const lines = [counted(result.stoppedRuns, 'Runs stopped'), counted(result.cancelledRuns, 'Runs cancelled before they started'), keys, ...(result.message ? [{ text: result.message, ok: null }] : [])];
  return { tone: result.keysBlocked === false ? 'attention' : result.withdrawn === true ? 'success' : 'neutral', title, lines };
}

export function cancelResultMarkup({ cancelResult: result }) {
  if (!result) return '';
  if (result.error) return `<div id="work-cancel-result" tabindex="-1" role="alert">${callout({ tone: 'danger', title: 'Ploeg did not cancel this Work Item', body: `<p>${escape(result.error)}</p>` })}</div>`;
  const { tone, title, lines } = cancelSummary(result);
  return `<div id="work-cancel-result" tabindex="-1" role="status">${callout({ tone, title, body: factChecks(lines) })}</div>`;
}

function whatStopped(detail) {
  const last = [...(detail.runs || [])].filter(run => run.finishedAt).sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt))[0];
  const failure = last ? runFailure(last) : null;
  const small = text => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  return failure ? escape(`${(last.role || 'agent').replace(/^./, letter => letter.toUpperCase())}: ${small(failure.label)}. The log below shows where.`) : '';
}

const eventOf = (detail, action) => detail.events.find(entry => entry.action === action);
const offerUndo = (detail, { canWrite }) => canWrite && mergedChange(detail) ? undoOffer(detail) : '';

function rejected(detail) {
  const event = eventOf(detail, 'work_item.rejected');
  return { head: 'Rejected', tone: 'neutral', subHtml: 'A person rejected this proposal, so it never ran and spent nothing. Ploeg keeps it as Done.', extra: event?.detail?.reason ? quote(event.detail.reason, event.at, 'The reason given') : '' };
}

function reverted(detail) {
  const again = heldByTracker(detail.item) ? `take the task off the Team in ${trackerName(detail.item.provider) || 'its tracker'} and assign it again. The agents hear that it was reverted and read the reason on the pull request that did it` : 'start it as new work and say why it was reverted';
  return { head: 'Reverted', tone: 'neutral', subHtml: `The pull request was merged, and ${revertLink(detail)} took the change out again. ${escape(`Nothing is needed if it should stay out. To have it done differently, ${again}.`)}` };
}

function finished(detail, model) {
  const { item } = detail;
  const reason = latestShift(detail)?.closeReason;
  const merged = eventOf(detail, 'work_item.done')?.detail?.reason === 'pull request merged';
  const how = merged ? 'The pull request was merged.' : reason ? `${closeReasonLabel(reason)}.` : finishedByItsPerson(item) ? `${whoDoesIt(item.ownWork)} finished this Work Item.` : 'Ploeg finished this Work Item.';
  return { head: 'Done', tone: 'success', subHtml: escape(how), extra: offerUndo(detail, model) };
}

function withdrawn(detail, model) {
  const { item } = detail;
  const why = withdrawnReason(eventOf(detail, 'work_item.withdrawn')?.detail?.reason) || withdrawnReason(latestShift(detail)?.closeReason) || 'A person took the work back.';
  const again = heldByTracker(item) ? `To start again, assign the task to the Team in ${trackerName(item.provider) || 'its tracker'}.` : 'To do it after all, start new work with the same text.';
  const tracker = trackerTarget(item, model);
  return { head: 'Withdrawn', tone: 'neutral', subHtml: escape(`${why} ${again}`), actions: tracker.href ? linkButton({ href: tracker.href, label: tracker.label, glyph: 'external', linkOut: 'tracker' }) : '' };
}

function settled(detail, model, landed) {
  const { item } = detail;
  const shown = displayState(item, detail.events);
  if (shown === 'rejected') return rejected(detail);
  if (shown === 'reverted') return reverted(detail);
  if (landed) return { head: 'Merged', tone: 'success', subHtml: 'Nothing is needed from you.', extra: offerUndo(detail, model) };
  if (item.state === 'done') return finished(detail, model);
  return item.state === 'withdrawn' ? withdrawn(detail, model) : null;
}

function stoppedFor(detail, reason) {
  if (reason.code === 'approved_to_merge') return { head: 'Ready to merge', tone: reason.tone || 'review', subHtml: '' };
  if (reason.code === 'unknown') return { head: 'Stopped, for a reason Unfold does not know', tone: 'attention', subHtml: whatStopped(detail) };
  return { head: `Stopped: ${reason.chip.charAt(0).toLowerCase()}${reason.chip.slice(1)}`, tone: reason.tone || 'attention', subHtml: whatStopped(detail) };
}

function forReview(detail, plan, sendsBack) {
  const failed = plan.hold?.code === 'ci_failed';
  return {
    head: failed ? 'Not ready: the checks did not pass' : plan.hold ? 'Almost ready: the checks are still running' : detail.item.awaitsChoice ? choiceHeading : 'Ready for your review',
    subHtml: yourTurn(detail, plan, sendsBack), tone: failed ? 'danger' : 'review',
  };
}

function working(live, heldBack) {
  const role = live.running.role.toLowerCase();
  const warning = healthWarning(live.health);
  const doing = moveWords(currentMove(live)?.title ?? '');
  const now = doing ? `Now: ${doing}${/[.!?…]$/.test(doing) ? '' : '.'}` : live.transcriptMissing ?? '';
  return {
    head: warning ? `The ${role} is at work, but look at this` : `The ${role} is at work`, tone: healthTone(live.health), live: !warning,
    subHtml: escape([warning, now, warning || heldBack ? '' : 'Nothing is needed from you.'].filter(Boolean).join(' ')),
  };
}

function inWords(live) {
  const { head, sub, tone } = liveSentence(live);
  return { head: head.replace(/\.$/, ''), tone, subHtml: escape(sub) };
}

function waits(detail, model, live) {
  const wait = waitsFor(detail, model);
  const words = inWords(live);
  if (!wait) return words;
  return { ...words, ...wait, subHtml: wait.subHtml ?? [words.subHtml, wait.more].filter(Boolean).join(' '), more: '' };
}

const filmStanding = { head: 'Almost ready: the film of the change is being made', tone: 'live', live: true, subHtml: 'The agents are done and the checks passed. You are asked to review when the film is ready.' };

function held(detail, model) {
  return correctionStanding(detail, viewerOf(model)) ?? ownComputerStanding(detail, model) ?? takeOverStanding(detail, model);
}

/**
 * Where a Work Item stands and what a person can do about it, as the options of `standing`: the one place on the page
 * that says it.
 * @param {object} detail
 * @param {object} model
 * @param {{ reason?: object|null, plan?: object|null, sendsBack?: boolean, landed?: boolean, live: object }} context `reason`
 *   is why a person has to decide, `plan` the steps for that, `live` the live model.
 * @returns {{ head: string, tone: string, live?: boolean, subHtml: string, actions?: string, more?: string, extra?: string }}
 */
export function standingOf(detail, model, { reason = null, plan = null, sendsBack = false, landed = false, live }) {
  const { item } = detail;
  if (item.state === 'proposed') return { head: 'Waiting for your approval', tone: 'review', subHtml: 'An agent proposed this work. Nothing runs until a person approves it.' };
  const over = settled(detail, model, landed);
  if (over) return over;
  const byPerson = held(detail, model);
  if (byPerson) return byPerson;
  const own = ownWorkStanding(detail, { ...model.ownWork, approved: approvedOwnWork(detail) });
  const review = item.state === 'awaiting_review' && plan ? forReview(detail, plan, sendsBack) : null;
  if (own) return review && plan.hold ? { ...own, ...review } : own;
  if (reason) return stoppedFor(detail, reason);
  if (review) return review;
  const astray = offCourseStanding(detail, model);
  if (astray) return astray;
  if (item.state === 'leased' && betweenRuns(detail) && filmBeingMade(model.changeProof)) return filmStanding;
  return live.running ? working(live, Boolean(detail.brokenConnection)) : waits(detail, model, live);
}

/** What happened to a Work Item before it came to stand where it does, each as one quiet line. */
export const historyLines = (detail, model) => `${ownComputerLine(detail, model.userId)}${ownWorkHistory(detail.item)}${takeOverHistory(detail, viewerOf(model))}`;

/** The sentence at the top of the page, with the page's own buttons beside those of where it stands. */
export function standingPart(facts, { actions = '', more = '', notes = '' }) {
  return standing({ ...facts, id: 'work-standing', actions: `${actions}${facts.actions ?? ''}`, more: `${facts.more ?? ''}${more}`, extra: stack([facts.extra ?? '', notes]) });
}
