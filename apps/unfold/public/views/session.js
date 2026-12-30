import { state, disconnect } from '../core/state.js';
import { api, unauthorized } from '../core/api.js';
import { $, renderHtml, download, notify, announce } from '../core/dom.js';
import { money, parseAmount } from '../core/format.js';
import { focusOn } from '../core/focus.js';
import { changesSource, evidenceKinds } from '../core/session-evidence.js';
import { stoppedPath } from '../core/session-recovery.js';
import { sessionStatus } from '../core/states.js';
import { repoName, runtimeName, statusLabel } from '../core/lookup.js';
import { live } from '../core/live.js';
import { followEventStream } from '../core/event-stream.js';
import { render } from '../core/navigation.js';
import { candidateDownloads } from '../screens/session/candidate.js';
import { investigationText } from '../screens/session/failure.js';
import { loadingPage, refusedPage, sessionInside, sessionMeta, sessionPage } from '../screens/session/page.js';
import { questionsOf } from '../screens/session/requests.js';
import { shell, showConnection } from '../shell.js';
import { openNew, confirmAction, openReviewDialog, openBudgetDialog, fieldError } from './dialogs.js';
import { openAgentsWindow } from '../agents-window.js';

const evidenceTop = () => document.getElementById('session-evidence')?.scrollIntoView({ block: 'start' });

let load = { id: null, error: null };
let busyAction = null;
let investigation = { id: null, busy: false, result: null, error: '' };
let recovery = { key: null, id: null, status: null, result: null, settled: false };
let renderedId = null;
let opening = 0;
const answers = new Map();
const pageHost = Object.freeze({ view: 'session', render: () => renderSessionPage(), here: id => location.hash === `#session/${id}`, inspect: evidenceTop });
let host = pageHost;

const shown = () => state.view === 'session' || state.view === host.view;
const workItemOf = session => { const id = String(session?.execution?.workItemId ?? ''); return /^[1-9][0-9]{0,19}$/.test(id) ? id : null; };

/** The Work Item page that shows `session` in place of its own page, or null while the session has no Work Item. */
export function onePageFor(session) {
  const id = workItemOf(session);
  return id ? `work/${id}` : null;
}

function renderSession() {
  if (state.view === 'session') renderSessionPage();
  else if (state.view === host.view && state.session) host.render();
}

const canOperate = () => state.bootstrap.user.role !== 'viewer';
const recoveryOf = session => recovery.id === session.id && recovery.status === session.status ? recovery : { settled: false, result: null };

const model = session => ({
  session, events: state.events, permissions: state.permissions, bootstrap: state.bootstrap, canOperate: canOperate(), path: canOperate() ? stoppedPath(session, recoveryOf(session)) : null, busy: state.busy ? busyAction ?? 'other' : null, now: Date.now(),
  delivery: state.delivery, deliveryError: state.deliveryError, deliveryPublishError: state.deliveryPublishError, deliveryBusy: state.deliveryBusy, investigation: investigation.id === session.id ? investigation : null,
  tab: state.tab, wrap: Boolean(state.diffWrap), snapshot: snapshotPatch, drafts: answers, draft: state.draft,
});

async function loadRecovery(session) {
  if (!canOperate() || !['paused', 'interrupted'].includes(session.status)) return;
  const { id, status } = session;
  const key = `${id}:${status}:${state.events.at(-1)?.id || 0}`;
  if (recovery.key === key) return;
  recovery = { ...recoveryOf(session), key, id, status };
  const result = await api(`/api/sessions/${id}/recovery`).catch(() => null);
  if (recovery.key !== key) return;
  recovery = { key, id, status, result, settled: true };
  if (shown() && state.session?.id === id) renderSession();
}

async function runInvestigation() {
  const id = state.session?.id;
  if (!id || investigation.busy) return;
  investigation = { id, busy: true, result: null, error: '' };
  renderSession();
  try { const result = await api(`/api/sessions/${id}/investigation`); if (investigation.id === id) investigation = { id, busy: false, result, error: '' }; announce('Investigation ready'); }
  catch (error) { if (investigation.id === id) investigation = { id, busy: false, result: null, error: error.message }; }
  finally { if (state.session?.id === id) renderSession(); }
}

async function copyInvestigation() {
  if (!investigation.result) return;
  try { await navigator.clipboard.writeText(investigationText(investigation.result)); notify('Findings copied.'); } catch { notify('The browser did not allow copying. Select the findings instead.', true); }
}

const snapshotPatchLimit = 1024 * 1024;
let snapshotPatch = { sessionId: null, status: 'idle', content: '' };

async function loadSnapshotPatch(session) {
  if (state.tab !== 'diff' || changesSource(session) !== 'snapshot' || snapshotPatch.sessionId === session.id) return;
  const id = session.id;
  snapshotPatch = { sessionId: id, status: 'loading', content: '' };
  let next;
  try {
    const response = await fetch(`/api/sessions/${encodeURIComponent(id)}/candidate/download?format=patch`, { credentials: 'same-origin' });
    if (response.status === 401) { snapshotPatch = { sessionId: null, status: 'idle', content: '' }; unauthorized(); return; }
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message || 'The repository snapshot could not be read.');
    if (Number(response.headers.get('content-length')) > snapshotPatchLimit) { await response.body?.cancel(); next = { status: 'large', content: '' }; }
    else { const content = await response.text(); next = content.length > snapshotPatchLimit ? { status: 'large', content: '' } : { status: 'ready', content }; }
  } catch (error) { next = { status: 'error', content: error.message }; }
  if (snapshotPatch.sessionId !== id) return;
  snapshotPatch = { sessionId: id, ...next };
  if (shown() && state.session?.id === id) renderSession();
}

function reloadSnapshotPatch() {
  snapshotPatch = { sessionId: null, status: 'idle', content: '' };
  renderSession();
}

function draftOf(id) {
  if (!answers.has(id)) answers.set(id, { choices: {}, other: {}, error: '' });
  return answers.get(id);
}

function focusTarget() {
  const element = document.activeElement;
  if (!element || element === document.body || !$('#main')?.contains(element)) return null;
  if (element.id) return { id: element.id };
  const details = element.tagName === 'SUMMARY' ? element.closest('details[id]') : null;
  if (details) return { selector: `#${CSS.escape(details.id)} > summary` };
  const data = element.dataset || {};
  if (data.action) return { selector: ['action', 'id', 'decision', 'format'].filter(key => data[key]).map(key => `[data-${key}="${CSS.escape(data[key])}"]`).join('') };
  return {};
}

function restoreFocus(target) {
  if (!target || (document.activeElement && document.activeElement !== document.body)) return;
  const visible = element => element.getClientRects().length > 0;
  const same = target.selector ? [...document.querySelectorAll(`#main ${target.selector}`)].find(visible) : null;
  if (same) same.focus({ preventScroll: true });
  else focusOn(document.getElementById('session-review-title') ? 'session-review-title' : 'page-title');
}

function renderSessionPage() {
  const { session } = state;
  const target = focusTarget();
  const back = { label: 'Sessions', href: '#sessions' };
  if (!session) {
    if (!load.id) return;
    const known = state.sessions.find(({ id }) => id === load.id)?.title;
    const title = load.error?.status === 404 ? 'Session not found' : known || (load.error ? 'Session unavailable' : 'Session');
    renderHtml(shell(load.error ? refusedPage(load.error) : loadingPage(), { title, back }));
    restoreFocus(target);
    return;
  }
  renderHtml(shell(sessionPage(model(session)), { title: session.title, meta: sessionMeta(session), back }), { keepFolds: renderedId === session.id });
  renderedId = session.id;
  restoreFocus(target);
  void loadSnapshotPatch(session);
  void loadRecovery(session);
}

async function loadDelivery(id) {
  const request = ++state.deliveryRequest;
  try { const view = await api(`/api/sessions/${id}/delivery`); if (state.session?.id !== id || request !== state.deliveryRequest) return; state.delivery = view; state.deliveryError = ''; }
  catch (error) { if (state.session?.id !== id || request !== state.deliveryRequest) return; state.delivery = null; state.deliveryError = error.message; }
  if (state.session?.id === id && shown()) renderSession();
}

async function publishDelivery() {
  if (state.deliveryBusy || !state.session) return;
  const id = state.session.id;
  const payload = { candidateId: state.delivery?.candidate?.id, receiptId: state.delivery?.receipt?.id, policySha256: state.delivery?.policySha256 };
  ++state.deliveryRequest; state.deliveryBusy = true; state.deliveryPublishError = ''; renderSession();
  try { const view = await api(`/api/sessions/${id}/delivery/publish`, { method: 'POST', body: JSON.stringify(payload) }); if (state.session?.id === id) { ++state.deliveryRequest; state.delivery = view; state.deliveryError = ''; } }
  catch (error) { if (state.session?.id === id) { state.deliveryPublishError = error.message; state.deliveryBusy = false; await loadDelivery(id); } }
  finally { if (state.session?.id === id) { state.deliveryBusy = false; renderSession(); } }
}

async function actDelivery(action) {
  if (state.deliveryBusy || !state.session) return;
  const id = state.session.id;
  const payload = action === 'delivery-approve' ? { candidateId: state.delivery?.candidate?.id, receiptId: state.delivery?.receipt?.id, policySha256: state.delivery?.candidate?.policySha256 } : {};
  ++state.deliveryRequest; state.deliveryBusy = true; renderSession();
  try { const view = await api(`/api/sessions/${id}/delivery/${action === 'delivery-approve' ? 'approve' : 'verify'}`, { method: 'POST', body: JSON.stringify(payload) }); if (state.session?.id === id) { ++state.deliveryRequest; state.delivery = view; state.deliveryError = ''; } }
  catch (error) { if (state.session?.id === id) { ++state.deliveryRequest; state.delivery = null; state.deliveryError = error.message; } }
  finally { if (state.session?.id === id) { state.deliveryBusy = false; renderSession(); } }
}

async function openSession(id) {
  const token = ++opening;
  host = pageHost;
  const listed = onePageFor(state.sessions.find(item => item.id === id));
  if (listed) { location.replace(`#${listed}`); return; }
  disconnect();
  if (state.session?.id !== id) state.tab = 'stream';
  ++state.deliveryRequest; state.delivery = null; state.deliveryError = ''; state.deliveryPublishError = ''; state.deliveryBusy = false;
  load = { id, error: null };
  state.session = null; state.view = 'session'; state.online = false;
  renderSession();
  let session; let events; let permissions;
  try { [session, events, permissions] = await Promise.all([api(`/api/sessions/${id}`), api(`/api/sessions/${id}/history`), api(`/api/sessions/${id}/permissions`)]); }
  catch (error) {
    if (token !== opening || !state.bootstrap || location.hash !== `#session/${id}`) return;
    load = { id, error };
    renderSession();
    return;
  }
  if (token !== opening || location.hash !== `#session/${id}`) return;
  const moved = onePageFor(session);
  if (moved) { location.replace(`#${moved}`); return; }
  state.session = session; state.events = events; state.permissions = permissions; state.view = 'session'; state.online = true; state.draft = ''; render();
  live.touch('session');
  if (session.execution && state.bootstrap.deliveryRepositories?.includes(session.repositoryId)) void loadDelivery(id);
  follow(id, events.at(-1)?.id || 0);
}

/**
 * Shows the session `id` inside another view instead of on its own page: loads it with its history and permission
 * requests into the shared state, follows its event stream, and from then on redraws `options.render` wherever the
 * session's controls change it. The Work Item page uses it for the session that started its Work Item.
 * @param {string} id
 * @param {{ view: string, render: () => void, here: () => boolean, inspect?: () => void }} options `view` is the host
 *   view's id, `here` whether the host still shows this session, `inspect` brings the session's evidence into view.
 * @returns {Promise<boolean>} False when the session could not be read.
 */
export async function attachSession(id, { view, render: draw, here, inspect = () => {} }) {
  host = { view, render: draw, here: () => here(), inspect };
  if (state.session?.id === id && state.stream) return true;
  const token = ++opening;
  state.stream?.close(); state.stream = null;
  if (state.session?.id !== id) { state.tab = 'stream'; state.session = null; }
  ++state.deliveryRequest; state.delivery = null; state.deliveryError = ''; state.deliveryPublishError = ''; state.deliveryBusy = false;
  let session; let events; let permissions;
  try { [session, events, permissions] = await Promise.all([api(`/api/sessions/${id}`), api(`/api/sessions/${id}/history`), api(`/api/sessions/${id}/permissions`)]); }
  catch { return token !== opening; }
  if (token !== opening || !state.bootstrap || state.view !== view || !host.here()) return true;
  state.session = session; state.events = events; state.permissions = permissions; state.online = true;
  host.render();
  if (session.execution && state.bootstrap.deliveryRepositories?.includes(session.repositoryId)) void loadDelivery(id);
  follow(id, events.at(-1)?.id || 0);
  return true;
}

/** The session's own parts for a host view, drawn from the shared state (`sessionInside`). Null while `id` is not the loaded session. */
export function sessionParts(id) {
  const { session } = state;
  if (!session || session.id !== id) return null;
  void loadRecovery(session);
  return sessionInside(model(session));
}

function follow(id, after) {
  state.stream?.close();
  state.stream = followEventStream(cursor => `/api/sessions/${id}/events?after=${cursor}`, after, {
    open: () => { state.online = true; showConnection(true); },
    offline: () => { state.online = false; showConnection(false); },
    message: event => received(id, event),
  });
}

function received(id, event) {
  if (state.session?.id !== id) return;
  const record = JSON.parse(event.data);
  if (record.type.startsWith('delivery.')) void loadDelivery(id);
  if (!state.events.some(item => item.id === record.id)) state.events.push(record);
  clearTimeout(state.refreshTimer);
  state.refreshTimer = setTimeout(async () => {
    try {
      const [latest, requests] = await Promise.all([api(`/api/sessions/${id}`), api(`/api/sessions/${id}/permissions`)]);
      if (state.session?.id !== id || !shown()) return;
      if (latest.status !== state.session.status) announce(sessionStatus(latest).label);
      state.session = latest; state.permissions = requests;
      const index = state.sessions.findIndex(item => item.id === id);
      if (index >= 0) state.sessions[index] = latest;
      renderSession();
      live.touch('session');
    } catch (error) { notify(error.message, true); }
  }, 120);
}

async function downloadCandidate(format) {
  if (!state.session || !candidateDownloads.some(each => each.format === format)) return;
  const sessionId = state.session.id;
  const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/candidate/download?format=${format}`, { credentials: 'same-origin' });
  if (!response.ok) {
    const data = await response.json();
    if (response.status === 401) unauthorized();
    throw new Error(data.error?.message || 'The repository export could not be downloaded.');
  }
  const blob = await response.blob();
  download(`unfold-${sessionId.slice(0, 8)}.${format === 'manifest' ? 'json' : format}`, blob, blob.type);
}

function exportHandoff() {
  const session = state.session;
  const content = [`# ${session.title}`, '', `Runtime: ${runtimeName(session.runtime)}`, `Status: ${statusLabel(session)}`, `Repository: ${repoName(session.repositoryId)}`, `Branch: ${session.branch}`, `Accounting: ${session.costStatus}; recorded spend ${money(session.spentUsd)}; authorization ${money(session.budgetUsd)}`, '', '## Objective', session.objective, '', ...session.runs.flatMap(run => [`## ${run.roleName}`, `Status: ${run.status}${run.verdict ? `; verdict: ${run.verdict}` : ''}`, run.summary || 'No completed summary.', '']), ...session.artifacts.flatMap(artifact => [`## ${artifact.name}`, '', '````', artifact.content, '````', '']), 'No automatic merge or deployment was performed.'].join('\n');
  download(`unfold-${session.id.slice(0, 8)}.md`, content, 'text/markdown');
}

async function lifecycle(action) {
  if (state.busy || !state.session) return;
  const sessionId = state.session.id;
  state.busy = true; busyAction = action;
  renderSession();
  try {
    const session = await api(`/api/sessions/${sessionId}/${action}`, { method: 'POST', body: '{}' });
    state.sessions = state.sessions.map(item => item.id === sessionId ? session : item);
    if (shown() && state.session?.id === sessionId) state.session = session;
    notify(action === 'pause' ? 'Paused. Your context and budget remain attached to this session.' : action === 'cancel' ? 'Cancelled. This work will not automatically retry.' : 'The team is starting.');
  }
  catch (error) { notify(error.message, true); }
  finally { state.busy = false; busyAction = null; if (shown() && state.session?.id === sessionId) renderSession(); }
}

function selectEvidenceTab(id) {
  if (!evidenceKinds.some(tab => tab.id === id) || !state.session) return;
  state.tab = id;
  renderSession();
  document.getElementById(`evidence-tab-${id}`)?.focus({ preventScroll: true });
}

function moveEvidenceTab(event) {
  const tab = event.target.closest?.('[role="tab"][data-action="tab"]');
  if (tab && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const index = evidenceKinds.findIndex(item => item.id === tab.dataset.id);
    const next = event.key === 'ArrowRight' ? (index + 1) % evidenceKinds.length : event.key === 'ArrowLeft' ? (index + evidenceKinds.length - 1) % evidenceKinds.length : event.key === 'Home' ? 0 : event.key === 'End' ? evidenceKinds.length - 1 : -1;
    if (next !== -1) {
      event.preventDefault();
      selectEvidenceTab(evidenceKinds[next].id);
      return true;
    }
  }
  return false;
}

function inspectEvidence(control) {
  const id = control.dataset.id;
  selectEvidenceTab(id);
  if (control.getAttribute('role') !== 'tab') (state.view === 'session' ? pageHost : host).inspect();
}

async function closeWorkItem(control) {
  control.disabled = true;
  try {
    state.session = await api(`/api/sessions/${state.session.id}/close-work-item`, { method: 'POST', body: '{}' });
    notify('Closed. The Work Item has left Needs you; this session and its history stay.');
    renderSession();
  } catch (error) { notify(error.message, true); control.disabled = false; }
}

async function openAgain(id) {
  if (state.view === 'session') { await openSession(id); return; }
  state.stream?.close();
  state.stream = null;
  await attachSession(id, host);
}

async function retry(control) {
  const { id } = state.session;
  control.disabled = true;
  try {
    await api(`/api/sessions/${id}/retry`, { method: 'POST', body: '{}' });
    notify('Trying again. The team starts from the beginning.');
    await openAgain(id);
  } catch (error) { notify(error.message, true); control.disabled = false; }
}

function duplicate() {
  const source = state.session;
  location.hash = 'sessions';
  openNew();
  const fields = $('#new-session form')?.elements;
  if (!fields) return;
  const same = { title: source.title, objective: source.objective, repositoryId: source.repositoryId, teamId: source.teamId, model: source.model || '', budgetUsd: source.budgetUsd, ...(source.placement ? { placement: source.placement } : {}) };
  for (const [name, value] of Object.entries(same)) if (fields[name]) fields[name].value = value;
  const automatic = source.approval === 'auto';
  if (automatic && fields.approval) fields.approval.checked = true;
  const advanced = $('#new-advanced');
  if (advanced && (source.model || automatic || source.placement)) advanced.open = true;
}

async function setApproval(control) {
  const { approval } = control.dataset;
  control.disabled = true;
  try {
    state.session = await api(`/api/sessions/${state.session.id}/approval`, { method: 'POST', body: JSON.stringify({ approval }) });
    notify(approval === 'auto' ? 'The team now works without asking for each tool.' : 'The team asks you again before each tool.');
    renderSession();
  } finally { control.disabled = false; }
}

async function setSupervision(control) {
  if (!state.session || state.busy) return;
  const id = state.session.id; state.busy = true; renderSession();
  try { const session = await api(`/api/sessions/${id}/supervision`, { method: 'POST', body: JSON.stringify({ supervision: control.dataset.supervision }) }); if (shown() && state.session?.id === id) state.session = session; notify('Supervision updated on the existing Ploeg execution.'); }
  finally { state.busy = false; if (state.bootstrap && shown() && state.session?.id === id) renderSession(); }
}

async function decidePermission(control) {
  const { id, decision } = control.dataset;
  const all = [...document.querySelectorAll(`[data-action="permission"][data-id="${CSS.escape(id)}"]`)];
  const lock = disabled => { for (const each of all) each.disabled = disabled; };
  lock(true);
  try { await api(`/api/sessions/${state.session.id}/permissions/${id}`, { method: 'POST', body: JSON.stringify({ decision }) }); }
  catch (error) { lock(false); throw error; }
  notify('Your decision was delivered to the runtime.');
}

async function downloadCandidateFormat(control) {
  control.disabled = true;
  try { await downloadCandidate(control.dataset.format); } finally { control.disabled = false; }
}

function downloadArtifact(control) {
  const artifact = state.session.artifacts.find(({ id }) => id === control.dataset.id);
  if (artifact) download(`${artifact.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${artifact.kind === 'diff' ? 'patch' : 'txt'}`, artifact.content);
}

function confirmCancel() {
  const queued = state.session?.status === 'queued';
  const description = queued ? 'Nothing has started, so nothing stops and nothing is spent. A cancelled session cannot be started again.' : 'The role that is working stops and no remaining role starts. You cannot resume a cancelled session; spend so far stays recorded.';
  confirmAction('Cancel this session?', description, 'Cancel session', () => lifecycle('cancel'), { tone: 'danger', dismiss: queued ? 'Keep session' : 'Keep working' });
}

async function recordReview(data, form) {
  const decision = form.dataset.decision;
  const note = String(data.note || '').trim();
  if (decision === 'rejected' && !note) { fieldError(form, 'review-note', 'Say what is wrong before you reject.')?.focus(); return; }
  state.session = await api(`/api/sessions/${state.session.id}/review`, { method: 'POST', body: JSON.stringify({ decision, note: note || undefined }) });
  $('#confirm-dialog').close();
  notify(decision === 'accepted' ? 'Accepted. Your decision is recorded in the session.' : 'Rejected. Your reason is recorded in the session.');
  renderSession();
  focusOn('session-review-title');
}

async function saveInstruction({ text }) {
  await api(`/api/sessions/${state.session.id}/messages`, { method: 'POST', body: JSON.stringify({ text }) });
  state.draft = '';
  renderSession();
  notify('Instruction saved for the next execution.');
}

async function authorizeBudget(data, form) {
  const amount = parseAmount(data.amountUsd);
  const room = state.bootstrap.maxBudgetUsd - state.session.budgetUsd;
  if (!Number.isFinite(amount) || amount <= 0 || amount > room + 1e-9) { fieldError(form, 'budget-amount', `Enter an amount above zero and at most ${money(Math.max(0, room))}.`)?.focus(); return; }
  state.session = await api(`/api/sessions/${state.session.id}/budget`, { method: 'POST', body: JSON.stringify({ amountUsd: amount }) });
  $('#confirm-dialog').close();
  renderSession();
  focusOn(document.getElementById('session-budget-authorize') ? 'session-budget-authorize' : 'session-budget-title');
  notify('Additional budget authorized.');
}

async function answerQuestion(data, form) {
  const { id } = form.dataset;
  const request = state.permissions.find(each => each.id === id);
  const replies = questionsOf(request ?? {}).map((question, index) => String(data[`other-${index}`] || '').trim() || String(data[`answer-${index}`] || '').trim());
  const missing = replies.findIndex(answer => !answer);
  if (missing !== -1) {
    draftOf(id).error = replies.length > 1 ? 'Answer every question before you send.' : 'Choose an option or write an answer before you send.';
    renderSession();
    document.getElementById(`question-${id}`)?.querySelector(`[name="answer-${missing}"], [name="other-${missing}"]`)?.focus();
    return;
  }
  await api(`/api/sessions/${state.session.id}/permissions/${id}`, { method: 'POST', body: JSON.stringify({ answers: replies.map(answer => [answer]) }) });
  answers.delete(id);
  notify('Your answer was delivered to the team.');
}

function keepOtherAnswer({ dataset, value }) { draftOf(dataset.request).other[dataset.index] = value; }

function keepChoice({ dataset, value }) { draftOf(dataset.request).choices[dataset.index] = value; }

function wrapLines({ checked }) {
  state.diffWrap = checked;
  renderSession();
}

function showRole({ dataset }) {
  state.tab = 'stream';
  renderSession();
  const role = [...document.querySelectorAll(`[data-log-role="${CSS.escape(dataset.id)}"]`)].at(-1);
  if (!role) return;
  role.open = true;
  role.scrollIntoView({ block: 'start' });
  role.querySelector('summary')?.focus({ preventScroll: true });
}

/** A session on its own page (`sessionPage`), kept live over the event stream. */
export default {
  id: 'session',
  match: hash => hash.startsWith('session/') ? { id: hash.slice(8) } : null,
  enter: ({ id }) => openSession(id),
  render: renderSessionPage,
  actions: {
    'delivery-refresh': () => loadDelivery(state.session.id),
    'delivery-verify': control => actDelivery(control.dataset.action),
    'delivery-approve': control => actDelivery(control.dataset.action),
    'delivery-publish': publishDelivery,
    'session-reload': () => openSession(load.id),
    tab: inspectEvidence,
    'session-role': showRole,
    start: control => lifecycle(control.dataset.action),
    pause: control => lifecycle(control.dataset.action),
    resume: control => lifecycle(control.dataset.action),
    cancel: confirmCancel,
    export: () => exportHandoff(),
    investigate: () => runInvestigation(),
    'investigation-copy': () => copyInvestigation(),
    'candidate-download': downloadCandidateFormat,
    'download-artifact': downloadArtifact,
    'snapshot-reload': reloadSnapshotPatch,
    review: control => openReviewDialog(control.dataset.decision),
    retry,
    'close-work-item': closeWorkItem,
    duplicate,
    approval: setApproval,
    supervision: setSupervision,
    permission: decidePermission,
    budget: () => openBudgetDialog(),
    'session-agents-window': control => openAgentsWindow(control, state.session?.title),
  },
  forms: { review: recordReview, message: saveInstruction, budget: authorizeBudget, question: answerQuestion },
  inputs: { '#operator-message': element => { state.draft = element.value; }, '[data-question-other]': keepOtherAnswer },
  changes: { '#diff-wrap': wrapLines, '[data-question-choice]': keepChoice },
  keys: [moveEvidenceTab],
};
