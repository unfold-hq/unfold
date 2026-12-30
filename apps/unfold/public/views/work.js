import { workMarkup, ploegReview, awaitsReviewer, canSendBack, askDialogMarkup, contextDialogMarkup, contextErrors, ploegLanes, activePloegLane, mergeOverviews, teamOverview, appendPage, refreshOverview, reviewFacts, cancelDialogMarkup, workItemRef, workRefreshButton, laneBackLabel } from '../ploeg.js';
import { state, onForget } from '../core/state.js';
import { openSections, rememberFold } from '../core/folds.js';
import { api, unauthorized, uploadRefusal } from '../core/api.js';
import { $, renderHtml, clearTyped, notify, announce, safeUrl, download } from '../core/dom.js';
import { buildHash, keepInAddress } from '../core/route.js';
import { live } from '../core/live.js';
import { itemPace, moves, restingPace, spendPace } from '../core/pace.js';
import { prefs } from '../core/prefs.js';
import { money, plural } from '../core/format.js';
import { singleKeyAllowed, isTyping } from '../core/keys.js';
import { shell } from '../shell.js';
import { onCountsChange } from '../core/counts.js';
import { enterPloegView, loadPloegTeams, onPloegReload, openPloegDialog } from './ploeg-common.js';
import { stepDialogMarkup, stepOutcome, stepRequest } from '../core/attribution.js';
import { transcriptEntryCap } from '../run-transcript.js';
import { logText } from '../live/work-log.js';
import { defaultLogView, logDownloadText } from '../run-log-view.js';
import { enabled, flagValues } from '../core/flags.js';
import { agentsWindowAvailable, openAgentsWindow } from '../agents-window.js';
import { workToOpen } from '../core/open-in.js';
import { openInChoicesMarkup, openInDialogMarkup, openingNewsMarkup } from '../core/open-in-view.js';
import { actionsCsv, actionsJson, workActionRows } from '../action-log.js';
import { linkedChangedEvent } from './linked-sessions.js';
import { answerDialogMarkup, answerField, noteDialogMarkup, resumeDialogMarkup } from '../blackboard-view.js';
import { answerLimit, answerNote, answeredNotResumed, optionAnswer, resumeOffer, waitingQuestion, waitingQuestions, writeError, noteLimit } from '../core/blackboard.js';
import { detailReason, retryable } from '../core/reasons.js';
import { retryMarkup, retryNotice, sendBackMarkup, sendBackNotice } from '../start.js';
import { attachSession, sessionParts } from './session.js';
import { startWorkButton, startWorkFrom } from './start-work.js';
import { ownWorkChanged, ownWorkProgress } from './own-work.js';
import { announcesTripwire, tripwireCheckLabel } from '../core/tripwire.js';
import { correctDialogMarkup, correctionProblem } from '../core/correction.js';
import { dictate } from '../core/dictation.js';
import { takeControlDialogMarkup, takeControlOffer } from '../core/take-over.js';
import { chooseVersionDialog, chosenNotice } from '../core/work-versions.js';
import { answerAlerts } from '../core/off-course.js';
import { nextOpenAgent } from '../core/work-agents.js';
import { laterChanges, laterChangesNote } from '../core/look-first.js';
import { undoStart } from '../core/undo.js';
import { linkOwnAccount } from '../core/own-account.js';
import { unlikeTheTask, unlikeTheTaskNote } from '../core/wording.js';
import { filmFillsScreen, holdFilm, notSeenWorking, notSeenWorkingNote, playFilmAt } from '../core/change-proof.js';
import { returnedToProject } from '../core/project-draft.js';

const lanes = ploegLanes.map(lane => lane.id);
const itemPath = /^work\/([1-9][0-9]{0,19})$/;
const runPath = /^[1-9][0-9]{0,19}$/;
const reviewFactLimit = 12;
const logInterval = 5000;
const logLineCap = 2000;
const logPanel = /^work-run-logs-([1-9][0-9]{0,19})$/;
const transcriptInterval = 4000;
const healthInterval = 30_000;
const transcriptPages = 10;
const transcriptPanel = /^work-run-transcript-([1-9][0-9]{0,19})$/;
const work = { writeBusy: false, chosen: null, team: '', teams: [], loadedTeam: null, listRequest: 0, detailRequest: 0, detailId: null, partsAt: 0, cardAt: 0, pendingRun: null, pendingAnswer: null, runNotice: '', loadingMore: false, refreshing: false, cancelBusy: false, cancelResult: null, briefOpen: new Set(), sessionsLoaded: false, listScroll: 0, registered: false, reviewFacts: new Map(), reviewPending: new Set(), stickyObserver: null, savedTeam: false, pickLane: null, card: null, cardRequest: 0, versions: null, versionsRequest: 0, versionsAt: 0, stream: null, streamRequest: 0, streamZoom: 'all', trace: null, traceRequest: 0, traceBusy: false, traceResult: null, context: null, contextRequest: 0, contextBusy: false, contextResult: null, asks: null, askRequest: 0, linked: null, linkedRequest: 0, actions: null, actionsRequest: 0, askBusy: false, askDraft: '', logs: null, transcripts: null, health: null, intent: null, attaching: null, sessionFailed: null, tripwire: null, course: null, lookFirst: null, wording: null, changeProof: null, takeOverBusy: false, takeOverResult: null, routines: undefined, routinesRequest: 0, routineBusy: false, routineFire: null };

onForget(() => { forgetChoice(); Object.assign(work, { writeBusy: false, team: '', teams: [], loadedTeam: null, listRequest: work.listRequest + 1, detailRequest: work.detailRequest + 1, detailId: null, partsAt: 0, cardAt: 0, pendingRun: null, pendingAnswer: null, runNotice: '', loadingMore: false, refreshing: false, cancelBusy: false, cancelResult: null, briefOpen: new Set(), sessionsLoaded: false, listScroll: 0, reviewFacts: new Map(), reviewPending: new Set(), pickLane: null, card: null, cardRequest: work.cardRequest + 1, versions: null, versionsRequest: work.versionsRequest + 1, versionsAt: 0, stream: null, streamRequest: work.streamRequest + 1, streamZoom: 'all', trace: null, traceRequest: work.traceRequest + 1, traceBusy: false, traceResult: null, context: null, contextRequest: work.contextRequest + 1, contextBusy: false, contextResult: null, asks: null, askRequest: work.askRequest + 1, linked: null, linkedRequest: work.linkedRequest + 1, askBusy: false, askDraft: '', logs: null, transcripts: null, health: null, intent: null, attaching: null, sessionFailed: null, tripwire: null, course: null, lookFirst: null, wording: null, changeProof: null, takeOverBusy: false, takeOverResult: null, routines: undefined, routinesRequest: work.routinesRequest + 1, routineBusy: false, routineFire: null }); });

const laneOfState = { needs_human: 'needs_human', stale: 'stale', awaiting_review: 'awaiting_review', leased: 'leased', queued: 'queued', done: 'closed', withdrawn: 'closed' };
const laneFor = item => laneOfState[item?.state] || 'open';
const retiredLanes = { all: 'open' };
let openIn = null;
const canCancel = () => ['operator', 'admin'].includes(state.bootstrap?.user?.role);
const canAddContext = () => Boolean(state.bootstrap?.user?.role) && state.bootstrap.user.role !== 'viewer';

function knownItem(id) {
  if (state.ploegDetail?.item.id === id) return state.ploegDetail.item;
  for (const page of Object.values(state.ploeg?.available ? state.ploeg.lanes || {} : {})) { const found = page.items.find(item => item.id === id); if (found) return found; }
  return null;
}
const visible = () => Boolean(state.bootstrap) && state.view === 'work';
let shownRefused = null;
onCountsChange(() => { if (state.counts?.refused === shownRefused) return; shownRefused = state.counts?.refused ?? null; if (visible() && activePloegLane(state) === 'needs_human' && !isTyping(document.activeElement)) renderWork(); });
const signature = value => JSON.stringify(value ?? null, (key, entry) => key === 'fetchedAt' ? undefined : entry);

function listHash() {
  return buildHash('work', { lane: state.ploegLane, team: work.team });
}

function model() {
  const detail = state.ploegDetail && state.ploegDetail.item.id === work.detailId ? state.ploegDetail : null;
  return {
    data: state.ploeg,
    lane: activePloegLane(state),
    refused: state.counts?.refused,
    lanePending: Boolean(work.pickLane) && work.pickLane === work.detailId,
    team: work.team,
    teams: work.teams,
    loading: state.ploegLoading,
    refreshing: work.refreshing,
    loadingMore: work.loadingMore,
    detailId: work.detailId,
    detail,
    detailLoading: state.ploegDetailLoading,
    detailError: state.ploegDetailError || null,
    listHref: `#${listHash()}`,
    canCancel: canCancel(),
    agentsWindow: agentsWindowAvailable(state.bootstrap),
    cancelBusy: work.cancelBusy,
    cancelResult: work.cancelResult?.id === work.detailId ? work.cancelResult : null,
    briefOpen: work.briefOpen.has(work.detailId),
    openSections: openSections(),
    sessions: state.sessions,
    linkedSessions: work.linked?.id === work.detailId ? work.linked.data : null,
    userId: state.bootstrap?.user?.id,
    userName: state.bootstrap?.user?.name,
    session: onePage() ? sessionParts(sessionOf(work.detailId)?.id) : null,
    logFilter: work.logFilter?.id === work.detailId ? work.logFilter.value : 'all',
    openAgent: work.agent?.id === work.detailId ? work.agent.value : null,
    teamRoles: teamRoles(detail),
    intentMode: work.intent?.id === work.detailId ? work.intent.value : null,
    trackerUrl: state.ploeg?.trackerUrl,
    reviewFacts: Object.fromEntries(work.reviewFacts),
    demoMode: state.bootstrap?.mode === 'demo',
    grafanaUrl: state.bootstrap?.observability?.grafanaUrl,
    runNotice: work.runNotice,
    now: Date.now(),
    card: work.card?.id === work.detailId ? work.card.data : null,
    versions: work.versions?.id === work.detailId ? work.versions.data : null,
    stream: work.stream?.id === work.detailId ? work.stream.data : null,
    flags: flagValues(),
    publisher: Boolean(state.bootstrap?.deliveryPublisher),
    streamZoom: work.streamZoom,
    trace: work.trace?.id === work.detailId ? work.trace.data : null,
    traceBusy: work.traceBusy,
    traceResult: work.traceResult?.id === work.detailId ? work.traceResult : null,
    context: work.context?.id === work.detailId ? work.context.data : null,
    contextBusy: work.contextBusy,
    contextResult: work.contextResult?.id === work.detailId ? work.contextResult : null,
    canAddContext: canAddContext(),
    canWrite: canAddContext(),
    writeBusy: work.writeBusy,
    chosen: work.chosen?.id === work.detailId ? work.chosen : null,
    asks: work.asks?.id === work.detailId ? work.asks.data : null,
    askBusy: work.askBusy,
    askDraft: work.askDraft,
    runLogs: work.logs?.id === work.detailId ? work.logs.runs : null,
    runTranscripts: work.transcripts?.id === work.detailId ? work.transcripts.runs : null,
    runHealth: work.health?.id === work.detailId ? work.health.runs : null,
    course: work.course?.id === work.detailId ? work.course : null,
    lookFirst: work.lookFirst?.id === work.detailId ? work.lookFirst : null,
    wording: work.wording?.id === work.detailId ? work.wording : null,
    changeProof: work.changeProof?.id === work.detailId ? work.changeProof : null,
    tripwire: work.tripwire?.id === work.detailId ? work.tripwire : null,
    actions: work.actions?.id === work.detailId ? work.actions.data : null,
    userRole: state.bootstrap?.user?.role,
    takeOverBusy: work.takeOverBusy,
    takeOverResult: work.takeOverResult?.id === work.detailId ? work.takeOverResult : null,
    ownWork: ownWorkProgress(work.detailId),
    claudeRoutines: work.routines ?? null,
    routineBusy: work.routineBusy,
    routineFire: work.routineFire?.id === work.detailId ? work.routineFire : null,
    own: work.own?.id === work.detailId ? work.own : null,
  };
}

function tabTitle(item) {
  const ref = item.provider === 'ploeg' || !String(item.externalId ?? '').trim() ? `#${item.id}` : workItemRef(item);
  return `${ref} ${item.title || `Work Item ${item.id}`} · Work`;
}

function shellOptions(current) {
  const title = 'Work';
  const subtitle = 'Work Items of your Teams by lane. Open one to see why it waits and what to do.';
  const actions = workRefreshButton(current);
  if (!current.detailId) return { title, subtitle, actions: `${actions}${startWorkButton()}` };
  const item = current.detail?.item;
  return { title, subtitle, actions, documentTitle: item ? tabTitle(item) : undefined, back: { label: laneBackLabel(current.lanePending ? '' : current.lane), href: current.listHref }, breadcrumbs: [{ label: 'Work', href: current.listHref }, { label: item ? workItemRef(item) : `#${current.detailId}` }] };
}

function focusTarget() {
  const active = document.activeElement;
  if (!active || active === document.body || active.id) return null;
  if (active.matches('[data-work-row]')) return `[data-work-row][data-id="${CSS.escape(active.dataset.id)}"]`;
  const panel = active.closest('[data-run-logs]');
  if (active.dataset.action) return `${panel ? `[data-run-logs="${CSS.escape(panel.dataset.runLogs)}"] ` : ''}[data-action="${CSS.escape(active.dataset.action)}"]${active.dataset.id ? `[data-id="${CSS.escape(active.dataset.id)}"]` : ''}${active.dataset.from ? `[data-from="${CSS.escape(active.dataset.from)}"]` : ''}`;
  const details = active.closest('details[id]');
  if (active.tagName === 'SUMMARY' && details) return `#${CSS.escape(details.id)} > summary`;
  return null;
}

function renderWork() {
  if (!visible() || filmFillsScreen()) return;
  const showFilmAgain = holdFilm();
  const open = new Map([...document.querySelectorAll('#app details[id]')].map(element => [element.id, element.open]));
  const scroller = $('.work-list-pane .work-list');
  const listTop = scroller ? scroller.scrollTop : 0;
  const target = focusTarget();
  const current = model();
  const logScroll = new Map([...document.querySelectorAll('#app [data-run-log]')].map(element => [element.dataset.runLog, { top: element.scrollTop, pinned: element.scrollHeight - element.scrollTop - element.clientHeight < 24 }]));
  const transcriptScroll = new Map([...document.querySelectorAll('#app [data-run-transcript]')].map(element => [element.dataset.runTranscript, { top: element.scrollTop, pinned: element.scrollHeight - element.scrollTop - element.clientHeight < 24 }]));
  renderHtml(shell(workMarkup(current), shellOptions(current)), { keepTyped: true });
  showFilmAgain();
  for (const element of document.querySelectorAll('#app details[id]')) if (open.has(element.id)) element.open = open.get(element.id);
  for (const element of document.querySelectorAll('#app [data-run-log]')) { const kept = logScroll.get(element.dataset.runLog); element.scrollTop = !kept || kept.pinned ? element.scrollHeight : kept.top; }
  for (const element of document.querySelectorAll('#app [data-run-transcript]')) { const kept = transcriptScroll.get(element.dataset.runTranscript); element.scrollTop = !kept || kept.pinned ? element.scrollHeight : kept.top; }
  loadUnreadTranscripts();
  loadUnreadHealth();
  loadUnreadCourse();
  loadUnreadLookFirst();
  loadUnreadWording();
  loadUnreadChangeProof();
  loadUnreadTripwire();
  loadUnreadRoles();
  const list = $('.work-list-pane .work-list');
  if (list && listTop) list.scrollTop = listTop;
  if (target && (!document.activeElement || document.activeElement === document.body)) (document.querySelector(target) || (target.includes('ploeg-refresh') ? $('[data-action="ploeg-refresh"][data-id="toolbar"]') : null))?.focus({ preventScroll: true });
  revealLane();
  observeActions();
  followSession();
}

const onePage = () => enabled('work.clear-page');

function sessionOf(workItemId) {
  if (!workItemId) return null;
  return state.sessions.find(session => String(session.execution?.workItemId ?? '') === String(workItemId)) ?? null;
}

function followSession() {
  const session = onePage() ? sessionOf(work.detailId) : null;
  if (!session || (state.session?.id === session.id && state.stream) || work.attaching === session.id || work.sessionFailed === session.id) return;
  const id = work.detailId;
  work.attaching = session.id;
  void attachSession(session.id, { view: 'work', render: renderWork, here: () => visible() && work.detailId === id, inspect: showEvidence })
    .then(attached => { if (!attached && work.detailId === id) work.sessionFailed = session.id; })
    .finally(() => { if (work.attaching === session.id) work.attaching = null; });
}

function showEvidence() {
  const fold = document.getElementById(`wp-session-${work.detailId}`);
  if (!fold) return;
  fold.open = true;
  fold.scrollIntoView({ block: 'start', behavior: motion() });
}

function keepLogFilter(element) {
  work.logFilter = { id: work.detailId, value: element.value };
  renderWork();
  document.querySelector(`#app .wp-filter-radio[value="${CSS.escape(element.value)}"]`)?.focus({ preventScroll: true });
}

/** Opens the build of the agent in the row of steps, or closes it when it was open, and keeps the focus on its block. */
function showAgent(button) {
  const { id } = button.dataset;
  work.agent = { id: work.detailId, value: nextOpenAgent(id, button.getAttribute('aria-expanded') === 'true' ? id : null) };
  renderWork();
  document.getElementById(`work-step-${id}`)?.focus({ preventScroll: true });
  document.getElementById('work-agent')?.scrollIntoView({ block: 'nearest', behavior: motion() });
}

/** The Roles of the Team that has the open Work Item, as far as they were read. */
const teamRoles = detail => state.ploegTeams?.find(team => team.id === detail?.item.team)?.roles ?? [];

/** Reads the Teams once an agent waits, because its Team says what it will start with. */
function loadUnreadRoles() {
  const detail = state.ploegDetail;
  if (!detail || detail.demo || detail.item.id !== work.detailId || state.ploegTeams !== null || work.readingTeams || !detail.runs.some(run => run.state === 'pending')) return;
  work.readingTeams = true;
  void loadPloegTeams().finally(() => { work.readingTeams = false; renderWork(); });
}

function keepIntent(element) { work.intent = { id: work.detailId, value: element.value }; }

function openRun(run) {
  for (let parent = run.parentElement?.closest('details'); parent; parent = parent.parentElement?.closest('details')) parent.open = true;
  run.open = true;
}

function revealPendingRun() {
  const runId = work.pendingRun;
  if (!runId || !work.detailId || state.ploegDetail?.item.id !== work.detailId) return;
  work.pendingRun = null;
  if (!(state.ploegDetail.runs || []).some(run => String(run.id) === runId)) {
    work.runNotice = `Run ${runId} is not on this Work Item.`;
    renderWork();
    return;
  }
  const run = document.getElementById(`work-run-${runId}`);
  if (!run) return;
  openRun(run);
  run.scrollIntoView({ block: 'start', behavior: motion() });
  run.querySelector('summary')?.focus({ preventScroll: true });
}

function revealLane() {
  const lanes = $('.work-lanes');
  const pressed = lanes?.querySelector('[aria-pressed="true"]');
  if (!pressed || lanes.scrollWidth <= lanes.clientWidth) return;
  const start = pressed.offsetLeft - lanes.offsetLeft;
  if (start < lanes.scrollLeft || start + pressed.offsetWidth > lanes.scrollLeft + lanes.clientWidth) lanes.scrollLeft = Math.max(0, start - (lanes.clientWidth - pressed.offsetWidth) / 2);
}

function observeActions() {
  work.stickyObserver?.disconnect();
  work.stickyObserver = null;
  const bar = $('.work-sticky-actions');
  const primary = $('.work-status-actions .button') || $('#work-decision .button.primary');
  if (!bar || !primary || typeof IntersectionObserver !== 'function') return;
  work.stickyObserver = new IntersectionObserver(entries => { for (const entry of entries) bar.toggleAttribute('data-covered', entry.isIntersecting); }, { rootMargin: '0px 0px -96px 0px' });
  work.stickyObserver.observe(primary);
}

function focusTitle() {
  const title = $('#ploeg-item-title') || $('.work-detail-layout .lv-page-title');
  if (!title || !state.ploegDetail) return;
  title.focus({ preventScroll: true });
  if (title.getBoundingClientRect().top < 0) window.scrollTo({ top: 0 });
  announce(`${state.ploegDetail.item.title || `Work Item ${state.ploegDetail.item.id}`}, ${workItemRef(state.ploegDetail.item)}`);
}

function openPendingAnswer() {
  if (!work.pendingAnswer || !work.detailId || state.ploegDetail?.item.id !== work.detailId) return;
  const filled = work.pendingAnswer;
  work.pendingAnswer = null;
  keepFiltersInHash();
  if (filled.say || !focusQuestion()) openAnswer(filled);
}

function keepFiltersInHash() {
  const id = work.detailId;
  keepInAddress(id ? `work/${id}` : 'work', { lane: state.ploegLane, team: work.team });
}

async function readTeam(team, refresh) {
  return api(`/api/ploeg?${new URLSearchParams({ team, ...refresh })}`).then(data => ({ team, data }), error => ({ team, error }));
}

async function readOverview(team, fresh) {
  const refresh = fresh ? { refresh: '1' } : {};
  if (team) return teamOverview(await api(`/api/ploeg?${new URLSearchParams({ team, ...refresh })}`));
  if (work.teams.length > 1) {
    const results = await Promise.all(work.teams.map(id => readTeam(id, refresh)));
    if (!results.every(result => result.error)) return mergeOverviews(results);
    work.teams = [];
  }
  const first = await api(`/api/ploeg?${new URLSearchParams(refresh)}`);
  if (!first.available || first.teams.length < 2) return teamOverview(first);
  const others = first.teams.map(entry => entry.id).filter(id => id !== first.selectedTeam);
  const rest = await Promise.all(others.map(id => readTeam(id, refresh)));
  return mergeOverviews([{ team: first.selectedTeam, data: first }, ...rest]);
}

async function loadOverview({ fresh = false, quiet = false, spinner = false } = {}) {
  const request = ++work.listRequest;
  const team = work.team;
  let changed = !quiet || spinner;
  if (spinner) work.refreshing = true;
  if (!quiet) { state.ploegLoading = true; if (work.loadedTeam !== team) state.ploeg = null; }
  if (changed) renderWork();
  try {
    let data = await readOverview(team, fresh);
    if (request !== work.listRequest || !visible()) return;
    if (work.loadedTeam === team) data = refreshOverview(state.ploeg, data);
    if (signature(data) !== signature(state.ploeg)) changed = true;
    state.ploeg = data;
    work.loadedTeam = team;
    if (data.available) {
      if (data.teams?.length) work.teams = data.teams.map(entry => entry.id);
      live.touch('work');
      void loadReviewFacts();
    }
  } catch (error) {
    if (request !== work.listRequest || !state.bootstrap) return;
    if (error.code === 'ploeg_not_found' && team) {
      if (prefs.get('team') === team) prefs.set('team', null);
      work.team = '';
      keepFiltersInHash();
      notify(work.savedTeam ? 'The Team saved in this browser is not available to your account. Showing all Teams.' : `Team ${team} is not available to your account. Showing all Teams.`, true);
      state.ploegLoading = false; work.refreshing = false;
      return loadOverview({ fresh });
    }
    if (quiet && state.ploeg?.available) throw error;
    changed = true;
    state.ploeg = { configured: error.code !== 'ploeg_unconfigured', available: false, demo: false, teams: [], message: error.message };
    work.loadedTeam = team;
    if (quiet) throw error;
  } finally {
    if (request === work.listRequest) { state.ploegLoading = false; work.refreshing = false; if (changed) renderWork(); }
  }
}

async function loadReviewFacts() {
  const page = state.ploeg?.available ? state.ploeg.lanes?.awaiting_review : null;
  if (!page || activePloegLane(state) !== 'awaiting_review') return;
  const wanted = page.items.slice(0, reviewFactLimit).filter(item => work.reviewFacts.get(item.id)?.updatedAt !== item.updatedAt && !work.reviewPending.has(item.id));
  if (!wanted.length) return;
  for (const item of wanted) work.reviewPending.add(item.id);
  const results = await Promise.all(wanted.map(item => api(`/api/ploeg/work-items/${encodeURIComponent(item.id)}`).then(detail => [item.id, reviewFacts(detail)], () => [item.id, null])));
  for (const [id, facts] of results) { work.reviewPending.delete(id); if (facts) work.reviewFacts.set(id, facts); }
  if (visible() && results.some(([, facts]) => facts)) renderWork();
}

async function ensureSessions() {
  if (work.sessionsLoaded) return;
  work.sessionsLoaded = true;
  try {
    const sessions = await api('/api/sessions');
    state.sessions = sessions;
    if (visible() && work.detailId && sessions.some(session => session.execution?.workItemId === work.detailId)) renderWork();
  } catch { work.sessionsLoaded = false; }
}

async function loadCard(id, { fresh = false } = {}) {
  work.cardAt = Date.now();
  const request = ++work.cardRequest;
  let card = null;
  try { card = (await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/card${fresh ? '?refresh=1' : ''}`)).card ?? null; }
  catch { if (work.card?.id === id && work.card.data) return; }
  if (request !== work.cardRequest || work.detailId !== id) return;
  const next = signature(card);
  if (work.card?.id === id && work.card.signature === next) return;
  work.card = { id, data: card, signature: next };
  if (visible() && !state.ploegDetailLoading) renderWork();
}

async function loadVersions(id, { fresh = false } = {}) {
  work.versionsAt = Date.now();
  const request = ++work.versionsRequest;
  let data;
  try { data = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/versions${fresh ? '?refresh=1' : ''}`); }
  catch { return; }
  if (request !== work.versionsRequest || work.detailId !== id) return;
  const next = signature(data);
  if (work.versions?.id === id && work.versions.signature === next) return;
  work.versions = { id, data, signature: next };
  if (visible() && !state.ploegDetailLoading) renderWork();
}

async function loadStream(id, { fresh = false } = {}) {
  const request = ++work.streamRequest;
  let stream = null;
  try { stream = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/value-stream${fresh ? '?refresh=1' : ''}`); }
  catch { if (work.stream?.id === id && work.stream.data) return; }
  if (request !== work.streamRequest || work.detailId !== id) return;
  const next = signature(stream);
  if (work.stream?.id === id && work.stream.signature === next) return;
  work.stream = { id, data: stream, signature: next };
  if (visible() && !state.ploegDetailLoading) renderWork();
}

function zoomStream(button) {
  const zoom = button.dataset.id === 'agents' ? 'agents' : 'all';
  if (zoom === work.streamZoom) return;
  work.streamZoom = zoom;
  renderWork();
}

async function loadTrace(id, { fresh = false } = {}) {
  const request = ++work.traceRequest;
  const query = fresh ? '?refresh=1' : '';
  const base = `/api/ploeg/work-items/${encodeURIComponent(id)}`;
  const [cracks, candidates] = await Promise.all([api(`${base}/cracks${query}`).catch(() => null), api(`${base}/crack-candidates${query}`).catch(() => null)]);
  if (request !== work.traceRequest || work.detailId !== id) return;
  const data = cracks ? { workItemId: id, cracks: cracks.cracks, viewer: cracks.viewer, demo: cracks.demo, candidates: candidates?.crackCandidates ?? null } : null;
  if (!data && work.trace?.id === id && work.trace.data) return;
  const next = signature(data);
  if (work.trace?.id === id && work.trace.signature === next) return;
  work.trace = { id, data, signature: next };
  if (visible() && !state.ploegDetailLoading) renderWork();
}

async function loadContext(id, { fresh = false } = {}) {
  const request = ++work.contextRequest;
  let data;
  try {
    const result = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/context${fresh ? '?refresh=1' : ''}`);
    data = { items: result.context, demo: result.demo, error: '' };
  } catch (error) {
    if (work.context?.id === id && work.context.data && !work.context.data.error) return;
    data = { items: [], demo: false, error: error.message || 'Ploeg did not list the context files.' };
  }
  if (request !== work.contextRequest || work.detailId !== id) return;
  const next = signature(data);
  if (work.context?.id === id && work.context.signature === next) return;
  work.context = { id, data, signature: next };
  if (visible() && !state.ploegDetailLoading) renderWork();
}

async function loadLinked(id) {
  const request = ++work.linkedRequest;
  let data;
  try { const answer = await api(`/api/linked-sessions?workItemId=${encodeURIComponent(id)}&telemetry=1`); data = { sessions: answer.sessions, usage: answer.usage ?? null, error: '' }; }
  catch (error) { if (work.linked?.id === id && work.linked.data && !work.linked.data.error) return; data = { sessions: [], error: error.message || 'Unfold could not list the agent sessions.' }; }
  if (request !== work.linkedRequest || work.detailId !== id) return;
  const next = signature(data);
  if (work.linked?.id === id && work.linked.signature === next) return;
  work.linked = { id, data, signature: next };
  if (visible() && !state.ploegDetailLoading) renderWork();
}

async function loadRoutines() {
  const request = ++work.routinesRequest;
  let teams = null;
  try {
    const answer = await api('/api/claude-routines');
    if (answer.served === true && !answer.refused) teams = answer.teams.filter(entry => entry.routine).map(entry => entry.team);
  } catch { teams = null; }
  if (request !== work.routinesRequest) return;
  work.routines = teams;
  if (visible() && !state.ploegDetailLoading) renderWork();
}

async function fireRoutine(control) {
  const id = control.dataset.id;
  if (!id || work.routineBusy) return;
  work.routineBusy = true; work.routineFire = null; renderWork();
  try {
    const fired = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/fire-routine`, { method: 'POST', body: '{}' });
    work.routineFire = { id, session: fired.session };
    announce('Your Claude routine started the Run.');
    notify('Your Claude routine started the Run.');
  } catch (error) {
    if (error.status !== 401) work.routineFire = { id, error: error.message || 'Ploeg did not start the Run.', code: error.code || '' };
  }
  work.routineBusy = false;
  renderWork();
  if (work.detailId === id) void loadDetail(id, { fresh: true, quiet: true });
}

/** Has the cluster run the step that waits for the person's computer. */
async function runOnCluster({ dataset: { id } }) {
  if (!id || work.own?.busy) return;
  work.own = { id, busy: true }; renderWork();
  try {
    await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/computer-run/to-cluster`, { method: 'POST', body: '{}' });
    work.own = null;
    announce('The cluster runs this step.');
    notify('The cluster runs this step.');
  } catch (error) {
    work.own = { id, error: error.status === 401 ? '' : error.message || 'Ploeg did not answer.' };
  }
  renderWork();
  if (work.detailId === id) void loadDetail(id, { fresh: true, quiet: true });
}

if (globalThis.window) window.addEventListener(linkedChangedEvent, event => { if (work.detailId && String(event.detail?.workItem) === String(work.detailId)) void loadLinked(work.detailId); });

async function showOwnWork() {
  if (!visible() || !work.detailId) return;
  renderWork();
  if (ownWorkProgress(work.detailId).busy) return;
  await Promise.all([loadOverview({ fresh: true, quiet: true }).catch(() => {}), loadDetail(work.detailId, { fresh: true, quiet: true }).catch(() => {})]);
  renderWork();
}

if (globalThis.window) window.addEventListener(ownWorkChanged, () => void showOwnWork());

async function loadAsks(id) {
  const request = ++work.askRequest;
  let data;
  try {
    const result = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/asks`);
    data = { items: result.asks, allowance: result.allowance ?? null, demo: result.asks.some(ask => ask.demo) || state.bootstrap?.mode === 'demo', error: '' };
  } catch (error) {
    if (work.asks?.id === id && work.asks.data && !work.asks.data.error) return;
    data = { items: [], demo: false, error: error.message || 'Unfold could not list the Asks.' };
  }
  if (request !== work.askRequest || work.detailId !== id) return;
  const next = signature(data);
  if (work.asks?.id === id && work.asks.signature === next) return;
  work.asks = { id, data, signature: next };
  if (visible() && !state.ploegDetailLoading) renderWork();
}

function openAsk(question = '') {
  const detail = state.ploegDetail;
  if (!detail || detail.item.id !== work.detailId || work.askBusy) return;
  const allowance = work.asks?.id === work.detailId ? work.asks.data?.allowance : null;
  const dialog = openPloegDialog(askDialogMarkup(detail, { question, recordOnly: allowance?.asksEnabled === false }));
  dialog.querySelector('#work-ask-question')?.focus();
  dialog.addEventListener('close', () => { if (!work.askBusy) $('[data-action="work-ask-open"]')?.focus(); }, { once: true });
}

async function submitSteer(data, form) {
  const session = form.dataset.session;
  const text = String(data.text ?? '').trim();
  const field = form.querySelector('[name="text"]');
  if (!text) { field?.setAttribute('aria-invalid', 'true'); field?.focus(); return; }
  if (!session || form.dataset.id !== work.detailId) return;
  field?.removeAttribute('aria-invalid');
  try {
    await api(`/api/sessions/${encodeURIComponent(session)}/messages`, { method: 'POST', body: JSON.stringify({ text }) });
    clearTyped(form);
    notify('Sent. The agent working now reads it mid-task if its agent tool supports that; otherwise the next Run picks it up.');
  } catch (error) {
    notify(error.message || 'Unfold could not send the message.', true);
  }
}

async function submitAsk(data, form) {
  const id = form.dataset.id;
  const question = String(data.question ?? '').trim();
  const askModel = data.askModel === 'true';
  const error = form.querySelector('[data-error-for="question"]');
  const field = form.querySelector('[name="question"]');
  if (error) { error.hidden = true; error.textContent = ''; }
  field?.removeAttribute('aria-invalid');
  if (!question || question.length > 2000) {
    if (error) { error.textContent = question ? 'Keep the question under 2000 characters.' : 'Type a question.'; error.hidden = false; }
    field?.setAttribute('aria-invalid', 'true');
    field?.focus();
    return;
  }
  if (!id || id !== work.detailId || work.askBusy) return;
  form.closest('dialog')?.close();
  await postAsk(id, question, askModel, form);
}

function askAgain(button) {
  const ask = work.asks?.id === work.detailId ? work.asks.data?.items?.find(entry => entry.id === button.dataset.id) : null;
  if (ask) openAsk(ask.question);
}

function askModelAnyway(button) {
  const ask = work.asks?.id === work.detailId ? work.asks.data?.items?.find(entry => entry.id === button.dataset.id) : null;
  if (!ask || work.askBusy) return;
  void postAsk(work.detailId, ask.question, true);
}

async function postAsk(id, question, askModel, form = null) {
  work.askBusy = true;
  work.askDraft = question;
  renderWork();
  try {
    const ask = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/asks`, { method: 'POST', body: JSON.stringify(askModel ? { question, askModel: true } : { question }) });
    work.askDraft = '';
    clearTyped(form);
    announce(ask.status === 'answered' ? (ask.source === 'record' ? 'Answered from the record, with no model call.' : 'Answered.') : ask.failure || 'No answer.');
  } catch (failure) {
    notify(failure.message, true);
  } finally {
    work.askBusy = false;
    if (visible() && work.detailId === id) {
      await loadAsks(id);
      renderWork();
      $('#work-ask-list')?.focus();
    }
  }
}

function openContext() {
  const detail = state.ploegDetail;
  if (!detail || detail.item.id !== work.detailId || work.contextBusy) return;
  const dialog = openPloegDialog(contextDialogMarkup(detail));
  dialog.querySelector('#work-context-file')?.focus();
  dialog.addEventListener('close', () => { if (!work.contextBusy) $('[data-action="work-context-add"]')?.focus(); }, { once: true });
}

async function submitContext(data, form) {
  const id = form.dataset.id;
  const file = data.file && typeof data.file === 'object' ? data.file : null;
  const note = String(data.note ?? '').trim();
  const errors = contextErrors(file, note);
  for (const element of form.querySelectorAll('[data-error-for]')) { element.hidden = true; element.textContent = ''; }
  for (const element of form.querySelectorAll('[aria-invalid]')) element.removeAttribute('aria-invalid');
  const invalid = Object.keys(errors);
  if (invalid.length) {
    for (const key of invalid) {
      const element = form.querySelector(`[data-error-for="${CSS.escape(key)}"]`);
      if (element) { element.textContent = errors[key]; element.hidden = false; }
      form.querySelector(`[name="${CSS.escape(key)}"]`)?.setAttribute('aria-invalid', 'true');
    }
    form.querySelector(`[name="${CSS.escape(invalid[0])}"]`)?.focus();
    return;
  }
  if (!id || id !== work.detailId) return;
  form.closest('dialog')?.close();
  work.contextBusy = true;
  work.contextResult = null;
  renderWork();
  try {
    const query = new URLSearchParams({ name: file.name, ...(note ? { note } : {}) });
    const response = await fetch(`/api/ploeg/work-items/${encodeURIComponent(id)}/context?${query}`, { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream', 'X-Unfold-Request': '1' }, credentials: 'same-origin' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) unauthorized();
      throw new Error(uploadRefusal(response.status, result, 'Ploeg did not store the file.'));
    }
    work.contextResult = result.created
      ? { id, tone: 'success', title: 'Context added', text: `Ploeg stored ${result.context?.name || file.name}. The next Run that starts on this Work Item gets it.` }
      : { id, tone: 'neutral', title: 'Already attached', text: `Ploeg already holds this file for this Work Item, so nothing changed.` };
    notify(work.contextResult.title);
  } catch (error) {
    work.contextResult = { id, tone: 'danger', title: 'Ploeg did not store the file', text: error.message };
  } finally {
    work.contextBusy = false;
    if (visible() && work.detailId === id) {
      await loadContext(id, { fresh: true });
      renderWork();
      $('#work-context-result')?.focus();
    }
  }
}

async function loadActions(id) {
  const request = ++work.actionsRequest;
  let data;
  try {
    const result = await api(`/api/actions?${new URLSearchParams({ workItemId: id, limit: '100' })}`);
    data = { records: result.actions, nextBefore: result.nextBefore ?? null, error: '' };
  } catch (error) {
    if (work.actions?.id === id && work.actions.data && !work.actions.data.error) return;
    data = { records: [], nextBefore: null, error: error.message || 'Unfold could not list the actions.' };
  }
  if (request !== work.actionsRequest || work.detailId !== id) return;
  const next = signature(data);
  if (work.actions?.id === id && work.actions.signature === next) return;
  work.actions = { id, data, signature: next };
  if (visible() && !state.ploegDetailLoading) renderWork();
}

function exportActions(button) {
  const detail = state.ploegDetail;
  if (!detail || detail.item.id !== work.detailId) return;
  const rows = workActionRows(work.actions?.id === detail.item.id ? work.actions.data.records : [], detail);
  if (!rows.length) return;
  const name = `work-item-${detail.item.id}-who-did-what`;
  if (button.dataset.format === 'json') download(`${name}.json`, actionsJson(rows, { scope: `Work Item ${detail.item.id}` }), 'application/json');
  else download(`${name}.csv`, actionsCsv(rows), 'text/csv');
  announce(`Downloaded ${plural(rows.length, 'action')}`);
}

function loadDetailParts(id, { fresh = false } = {}) {
  work.partsAt = Date.now();
  void loadCard(id, { fresh });
  void loadStream(id, { fresh });
  void loadContext(id, { fresh });
  void loadAsks(id);
  void loadActions(id);
  void loadTrace(id, { fresh });
  void loadLinked(id);
}

const partsDue = () => Date.now() - work.partsAt >= restingPace;
function versionsDue({ item, versions }) {
  if (!versions) return false;
  return work.versions?.id !== item.id || Date.now() - work.versionsAt >= (versions.some(version => moves(version)) ? spendPace : restingPace);
}
const spendDue = () => moves(state.ploegDetail?.item) && Date.now() - work.cardAt >= spendPace;

async function loadDetail(id, { fresh = false, quiet = false } = {}) {
  const parts = !quiet || fresh || partsDue();
  if (parts) loadDetailParts(id, { fresh });
  else if (spendDue()) void loadCard(id);
  const request = ++work.detailRequest;
  let changed = !quiet;
  if (!quiet) { state.ploegDetailLoading = true; state.ploegDetailError = ''; if (state.ploegDetail?.item.id !== id) state.ploegDetail = null; renderWork(); }
  try {
    const detail = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}${fresh ? '?refresh=1' : ''}`);
    if (request !== work.detailRequest || !visible() || work.detailId !== id) return;
    const differs = signature(detail) !== signature(state.ploegDetail);
    if (differs) { changed = true; if (!parts) loadDetailParts(id); }
    if (detail.versions && (fresh || differs || versionsDue(detail))) void loadVersions(id, { fresh });
    state.ploegDetail = detail;
    state.ploegDetailError = '';
    live.touch('work');
    if (detail.item.waitingForClient && String(detail.item.waitingForClient.actsFor) === String(state.bootstrap?.user?.id) && work.routines === undefined) void loadRoutines();
    if (work.pickLane === id) { work.pickLane = null; state.ploegLane = laneFor(detail.item); keepFiltersInHash(); changed = true; void loadReviewFacts(); }
    if (detail.item.state === 'awaiting_review') work.reviewFacts.set(id, reviewFacts(detail));
  } catch (error) {
    if (request !== work.detailRequest || !visible() || work.detailId !== id) return;
    if (quiet && state.ploegDetail?.item.id === id) throw error;
    changed = true;
    if (work.pickLane === id) work.pickLane = null;
    state.ploegDetail = null;
    state.ploegDetailError = { message: error.message, code: error.code || '' };
    if (quiet) throw error;
  } finally {
    if (request === work.detailRequest && visible() && work.detailId === id) {
      state.ploegDetailLoading = false;
      if (changed) renderWork();
      if (!quiet && state.ploegDetail) {
        focusTitle();
        void ensureSessions();
      }
    }
  }
}

function runLogEntry(runId) {
  if (work.logs?.id !== work.detailId) work.logs = { id: work.detailId, runs: new Map() };
  let entry = work.logs.runs.get(runId);
  if (!entry) { entry = { data: null, lines: [], truncated: false, cursor: null, error: null, busy: false }; work.logs.runs.set(runId, entry); }
  return entry;
}

const logShape = entry => JSON.stringify([entry.lines.length, entry.lines.at(-1)?.at, entry.truncated, entry.error?.message, entry.data?.available, entry.data?.live, entry.data?.reason, entry.data?.pods?.length]);

async function loadRunLogs(runId, { fresh = false } = {}) {
  const id = work.detailId;
  if (!id) return false;
  const entry = runLogEntry(runId);
  if (entry.busy) return false;
  entry.busy = true;
  const before = entry.data ? logShape(entry) : null;
  const after = !fresh && entry.data?.available && entry.cursor ? entry.cursor : null;
  try {
    const data = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/logs${after ? `?${new URLSearchParams({ after })}` : ''}`);
    if (work.detailId !== id || work.logs?.runs.get(runId) !== entry) return false;
    const appended = Boolean(after) && !data.truncated;
    entry.lines = (appended ? [...entry.lines, ...data.lines] : data.lines).slice(-logLineCap);
    entry.truncated = appended ? entry.truncated || entry.lines.length === logLineCap : data.truncated;
    entry.cursor = data.cursor;
    entry.data = data;
    entry.error = null;
  } catch (error) {
    if (work.detailId !== id || work.logs?.runs.get(runId) !== entry) return false;
    entry.error = { message: error.message, code: error.code || '' };
  } finally { entry.busy = false; }
  if (visible() && logShape(entry) !== before) renderWork();
  return true;
}

function openLogPanels() {
  return [...document.querySelectorAll('#app details[id^="work-run-logs-"][open]')].filter(element => element.closest('details.work-run')?.open !== false).map(element => logPanel.exec(element.id)?.[1]).filter(Boolean);
}

function runIsLive(runId) {
  const entry = work.logs?.id === work.detailId ? work.logs.runs.get(runId) : null;
  if (entry?.data) return entry.data.available === true && entry.data.live === true;
  return (state.ploegDetail?.runs || []).some(run => String(run.id) === runId && run.state !== 'finished');
}

function loadOpenedLogs(event) {
  if (!visible() || !event.target?.open || !event.target.closest?.('#app')) return;
  for (const runId of openLogPanels()) { const entry = work.logs?.id === work.detailId ? work.logs.runs.get(runId) : null; if (!entry || (!entry.data && !entry.busy)) void loadRunLogs(runId, { fresh: true }); }
}

async function pollRunLogs() {
  if (!visible() || !work.detailId) return false;
  const running = openLogPanels().filter(runIsLive);
  if (!running.length) return false;
  await Promise.all(running.map(runId => loadRunLogs(runId)));
  return true;
}

function retryRunLogs(button) {
  const runId = button.dataset.id;
  if (!runId || !work.detailId) return;
  const entry = runLogEntry(runId);
  entry.error = null;
  if (!entry.data) renderWork();
  void loadRunLogs(runId, { fresh: true });
}

function logViewOf(element) {
  const runId = element.closest('[data-run-logs]')?.dataset.runLogs || element.dataset.id;
  if (!runId || !work.detailId) return null;
  const entry = runLogEntry(runId);
  entry.view ||= defaultLogView();
  return { runId, entry, view: entry.view };
}

function setLogLevel(button) {
  const found = logViewOf(button);
  if (!found) return;
  found.view.level = button.dataset.id || 'all';
  renderWork();
}

function toggleLogDisplay(button) {
  const found = logViewOf(button);
  const option = button.dataset.id === 'times' ? 'times' : 'wrap';
  if (!found) return;
  found.view[option] = !found.view[option];
  renderWork();
}

function setLogRange(button) {
  const found = logViewOf(button);
  if (!found) return;
  const from = Number(button.dataset.from);
  const to = Number(button.dataset.to);
  found.view.range = Number.isFinite(from) && Number.isFinite(to) && button.dataset.from && found.view.range?.from !== from ? { from, to, last: button.dataset.last === 'true' } : null;
  renderWork();
}

function clearLogFilters(button) {
  const found = logViewOf(button);
  if (!found) return;
  Object.assign(found.view, { level: 'all', query: '', range: null });
  renderWork();
}

function downloadRunLog(button) {
  const found = logViewOf(button);
  if (!found?.entry.lines.length) return;
  const several = new Set((found.entry.data?.pods || []).map(entry => entry.pod)).size > 1;
  download(`run-${found.runId}-pod-logs.log`, logDownloadText(found.entry.lines, found.view, { several }));
}

let logSearchTimer = 0;
function searchRunLog(input) {
  const found = logViewOf(input);
  if (!found) return;
  found.view.query = input.value;
  clearTimeout(logSearchTimer);
  logSearchTimer = setTimeout(renderWork, 150);
}

function runTranscriptEntry(runId) {
  if (work.transcripts?.id !== work.detailId) work.transcripts = { id: work.detailId, runs: new Map() };
  let entry = work.transcripts.runs.get(runId);
  if (!entry) { entry = { data: null, entries: [], trimmed: false, after: 0, error: null, busy: false }; work.transcripts.runs.set(runId, entry); }
  return entry;
}

const transcriptShape = entry => JSON.stringify([entry.entries.length, entry.entries.at(-1)?.seq, entry.trimmed, entry.error?.message, entry.data?.available, entry.data?.complete, entry.data?.truncated, entry.data?.reason]);

async function loadRunTranscript(runId) {
  const id = work.detailId;
  if (!id) return false;
  const entry = runTranscriptEntry(runId);
  if (entry.busy) return false;
  entry.busy = true;
  const before = entry.data ? transcriptShape(entry) : null;
  try {
    for (let page = 0; page < transcriptPages; page += 1) {
      const data = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/transcript?${new URLSearchParams({ after: String(entry.after) })}`);
      if (work.detailId !== id || work.transcripts?.runs.get(runId) !== entry) return false;
      const entries = [...entry.entries, ...data.entries];
      entry.trimmed = entry.trimmed || entries.length > transcriptEntryCap;
      entry.entries = entries.slice(-transcriptEntryCap);
      entry.after = data.nextAfter;
      entry.data = data;
      entry.error = null;
      if (!data.available || !data.hasMore) break;
    }
  } catch (error) {
    if (work.detailId !== id || work.transcripts?.runs.get(runId) !== entry) return false;
    entry.error = { message: error.message, code: error.code || '' };
  } finally { entry.busy = false; }
  if (visible() && transcriptShape(entry) !== before) renderWork();
  return true;
}

function openTranscriptPanels() {
  return [...document.querySelectorAll('#app details[id^="work-run-transcript-"][open]')].filter(element => element.closest('details.work-run')?.open !== false).map(element => transcriptPanel.exec(element.id)?.[1]).filter(Boolean);
}

const openLogRuns = () => [...document.querySelectorAll('#app details[data-log-run][open]')].map(element => element.dataset.logRun);

function followedTranscripts() {
  if (enabled('work.clear-page')) return [...new Set([...openLogRuns(), ...runningRuns().slice(-1)])];
  return openTranscriptPanels();
}

function transcriptIsLive(runId) {
  const entry = work.transcripts?.id === work.detailId ? work.transcripts.runs.get(runId) : null;
  if (entry?.data) return entry.data.available === true && (entry.data.complete !== true || entry.data.hasMore === true);
  return (state.ploegDetail?.runs || []).some(run => String(run.id) === runId && run.state !== 'finished');
}

function loadUnreadTranscripts() {
  if (!visible() || !work.detailId) return;
  for (const runId of followedTranscripts()) if (!(work.transcripts?.id === work.detailId && work.transcripts.runs.has(runId))) void loadRunTranscript(runId);
}

function loadOpenedTranscripts(event) {
  if (!event.target?.open || !event.target.closest?.('#app')) return;
  loadUnreadTranscripts();
}

async function pollRunTranscripts() {
  if (!visible() || !work.detailId) return false;
  const running = followedTranscripts().filter(transcriptIsLive);
  if (!running.length) return false;
  await Promise.all(running.map(runId => loadRunTranscript(runId)));
  return true;
}

async function wholeLog() {
  const detail = state.ploegDetail;
  if (!detail || String(detail.item.id) !== String(work.detailId)) return null;
  const started = detail.runs.filter(run => run.startedAt).map(run => String(run.id));
  for (const runId of started) if (!(work.transcripts?.id === work.detailId && work.transcripts.runs.get(runId)?.data)) await loadRunTranscript(runId);
  return String(work.detailId) === String(detail.item.id) ? logText(detail, work.transcripts?.id === work.detailId ? work.transcripts.runs : null) : null;
}

async function copyLog() {
  const text = await wholeLog();
  if (text === null) return;
  try { await navigator.clipboard.writeText(text); notify('Log copied'); }
  catch { notify('The browser did not let Unfold copy the log. Download it instead.'); }
}

async function downloadLog() {
  const text = await wholeLog();
  if (text !== null) download(`work-item-${work.detailId}.log`, text);
}

function retryRunTranscript(button) {
  const runId = button.dataset.id;
  if (!runId || !work.detailId) return;
  const entry = runTranscriptEntry(runId);
  entry.error = null;
  if (!entry.data) renderWork();
  void loadRunTranscript(runId);
}

function runHealthEntry(runId) {
  if (work.health?.id !== work.detailId) work.health = { id: work.detailId, runs: new Map() };
  let entry = work.health.runs.get(runId);
  if (!entry) { entry = { data: null, at: 0, error: null, busy: false, announced: false, wrong: new Set() }; work.health.runs.set(runId, entry); }
  return entry;
}

const healthShape = entry => JSON.stringify([entry.data?.combined, entry.data?.reason, entry.data?.judge?.id, entry.data?.judgeState, entry.data?.doing, entry.data?.stale, Boolean(entry.error)]);

function runningRuns() {
  return (state.ploegDetail?.runs || []).filter(run => run.state === 'running' && String(state.ploegDetail?.item?.id) === String(work.detailId)).map(run => String(run.id));
}

async function loadRunHealth(runId) {
  const id = work.detailId;
  if (!id) return false;
  const entry = runHealthEntry(runId);
  if (entry.busy) return false;
  entry.busy = true;
  const before = healthShape(entry);
  try {
    const data = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/health`);
    if (work.detailId !== id || work.health?.runs.get(runId) !== entry) return false;
    entry.data = data;
    entry.at = Date.now();
    entry.error = null;
    const offTrack = data.combined?.health === 'off_track';
    if (offTrack && !entry.announced) announce(`Run ${runId} is off track: ${data.reason}`);
    entry.announced = offTrack;
  } catch (error) {
    if (work.detailId !== id || work.health?.runs.get(runId) !== entry) return false;
    entry.error = { message: error.message, code: error.code || '' };
  } finally { entry.busy = false; }
  if (visible() && healthShape(entry) !== before) renderWork();
  return true;
}

function loadUnreadHealth() {
  if (!visible() || !work.detailId) return;
  for (const runId of runningRuns()) if (!(work.health?.id === work.detailId && work.health.runs.has(runId))) void loadRunHealth(runId);
}

async function pollRunHealth() {
  if (!visible() || !work.detailId) return false;
  const running = runningRuns();
  if (!running.length) return false;
  await Promise.all(running.map(runId => loadRunHealth(runId)));
  return true;
}

const drawsCourse = () => onePage() || runningRuns().length > 0;
const courseStamp = () => (state.ploegDetail?.runs || []).map(run => `${run.id}:${run.state}`).join(' ');
const courseShape = entry => JSON.stringify([(entry.data?.runs || []).map(run => [run.runId, run.share, run.trend, run.points.length, run.problems.length, run.reason, run.judgements.length, (run.alerts || []).map(alert => [alert.problem, alert.endedAt])]), entry.data?.reading, entry.data?.judging]);

async function loadCourse() {
  const id = work.detailId;
  if (!id) return false;
  if (work.course?.id !== id) work.course = { id, data: null, error: null, busy: false, stamp: null };
  const entry = work.course;
  if (entry.busy) return false;
  entry.busy = true;
  const before = courseShape(entry);
  const stamp = courseStamp();
  try {
    const data = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/course`);
    if (work.course !== entry) return false;
    Object.assign(entry, { data, error: null, stamp });
  } catch (error) {
    if (work.course !== entry) return false;
    Object.assign(entry, { error: { message: error.message, code: error.code || '' }, stamp });
  } finally { entry.busy = false; }
  if (visible() && courseShape(entry) !== before) renderWork();
  return true;
}

function loadUnreadCourse() {
  if (!visible() || !work.detailId || !drawsCourse() || String(state.ploegDetail?.item?.id) !== String(work.detailId)) return;
  if (work.course?.id !== work.detailId || work.course.stamp !== null && work.course.stamp !== courseStamp()) void loadCourse();
}

const filesRetryMs = 60_000;
const othersMergedMs = 180_000;
const lookFirstStamp = () => { const { item, runs } = state.ploegDetail; return `${item.state} ${item.updatedAt} ${runs.filter(run => run.state === 'finished').length}`; };

async function loadUnreadLookFirst() {
  const id = work.detailId;
  if (!visible() || !id || String(state.ploegDetail?.item?.id) !== String(id) || !awaitsReviewer(state.ploegDetail)) return;
  const stamp = lookFirstStamp();
  const known = work.lookFirst?.id === id ? work.lookFirst : null;
  const due = known !== null && Date.now() - known.at > (known.data?.files === null ? filesRetryMs : othersMergedMs);
  if (known?.stamp === stamp && !due) return;
  const entry = work.lookFirst = { id, stamp, at: Date.now(), data: known?.data ?? null, error: null };
  try { entry.data = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/look-first`); }
  catch (error) { if (!entry.data) entry.error = { message: error.message, code: error.code || '' }; }
  if (work.lookFirst === entry && visible()) renderWork();
}

const wordingRetryMs = 60_000;

async function loadUnreadWording() {
  const id = work.detailId;
  if (!visible() || !id || String(state.ploegDetail?.item?.id) !== String(id) || !awaitsReviewer(state.ploegDetail)) return;
  const stamp = lookFirstStamp();
  const known = work.wording?.id === id ? work.wording : null;
  const due = known !== null && (known.error || known.data?.state === 'unread') && Date.now() - known.at > wordingRetryMs;
  if (known?.stamp === stamp && !due) return;
  const entry = work.wording = { id, stamp, at: Date.now(), data: known?.data ?? null, error: null };
  try { entry.data = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/wording`); returnedToProject(); }
  catch (error) { entry.error = { message: error.message, code: error.code || '' }; }
  if (work.wording === entry && visible()) renderWork();
}

const filmPollMs = 20_000;
const proofRetryMs = 60_000;

/** Whether the change of the open Work Item can have a proof: it waits for a review, went in, or its agents are done and nothing runs. */
function mayShowChange(detail) {
  if (awaitsReviewer(detail) || detail.item.state === 'done') return true;
  return detail.item.state === 'leased' && detail.runs.length > 0 && detail.runs.every(run => run.state === 'finished');
}

async function loadUnreadChangeProof() {
  const id = work.detailId;
  if (!visible() || !id || String(state.ploegDetail?.item?.id) !== String(id) || !mayShowChange(state.ploegDetail)) return;
  const stamp = lookFirstStamp();
  const known = work.changeProof?.id === id ? work.changeProof : null;
  const comes = known?.data && (known.data.proof ? known.data.proof.state === 'making' : state.ploegDetail.item.state === 'leased');
  const wait = comes ? filmPollMs : known?.error ? proofRetryMs : Infinity;
  if (known?.stamp === stamp && Date.now() - known.at <= wait) return;
  const entry = work.changeProof = { id, stamp, at: Date.now(), data: known?.data ?? null, error: null };
  try { entry.data = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/change-proof`); }
  catch (error) { entry.error = { message: error.message, code: error.code || '' }; }
  if (work.changeProof === entry && visible()) renderWork();
}

function linkForWording(control) {
  work.wording = null;
  return linkOwnAccount(control.dataset);
}

async function pollCourse() {
  if (!visible() || !work.detailId || !drawsCourse() || (!runningRuns().length && !work.course?.error)) return false;
  return loadCourse();
}

async function sayFine(button) {
  const { id, run } = button.dataset;
  const standing = (work.course?.data?.runs || []).find(entry => String(entry.runId) === run)?.alerts?.filter(alert => alert.endedAt === null) ?? [];
  if (!id || id !== work.detailId || !standing.length) return;
  button.disabled = true;
  try {
    await answerAlerts(api, { workItemId: id, runId: run, problems: standing.map(alert => alert.problem) });
    announce('Noted: the agent is fine. This alert stays quiet for the rest of its Run.');
    if (work.detailId !== id) return;
    renderWork();
    void loadCourse();
  } catch (error) { button.disabled = false; notify(error.message, true); }
}

async function judgeWrong(button) {
  const { id: judgement, run: runId } = button.dataset;
  const id = work.detailId;
  if (!judgement || !runId || !id) return;
  button.disabled = true;
  try {
    await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/health/judgements/${encodeURIComponent(judgement)}/wrong`, { method: 'POST', body: '{}' });
    runHealthEntry(runId).wrong.add(judgement);
    announce('Recorded: this judgement was wrong.');
    renderWork();
  } catch (error) { button.disabled = false; notify(error.message, true); }
}

function tripwireEntry() {
  if (work.tripwire?.id !== work.detailId) work.tripwire = { id: work.detailId, data: null, error: null, busy: false, marked: new Map(), announced: new Set() };
  return work.tripwire;
}

const tripwireShape = entry => JSON.stringify([entry.data?.status, entry.data?.screened, entry.data?.missed, (entry.data?.runs || []).map(run => [run.runId, run.screened, run.missed, run.transcript]), (entry.data?.hits || []).map(hit => [hit.id, hit.verdict]), [...entry.marked]]);

async function loadTripwire() {
  const id = work.detailId;
  if (!id) return false;
  const entry = tripwireEntry();
  if (entry.busy) return false;
  entry.busy = true;
  const before = tripwireShape(entry);
  try {
    const data = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/tripwire`);
    if (work.tripwire !== entry) return false;
    entry.data = data;
    entry.error = null;
    const fresh = (data.hits || []).filter(hit => announcesTripwire(hit) && !entry.announced.has(hit.id));
    for (const hit of fresh) entry.announced.add(hit.id);
    if (fresh.length) announce(fresh.length === 1 ? `Tripwire on Run ${fresh[0].runId}: ${tripwireCheckLabel(fresh[0].check)}, clearly, 3 of 3.` : `Tripwire: ${fresh.length} hits scored 3 of 3.`);
  } catch (error) {
    if (work.tripwire !== entry) return false;
    entry.error = { message: error.message, code: error.code || '' };
  } finally { entry.busy = false; }
  if (visible() && tripwireShape(entry) !== before) renderWork();
  return true;
}

function loadUnreadTripwire() {
  if (!visible() || !work.detailId || String(state.ploegDetail?.item?.id) !== String(work.detailId)) return;
  if (work.tripwire?.id !== work.detailId) void loadTripwire();
}

async function pollTripwire() {
  if (!visible() || !work.detailId || !runningRuns().length) return false;
  return loadTripwire();
}

async function tripwireVerdict(button) {
  const { id: hit, verdict } = button.dataset;
  const id = work.detailId;
  if (!hit || !verdict || !id) return;
  button.disabled = true;
  try {
    await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/tripwire/${encodeURIComponent(hit)}/verdict`, { method: 'POST', body: JSON.stringify({ verdict }) });
    tripwireEntry().marked.set(hit, verdict);
    announce(`Recorded: this hit was ${verdict}.`);
    renderWork();
  } catch (error) { button.disabled = false; notify(error.message, true); }
}

async function refreshQuietly() {
  if (!visible() || work.cancelBusy) return;
  const id = work.detailId;
  await Promise.all([!id || partsDue() ? loadOverview({ quiet: true }) : null, id ? loadDetail(id, { quiet: true }) : null]);
}

function pace() {
  return work.detailId ? itemPace(state.ploegDetail?.item) : restingPace;
}

function registerLive() {
  if (work.registered) return;
  work.registered = true;
  onPloegReload('work', () => loadOverview({ fresh: true, quiet: true }));
  live.register('work', { interval: pace, refresh: refreshQuietly });
  live.register('work-logs', { interval: logInterval, refresh: pollRunLogs, scope: 'global' });
  document.addEventListener('toggle', loadOpenedLogs, true);
  live.register('work-transcripts', { interval: transcriptInterval, refresh: pollRunTranscripts, scope: 'global' });
  live.register('work-health', { interval: pace, refresh: pollRunHealth, scope: 'global' });
  live.register('work-course', { interval: pace, refresh: pollCourse, scope: 'global' });
  live.register('work-tripwire', { interval: healthInterval, refresh: pollTripwire, scope: 'global' });
  document.addEventListener('toggle', loadOpenedTranscripts, true);
  document.addEventListener('click', closeMoreMenu);
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) renderWork(); });
}

function teamFromQuery(query) {
  work.savedTeam = !Object.hasOwn(query, 'team');
  return work.savedTeam ? prefs.get('team') || '' : query.team || '';
}

async function enterWork({ id, query = {} } = {}) {
  const within = state.view === 'work';
  const previous = within ? work.detailId : null;
  enterPloegView('work');
  registerLive();
  work.pickLane = null;
  let chosen = false;
  const lane = retiredLanes[query.lane] || query.lane;
  if (lanes.includes(lane)) state.ploegLane = lane;
  else if (id) { const known = knownItem(id); if (known) { state.ploegLane = laneFor(known); chosen = true; } else work.pickLane = id; }
  else if (!within) state.ploegLane = null;
  const team = teamFromQuery(query);
  const teamChanged = team !== work.team;
  work.team = team;
  if (!previous && id) work.listScroll = window.scrollY;
  work.detailId = id || null;
  work.pendingRun = id && runPath.test(String(query.run ?? '')) ? String(query.run) : null;
  work.pendingAnswer = id && query.answer === 'open' ? { say: String(query.say ?? '').slice(0, answerLimit), question: String(query.question ?? '') } : null;
  work.runNotice = '';
  if (chosen) keepFiltersInHash();
  if (!id) { state.ploegDetailLoading = false; state.ploegDetailError = ''; }
  const listReady = within && !teamChanged && state.ploeg && work.loadedTeam === team;
  const detailReady = id && previous === id && state.ploegDetail?.item.id === id && !state.ploegDetailError;
  const loads = [];
  if (!listReady) loads.push(loadOverview());
  if (id && !detailReady) loads.push(loadDetail(id));
  if (!loads.length) {
    renderWork();
    if (id) focusTitle();
    else if (previous) restoreListPosition(previous);
    revealPendingRun();
    openPendingAnswer();
    void loadReviewFacts();
    return;
  }
  await Promise.all(loads);
  if (!id && previous) restoreListPosition(previous);
  else if (id) {
    revealPendingRun();
    openPendingAnswer();
  }
}

function restoreListPosition(id) {
  if (!visible()) return;
  window.scrollTo({ top: work.listScroll || 0 });
  document.querySelector(`[data-work-row][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

function selectLane(button) {
  if (!lanes.includes(button.dataset.id)) return;
  state.ploegLane = button.dataset.id;
  keepFiltersInHash();
  renderWork();
  const page = state.ploeg?.available ? state.ploeg.lanes?.[button.dataset.id] : null;
  const total = page ? `, ${plural(page.items.length, 'Work Item')}${page.partial || state.ploeg.errors?.length ? ' loaded' : ''}` : '';
  announce(`${ploegLanes.find(lane => lane.id === button.dataset.id).label}${total}`);
  void loadReviewFacts();
}

function changeTeam(select) {
  const team = select.value || '';
  prefs.set('team', team || null);
  work.team = team;
  work.savedTeam = false;
  keepFiltersInHash();
  void loadOverview();
}

async function loadMore() {
  const lane = activePloegLane(state);
  const team = work.team;
  const page = state.ploeg?.lanes?.[lane];
  if (work.loadingMore || !page?.partial) return;
  work.loadingMore = true;
  renderWork();
  try {
    const pages = await Promise.all(Object.entries(page.cursors).map(([owner, cursor]) => api(`/api/ploeg/work-items?${new URLSearchParams({ team: owner, state: lane, cursor })}`).then(result => [owner, result])));
    const current = state.ploeg;
    if (!visible() || work.loadedTeam !== team || !current?.lanes?.[lane]) return;
    let next = current.lanes[lane];
    for (const [owner, result] of pages) next = appendPage(next, owner, result, lane);
    current.lanes[lane] = next;
  } catch (error) { if (state.bootstrap) notify(error.message, true); }
  finally { work.loadingMore = false; renderWork(); }
}

function closeDetail() {
  location.hash = listHash();
}

async function sessionAction(control, path, done) {
  const id = control.dataset.id;
  if (!id) return;
  control.disabled = true;
  try {
    await api(`/api/sessions/${encodeURIComponent(id)}/${path}`, { method: 'POST', body: '{}' });
    notify(done);
    state.sessions = await api('/api/sessions');
    if (work.detailId) await loadDetail(work.detailId, { fresh: true, quiet: true });
    renderWork();
  } catch (error) { notify(error.message, true); control.disabled = false; }
}

async function copyLink(button) {
  const url = `${location.origin}${location.pathname}#work/${button.dataset.id}`;
  try { await navigator.clipboard.writeText(url); notify('Link copied'); }
  catch { notify(`Copy did not work. The link is ${url}`, true); }
}

async function copyRunLink(button) {
  const workItem = button.dataset.workItem || work.detailId;
  const runId = button.dataset.id;
  if (!workItem || !runId) return;
  const url = `${location.origin}${location.pathname}#work/${workItem}?run=${encodeURIComponent(runId)}`;
  try { await navigator.clipboard.writeText(url); notify('Link copied'); }
  catch { notify(`Copy did not work. The link is ${url}`, true); }
}

async function copyRef(button) {
  const value = button.dataset.value || '';
  if (!value) return;
  try { await navigator.clipboard.writeText(value); notify(`Copied ${value}`); }
  catch { notify(`Copy did not work. The task is ${value}`, true); }
}

function openCheckout() {
  const detail = state.ploegDetail;
  const card = work.card?.id === work.detailId ? work.card.data : null;
  const offered = detail && workToOpen(detail, { card });
  if (!offered) return;
  const dialog = $('#confirm-dialog');
  const previousClass = dialog.className;
  openIn = { work: offered, listening: undefined, opening: null };
  dialog.className = 'dialog work-checkout-dialog';
  dialog.innerHTML = openInDialogMarkup(offered, workItemRef(detail.item), { origin: location.origin });
  dialog.addEventListener('close', () => { openIn = null; dialog.className = previousClass; $('[data-action="work-checkout"]')?.focus(); }, { once: true });
  dialog.showModal();
  void findListeningApps(openIn);
}

function drawOpenIn(current) {
  if (current !== openIn) return;
  const { work: offered, listening, opening } = current;
  $('[data-open-in-choices]').innerHTML = openInChoicesMarkup(offered, { origin: location.origin, listening, opening });
}

async function findListeningApps(current) {
  try {
    const { work: offered, listening } = await api(`/api/cockpits/work-items/${encodeURIComponent(current.work.workItem.id)}`);
    Object.assign(current, { work: offered ?? current.work, listening });
  } catch { current.listening = []; }
  drawOpenIn(current);
}

async function openInApp(control) {
  const current = openIn;
  if (!current || current.opening) return;
  const at = { app: control.dataset.app, machine: control.dataset.machine };
  current.opening = at;
  drawOpenIn(current);
  const outcome = await api('/api/cockpits/opens', { method: 'POST', body: JSON.stringify({ ...at, workItemId: current.work.workItem.id }) })
    .then(answer => answer.open, error => ({ state: 'refused', message: error.message, workspace: '' }));
  current.opening = null;
  if (current !== openIn) return;
  drawOpenIn(current);
  $('[data-open-in-news]').innerHTML = openingNewsMarkup(at, outcome);
  $(`[data-action="work-open-in"][data-machine="${CSS.escape(at.machine)}"]`)?.focus();
}

async function copyCommand(button) {
  const value = button.dataset.value || '';
  if (!value) return;
  try { await navigator.clipboard.writeText(value); notify('Command copied'); }
  catch { notify(`Copy did not work. The command is ${value}`, true); }
}

function openCancel() {
  const detail = state.ploegDetail;
  if (!detail || !canCancel()) return;
  const dialog = $('#confirm-dialog');
  const previousClass = dialog.className;
  const demo = Boolean(detail.demo || state.bootstrap?.mode === 'demo');
  dialog.className = 'dialog work-cancel-dialog';
  dialog.innerHTML = cancelDialogMarkup(detail, { demo });
  dialog.returnValue = '';
  dialog.addEventListener('close', () => {
    dialog.className = previousClass;
    if (dialog.returnValue === 'cancel' && !demo) void submitCancel(detail.item.id);
    else $('[data-action="work-cancel"]')?.focus();
  }, { once: true });
  dialog.showModal();
}

async function submitCancel(id) {
  work.cancelBusy = true;
  work.cancelResult = null;
  renderWork();
  try {
    const result = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: '{}' });
    work.cancelResult = { id, ...result };
    notify(result.withdrawn ? 'Cancelled. Ploeg withdrew the Work Item.' : 'Ploeg answered the cancel.');
  } catch (error) {
    work.cancelResult = { id, error: error.message };
    notify(error.message, true);
  } finally {
    work.cancelBusy = false;
    if (visible() && work.detailId === id) {
      await Promise.all([loadOverview({ fresh: true, quiet: true }).catch(() => {}), loadDetail(id, { fresh: true, quiet: true }).catch(() => {})]);
      renderWork();
      $('#work-cancel-result')?.focus();
    }
  }
}

function currentDetail() {
  const detail = state.ploegDetail;
  return detail && detail.item.id === work.detailId ? detail : null;
}

function pendingQuestions(detail) {
  const listed = waitingQuestions(detail);
  if (listed.length) return listed;
  const one = waitingQuestion(detail, detailReason(detail));
  return one ? [one] : [];
}

function openAnswer(filled = null) {
  const detail = currentDetail();
  const questions = detail ? pendingQuestions(detail) : [];
  if (!questions.length || work.writeBusy || !canAddContext()) return;
  const budget = detail.shifts?.[0]?.budgetUsd ?? detail.item.latestShift?.budgetUsd;
  const dialog = openPloegDialog(answerDialogMarkup(detail, questions, { demo: Boolean(detail.demo || state.bootstrap?.mode === 'demo'), budget: typeof budget === 'number' && budget > 0 ? money(budget) : '', resume: resumeOffer(detail), filled }));
  dialog.querySelector('#work-answer-text-0')?.focus();
  dialog.addEventListener('close', () => { if (!work.writeBusy) $('[data-action="work-answer-own"], [data-action="work-answer-open"]')?.focus(); }, { once: true });
}

function focusQuestion() {
  const question = $('#work-question');
  const control = question?.querySelector('#work-answer-inline, [data-action="work-choose"][class*="primary"], [data-action="work-choose"]');
  if (!control) return false;
  question.scrollIntoView({ block: 'nearest' });
  control.focus();
  return true;
}

const undoTime = 10_000;
const warnUnsent = event => { event.preventDefault(); };

function forgetChoice() {
  clearTimeout(work.chosen?.timer);
  work.chosen = null;
  window.removeEventListener('beforeunload', warnUnsent);
}

function chooseAnswer(control) {
  const detail = currentDetail();
  const [question, ...others] = detail ? pendingQuestions(detail) : [];
  const option = question?.options?.[Number(control.dataset.id)];
  if (!option || others.length || work.writeBusy || work.chosen || !canAddContext()) return;
  const choice = { id: detail.item.id, question: question.id, answer: option.answer };
  const offer = resumeOffer(detail);
  choice.timer = setTimeout(() => {
    forgetChoice();
    if (detail.demo) { notify(continued({ demo: true })); renderWork(); return; }
    void sendAnswers(choice.id, [question], [optionAnswer(option)], Boolean(offer?.readyAfter([question.id])));
  }, undoTime);
  work.chosen = choice;
  window.addEventListener('beforeunload', warnUnsent);
  renderWork();
  $('#work-choose-undo')?.focus({ preventScroll: true });
}

function undoChoice() {
  forgetChoice();
  renderWork();
  focusQuestion();
  announce('Your answer was not sent.');
}

function useAnswer(control) {
  const say = control.dataset.say || '';
  const field = document.getElementById(control.dataset.for || 'work-answer-inline');
  if (!field) { openAnswer({ say, question: '', earlier: true }); return; }
  field.value = say;
  field.focus();
}

function openNote() {
  const detail = currentDetail();
  if (!detail || work.writeBusy || !canAddContext()) return;
  const dialog = openPloegDialog(noteDialogMarkup(detail, { demo: Boolean(detail.demo || state.bootstrap?.mode === 'demo') }));
  dialog.querySelector('#work-note-text')?.focus();
  dialog.addEventListener('close', () => { if (!work.writeBusy) $('[data-action="work-note-open"]')?.focus(); }, { once: true });
}

function fieldError(form, name, message) {
  const error = form.querySelector(`[data-error-for="${name}"]`);
  const field = form.querySelector(`[name="${name}"]`);
  if (error) { error.textContent = message; error.hidden = !message; }
  if (message) { field?.setAttribute('aria-invalid', 'true'); field?.focus(); } else field?.removeAttribute('aria-invalid');
  return Boolean(message);
}

async function sendWrite(id, path, body, settled, { refused = message => message, sent = () => {} } = {}) {
  work.writeBusy = true;
  renderWork();
  try {
    const result = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/${path}`, { method: 'POST', body: JSON.stringify(body) });
    sent();
    notify(settled(result));
  } catch (error) {
    notify(refused(error.message), true);
  } finally {
    work.writeBusy = false;
    if (visible() && work.detailId === id) {
      await Promise.all([loadOverview({ fresh: true, quiet: true }).catch(() => {}), loadDetail(id, { fresh: true, quiet: true }).catch(() => {})]);
      renderWork();
    }
  }
}

const continued = result => result.demo ? 'This is the demo: nothing was stored, nothing restarted and nothing was spent.' : result.resumed ? `Answered. Ploeg resumed Round ${result.fromRound} with your answer.` : `Answered. Ploeg started the Work Item over from Round ${result.fromRound ?? 1} with your answer.`;

const started = result => result.demo ? continued(result) : 'Answered. The work starts with your answer.';

async function submitAnswer(data, form, event) {
  const id = form.dataset.id;
  const detail = currentDetail();
  const questions = detail ? pendingQuestions(detail) : [];
  for (const question of questions) if (fieldError(form, answerField(question), writeError(data[answerField(question)], answerLimit, 'Type your answer.'))) return;
  if (!id || !questions.length || id !== detail.item.id || work.writeBusy || work.chosen) return;
  const resume = event?.submitter?.value === 'resume' && resumeOffer(detail);
  const answers = questions.map(question => String(data[answerField(question)]).trim());
  form.closest('dialog')?.close();
  if (detail.demo) { notify(continued({ demo: true })); return; }
  await sendAnswers(id, questions, answers, Boolean(resume));
}

async function sendAnswers(id, questions, answers, resume) {
  const commandId = crypto.randomUUID();
  const untyped = questions.find(question => !question.id);
  if (untyped) {
    await sendWrite(id, 'requeue', { commandId, expectedState: 'needs_human', note: answerNote(untyped, answers[questions.indexOf(untyped)]) }, untyped.beforeStart ? started : continued);
    return;
  }
  work.writeBusy = true;
  renderWork();
  for (const [index, question] of questions.entries()) {
    try {
      await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/questions/${encodeURIComponent(question.id)}/answer`, { method: 'POST', body: JSON.stringify({ commandId: `${commandId}-a${index + 1}`, answer: answers[index] }) });
    } catch (error) {
      if (error.code === 'already_answered') continue;
      work.writeBusy = false;
      notify(error.message, true);
      renderWork();
      return;
    }
  }
  work.writeBusy = false;
  await sendWrite(id, 'requeue', { commandId, expectedState: 'needs_human', ...(resume ? { resume: true } : {}) }, continued, { refused: message => `Your answer is stored, but the work did not continue. ${message}` });
}

function resumeDialog(detail, extra = {}) {
  return resumeDialogMarkup(detail, resumeOffer(detail), { demo: Boolean(detail.demo || state.bootstrap?.mode === 'demo'), ...extra });
}

function openResume(control) {
  const detail = currentDetail();
  if (!detail || !answeredNotResumed(detail).length || !resumeOffer(detail)?.ready || work.writeBusy || !canAddContext()) return;
  const dialog = openPloegDialog(resumeDialog(detail));
  dialog.addEventListener('close', () => { (control?.isConnected ? control : $('[data-action="work-resume"]'))?.focus({ preventScroll: true }); }, { once: true });
}

async function submitResume(_data, form) {
  const detail = currentDetail();
  const dialog = form.closest('dialog');
  if (!detail || form.dataset.id !== detail.item.id || !resumeOffer(detail)?.ready) { dialog?.close(); return; }
  if (work.writeBusy) return;
  const id = detail.item.id;
  work.writeBusy = true;
  dialog.innerHTML = resumeDialog(detail, { busy: true });
  try {
    const result = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/requeue`, { method: 'POST', body: JSON.stringify({ commandId: crypto.randomUUID(), expectedState: 'needs_human', resume: true }) });
    work.writeBusy = false;
    dialog.close();
    notify(continued(result));
  } catch (error) {
    work.writeBusy = false;
    dialog.innerHTML = resumeDialog(detail, { error: error.message || 'Ploeg did not answer.' });
    return;
  }
  if (!visible() || work.detailId !== id) return;
  await Promise.all([loadOverview({ fresh: true, quiet: true }).catch(() => {}), loadDetail(id, { fresh: true, quiet: true }).catch(() => {})]);
  renderWork();
  if (!document.activeElement || document.activeElement === document.body) focusTitle();
}

function retryDialog(detail) {
  const entry = { ...detail.item, latestShift: detail.shifts?.[0] ?? detail.item.latestShift ?? null };
  const options = { form: 'work-retry', demo: Boolean(detail.demo || state.bootstrap?.mode === 'demo'), caution: detailReason(detail)?.caution || '' };
  return { entry, markup: extra => retryMarkup(entry, { ...options, ...extra }) };
}

function openRetry(control) {
  const detail = currentDetail();
  if (!detail || !(retryable(detailReason(detail)) || answeredNotResumed(detail).length) || work.writeBusy || !canAddContext()) return;
  const dialog = openPloegDialog(retryDialog(detail).markup());
  dialog.querySelector('#loop-retry-note')?.focus();
  dialog.addEventListener('close', () => { (control?.isConnected ? control : $('[data-action="work-retry"]'))?.focus({ preventScroll: true }); }, { once: true });
}

function sendBackDialog(detail) {
  const entry = { ...detail.item, latestShift: detail.shifts?.[0] ?? detail.item.latestShift ?? null };
  const number = ploegReview(detail).pullRequestNumber;
  const options = { demo: Boolean(detail.demo || state.bootstrap?.mode === 'demo'), pullRequest: number ? `#${number}` : '', dictation: state.bootstrap?.dictation };
  return { entry, markup: extra => sendBackMarkup(entry, { ...options, ...extra }) };
}

function openSendBack(control, note = '') {
  const detail = currentDetail();
  if (!detail || !canSendBack(detail, { canWrite: canAddContext() }) || work.writeBusy) return;
  const dialog = openPloegDialog(sendBackDialog(detail).markup({ note }));
  dialog.querySelector('#work-send-back-note')?.focus();
  dialog.addEventListener('close', () => { (control?.isConnected ? control : $('[data-action="work-send-back"]'))?.focus({ preventScroll: true }); }, { once: true });
}

/** Opens Start work with what undoes the merged change on this page, with the cursor where the person says why. */
function openUndo() {
  const start = undoStart(currentDetail());
  if (!start) return;
  const { title, brief, ...where } = start;
  startWorkFrom({ title, brief, where });
  const text = $('#start-work-brief');
  text?.setSelectionRange(brief.indexOf('\n'), brief.indexOf('\n'));
}

function openSendBackLater(control) {
  const changes = laterChanges(work.lookFirst?.id === work.detailId ? work.lookFirst : null);
  if (changes.length) openSendBack(control, laterChangesNote(changes));
}

function openSendBackUnlike(control) {
  const changes = unlikeTheTask(work.wording?.id === work.detailId ? work.wording : null);
  if (changes.length) openSendBack(control, unlikeTheTaskNote(changes));
}

function openSendBackUnseen(control) {
  const criteria = notSeenWorking(work.changeProof?.id === work.detailId ? work.changeProof : null);
  if (criteria.length) openSendBack(control, notSeenWorkingNote(criteria));
}

function submitSendBack(data, form) {
  const detail = currentDetail();
  if (detail && data.id === detail.item.id && !String(data.note || '').trim()) {
    const dialog = form.closest('dialog');
    dialog.innerHTML = sendBackDialog(detail).markup({ missing: 'Write what is not right yet. The agents have nothing else to go on.' });
    dialog.querySelector('#work-send-back-note')?.focus();
    return;
  }
  return requeueFrom(data, form, { dialogOf: sendBackDialog, field: '#work-send-back-note', notice: sendBackNotice });
}

const submitRetry = (data, form) => requeueFrom(data, form, { dialogOf: retryDialog, field: '#loop-retry-note', notice: retryNotice });

async function requeueFrom(data, form, { dialogOf, field: noteField, notice }) {
  const detail = currentDetail();
  const dialog = form.closest('dialog');
  if (!detail || data.id !== detail.item.id) { dialog?.close(); return; }
  if (work.writeBusy) return;
  const id = detail.item.id;
  const { entry, markup } = dialogOf(detail);
  const note = String(data.note || '').trim();
  work.writeBusy = true;
  dialog.innerHTML = markup({ busy: true });
  let result;
  try {
    result = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/requeue`, { method: 'POST', body: JSON.stringify({ commandId: crypto.randomUUID(), expectedState: detail.item.state, ...(note ? { note } : {}) }) });
  } catch (error) {
    work.writeBusy = false;
    dialog.innerHTML = markup({ error: error.message || 'Ploeg did not answer.' });
    const field = dialog.querySelector(noteField);
    if (field) { field.value = note; field.focus(); }
    return;
  }
  work.writeBusy = false;
  dialog.close();
  notify(notice(entry, result));
  if (!visible() || work.detailId !== id) return;
  await Promise.all([loadOverview({ fresh: true, quiet: true }).catch(() => {}), loadDetail(id, { fresh: true, quiet: true }).catch(() => {})]);
  renderWork();
  if (!document.activeElement || document.activeElement === document.body) focusTitle();
}

async function submitNote(data, form) {
  const id = form.dataset.id;
  const detail = currentDetail();
  if (fieldError(form, 'text', writeError(data.text, noteLimit, 'Type the note.'))) return;
  if (!id || !detail || id !== detail.item.id || work.writeBusy) return;
  form.closest('dialog')?.close();
  const open = (detail.shifts || []).find(shift => !shift.closedAt);
  await sendWrite(id, 'notes', { commandId: crypto.randomUUID(), text: String(data.text).trim(), ...(open?.id ? { expectedShiftId: String(open.id) } : {}) }, result => result.demo ? result.message || 'This is the demo: the note was not stored.' : 'Saved. The next Run of this Work Item reads your note.', { sent: () => clearTyped(form) });
}

function openCorrect() {
  const detail = currentDetail();
  if (!detail || work.writeBusy || !canAddContext()) return;
  const dialog = openPloegDialog(correctDialogMarkup(detail, { dictation: state.bootstrap?.dictation }));
  dialog.querySelector('[name="note"]')?.focus();
  dialog.addEventListener('close', () => { if (!work.writeBusy) $('[data-action="work-correct-open"]')?.focus(); }, { once: true });
}

async function submitCorrect(data, form) {
  const id = form.dataset.id;
  if (fieldError(form, 'note', correctionProblem(data.note)) || !id || work.writeBusy) return;
  const send = form.querySelector('[type="submit"]');
  work.writeBusy = true;
  send.disabled = true;
  try {
    const result = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/correction`, { method: 'POST', body: JSON.stringify({ note: String(data.note).trim() }) });
    form.closest('dialog')?.close();
    notify(result.demo ? 'This is the demo: no agent runs, so nothing stopped.' : 'Sent. The agent stops at its next safe point and a fresh one goes on with your words.');
  } catch (error) {
    fieldError(form, 'note', error.message);
  } finally {
    work.writeBusy = false;
    send.disabled = false;
    if (visible() && work.detailId === id && !form.closest('dialog')?.open) {
      await loadDetail(id, { fresh: true, quiet: true }).catch(() => {});
      renderWork();
    }
  }
}

function openTakeControl() {
  const detail = currentDetail();
  const user = state.bootstrap?.user;
  const offer = detail && user ? takeControlOffer(detail, { id: user.id, role: user.role }) : null;
  if (!offer?.enabled || work.takeOverBusy) return;
  const dialog = openPloegDialog(takeControlDialogMarkup(detail, offer));
  dialog.querySelector('[data-action="close-dialog"].button')?.focus();
  dialog.addEventListener('close', () => { if (!work.takeOverBusy) $('[data-action="work-take-control"]')?.focus(); }, { once: true });
}

async function sendTakeOver(id, path, body, settled) {
  work.takeOverBusy = true;
  work.takeOverResult = null;
  renderWork();
  try {
    const result = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/${path}`, { method: 'POST', body: JSON.stringify(body) });
    work.takeOverResult = { id };
    notify(settled(result));
  } catch (error) {
    work.takeOverResult = { id, error: error.message };
    notify(error.message, true);
  } finally {
    work.takeOverBusy = false;
    if (visible() && work.detailId === id) {
      await Promise.all([loadOverview({ fresh: true, quiet: true }).catch(() => {}), loadDetail(id, { fresh: true, quiet: true }).catch(() => {})]);
      renderWork();
    }
  }
}

async function submitTakeControl(_data, form) {
  const id = form.dataset.id;
  form.closest('dialog')?.close();
  if (!id || work.takeOverBusy) return;
  await sendTakeOver(id, 'take-over', { commandId: crypto.randomUUID(), ...(form.dataset.shift ? { expectedShiftId: form.dataset.shift } : {}), ...(form.dataset.actFor ? { actFor: form.dataset.actFor } : {}) }, result => result.takeOver?.replayed ? 'Ploeg had already asked the Run to stop.' : 'Asked. The Run stops at its next safe point, then the Work Item waits for you.');
}

async function submitHandBack(data, form) {
  const id = form.dataset.id;
  const note = String(data.note ?? '').trim();
  if (fieldError(form, 'note', note.length > 4096 ? 'A note is at most 4096 characters.' : '')) return;
  if (!id || work.takeOverBusy) return;
  await sendTakeOver(id, 'hand-back', { commandId: crypto.randomUUID(), ...(note ? { note } : {}) }, result => result.demo ? 'This is the demo: nothing restarted.' : `Handed back. Ploeg resumes Round ${result.fromRound} on the same branch.`);
}

function openChooseVersion(control) {
  const markup = chooseVersionDialog(work.versions?.id === work.detailId ? work.versions.data : null, control.dataset.id);
  if (markup) openPloegDialog(markup).querySelector('[type="submit"]')?.focus();
}

async function submitChooseVersion(_data, form) {
  const id = form.dataset.id, from = work.detailId;
  if (!id || work.writeBusy) return;
  const send = form.querySelector('[type="submit"]');
  work.writeBusy = true;
  send.disabled = true;
  try {
    const { choice } = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}/choose`, { method: 'POST', body: JSON.stringify({ commandId: crypto.randomUUID() }) });
    const { text, problem = false } = chosenNotice(choice);
    form.closest('dialog')?.close();
    notify(text, problem);
  } catch (error) {
    form.closest('dialog')?.close();
    notify(error.message, true);
    if (visible() && work.detailId === from) await rereadVersions(from);
    return;
  } finally {
    work.writeBusy = false;
  }
  if (!visible() || work.detailId !== from) return;
  if (from !== id) location.hash = `work/${encodeURIComponent(id)}`;
  else await rereadVersions(from);
}

async function rereadVersions(id) {
  await Promise.all([loadOverview({ fresh: true, quiet: true }).catch(() => {}), loadDetail(id, { fresh: true, quiet: true }).catch(() => {})]);
  renderWork();
}

function traceData() {
  return work.trace?.id === work.detailId ? work.trace.data : null;
}

function openTraceStep(step, target, bug) {
  const trace = traceData();
  if (!trace || !target) return;
  openPloegDialog(stepDialogMarkup(step, target, { bug, viewer: trace.viewer, demo: trace.demo }));
}

function traceBug() {
  const item = state.ploegDetail?.item;
  return item && item.id === work.detailId ? { workItemId: item.id, title: item.title || `Work Item ${item.id}` } : null;
}

function openPropose(button) {
  const candidate = traceData()?.candidates?.candidates.find(entry => entry.card.workItemId === button.dataset.card);
  openTraceStep('propose', candidate, traceBug());
}

function openEvolved(button) {
  const trace = traceData();
  if (!trace) return;
  const crack = trace.cracks.find(entry => entry.id === button.dataset.crack);
  const candidate = trace.candidates?.candidates.find(entry => entry.card.workItemId === button.dataset.card);
  const bug = crack ? crack.bug : traceBug();
  const title = crack?.card.title || candidate?.card.title || '';
  openTraceStep('evolved', { card: button.dataset.card, bug: button.dataset.bug, crack: button.dataset.crack, title }, bug ? { workItemId: bug.workItemId, title: bug.title } : null);
}

function openCrackStep(step) {
  return button => {
    const crack = traceData()?.cracks.find(entry => entry.id === button.dataset.id);
    openTraceStep(step, crack, crack ? { workItemId: crack.bug.workItemId, title: crack.bug.title } : null);
  };
}

async function submitTraceStep(data, form) {
  const step = form.dataset.step;
  const { body, errors } = stepRequest(step, data);
  for (const element of form.querySelectorAll('[data-error-for]')) { element.hidden = true; element.textContent = ''; }
  for (const element of form.querySelectorAll('[aria-invalid]')) element.removeAttribute('aria-invalid');
  const invalid = Object.keys(errors);
  if (invalid.length) {
    for (const key of invalid) {
      const element = form.querySelector(`[data-error-for="${CSS.escape(key)}"]`);
      if (element) { element.textContent = errors[key]; element.hidden = false; }
      for (const control of form.querySelectorAll(`[name="${CSS.escape(key)}"]`)) control.setAttribute('aria-invalid', 'true');
    }
    form.querySelector(`[name="${CSS.escape(invalid[0])}"]`)?.focus();
    return;
  }
  const id = work.detailId;
  if (!id) return;
  let path;
  if (step === 'propose') path = `/api/ploeg/work-items/${encodeURIComponent(form.dataset.bug || id)}/cracks`;
  else if (step === 'evolved') path = `/api/ploeg/work-items/${encodeURIComponent(form.dataset.bug || id)}/evolved`;
  else path = `/api/ploeg/work-items/${encodeURIComponent(id)}/cracks/${encodeURIComponent(form.dataset.id)}/${step}`;
  if (step === 'propose' || step === 'evolved') body.card = form.dataset.id;
  form.closest('dialog')?.close();
  work.traceBusy = true;
  work.traceResult = null;
  renderWork();
  try {
    const result = await api(path, { method: 'POST', body: JSON.stringify(body) });
    work.traceResult = { id, ...stepOutcome(step, result) };
    notify(work.traceResult.title);
  } catch (error) {
    work.traceResult = { id, tone: 'danger', title: 'Ploeg did not record this step', text: error.message };
    notify(error.message, true);
  } finally {
    work.traceBusy = false;
    if (visible() && work.detailId === id) {
      await Promise.all([loadTrace(id, { fresh: true }), loadCard(id, { fresh: true }), loadStream(id, { fresh: true })]);
      renderWork();
      $('#work-trace-result')?.focus();
    }
  }
}

function toggleBrief() {
  const id = work.detailId;
  if (!id) return;
  if (work.briefOpen.has(id)) work.briefOpen.delete(id); else work.briefOpen.add(id);
  renderWork();
  $('[data-action="work-brief"]')?.focus();
}

function motion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

function jumpToRun(button) {
  const run = document.getElementById(`work-run-${button.dataset.id}`);
  if (!run) return;
  openRun(run);
  run.scrollIntoView({ block: 'start', behavior: motion() });
  run.querySelector('summary')?.focus({ preventScroll: true });
}

function closeMoreMenu(event) {
  for (const menu of document.querySelectorAll('#app .wp-more[open]')) if (!menu.contains(event.target) || event.target.closest('button')) menu.open = false;
}

function jumpToSection(button) {
  const section = document.getElementById(button.dataset.id) ?? (button.dataset.id === 'work-activity' ? document.getElementById('work-log') : null);
  if (!section) return;
  if (section.tagName === 'DETAILS') section.open = true;
  section.setAttribute('tabindex', '-1');
  section.scrollIntoView({ block: 'start', behavior: motion() });
  section.focus({ preventScroll: true });
}

function openLinkOut() {
  const detail = state.ploegDetail;
  if (!detail || detail.item.id !== work.detailId) return false;
  const link = document.querySelector('.work-detail [data-link-out="pr"][href]') || document.querySelector('.work-detail [data-link-out="tracker"][href]');
  const url = link && safeUrl(link.href);
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}

function openSibling(rows, step) {
  const selected = rows.findIndex(row => row.dataset.id === String(work.detailId));
  const next = rows[selected === -1 ? 0 : selected + step];
  if (!next?.href) return false;
  location.hash = new URL(next.href).hash;
  return true;
}

function moveRow(step) {
  const rows = [...document.querySelectorAll('.work-list-pane [data-work-row]')];
  if (!rows.length) return false;
  if (work.detailId) return openSibling(rows, step);
  const current = rows.indexOf(document.activeElement);
  const selected = rows.findIndex(row => row.getAttribute('aria-current') === 'true');
  const from = current !== -1 ? current : selected;
  const next = from === -1 ? 0 : Math.min(rows.length - 1, Math.max(0, from + step));
  rows[next].focus();
  rows[next].scrollIntoView({ block: 'nearest' });
  return true;
}

function workKeys(event) {
  if (state.view !== 'work' || event.defaultPrevented) return false;
  if (event.key === 'Escape') {
    if (!work.detailId || document.querySelector('dialog[open]') || document.querySelector('details[data-menu][open]') || isTyping(event.target)) return false;
    event.preventDefault();
    closeDetail();
    return true;
  }
  if (!['j', 'k', 'o'].includes(event.key) || !singleKeyAllowed(event)) return false;
  if (event.key === 'o') { if (!openLinkOut()) return false; event.preventDefault(); return true; }
  if (!moveRow(event.key === 'j' ? 1 : -1)) return false;
  event.preventDefault();
  return true;
}

/**
 * Work: the Work Items of one Team or all Teams by lane (`#work?lane=&team=`, the Team remembered per browser),
 * and one Work Item's decision, evidence and history (`#work/<id>`), full width in place of the list. Refreshes
 * every 30 s while on screen without dropping pages loaded with Load more. `j`/`k` move between rows, or open the
 * next or previous Work Item while one is open, `o` opens
 * the pull request or tracker task, Esc closes.
 */
export default {
  id: 'work',
  match: hash => { if (hash === 'work') return {}; const item = itemPath.exec(hash); return item ? { id: item[1] } : null; },
  enter: enterWork,
  render: renderWork,
  actions: {
    'ploeg-refresh': () => state.ploegLoading || work.refreshing ? null : Promise.all([loadOverview({ fresh: true, quiet: Boolean(state.ploeg?.available), spinner: true }).catch(error => notify(error.message, true)), work.detailId ? loadDetail(work.detailId, { fresh: true, quiet: Boolean(state.ploegDetail) }).catch(error => notify(error.message, true)) : null]),
    'ploeg-close': () => closeDetail(),
    'ploeg-lane': selectLane,
    'ploeg-more': () => loadMore(),
    'work-detail-retry': () => work.detailId && loadDetail(work.detailId, { fresh: true }),
    'work-copy-link': copyLink,
    'work-copy-run': copyRunLink,
    'work-copy-ref': copyRef,
    'work-checkout': () => openCheckout(),
    'work-agents-window': control => openAgentsWindow(control, state.ploegDetail?.item?.title),
    'work-copy-command': copyCommand,
    'work-open-in': openInApp,
    'work-cancel': () => work.cancelBusy ? null : openCancel(),
    'work-session-close': control => sessionAction(control, 'close-work-item', 'Closed. The Work Item has left Needs you; its session and history stay.'),
    'work-brief': () => toggleBrief(),
    'work-run': jumpToRun,
    'work-agent': showAgent,
    'work-stream-zoom': zoomStream,
    'work-run-logs-retry': retryRunLogs,
    'work-run-log-level': setLogLevel,
    'work-run-log-toggle': toggleLogDisplay,
    'work-run-log-range': setLogRange,
    'work-run-log-clear': clearLogFilters,
    'work-run-log-download': downloadRunLog,
    'work-run-transcript-retry': retryRunTranscript,
    'work-run-judge-wrong': judgeWrong,
    'work-tripwire-verdict': tripwireVerdict,
    'work-course-fine': sayFine,
    'work-section': jumpToSection,
    'work-log-copy': copyLog,
    'work-log-download': downloadLog,
    fold: rememberFold,
    'work-context-add': () => openContext(),
    'work-ask-open': () => openAsk(),
    'work-answer-open': () => { if (!focusQuestion()) openAnswer(); },
    'work-answer-own': () => openAnswer(),
    'work-answer-use': useAnswer,
    'work-choose': chooseAnswer,
    'work-choose-undo': undoChoice,
    'work-resume': control => openResume(control),
    'work-retry': openRetry, 'work-send-back': control => openSendBack(control), 'work-send-back-later': openSendBackLater, 'work-undo': openUndo, 'work-send-back-unlike': openSendBackUnlike, 'work-send-back-unseen': openSendBackUnseen, 'work-film-at': control => playFilmAt(Number(control.dataset.id)), 'work-own-account': linkForWording,
    'work-note-open': () => openNote(),
    'work-correct-open': () => openCorrect(),
    dictate,
    'work-take-control': () => openTakeControl(),
    'work-choose-version': openChooseVersion,
    'work-fire-routine': fireRoutine,
    'work-own-to-cluster': runOnCluster,
    'work-ask-model': askModelAnyway,
    'work-ask-again': askAgain,
    'work-actions-retry': () => { if (work.detailId) { work.actions = null; renderWork(); void loadActions(work.detailId); } },
    'work-actions-export': exportActions,
    'trace-propose': openPropose,
    'trace-evolved': openEvolved,
    'trace-confirm': openCrackStep('confirm'),
    'trace-dispute': openCrackStep('dispute'),
    'trace-resolve': openCrackStep('resolve'),
  },
  forms: { 'trace-step': submitTraceStep, 'work-context': submitContext, 'work-ask': submitAsk, 'work-steer': submitSteer, 'work-answer': submitAnswer, 'work-resume': submitResume, 'work-retry': submitRetry, 'work-send-back': submitSendBack, 'work-note': submitNote, 'work-correct': submitCorrect, 'work-take-control': submitTakeControl, 'work-choose-version': submitChooseVersion, 'work-hand-back': submitHandBack },
  inputs: { '[data-run-log-search]': searchRunLog },
  changes: {
    '#ploeg-team': changeTeam,
    '#app .wp .lv-intent-radio': keepIntent,
    '#app .wp .wp-filter-radio': keepLogFilter,
  },
  keys: [workKeys],
};
