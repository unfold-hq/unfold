import { agentsWindowButton } from '../../agents-window.js';
import { button, callout, emptyState, page, skeleton, stack } from '../../components/index.js';
import { heldWorkMarkup } from '../../core/broken-connection.js';
import { notNamed } from '../../core/change-proof.js';
import { correcting } from '../../core/correction.js';
import { escape } from '../../core/dom.js';
import { linkedClashMarkup } from '../../core/linked-sessions.js';
import { fitsWords, goesAfter } from '../../core/look-first.js';
import { grafanaTeam } from '../../core/observability.js';
import { workToOpen } from '../../core/open-in.js';
import { ownWorkOf } from '../../core/own-work.js';
import { sessionReason } from '../../core/reasons.js';
import { reconcileDetail } from '../../core/progress.js';
import { reviewProof } from '../../core/review-proof.js';
import { displayState } from '../../core/states.js';
import { takeOverOf } from '../../core/take-over.js';
import { closedAgent } from '../../core/work-agents.js';
import { liveModel } from '../../live/model.js';
import { workView } from '../../live/work-view.js';
import { foldTranscript } from '../../core/run-transcript.js';
import { alarmsPart } from './alarms.js';
import { answersTask } from './answer.js';
import { cancelResultMarkup } from './cancelled.js';
import { alsoOffCourse, correctButton, correctionNotice, takeControlButton } from './course.js';
import { decisionPart, nextStep, withoutPrimary } from './decision.js';
import { tookPart } from './figures.js';
import { disagreementsPart, findingsPart } from './findings.js';
import { judgePart } from './judge.js';
import { workList } from './list.js';
import { logPart } from './log.js';
import { lookFirstPart } from './look.js';
import { goOnButton, linkButton } from './parts.js';
import { takenOverPart } from './person.js';
import { sessionsPart } from './session.js';
import { recordPart } from './record.js';
import { canStop, prLink, runAttempts, runResult, settledByItsTask, stopped, viewerOf } from './records.js';
import { awaitsReviewer, canSendBack, mergeStateView, reviewPlan, sendBackButton } from './review.js';
import { runFactsPart } from './run.js';
import { shownPart } from './shown.js';
import { historyLines, standingOf, standingPart } from './standing.js';
import { stepRows } from './steps.js';
import { talkPart } from './talk.js';
import { versionsPart } from './versions.js';
import { wordingPart } from './words.js';

/**
 * The Work Item's records as one live model, from the detail and the running Run's transcript when it was read. Its
 * health and its decider hits are the ones the log shows for that Run, so the two never disagree.
 */
function liveOf(detail, model) {
  const running = [...(detail.runs || [])].reverse().find(run => run.state === 'running');
  const runId = running ? String(running.id) : undefined;
  const entry = running ? model.runTranscripts?.get?.(runId) : null;
  const entries = entry?.entries ?? [];
  const transcript = entries.length ? foldTranscript(entries, { known: entry.trimmed ? null : 0 }).items : [];
  const missing = entry?.data?.available === false ? (entry.data.reason === 'demo' ? 'demo' : 'unsupported') : !entries.length && entry?.error ? 'failed' : null;
  return liveModel({
    detail, transcript, entries, transcriptKnown: entries.length > 0, transcriptMissing: missing, transcriptRunId: runId, now: model.now ?? Date.now(), course: model.course?.data ?? null,
    health: running ? model.runHealth?.get?.(runId) ?? null : null, tripwire: running ? (model.tripwire?.data?.hits ?? []).filter(hit => String(hit.runId) === runId) : [],
  });
}

/** Everything the parts of the page read, worked out once: the live model, the next step and what may be judged. */
function contextOf(detail, model) {
  const { item } = detail;
  const live = liveOf(detail, model);
  const landed = item.state === 'done' && live.landed && !['reverted', 'rejected'].includes(displayState(item, detail.events));
  const reviewing = awaitsReviewer(detail);
  return {
    live, landed, reviewing, ...nextStep(detail, model), sendsBack: canSendBack(detail, model), viewer: viewerOf(model), judged: reviewing || landed ? reviewPlan(detail, model.card) : null,
    view: workView({ live, detail, asks: model.asksEnabled === false ? null : model.asks, context: model.context, linked: model.linkedSessions, sessions: model.sessions, canOperate: model.canAddContext !== false }),
  };
}

function seldomUsed(detail, model, { shown, viewer }) {
  const { item } = detail;
  const small = { size: 'sm' };
  const grafana = grafanaTeam(item.team, model.grafanaUrl);
  const has = action => shown.includes(`data-action="${action}"`);
  const cancels = model.canCancel && (canStop(detail) || settledByItsTask(detail)) && !has('cancel') && !has('work-cancel');
  return [
    model.session?.more ?? '', workToOpen(detail, { card: model.card }) && !has('work-checkout') ? goOnButton(small) : '',
    model.agentsWindow && !detail.demo ? agentsWindowButton('work-items', item.id) : '',
    correcting(detail) || has('work-correct-open') ? '' : correctButton(detail, viewer, { ...small, busy: Boolean(model.writeBusy) }), takeControlButton(detail, model),
    button({ label: 'Copy link', icon: 'copy', ...small, action: 'work-copy-link', data: { id: item.id } }),
    grafana ? linkButton({ href: grafana, label: 'Grafana', glyph: 'activity', linkOut: 'grafana', ...small }) : '',
    cancels ? button({ label: 'Cancel this work', icon: 'x-circle', variant: 'danger-ghost', ...small, action: 'work-cancel', data: { id: item.id }, busy: Boolean(model.cancelBusy) }) : '',
  ].join('');
}

const waitsForAPerson = new Set(['needs_human', 'stale', 'awaiting_review']);

/** Whether going on with the work themselves is one of the first things to offer this person: it waits for one, and nobody else has it. */
function offersGoingOn(detail, model, { reason, viewer }) {
  const own = ownWorkOf(detail.item);
  const taken = takeOverOf(detail);
  if (viewer?.role === 'viewer' || !waitsForAPerson.has(detail.item.state) || sessionReason(reason)) return false;
  if (own && !own.mine || taken?.state === 'taken_over' && taken.by !== viewer?.id) return false;
  return Boolean(workToOpen(detail, { card: model.card }));
}

function topPart(detail, model, context) {
  const { primary, reviewing, sendsBack } = context;
  const approve = detail.item.state === 'proposed' && !primary ? button({ label: 'Approve or reject it', icon: 'proposed', variant: 'primary', href: '#proposed' }) : '';
  const facts = standingOf(detail, model, context);
  const actions = `${primary}${approve}${reviewing && sendsBack ? sendBackButton(detail) : ''}${offersGoingOn(detail, model, context) && !primary.includes('data-action="work-checkout"') ? goOnButton() : ''}${model.session?.actions ?? ''}`;
  return standingPart(detail, facts, { actions, more: seldomUsed(detail, model, { ...context, shown: `${actions}${facts.actions ?? ''}` }), notes: historyLines(detail, model) });
}

/** What a person has to decide, or how to hand back what they took over. '' while the top of the page says it all. */
function decisionsPart(detail, model, { reason, plan, viewer }) {
  const taken = model.takeOverResult || (takeOverOf(detail)?.state && !correcting(detail) && !ownWorkOf(detail.item));
  return stack([
    model.session?.decision ?? '',
    taken ? takenOverPart(detail, { viewer, busy: Boolean(model.takeOverBusy), result: model.takeOverResult ?? null }) : reason ? decisionPart(detail, model, reason, withoutPrimary(plan)) : '',
    sessionsPart(detail, model.sessions),
  ], { gap: 'lg' });
}

function goodPart(detail, model, { view, live, landed, reviewing, sendsBack, judged, viewer }) {
  const { item } = detail;
  const { lookFirst, wording, changeProof } = model;
  const judges = { id: item.id, canSendBack: sendsBack };
  return judgePart(view, detail, {
    viewer, findings: stack([disagreementsPart(detail), findingsPart(detail)], { gap: 'lg' }),
    proof: judged ? reviewProof({ review: judged.review, hold: judged.hold, failing: judged.failing, ci: judged.play?.ci ?? null, merge: mergeStateView(item), after: goesAfter(lookFirst), fits: fitsWords(lookFirst), runs: live.runs, merged: landed }) : [],
    shown: judged ? shownPart(changeProof, { ...judges, canSendBack: reviewing && sendsBack }) : '', unnamed: judged ? notNamed(view.brief.conditions.map(({ text }) => text), changeProof) : null,
    look: reviewing ? stack([lookFirstPart(lookFirst, { ...judges, address: prLink(detail), byPerson: Boolean(ownWorkOf(item)) }), wordingPart(wording, judges)], { gap: 'lg' }) : '',
  });
}

function whatHappened(detail, model, { view }) {
  const facts = { demo: detail.demo, now: model.now, live: !stopped.has(detail.item.state), detail, attempts: runAttempts(detail.runs || []), grafanaUrl: model.grafanaUrl, logs: model.runLogs, health: model.runHealth, tripwire: model.tripwire };
  const runs = new Map((detail.runs || []).map(run => [String(run.id), run]));
  return logPart(view, { runs: detail.runs || [], transcripts: model.runTranscripts, runTone: run => runResult(run, detail), runFacts: id => runs.has(id) ? runFactsPart(runs.get(id), facts) : '', filter: model.logFilter ?? 'all' });
}

/** Judging comes first when there is a change or an answer to judge, or nothing ran yet; else the question is what happens. */
function middleParts(detail, model, context) {
  const [good, took, log] = [goodPart(detail, model, context), tookPart(context.live, detail, model), whatHappened(detail, model, context)];
  return context.judged || answersTask(detail) || !context.live.runs.length ? [good, took, log] : [took, log, good];
}

const notices = (detail, model) => [
  model.runNotice ? callout({ tone: 'attention', title: model.runNotice }) : '', cancelResultMarkup(model), heldWorkMarkup(detail), linkedClashMarkup(detail, model.linkedSessions),
];

/**
 * A Work Item, from what a person needs first to what they seldom need: where it stands with the one thing it is about,
 * be that an agent's question or its answer, and what to do about it; the steps it went through, what helps to decide,
 * whether the change is good, what happened, a place to talk to the agents, and what is on record. What an agent is
 * built from stays closed while there is a change to judge.
 * @param {object} recordedDetail The Work Item as Ploeg sent it.
 * @param {object} model See `workMarkup`.
 * @returns {string}
 */
export function detailMarkup(recordedDetail, model) {
  const detail = reconcileDetail(recordedDetail, model.sessions);
  const context = contextOf(detail, model);
  const { view, live, viewer } = context;
  return page([
    stack([
      ...notices(detail, model), topPart(detail, model, context), correctionNotice(detail, { viewer, busy: Boolean(model.writeBusy) }), alsoOffCourse(detail, model), alarmsPart(live),
      stepRows(detail, { card: model.card && String(model.card.workItemId) === detail.item.id ? model.card : null, now: live.now, openAgent: model.openAgent ?? (context.judged ? closedAgent : null), roles: model.teamRoles, health: model.runHealth, transcripts: model.runTranscripts }),
    ], { gap: 'lg' }),
    decisionsPart(detail, model, context), versionsPart(model.versions, detail.item.id), ...middleParts(detail, model, context),
    talkPart(view, { asks: model.asks, asksEnabled: model.asksEnabled !== false, mode: model.talkMode ?? undefined, draft: model.askDraft, viewer, addingFile: Boolean(model.contextBusy) }),
    recordPart(detail, model),
  ], { id: 'work-item', label: 'Work Item' });
}

const loading = () => page(`<div aria-busy="true">${stack([skeleton({ rows: 2, variant: 'text' }), skeleton({ rows: 4, variant: 'text' }), skeleton({ rows: 3, variant: 'list' })], { gap: 'lg' })}</div>`, { id: 'work-item', label: 'Work Item' });

function refused({ detailError, detailId, listHref }) {
  const missing = detailError?.code === 'ploeg_not_found';
  return page(emptyState({
    icon: missing ? 'search' : 'x-circle', tone: missing ? 'neutral' : 'danger', title: missing ? 'This Work Item is not in your Teams' : 'Could not load this Work Item',
    body: `<p role="alert">${escape(missing ? `Ploeg has no Work Item ${detailId} in the Teams your account can read.` : detailError?.message || 'Ploeg did not answer.')}</p>`,
    actions: `${missing ? '' : button({ label: 'Try again', action: 'work-detail-retry' })}${button({ label: 'Back to the list', icon: 'chevron-left', href: listHref })}`,
  }), { id: 'work-item', label: 'Work Item' });
}

/**
 * The Work page: the list, or the Work Item in place of it. The list stays in the page, hidden, so `j` and `k` go to the
 * next Work Item.
 * @param {object} model What the controller in `views/work.js` keeps.
 * @returns {string}
 */
export function workMarkup(model) {
  const { data, detailId, detail } = model;
  const teams = model.teams || (data?.available ? (data.teams || []).map(team => team.id) : []);
  const current = { ...model, teams };
  const open = detail ? () => detailMarkup(detail, current) : model.detailError ? () => refused(current) : loading;
  return `<div id="work-list-pane"${detailId ? ' hidden' : ''}>${workList(current)}</div>${detailId ? open() : ''}`;
}
