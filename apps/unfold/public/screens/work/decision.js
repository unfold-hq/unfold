import { escape, safeUrl } from '../../core/dom.js';
import { commentsAnswerQuestions, trackerOf, trackerOr } from '../../core/trackers.js';
import { icon } from '../../core/icons.js';
import { money } from '../../core/format.js';
import * as ui from '../../core/ui.js';
import { runFailure, runFailureText } from '../../core/states.js';
import { routingWarning, detailReason, sessionReason, retryable } from '../../core/reasons.js';
import { workToOpen } from '../../core/open-in.js';
import { askedForChanges, askedForChangesFate, askedForChangesTitle } from '../../core/session-outcome.js';
import { readBeforeBuild } from '../../core/early-read.js';
import { heldByTracker, trackerReference } from '../../core/terms.js';
import { answeredNotResumed, earlierAnswers, resumeOffer, waitingQuestion, waitingQuestions } from '../../core/blackboard.js';
import { ownComputerMarkup, waitsForOwnComputer } from '../../core/own-computer.js';
import { correcting } from '../../core/correction.js';
import { asksItsPerson, offersOwnWork, ownWorkOf, ownWorkStage } from '../../core/own-work.js';
import { ownWorkButton } from '../../core/own-work-view.js';
import { lookFirstPart } from '../../core/look-first.js';
import { wordingPart } from '../../core/wording.js';
import { answeredMarkup, questionMarkup } from '../../blackboard-view.js';
import { changeRequest } from '../../core/change-request.js';
import { pullRequestPath, newestFirst, overlaps, latestShift, prLink, runResult, drivingSession, shiftMeter, viewerOf } from './records.js';
import { linkButton, trackerTarget, quote, runJump, steps, whatYouCanDo, waysBesideAnswering, reasonLinks, openInButton } from './buttons.js';
import { proofPart, reviewPlan, canSendBack, sendBackPart, awaitsReviewer } from './review.js';

export const logLike = /\n|log tail|exit(?:ed)? (?:with )?(?:status|code)|traceback|stack trace|^\s*[[{$>#]/i;

function evidenceRuns(detail, reason) {
  if (reason.run) return [detail.runs.find(run => run.id === reason.run.id)].filter(Boolean);
  if (!['plan_exhausted', 'fix_round_cap_reached', 'pull_request_closed', 'budget_exhausted_before_fix_round'].includes(reason.code)) return [];
  const shift = latestShift(detail);
  const runs = (shift ? detail.runs.filter(run => run.shiftId === shift.id) : detail.runs).slice().sort(newestFirst);
  return [runs.find(run => run.writes), runs.find(run => !run.writes)].filter(Boolean);
}

function evidenceText(run, reason) {
  return reason.run && reason.run.id === run.id ? reason.run.text : run.stuckReason || run.summary || '';
}

function evidenceBody(run, reason) {
  const text = evidenceText(run, reason);
  if (!text) return '';
  const split = text === run.stuckReason ? runFailureText(run) : { reason: text, output: '', outputLabel: '' };
  const raw = !split.output && logLike.test(split.reason);
  const said = raw ? '' : split.reason;
  const printed = split.output || (raw ? split.reason : '');
  const clone = reason.variant === 'clone_failed';
  return `${said ? `<p class="work-evidence-text">${escape(said)}</p>` : ''}${printed ? ui.disclosure({ summary: split.outputLabel || (clone ? 'What git printed' : 'What the agent printed'), body: `<p class="work-log">${escape(printed)}</p>`, plain: true, open: clone }) : ''}`;
}

function evidenceLine(run, reason, detail) {
  const result = runResult(run, detail);
  const failure = runFailure(run);
  const when = run.finishedAt || run.startedAt;
  return `<li class="work-evidence" data-tone="${result.tone}"><span class="work-evidence-icon" aria-hidden="true">${icon(result.glyph || 'circle')}</span><div class="work-evidence-main"><p class="work-evidence-title"><strong>${escape(run.role || 'Agent')}</strong>${run.round ? ` · Round ${escape(run.round)}` : ''} · ${escape(result.title || result.label)}${failure && result.label !== failure.label ? ` · ${escape(failure.label)}` : ''}${when ? ` · ${ui.timeAgo(when)}` : ''}</p>${evidenceBody(run, reason)}</div>${runJump(run)}</li>`;
}

function lastReaderRun(detail) {
  const shift = latestShift(detail);
  return detail.runs.filter(run => !run.writes && !run.shadow && run.state === 'finished' && (!shift || run.shiftId === shift.id) && !readBeforeBuild(run, detail)).sort((a, b) => (b.round || 0) - (a.round || 0) || newestFirst(a, b))[0] || null;
}

/**
 * The actions of a Needs-you decision box, as numbered steps. Each link-out appears once, on the first step that
 * needs it, and exactly one control is primary: the pull request or tracker task that step points at. For a person who
 * may restart work (`model.canWrite`), the last step offers Try again (`work-retry`) on a reason that names a restart
 * and waits on no question, and names the tracker as the other way. Try again is primary when no link-out is and its
 * confirmation adds no caution (`reason.caution`); with a caution it is secondary everywhere. When Ploeg
 * reported no link, the tracker step names the task to find and offers to copy its key.
 * `primary` is the control the status panel and the phone action bar carry: the primary one, or a Try again that a
 * caution made secondary; '' when there is none.
 */
export function decisionPlan(detail, model, reason) {
  const item = detail.item;
  if (sessionReason(reason)) return sessionPlan(detail, model, reason);
  const warning = routingWarning(item);
  const pr = safeUrl(prLink(detail));
  const prNumber = pullRequestPath.exec(pr)?.[1] || '';
  const tracker = trackerTarget(item, model);
  const reader = lastReaderRun(detail);
  const used = new Set();
  let primary = null;
  let linked = false;
  const control = (kind, variant) => {
    if (used.has(kind)) return '';
    if (kind === 'pr' && !pr) return '';
    used.add(kind);
    const main = variant === 'primary' || (!primary && variant !== 'ghost');
    const html = kind === 'pr'
      ? linkButton({ href: pr, label: `Open ${changeRequest(pr, prNumber).name}`, glyph: 'pull-request', variant: main ? 'primary' : 'secondary', linkOut: 'pr' })
      : tracker.href ? linkButton({ href: tracker.href, label: tracker.label, glyph: 'external', variant: main ? 'primary' : 'secondary', linkOut: 'tracker' }) : '';
    if (main && html) primary = { kind, html };
    if (html) linked = true;
    return html;
  };
  const asked = waitingQuestion(detail, reason);
  const question = model.canWrite ? asked : null;
  const answered = reason.code === 'person_question' ? answeredNotResumed(detail) : [];
  const resume = answered.length ? resumeOffer(detail) : null;
  if (model.canWrite && resume?.ready) primary = { kind: 'resume', html: ui.button({ label: `Resume Round ${resume.fromRound}`, icon: 'play', variant: 'primary', action: 'work-resume' }) };
  if (question) primary = { kind: 'answer', html: ui.button({ label: 'Answer', icon: 'send', variant: 'primary', action: 'work-answer-open' }) };
  const prKind = reason.variant === 'changes_unresolved' || (reason.code === 'plan_exhausted' && !reason.variant && pr) ? 'pr' : ['clone_failed', 'agent_failed', 'repository_refused', 'not_delivered'].includes(reason.variant) ? undefined : reasonLinks[reason.code];
  const main = { text: escape(answered.length && !model.canWrite ? 'Only a member who may restart work can continue it here.' : answered.length ? resume?.ready ? `Resume it. Ploeg reopens Round ${resume.fromRound} with your answer: up to ${money(resume.roundCapUsd)} for this Round, in total up to ${money(resume.poolUsd)}. Unfold asks you first.` : 'Start it again. Its next Runs read your answer.' : reason.fix), actions: [] };
  const requeue = { text: escape(heldByTracker(item) ? reason.requeue : ''), actions: [] };
  const entries = [];
  if (warning) entries.push({ text: escape(warning.fix), actions: [control('tracker')].filter(Boolean) });
  const trackerEntry = warning ? entries[0] : prKind === 'tracker' ? main : requeue;
  if (prKind) { const html = control(prKind); if (html) main.actions.push(html); }
  if ((reason.code === 'fix_round_cap_reached' || reason.variant === 'changes_unresolved') && reader) main.actions.push(runJump(reader, 'Read the reviewer’s findings').replace('button ghost xs', 'button ghost'));
  if (reason.code === 'unknown') main.actions.push('<button type="button" class="button ghost" data-action="work-section" data-id="work-activity">Read its history</button>');
  if (primary?.kind === 'resume') main.actions.unshift(primary.html);
  if (asked) main.text = '';
  entries.push(main);
  const retry = model.canWrite && !question && (retryable(reason) || answered.length > 0) ? ui.button({ label: 'Try again', icon: 'refresh', variant: primary || reason.caution ? 'secondary' : 'primary', action: 'work-retry', data: { id: item.id } }) : '';
  if (retry && !primary) primary = { kind: 'retry', html: retry };
  const trackerHtml = control('tracker');
  if (trackerHtml) requeue.actions.push(trackerHtml);
  if (question) requeue.text = commentsAnswerQuestions(item.provider) ? escape(`You can also answer in a comment in ${trackerOr(item.provider)} and assign the task to the Team again there.`) : '';
  if (retry && answered.length) requeue.text = escape(`${resume?.ready ? 'Or start over from Round 1.' : 'Press Try again.'}${!heldByTracker(item) ? '' : ` Assigning the task to the Team again in ${trackerOr(item.provider)} also starts it again.`}`);
  else if (retry) requeue.text = escape(!heldByTracker(item) ? 'Then press Try again.' : `Then press Try again. Assigning the task to the Team again in ${trackerOr(item.provider)} also starts it again.`);
  entries.push(requeue);
  if (!linked && !question && heldByTracker(item)) {
    const key = trackerReference(item) ? String(item.externalId ?? '').trim() : '';
    const where = trackerOr(item.provider, trackerOf(item.provider)?.fixture ? 'the demo tracker' : 'its tracker');
    trackerEntry.actions.unshift(`<span class="work-find">Find <strong class="mono">${escape(key || `#${item.id}`)}</strong> in ${escape(where)}</span>`);
    if (key) trackerEntry.actions.splice(1, 0, ui.button({ label: `Copy ${key}`, icon: 'copy', variant: 'secondary', action: 'work-copy-ref', data: { value: key } }));
  }
  if (retry) requeue.actions.unshift(retry);
  return { entries: entries.filter(entry => entry.text || entry.actions.length), primary: primary?.html || '' };
}

/**
 * The step of a reason about the driving Unfold session. A failed session is acted on here. Ploeg ran it, so it cannot
 * start again (the server refuses with `new_authorization_required`): the person starts a new session for the same work,
 * or closes this Work Item. Duplicate as a new session does that once the session is loaded on this page, where its failure
 * is shown as well. Every other session reason opens the session, whose controls answer, resume or cancel it.
 */
function sessionPlan(detail, model, reason) {
  const session = drivingSession(detail, model.sessions);
  const open = (variant, label) => ui.button({ label, icon: 'sessions', variant, href: session ? `#session/${encodeURIComponent(session.id)}` : '#sessions' });
  if (reason.code !== 'operator_failed' || session?.status !== 'failed' || !model.canCancel) {
    const html = open('primary', session ? 'Open the session' : 'Open Sessions');
    return { entries: [{ text: escape(reason.fix), actions: [html] }], primary: html };
  }
  const duplicate = model.session ? ui.button({ label: 'Duplicate as a new session', icon: 'copy', variant: 'primary', action: 'duplicate' }) : '';
  const close = session.workItemClosedAt ? '' : ui.button({ label: 'Close this Work Item', icon: 'x-circle', variant: duplicate ? 'secondary' : 'primary', action: 'work-session-close', data: { id: session.id } });
  const sentBack = askedForChanges(session);
  const failure = sentBack ? 'Read the findings above. ' : session.failure?.message ? `${session.failure.message} ` : '';
  const note = 'A session Ploeg ran cannot start again. Duplicate as a new session fills in a new session with the same brief and budget; nothing runs or spends until you start it.';
  const why = model.session?.decision ? ui.button({ label: sentBack ? 'Read the findings' : 'Why it failed', icon: 'sessions', variant: 'ghost', action: 'work-section', data: { id: 'session-decision' } }) : '';
  const entry = { text: escape(`${failure}Start a new session for the same work, or close this Work Item if you no longer want it.`), actions: [duplicate, close, why].filter(Boolean), note: escape(note) };
  return { entries: [entry], primary: duplicate || close };
}

function whyAsked(detail, question) {
  const reason = question.typed ? String(detail.runs.find(run => String(run.id) === question.runId)?.stuckReason || '').trim() : '';
  return reason && !overlaps(reason, question.text) ? reason : '';
}

export function needsYouBox(detail, model, reason, plan) {
  const item = detail.item;
  if (waitsForOwnComputer(item)) return ui.card({ id: 'work-decision', region: true, title: String(item.waitingForClient.actsFor) === String(model.userId) ? 'Your turn, on your own computer' : 'Waits for its person', icon: reason.glyph, tone: reason.tone, level: 3, body: ownComputerMarkup(detail, model) });
  const warning = routingWarning(item);
  const event = (detail.events || []).find(entry => entry.action === `work_item.${item.state}` && entry.detail?.reason);
  const question = waitingQuestion(detail, reason);
  const evidence = evidenceRuns(detail, reason).filter(run => !question || String(run.id) !== question.runId);
  const driving = reason.code === 'operator_failed' ? drivingSession(detail, model.sessions) : null;
  const sentBack = askedForChanges(driving);
  const answered = reason.code === 'person_question' ? answeredNotResumed(detail) : [];
  const why = question?.typed && !question.beforeStart ? [] : [`<p class="work-decision-sentence">${escape(sentBack ? `${askedForChangesTitle(sentBack)}. ${askedForChangesFate(driving)}` : answered.length ? 'The agent’s question has an answer, but the work has not continued.' : reason.sentence)}</p>`];
  if (answered.length) why.push(answeredMarkup(answered));
  if (question) why.push(questionMarkup(question, { canAnswer: Boolean(model.canWrite), demo: Boolean(detail.demo), others: waitingQuestions(detail).filter(entry => entry.id !== question.id), resume: resumeOffer(detail), because: whyAsked(detail, question), earlier: question.options ? [] : earlierAnswers(detail), chosen: model.chosen?.question === question.id ? model.chosen : null, detailId: item.id, commentsIn: commentsAnswerQuestions(detail.item.provider) ? trackerOr(detail.item.provider) : '' }));
  if (reason.headline && !answered.length && !question?.id && !(question && overlaps(question.text, reason.headline.split(' — ').at(-1))) && !evidence.some(run => overlaps(evidenceText(run, reason), reason.headline.split(' — ').at(-1)))) why.push(quote(reason.headline, event?.at));
  const shift = latestShift(detail);
  if (shift && ['budget_exhausted', 'budget_exhausted_before_fix_round', 'budget_held'].includes(reason.code)) why.push(`<div class="work-decision-meter">${shiftMeter(shift, detail.demo)}</div>`);
  if (evidence.length) why.push(`<ul class="work-evidence-list" aria-label="Evidence">${evidence.map(run => evidenceLine(run, reason, detail)).join('')}</ul>`);
  if (warning) why.push(`<div class="work-warning" data-tone="${warning.tone}">${icon(warning.glyph)}<p><strong>${escape(warning.chip)}.</strong> ${escape(warning.sentence)}</p></div>`);
  const body = `<div class="work-decision-part">${why.join('')}</div>${awaitsReviewer(detail) ? `${proofPart(detail, model)}${lookFirstPart(model.lookFirst, { id: item.id, canSendBack: canSendBack(detail, model), address: prLink(detail), byPerson: Boolean(ownWorkOf(item)) })}${wordingPart(model.wording, { id: item.id, canSendBack: canSendBack(detail, model) })}` : ''}${question ? waysBesideAnswering(plan.entries) : whatYouCanDo(steps(plan.entries))}${sendBackPart(detail, model)}`;
  return ui.card({ id: 'work-decision', region: true, title: question?.typed ? 'A question for you' : 'Why this needs you', icon: reason.glyph, tone: reason.tone, level: 3, body });
}

/** The steps of a decision without the button that already stands at the top of the page. */
export function withoutPrimary(plan) {
  if (!plan.primary) return plan;
  return { ...plan, entries: plan.entries.map(entry => ({ ...entry, actions: entry.actions.filter(action => action !== plan.primary) })).filter(entry => entry.text || entry.actions.length) };
}

const settledElsewhere = new Set(['merged_untracked', 'approved_to_merge', 'start_from_claude_code']);

/** The plan of a stopped Work Item with the way to finish it yourself as its last step, for a person who may. */
function withOwnWork(plan, detail, model, reason) {
  if (sessionReason(reason) || settledElsewhere.has(reason.code) || !offersOwnWork(detail, viewerOf(model))) return plan;
  return { ...plan, entries: [...plan.entries, { text: 'Or finish it yourself, by hand or with an agent in your own app. No agent of Ploeg starts.', actions: [ownWorkButton(detail.item, { size: 'md' })] }] };
}

/** The primary button of the page and, where a person decides, the steps it belongs to. */
export function nextStep(detail, model) {
  const { item } = detail;
  const own = ownWorkOf(item);
  const reason = own || correcting(detail) ? null : detailReason(detail);
  if (reason) {
    const plan = withOwnWork(decisionPlan(detail, model, reason), detail, model, reason);
    return { reason, plan, primary: plan.primary };
  }
  if (item.state === 'awaiting_review') {
    const plan = reviewPlan(detail, model.card);
    return { reason, plan, primary: plan.primary };
  }
  if (own?.mine && ownWorkStage(item) === 'working' && workToOpen(detail, { card: model.card })) return { reason, plan: null, primary: openInButton({ variant: 'primary' }) };
  if (asksItsPerson(item)) return { reason, plan: null, primary: linkButton({ href: safeUrl(own.pullRequest.url), label: `Open ${changeRequest(own.pullRequest.url, own.pullRequest.number).name}`, glyph: 'pull-request', variant: 'primary', linkOut: 'pr' }) };
  return { reason, plan: null, primary: '' };
}
