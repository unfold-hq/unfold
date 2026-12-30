import { stack, standing } from '../../components/index.js';
import { filmBeingMade } from '../../core/change-proof.js';
import { escape } from '../../core/dom.js';
import { finishedByItsPerson, whoDoesIt } from '../../core/own-work.js';
import { actorName, closeReasonLabel, displayState, withdrawnReason } from '../../core/states.js';
import { heldByTracker } from '../../core/terms.js';
import { trackerName } from '../../core/trackers.js';
import { mergedChange } from '../../core/undo.js';
import { currentMove, healthTone, healthWarning, liveSentence, moveWords } from '../../live/parts.js';
import { answerPart, answersTask } from './answer.js';
import { correctionStanding, offCourseStanding } from './course.js';
import { askedNow } from './decision.js';
import { betweenRuns, latestShift, viewerOf } from './records.js';
import { linkButton, quote, trackerTarget } from './parts.js';
import { ownComputerLine, ownComputerStanding, ownWorkHistory, ownWorkStanding, takeOverHistory, takeOverStanding } from './person.js';
import { approvedOwnWork, yourTurn } from './review.js';
import { stoppedStanding } from './stopped.js';
import { revertLink, undoOffer } from './undo.js';
import { choiceHeading } from './versions.js';
import { waitsFor } from './waiting.js';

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

const answerTaken = detail => eventOf(detail, 'work_item.done')?.detail?.reason === 'answer taken';

function answered(detail, model) {
  const event = eventOf(detail, 'work_item.done');
  const answers = answersTask(detail);
  const who = answerTaken(detail) ? actorName(event.actor, { userId: model.userId, personName: event.actorName }) : '';
  return { head: answers ? 'Answered' : 'Done', tone: 'success', subHtml: escape(`${who ? `${who} ${answers ? 'took the answer' : 'finished it'}.` : 'The task is finished.'} The code did not change.`) };
}

function finished(detail, model) {
  const { item } = detail;
  if (answersTask(detail) || answerTaken(detail)) return answered(detail, model);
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
  if (reason) return { ...stoppedStanding(detail, reason, model.sessions), extra: askedNow(detail, model, reason) };
  if (review) return review;
  const astray = offCourseStanding(detail, model);
  if (astray) return astray;
  if (item.state === 'leased' && betweenRuns(detail) && filmBeingMade(model.changeProof)) return filmStanding;
  return live.running ? working(live, Boolean(detail.brokenConnection)) : waits(detail, model, live);
}

/** What happened to a Work Item before it came to stand where it does, each as one quiet line. */
export const historyLines = (detail, model) => `${ownComputerLine(detail, model.userId)}${ownWorkHistory(detail.item)}${takeOverHistory(detail, viewerOf(model))}`;

/** The sentence at the top of the page, with the page's own buttons beside those of where it stands. */
export function standingPart(detail, facts, { actions = '', more = '', notes = '' }) {
  return standing({ ...facts, id: 'work-standing', actions: `${actions}${facts.actions ?? ''}`, more: `${facts.more ?? ''}${more}`, extra: stack([facts.extra ?? '', answerPart(detail), notes]) });
}
