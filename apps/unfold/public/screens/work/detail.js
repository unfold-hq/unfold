import { escape, safeUrl } from '../../core/dom.js';
import { linkedClashMarkup } from '../../core/linked-sessions.js';
import { linkedWorkMarkup } from '../../core/linked-handoff.js';
import { icon } from '../../core/icons.js';
import { markdown } from '../../core/markdown.js';
import * as ui from '../../core/ui.js';
import { displayState } from '../../core/states.js';
import { undeliveredWork } from '../../core/reasons.js';
import { grafanaTeam } from '../../core/observability.js';
import { workToOpen } from '../../core/open-in.js';
import { agentsWindowButton } from '../../agents-window.js';
import { foldTranscript } from '../../run-transcript.js';
import { liveModel } from '../../live/model.js';
import { accountParts, writerAccount } from '../../core/writer-account.js';
import { workView } from '../../live/work-view.js';
import { workPage } from './page.js';
import { reviewProof } from '../../core/review-proof.js';
import { reconcileDetail } from '../../core/progress.js';
import { correctButton, correcting } from '../../core/correction.js';
import { ownWorkOf } from '../../core/own-work.js';
import { ownWorkHistory } from '../../core/own-work-view.js';
import { notNamed } from '../../core/change-proof.js';
import { fitsWords, goesAfter, lookFirstPart } from '../../core/look-first.js';
import { wordingPart } from '../../core/wording.js';
import { disagreementsMarkup, findingsMarkup } from '../../blackboard-view.js';
import { heldWorkMarkup } from '../../core/broken-connection.js';
import { versionsMarkup } from '../../core/work-versions.js';
import { stopped, latestShift, prLink, runAttempts, runResult, canStop, settledByItsTask, viewerOf } from './records.js';
import { mergeStateView, proofPart, reviewPlan, canSendBack, sendBackButton, awaitsReviewer } from './review.js';
import { toolbarMarkup, listMarkup, partialNotice, unavailableMarkup, listSkeleton } from './list.js';
import { needsYouBox, withoutPrimary, nextStep } from './decision.js';
import { runBody } from './run.js';
import { cancelResultMarkup, clearState } from './standing.js';
import { changeSize, ownSessionsCost } from './figures.js';
import { standingBox } from './waiting.js';
import { takenOverMarkup, heldByPersonMarkup, boxControl, offCourseMarkup, ownWorkPart } from './people.js';
import { openInButton } from './buttons.js';
import { recordMarkup } from './record.js';

/**
 * The Work Item's records as one live model, from the detail and the running Run's transcript when its panel has loaded
 * it. Its health is the running Run's entry from Unfold's health route, the one the Run row's badge shows, so the two
 * never disagree; its decider hits are the running Run's from Unfold's tripwire route, the ones its Run body lists. Each
 * Run's course is Unfold's course route, `model.course`.
 */
function liveOf(detail, model) {
  const running = [...(detail.runs || [])].reverse().find(run => run.state === 'running');
  const entry = running ? model.runTranscripts?.get?.(String(running.id)) : null;
  const entries = entry?.entries ?? [];
  const transcript = entries.length ? foldTranscript(entries, { known: entry.trimmed ? null : 0 }).items : [];
  const missing = entry?.data?.available === false ? (entry.data.reason === 'demo' ? 'demo' : 'unsupported') : !entries.length && entry?.error ? 'failed' : null;
  const health = running ? model.runHealth?.get?.(String(running.id)) ?? null : null;
  const tripwire = running ? (model.tripwire?.data?.hits ?? []).filter(hit => String(hit.runId) === String(running.id)) : [];
  const now = model.now ?? Date.now();
  const course = model.course?.data ?? null;
  return liveModel({ detail, transcript, entries, health, tripwire, course, transcriptKnown: entries.length > 0, transcriptMissing: missing, transcriptRunId: running ? String(running.id) : undefined, now });
}

/** The writer's account as the clear page shows it: what was wrong, what changed, the part for developers folded, and whose words they are. */
function deliveredPart(detail) {
  const account = writerAccount(detail);
  if (!account) return null;
  const problem = accountParts(account.problem);
  const solution = accountParts(account.solution);
  const answered = latestShift(detail)?.closeReason === 'nothing_changed' && !account.earlierShift;
  const undelivered = undeliveredWork((detail.runs || []).find(run => String(run.id) === String(account.runId)))?.kind;
  const prose = text => text ? `<div class="prose wp-prose" data-private>${markdown(text, { baseLevel: 4 })}</div>` : '';
  const technical = [problem.developers, solution.developers].filter(Boolean).join('\n\n');
  const why = problem.plain && !answered ? `<details class="wp-long" id="wp-why-${escape(detail.item.id)}"><summary><span class="wp-long-closed">What was wrong before</span><span class="wp-long-open">Hide what was wrong</span></summary>${prose(problem.plain)}</details>` : '';
  const developers = technical ? `<details class="wp-long" id="wp-dev-${escape(detail.item.id)}"><summary><span class="wp-long-closed">For developers</span><span class="wp-long-open">Hide the technical part</span></summary>${prose(technical)}</details>` : '';
  const caveat = undelivered ? 'The agent says this, but the change was never handed in.' : answered ? 'The agent’s own answer. Nobody checked it.' : `Written by the ${account.role || 'agent'} itself${account.earlierShift ? ' in an earlier attempt' : ''}. Compare it with the change.`;
  return { label: answered ? 'Answer' : 'Delivered', body: `${prose(solution.plain) || `<p class="wp-hint">${escape('The agent did not say what it changed.')}</p>`}${why}${developers}`, caveat };
}

function clearMore(detail, model, { claudeCode, viewer, primary }) {
  const parts = [];
  if (workToOpen(detail, { card: model.card }) && !primary.includes('data-action="work-checkout"')) parts.push(openInButton({ size: 'sm' }));
  if (model.agentsWindow && !detail.demo) parts.push(agentsWindowButton('work-items', detail.item.id));
  if (claudeCode) parts.push(ui.button({ label: 'Go on in Claude Code', icon: 'terminal', size: 'sm', action: 'work-section', data: { id: 'work-linked-handoff' } }));
  const correct = correctButton(detail, viewer, { busy: Boolean(model.writeBusy) });
  const control = boxControl(detail, model);
  if (correct && !correcting(detail)) parts.push(correct);
  if (control) parts.push(control);
  if (model.canCancel && (canStop(detail) || settledByItsTask(detail)) && !(model.session?.actions ?? '').includes('data-action="cancel"')) parts.push(ui.button({ label: 'Cancel this work', icon: 'x-circle', variant: 'danger-ghost', size: 'sm', action: 'work-cancel', data: { id: detail.item.id }, busy: Boolean(model.cancelBusy) }));
  parts.push(ui.button({ label: 'Copy link', icon: 'copy', size: 'sm', action: 'work-copy-link', data: { id: detail.item.id } }));
  const grafana = grafanaTeam(detail.item.team, model.grafanaUrl);
  if (grafana) parts.push(ui.button({ label: 'Grafana', icon: 'activity', size: 'sm', href: grafana, external: true, data: { linkOut: 'grafana' } }));
  return parts.join('');
}

/** The Work Item page for Ploeg's records, drawn by `workPage`: each record, button and box said once. */
function workPageMarkup(detail, model, { primary = '', reason = null, plan = null, alert = '' } = {}) {
  const { item } = detail;
  const live = liveOf(detail, model);
  const view = workView({ live, detail, asks: model.asksEnabled === false ? null : model.asks, context: model.context, linked: model.linkedSessions, sessions: model.sessions, canOperate: model.canAddContext !== false });
  const viewer = viewerOf(model);
  const sendsBack = canSendBack(detail, model);
  const reviewing = awaitsReviewer(detail);
  const shown = displayState(item, detail.events);
  const landed = item.state === 'done' && live.landed && !['reverted', 'rejected'].includes(shown);
  const judged = reviewing || landed ? reviewPlan(detail, model.card) : null;
  const claudeCode = linkedWorkMarkup(detail, { ...model, foldedHandoff: true });
  const context = { demo: detail.demo, now: model.now, live: !stopped.has(item.state), detail, attempts: runAttempts(detail.runs || []), grafanaUrl: model.grafanaUrl, logs: model.runLogs, transcripts: model.runTranscripts, health: model.runHealth, tripwire: model.tripwire, transcript: false };
  const runs = new Map((detail.runs || []).map(run => [String(run.id), run]));
  const control = heldByPersonMarkup(detail, model) || (model.takeOverResult ? takenOverMarkup(detail, model) : '');
  const box = reason ? needsYouBox(detail, model, reason, withoutPrimary(plan)) : `${ownWorkPart(detail, model)}${ownWorkHistory(item)}${standingBox(detail, model, landed)}`;
  const shownInBox = reason && reviewing;
  const look = reviewing && !shownInBox ? `${lookFirstPart(model.lookFirst, { id: item.id, canSendBack: sendsBack, address: prLink(detail), byPerson: Boolean(ownWorkOf(item)) })}${wordingPart(model.wording, { id: item.id, canSendBack: sendsBack })}` : '';
  const approve = item.state === 'proposed' && !primary ? ui.button({ label: 'Approve or reject it', icon: 'proposed', variant: 'primary', href: '#proposed' }) : '';
  const actions = `${primary}${approve}${reviewing && !reason && sendsBack ? sendBackButton(detail) : ''}`;
  return workPage(view, {
    detail, pullRequest: safeUrl(prLink(detail)), runs: detail.runs || [], card: model.card && String(model.card.workItemId) === item.id ? model.card : null,
    state: clearState(detail, { reason, plan, sendsBack, landed, changeProof: model.changeProof }), explained: Boolean(box), actions, more: clearMore(detail, model, { claudeCode, viewer, primary }), alert, decision: `${control}${box}`,
    versions: versionsMarkup(model.versions, item.id), delivered: deliveredPart(detail),
    proof: judged ? reviewProof({ review: judged.review, hold: judged.hold, failing: judged.failing, ci: judged.play?.ci ?? null, merge: mergeStateView(item), after: goesAfter(model.lookFirst), fits: fitsWords(model.lookFirst), runs: live.runs, merged: landed }) : [],
    shown: judged ? proofPart(detail, model) : '', unnamed: judged ? notNamed(view.brief.conditions.map(({ text }) => text), model.changeProof) : null,
    look, findings: `${disagreementsMarkup(detail)}${findingsMarkup(detail)}`,
    change: changeSize(detail, model), own: ownSessionsCost(detail, model.linkedSessions), demo: detail.demo, claudeCode,
    session: model.session ?? null, transcripts: model.runTranscripts, runTone: run => runResult(run, detail), runFacts: id => { const run = runs.get(id); return run ? runBody(run, context) : ''; },
    filter: model.logFilter ?? 'all', intent: model.intentMode ?? undefined, reader: viewer, openAgent: model.openAgent, teamRoles: model.teamRoles, health: model.runHealth, record: recordMarkup(detail, model),
  }, text => markdown(text, { baseLevel: 4 }));
}

/** The Work Item detail: what just happened to it, then the page `workPageMarkup` draws with the one next step on top. */
export function detailMarkup(recordedDetail, model) {
  const detail = reconcileDetail(recordedDetail, model.sessions);
  const notice = model.runNotice ? `<p class="work-run-notice" role="alert">${icon('alert')}<span>${escape(model.runNotice)}</span></p>` : '';
  return `<div class="work-detail work-detail-layout">${notice}${cancelResultMarkup(model)}${heldWorkMarkup(detail)}${workPageMarkup(detail, model, { ...nextStep(detail, model), alert: `${linkedClashMarkup(detail, model.linkedSessions)}${offCourseMarkup(detail, model)}` })}</div>`;
}

function detailSkeleton() {
  return `<div class="work-detail work-detail-loading" aria-busy="true"><div class="work-detail-loading-header">${ui.skeleton({ rows: 2, variant: 'text' })}</div><div class="card">${ui.skeleton({ rows: 4, variant: 'text' })}</div><div class="card">${ui.skeleton({ rows: 3, variant: 'list' })}</div></div>`;
}

function detailError(model) {
  const missing = model.detailError?.code === 'ploeg_not_found';
  const back = `<a class="button secondary" href="${escape(model.listHref)}">${icon('chevron-left')}<span class="button-label">Back to the list</span></a>`;
  const retry = missing ? '' : '<button type="button" class="button secondary" data-action="work-detail-retry">Try again</button>';
  return `<div class="work-detail"><div class="card">${ui.emptyState({ icon: missing ? 'search' : 'x-circle', tone: missing ? 'neutral' : 'danger', title: missing ? 'This Work Item is not in your Teams' : 'Could not load this Work Item', body: `<p role="alert">${escape(missing ? `Ploeg has no Work Item ${model.detailId} in the Teams your account can read.` : model.detailError?.message || 'Ploeg did not answer.')}</p>`, actions: `${retry}${back}` })}</div></div>`;
}

function demoMarkup(model) {
  const data = model.data;
  if (!(data?.demo || model.detail?.demo || (!data && model.demoMode))) return '';
  return ui.demoNote();
}

/**
 * The whole Work page body for `model`: the demo note, the toolbar (Team and lane), a partial-data notice,
 * the list, and the Work Item detail in place of it.
 * `model` = { data, lane, lanePending (the lane waits for the open Work Item's state), team, teams, loading, refreshing,
 * loadingMore, detailId, detail, detailLoading, detailError, listHref, canCancel, agentsWindow, cancelBusy, cancelResult, briefOpen,
 * sessions, userId, trackerUrl, reviewFacts, demoMode, now, card, trace, traceBusy, traceResult }.
 */
export function workMarkup(model) {
  const data = model.data;
  const hasDetail = Boolean(model.detailId);
  const teams = model.teams || (data?.available ? (data.teams || []).map(team => team.id) : []);
  const current = { ...model, teams };
  let list;
  if (!data || (model.lanePending && data.available)) list = listSkeleton();
  else if (!data.available) list = unavailableMarkup(current);
  else list = `${partialNotice(data)}${listMarkup(current)}`;
  const detail = !hasDetail ? '' : model.detail ? detailMarkup(model.detail, current) : model.detailError ? detailError(current) : detailSkeleton();
  return `<div class="work"${hasDetail ? ' data-detail' : ''}>${demoMarkup(current)}${toolbarMarkup(current)}<div class="work-layout"><div class="work-list-pane">${list}</div>${hasDetail ? `<div class="work-detail-pane">${detail}</div>` : ''}</div></div>`;
}
