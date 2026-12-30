import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { renderHtml, notify, announce } from '../core/dom.js';
import { amountText, parseAmount } from '../core/format.js';
import { parseHash, buildHash } from '../core/route.js';
import { singleKeyAllowed, singleKeysEnabled } from '../core/keys.js';
import { openOwnWork } from './own-work.js';
import { readAccounts } from '../core/start-tasks.js';
import { taskSources, selectedTaskSource } from '../core/lookup.js';
import { live } from '../core/live.js';
import { onCountsChange } from '../core/counts.js';
import { attention } from '../core/attention.js';
import { openSections } from '../core/folds.js';
import { canHandOff, followDelay, handoffTrack, offersNotify, standingFromStatus, taskFilters, taskStandings, trackKey, trackSentence } from '../core/handoff.js';
import { page, split } from '../components/index.js';
import { taskDetail } from '../screens/tasks/detail.js';
import { tasksFirstRun } from '../screens/tasks/first-run.js';
import { listNotices, listSubtitle, pageActions, shownTasks, taskList } from '../screens/tasks/list.js';
import { shell } from '../shell.js';

let requestedId = '';
let accounts = [];
onForget(() => { accounts = []; });
let previewFailed = false;
let listErrorCode = '';
let ploegStatus = null;
let ploegLoading = false;
let ploegError = null;
let ploegBusy = '';
let ploegTeam = '';
let ploegRequest = 0;
let standings = new Map();
let taskFilter = 'all';
let shownTrack = '';
let nextFollow = 0;
let notifyBusy = false;
let handedOver = { taskId: '', until: 0 };

const ploegOwned = source => source?.executionOwner === 'ploeg';
const assignmentDelay = 10_000;
const pickUpWindow = 60_000;
const awaitsAssignment = status => status.available && !status.workItems.length && selectedTaskSource()?.held?.binding?.state === 'active';
const sessionFor = task => state.sessions.find(session => session.sourceTask?.sourceId === task.sourceId && session.sourceTask?.id === task.id);
const visible = element => Boolean(element) && (typeof element.checkVisibility === 'function' ? element.checkVisibility() : element.getClientRects().length > 0);
const onTasks = () => state.view === 'tasks' && Boolean(state.bootstrap);

function remember(taskId = '') {
  const hash = `#${buildHash('tasks', { source: state.taskSourceId, task: taskId })}`;
  if (state.view === 'tasks' && location.hash !== hash) history.replaceState(null, '', hash);
}

const teamKey = 'unfold.handoffTeam';
const notifyLaterKey = 'unfold.handoffNotifyLater';

function storedJson(key, fallback) {
  try { const value = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null'); return value ?? fallback; } catch { return fallback; }
}

function storeJson(key, value) {
  try { globalThis.localStorage?.setItem(key, JSON.stringify(value)); } catch {}
}

function rememberedTeam(sourceId) {
  const saved = storedJson(teamKey, {});
  return saved && typeof saved === 'object' && typeof saved[sourceId] === 'string' ? saved[sourceId] : '';
}

function rememberTeam(sourceId, team) {
  const saved = storedJson(teamKey, {});
  storeJson(teamKey, { ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}), [sourceId]: team });
}

const standingKey = task => `${task.provider}:${task.id}`;

function standingOf(task) {
  if (ploegStatus && requestedId === String(task.id) && state.task && String(state.task.id) === String(task.id)) return standingFromStatus(ploegStatus);
  return standings.get(standingKey(task)) || null;
}

function notifyLater() { return storedJson(notifyLaterKey, false) === true; }

function chooseOffered(status) {
  const { teams } = status;
  if (teams.some(team => team.id === ploegTeam)) return;
  const remembered = rememberedTeam(state.taskSourceId);
  ploegTeam = teams.find(team => team.id === remembered && !team.paused)?.id || teams.find(team => !team.paused)?.id || teams[0]?.id || '';
}

const listView = (source, sources) => ({
  source, sources, tasks: state.tasks, loading: state.taskLoading, error: state.taskError, errorCode: listErrorCode, search: state.taskSearch, filter: taskFilter, owned: ploegOwned(source),
  page: state.taskPage, nextPage: state.taskNextPage, selectedId: requestedId, standingOf, sessionFor,
});

function detailView(source) {
  const { bootstrap, task } = state;
  return {
    task, loading: state.taskPreviewLoading || (state.taskLoading && !task), failed: previewFailed ? state.taskPreviewError : '', requestedId, owned: ploegOwned(source), earlierOpen: openSections().has('task-earlier'),
    agents: { status: ploegStatus, loading: ploegLoading, error: ploegError, busy: ploegBusy, team: ploegTeam, role: bootstrap.user.role, offersNotify: offersNotify(ploegStatus, attention.status(), notifyLater()), asking: notifyBusy, singleKeys: singleKeysEnabled() },
    news: { changed: state.taskChanged, error: state.taskPreviewError, session: task ? sessionFor(task) : undefined },
    session: { role: bootstrap.user.role, shared: bootstrap.sharedExecution, busy: state.taskImporting, draft: state.taskDraft, teams: bootstrap.teams, runtimes: bootstrap.runtimes || [], placements: bootstrap.placements || [], maxBudgetUsd: bootstrap.maxBudgetUsd },
  };
}

const detailOpen = () => Boolean(state.task || state.taskPreviewLoading || previewFailed);

function renderTasks() {
  const sources = taskSources();
  const source = selectedTaskSource();
  if (!sources.length) {
    renderHtml(shell(page(tasksFirstRun({ hidden: state.bootstrap.administratorTaskSources ?? 0, accounts })), { title: 'Tasks', subtitle: 'What your tracker has open for agents' }));
    return;
  }
  const list = listView(source, sources);
  const open = detailOpen();
  const alone = !open && !list.loading && (Boolean(list.error) || !shownTasks({ ...list, filter: list.owned ? list.filter : 'all' }).length);
  const body = alone ? taskList(list) : split({ id: 'tasks', open, list: taskList(list), detail: taskDetail(detailView(source)) });
  const notices = listNotices({ source, links: state.links, errorCode: listErrorCode, demo: state.bootstrap.mode === 'demo' });
  renderHtml(shell(page([...notices, body]), {
    title: 'Tasks', subtitle: source ? listSubtitle(source, list) : '', actions: pageActions(list), ...(open ? { back: { label: 'All tasks', action: 'task-close', id: 'task-back' } } : {}),
  }));
}

function settleFocus(fromRow) {
  const active = document.activeElement;
  if (!fromRow || (active && active !== document.body && visible(active))) return;
  const title = document.getElementById('task-preview-title');
  if (title) title.tabIndex = -1;
  [title, document.getElementById('task-back')].find(visible)?.focus({ preventScroll: true });
}

function revealDetail() {
  const detail = document.getElementById('task-preview');
  if (visible(detail) && detail.getBoundingClientRect().top < 0) detail.scrollIntoView({ block: 'start' });
}

function paneBesideList() {
  return visible(document.querySelector('#tasks > .split-list')) && visible(document.querySelector('#tasks > .split-detail'));
}

async function loadTasks(sourceId, page = 1, { keepTask = '', fresh = false } = {}) {
  if (!taskSources().some(source => source.id === sourceId)) return;
  const request = ++state.taskRequest;
  ++state.previewRequest;
  state.taskSourceId = sourceId; state.taskPage = page; state.taskNextPage = null; state.task = null; state.taskSearch = ''; state.taskError = ''; state.taskPreviewError = ''; state.taskChanged = false; state.taskLoading = true; state.taskPreviewLoading = false; state.tasks = [];
  requestedId = ''; previewFailed = false; listErrorCode = '';
  resetPloeg();
  remember();
  if (onTasks()) renderTasks();
  try {
    const result = await api(`/api/task-sources/${encodeURIComponent(sourceId)}/tasks?page=${page}`);
    if (request !== state.taskRequest) return;
    state.tasks = result.tasks; state.taskNextPage = result.nextPage || null;
  } catch (error) { if (request === state.taskRequest) { state.taskError = error.message; listErrorCode = error.code || ''; } }
  finally { if (request === state.taskRequest) { state.taskLoading = false; if (onTasks()) renderTasks(); } }
  if (request !== state.taskRequest || !onTasks() || state.taskError) return;
  const first = state.tasks[0]?.id;
  const open = keepTask || (first !== undefined && paneBesideList() ? String(first) : '');
  if (open) await openTask(open, { fresh });
}

async function openTask(id, { preserveDraft = false, fresh = false } = {}) {
  const sourceId = state.taskSourceId;
  const request = ++state.previewRequest;
  const fromRow = Boolean(document.activeElement?.closest?.('#task-list'));
  requestedId = String(id); previewFailed = false;
  state.taskPreviewLoading = true; state.taskPreviewError = ''; state.taskChanged = preserveDraft;
  if (!preserveDraft) state.taskDraft = { teamId: state.bootstrap.teams[0]?.id || '', runtime: state.bootstrap.runtimes[0]?.id || '', budgetUsd: amountText(Math.min(5, state.bootstrap.maxBudgetUsd)) };
  remember(requestedId);
  if (!preserveDraft) resetPloeg();
  if (ploegOwned(selectedTaskSource())) loadPloeg(sourceId, requestedId, fresh).catch(() => {});
  if (onTasks()) { renderTasks(); settleFocus(fromRow); revealDetail(); }
  try {
    const task = await api(`/api/task-sources/${encodeURIComponent(sourceId)}/tasks/${encodeURIComponent(id)}`);
    if (request !== state.previewRequest || sourceId !== state.taskSourceId) return;
    state.task = task;
    if (state.view === 'tasks') announce(`Task preview ready: ${task.title}`);
  } catch (error) { if (request === state.previewRequest) { state.task = null; state.taskPreviewError = error.message; previewFailed = true; } }
  finally { if (request === state.previewRequest) { state.taskPreviewLoading = false; if (onTasks()) { renderTasks(); settleFocus(fromRow); } } }
}

function closeTask() {
  ++state.previewRequest;
  resetPloeg();
  state.task = null; state.taskPreviewLoading = false; state.taskPreviewError = ''; state.taskChanged = false;
  const id = requestedId;
  requestedId = ''; previewFailed = false;
  remember();
  renderTasks();
  const row = document.getElementById(`task-row-${id}`);
  if (visible(row)) { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest' }); }
}

function resetPloeg() {
  ++ploegRequest;
  ploegStatus = null; ploegLoading = false; ploegError = null; ploegBusy = '';
  shownTrack = ''; nextFollow = 0; notifyBusy = false;
}

const ploegPath = (sourceId, id, tail) => `/api/task-sources/${encodeURIComponent(sourceId)}/tasks/${encodeURIComponent(id)}/${tail}`;

function takeStatus(received, { watched = true } = {}) {
  const status = { ...received, justHanded: handedOver.taskId === requestedId && Date.now() < handedOver.until };
  ploegStatus = status; ploegError = null;
  chooseOffered(status);
  const track = handoffTrack(status);
  const key = trackKey(track);
  const moved = key !== shownTrack;
  if (moved && track && watched && state.task) announce(trackSentence(state.task, track));
  shownTrack = key;
  const delay = followDelay(status) ?? (awaitsAssignment(status) ? assignmentDelay : null);
  nextFollow = delay === null ? 0 : Date.now() + delay;
}

async function loadPloeg(sourceId, id, fresh = false, { watched = false } = {}) {
  const request = ++ploegRequest;
  ploegLoading = true;
  try {
    const status = await api(ploegPath(sourceId, id, `ploeg${fresh ? '?refresh=1' : ''}`));
    if (request !== ploegRequest) return false;
    takeStatus(status, { watched });
    return true;
  } catch (error) { if (request === ploegRequest) ploegError = { code: error.code, message: error.message }; throw error; }
  finally { if (request === ploegRequest) { ploegLoading = false; if (onTasks()) renderTasks(); } }
}

async function followHandoff() {
  if (!onTasks() || !state.task || !ploegStatus || ploegBusy || ploegLoading || !nextFollow || Date.now() < nextFollow) return false;
  if (!ploegOwned(selectedTaskSource())) return false;
  const early = (handoffTrack(ploegStatus)?.at ?? 9) <= 1;
  return loadPloeg(state.taskSourceId, String(state.task.id), early, { watched: true });
}

async function loadStandings() {
  if (!onTasks() || !ploegOwned(selectedTaskSource())) return;
  try { applyStandings(await api('/api/ploeg/now')); } catch {}
}

function applyStandings(data) {
  if (!data) return;
  const next = taskStandings(data);
  const same = next.size === standings.size && [...next].every(([key, value]) => { const old = standings.get(key); return old && old.state === value.state && old.id === value.id && old.own?.chip === value.own?.chip; });
  standings = next;
  if (!same && onTasks()) renderTasks();
}

async function refreshTask(sourceId, id) {
  try {
    const task = await api(`/api/task-sources/${encodeURIComponent(sourceId)}/tasks/${encodeURIComponent(id)}`);
    if (sourceId !== state.taskSourceId || requestedId !== String(id)) return;
    state.task = task;
    state.tasks = state.tasks.map(entry => entry.id === task.id ? { ...entry, assignees: task.assignees, updatedAt: task.updatedAt } : entry);
  } catch {}
}

async function changePloeg(kind, team) {
  const task = state.task;
  if (!task || ploegBusy) return;
  const sourceId = state.taskSourceId;
  const id = String(task.id);
  const request = ++ploegRequest;
  ploegBusy = kind; ploegError = null;
  if (onTasks()) renderTasks();
  try {
    const status = kind === 'handoff'
      ? await api(ploegPath(sourceId, id, 'handoff'), { method: 'POST', body: JSON.stringify({ team, revision: task.revision }) })
      : await api(`${ploegPath(sourceId, id, 'handoff')}?team=${encodeURIComponent(team)}`, { method: 'DELETE' });
    if (request !== ploegRequest) return;
    handedOver = kind === 'handoff' ? { taskId: id, until: Date.now() + pickUpWindow } : { taskId: '', until: 0 };
    takeStatus(status, { watched: false });
    if (kind === 'handoff') { rememberTeam(sourceId, team); nextFollow = Date.now() + 2000; }
    announce(kind === 'handoff' ? `Handed to ${team}. Ploeg picks it up in a moment.` : `Taken back from ${team}.`);
    for (const warning of status.warnings || []) notify(warning, true);
    await refreshTask(sourceId, id);
  } catch (error) {
    if (request !== ploegRequest) return;
    ploegError = { code: error.code, message: error.message };
    if (error.status === 409 && error.code === 'task_changed') await refreshTask(sourceId, id);
  } finally { if (request === ploegRequest) { ploegBusy = ''; if (onTasks()) renderTasks(); } }
}

async function enableNotifications() {
  if (notifyBusy) return;
  notifyBusy = true;
  renderTasks();
  let result = 'off';
  try { result = await attention.enable(); } finally { notifyBusy = false; }
  if (onTasks()) renderTasks();
  const message = result === 'on' ? 'Notifications on. Unfold tells you when it is ready for review or needs you, while an Unfold tab is open.' : result === 'denied' ? 'Your browser blocked notifications for this site. Allow them in its site settings, then turn them on under Preferences.' : 'Notifications stay off. You can turn them on any time under Preferences.';
  notify(message, result !== 'on');
  document.getElementById('task-follow')?.focus();
}

function chooseTeam(element, event) {
  if (event.target.name !== 'team') return;
  ploegTeam = event.target.value;
  renderTasks();
}

async function loadAccounts() {
  const { epoch } = state;
  const read = await readAccounts().catch(() => accounts);
  if (state.epoch !== epoch) return;
  accounts = read;
  if (onTasks()) renderTasks();
}

async function loadTaskPage() {
  if (state.view === 'tasks' && !state.links) { try { state.links = (await api('/api/links')).links; } catch { state.links = []; } }
  if (state.view !== 'tasks') return;
  if (!taskSources().length) return loadAccounts();
  const { query } = parseHash(location.hash);
  const source = taskSources().some(entry => entry.id === query.source) ? query.source : state.taskSourceId || taskSources()[0].id;
  await Promise.all([loadTasks(source, 1, { keepTask: query.task || '' }), loadStandings()]);
}

async function importTask(data) {
  if (state.taskImporting || !state.task) return;
  state.taskImporting = true;
  const selected = state.task;
  const existingIds = new Set(state.sessions.map(session => session.id));
  if (onTasks()) renderTasks();
  try {
    const session = await api('/api/task-imports', { method: 'POST', body: JSON.stringify({ sourceId: selected.sourceId, taskId: selected.id, revision: selected.revision, ...(selected.bindingRevision ? { bindingRevision: selected.bindingRevision } : {}), teamId: data.teamId, runtime: data.runtime, ...(data.placement ? { placement: data.placement } : {}), budgetUsd: parseAmount(data.budgetUsd) }) });
    state.sessions = [session, ...state.sessions.filter(item => item.id !== session.id)]; state.tab = 'stream';
    location.hash = `session/${session.id}`;
    notify(existingIds.has(session.id) ? 'Opened the existing session for this task. No additional work was started.' : 'Task imported. Read the brief, then start the team when you are ready.');
  } catch (error) {
    if (error.status === 409 && ['task_changed', 'task_binding_changed'].includes(error.code) && state.view === 'tasks' && state.taskSourceId === selected.sourceId) await openTask(selected.id, { preserveDraft: true });
    else { state.taskPreviewError = error.message; notify(error.message, true); }
  } finally { state.taskImporting = false; if (onTasks()) renderTasks(); }
}

function keepTaskDraft(element, event) { if (state.taskDraft && event.target.name) state.taskDraft[event.target.name] = event.target.value; }

function handOffKey(event) {
  if (state.view !== 'tasks' || event.key !== 'h' || !singleKeyAllowed(event)) return false;
  if (!state.task || !ploegStatus || ploegBusy || !canHandOff(ploegStatus, state.task) || !ploegTeam) return false;
  event.preventDefault();
  changePloeg('handoff', ploegTeam);
  return true;
}

function moveInList(event) {
  if (state.view !== 'tasks' || !['j', 'k'].includes(event.key) || !singleKeyAllowed(event)) return false;
  const rows = [...document.querySelectorAll('#task-list .row-link')].filter(visible);
  if (!rows.length) return false;
  const current = rows.indexOf(document.activeElement);
  const selected = rows.findIndex(row => row.closest('[aria-current="true"]'));
  const from = current >= 0 ? current : selected;
  const next = from < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, from + (event.key === 'j' ? 1 : -1)));
  event.preventDefault();
  rows[next].focus();
  return true;
}

live.register('tasks', { interval: 1000, refresh: followHandoff });
onCountsChange(data => { if (state.view === 'tasks' && data) applyStandings(data); });

/** The Tasks page (`#tasks?source=&task=`): the tasks of one List beside the task that is open, with where it stands with the agents and the hand-over, or the session made from it. */
export default {
  id: 'tasks',
  match: hash => hash === 'tasks' ? {} : null,
  load: loadTaskPage,
  render: renderTasks,
  actions: {
    'task-refresh': () => Promise.all([loadTasks(state.taskSourceId, state.taskPage, { keepTask: requestedId, fresh: true }), loadStandings()]),
    'task-page': button => loadTasks(state.taskSourceId, Number(button.dataset.page)),
    'task-preview': button => openTask(button.dataset.id),
    'task-close': () => closeTask(),
    'task-search-clear': () => { state.taskSearch = ''; renderTasks(); document.getElementById('task-search')?.focus(); },
    'task-ploeg-refresh': () => { if (state.task) loadPloeg(state.taskSourceId, String(state.task.id), true, { watched: true }).catch(() => {}); },
    'task-filter': button => { taskFilter = taskFilters.some(filter => filter.id === button.dataset.id) ? button.dataset.id : 'all'; renderTasks(); document.querySelector(`#task-list .segment[data-id="${taskFilter}"]`)?.focus(); },
    'task-notify-on': () => enableNotifications(),
    'task-notify-later': () => { storeJson(notifyLaterKey, true); renderTasks(); document.getElementById('task-follow')?.focus(); },
    'task-take-back': button => changePloeg('take-back', button.dataset.team),
    'task-own': () => { if (state.task) openOwnWork({ kind: 'task', source: state.taskSourceId, id: String(state.task.id), title: state.task.title }); },
  },
  forms: { 'task-import': importTask, 'task-handoff': data => changePloeg('handoff', data.team || ploegTeam) },
  inputs: {
    '#task-search': element => { state.taskSearch = element.value; renderTasks(); },
    '[data-form="task-import"]': keepTaskDraft,
  },
  changes: {
    '#task-source': element => { taskFilter = 'all'; loadTasks(element.value).then(loadStandings); },
    '[data-form="task-import"]': keepTaskDraft,
    '[data-form="task-handoff"]': chooseTeam,
  },
  keys: [moveInList, handOffKey],
};
