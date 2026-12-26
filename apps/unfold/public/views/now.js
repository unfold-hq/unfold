import { nowMarkup, loopMarkup, nextBaseline, shownIds, visibleNow, offersRetry, digestSection, refusedTasks, splitRunning, waitingToRun } from '../now.js';
import { clearNowMarkup, firstRows } from '../live/clear-now.js';
import { openSections } from '../core/folds.js';
import { cancelDialogMarkup, cancelSummary } from '../ploeg.js';
import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { $, renderHtml, announce, notify } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { plural } from '../core/format.js';
import { shell } from '../shell.js';
import { singleKeyAllowed, singleKeysEnabled } from '../core/keys.js';
import { live } from '../core/live.js';
import { brokenConnectionsMarkup } from '../core/broken-connection.js';
import { silentNoticesMarkup } from '../core/silent-notices.js';
import { awayNotice } from '../core/away.js';
import { onStatusSignal } from '../core/status-signal.js';
import { nowPace, restingPace } from '../core/pace.js';
import { prefs } from '../core/prefs.js';
import { applyNowCounts } from '../core/counts.js';
import { loadSnoozes, snooze, snoozeKey, unsnooze } from '../core/snoozes.js';
import { repoName, taskSources } from '../core/lookup.js';
import { enabled, exposed, track } from '../core/flags.js';
import { segmented } from '../core/ui.js';
import { fleetBoard, fleetModel } from '../live/fleet.js';
import { linkedWaitingCard } from '../core/linked-waiting.js';
import { unfinishedCard } from '../core/project-links.js';
import { handedOffCard } from '../core/handed-off.js';
import { answerAlerts, answeredAlerts, offCourseCard, offCourseRuns } from '../core/off-course.js';
import { reportsCard } from '../core/report-desk.js';
import { onReportUpdates } from '../core/report-follow.js';
import { permissionsChangedEvent } from '../core/linked-permissions.js';
import { taskStandings } from '../handoff.js';
import { readStartTasks, startSources } from '../core/start-tasks.js';
import { firstWork, nothingYet, readFirstStep } from '../core/first-steps.js';
import { beginningMarkup, handsOver } from '../core/beginning.js';
import { acceptedPreferences, offerMoment, offerWords, phoneSized, pushOffer, pushOfferMarkup } from '../core/push-offer.js';
import { pushSupported, savedNotices, subscribeBrowser } from './notifications.js';
import { canStartWork, preparedStartsChanged, startWorkButton } from './start-work.js';
import { preparedStartsCard } from '../core/prepared-start.js';
import { guideContext } from './walk.js';
import { onPloegReload } from './ploeg-common.js';
import { currentFacts, readOwnTasks } from './help.js';
import { handedMarkup, handedNotice, labelledTeam, pendingHandoffs, retryMarkup, retryNotice, roomOf, sheetMarkup, startCard, startQueue, suggestedTeam, taskKey } from '../start.js';

const baselineKey = 'unfold.nowSince';
const view = Object.assign(state.now, { summary: { data: null, error: null }, summaryRequest: 0, shown: null, partsAt: 0, since: undefined, caughtUp: false, hiddenAt: null, refreshing: false, keepFocus: false, linked: null, handed: null, prepared: null, unfinished: null, snoozeOpen: null, showSnoozed: false, showOlder: false, openRow: null, showAll: false });

onForget(() => Object.assign(view, { handed: null, prepared: null, unfinished: null, snoozeOpen: null, showSnoozed: false, showOlder: false, openRow: null, showAll: false }));

const beginningWaitMs = 1500;
const beginning = { step: null };
onForget(() => { beginning.step = null; });

async function readBeginning(data) {
  const { acts, hasTasks, starts } = guideContext();
  const { epoch } = state;
  if (!acts || !nothingYet(data)) return;
  const person = { hasTasks, mayStart: starts };
  const step = await readFirstStep({ read: api, ...person }).then(found => found ?? firstWork(person), () => beginning.step);
  if (state.epoch !== epoch) return;
  beginning.step = step;
  if (onNow() && view.data) renderNow();
  if (handsOver(step) && await readOwnTasks() && onNow()) renderNow();
}

const beginningShown = yours => Boolean(beginning.step) && nothingYet(view.data) && !yours;

const offer = { data: null, busy: false };
onForget(() => Object.assign(offer, { data: null, busy: false }));
const notificationsPath = '/api/me/notifications';

const agentsWork = data => Boolean(splitRunning(data).working.length || waitingToRun(data)?.length);
const momentNow = () => offerMoment({ phone: phoneSized(), working: Boolean(view.data) && agentsWork(view.data), waiting: Boolean(view.data?.waiting?.length) });

function offerKind() {
  return pushOffer({ due: Boolean(momentNow()), answered: prefs.get('pushOffer') !== null, data: savedNotices() ?? offer.data, pushReady: pushSupported(), permission: globalThis.Notification?.permission });
}

async function loadOffer() {
  if (state.bootstrap?.mode === 'demo' || !momentNow() || prefs.get('pushOffer') !== null || offer.data) return;
  try { offer.data = await api(notificationsPath); } catch { offer.data = null; return; }
  if (state.view === 'now' && offerKind()) renderNow();
}

function answerOffer(answer, message) {
  prefs.set('pushOffer', answer);
  if (state.view === 'now') renderNow();
  if (message) announce(message);
}

async function acceptOffer() {
  const push = offer.data?.channels?.find(channel => channel.id === 'web-push');
  if (offer.busy || !push?.publicKey) return;
  const words = offerWords[momentNow() ?? 'waiting'];
  offer.busy = true;
  renderNow();
  try {
    const subscribed = await subscribeBrowser(push.publicKey);
    if (!subscribed) { answerOffer('declined'); notify(words.refused, true); return; }
    offer.data = await api(notificationsPath, { method: 'PUT', body: JSON.stringify(acceptedPreferences(subscribed.preferences, subscribed.triggers)) });
    answerOffer('accepted');
    await api(`${notificationsPath}/test`, { method: 'POST', body: '{}' });
    notify(words.accepted);
  } catch (error) { notify(error.message, true); }
  finally { offer.busy = false; if (state.view === 'now') renderNow(); }
}

function declineOffer() {
  answerOffer('declined', 'Not now. Nothing is sent; you can turn notifications on under Settings › Notifications.');
  document.getElementById('page-title')?.focus();
}

function chooseHow() {
  prefs.set('pushOffer', 'accepted');
  location.hash = '#settings/notifications';
}

function readBaseline() {
  try { const saved = JSON.parse(globalThis.sessionStorage?.getItem(baselineKey) ?? 'null'); return saved && typeof saved === 'object' && 'since' in saved ? saved.since : undefined; } catch { return undefined; }
}

function keepBaseline() {
  try { globalThis.sessionStorage?.setItem(baselineKey, JSON.stringify({ since: view.since })); } catch {}
}

function arrive(now = Date.now()) {
  const current = view.since === undefined ? readBaseline() : view.since;
  const since = nextBaseline({ current, lastVisit: prefs.get('lastVisit'), now });
  if (since !== view.since) view.caughtUp = false;
  view.since = since;
  keepBaseline();
}

function markSeen() { prefs.set('lastVisit', new Date().toISOString()); }

const onNow = () => Boolean(state.bootstrap) && state.view === 'now';

function refreshButton() {
  if (!view.data && ['ploeg_unconfigured', 'ploeg_scope'].includes(view.error?.code)) return '';
  if (offersRetry(view)) return '';
  const busy = view.refreshing || (view.loading && !view.data);
  return `<button type="button" class="button secondary icon-only now-refresh" id="now-refresh" data-action="now-refresh" aria-label="Refresh" title="Refresh"${busy ? ' aria-disabled="true" aria-busy="true"' : ''}>${busy ? '<span class="spinner" aria-hidden="true"></span>' : icon('refresh')}</button>`;
}

function focusedTarget() {
  const active = document.activeElement;
  if (!active || active === document.body || active.id || !document.getElementById('main')?.contains(active)) return null;
  const href = active.getAttribute('href');
  return href ? `#main a[href="${CSS.escape(href)}"]` : null;
}

function visible(element) {
  return Boolean(element) && element.getClientRects().length > 0;
}

function restoreFocus(keep) {
  const active = document.activeElement;
  if (active && active !== document.body) return;
  const kept = keep ? document.querySelector(keep) : null;
  if (kept) { kept.focus({ preventScroll: true }); return; }
  if (!view.keepFocus) return;
  const refresh = document.getElementById('now-refresh');
  (visible(refresh) ? refresh : document.getElementById('page-title'))?.focus({ preventScroll: true });
}

function fleetShown() {
  if (!enabled('now.fleet')) return false;
  exposed('now.fleet', { screen: 'now' });
  return prefs.get('nowView') === 'fleet';
}

function modeSwitch(fleet) {
  if (!enabled('now.fleet')) return '';
  return `<span class="now-mode">${segmented({ label: 'Show Now as', action: 'now-mode', items: [{ id: 'desk', label: enabled('now.loop') ? 'Loop' : 'Desk', selected: !fleet }, { id: 'fleet', label: 'Fleet', selected: fleet }] })}</span>`;
}

const start = { lists: new Map(), connections: null, loading: false, loaded: false, handed: [], sheet: null, week: null, weekAt: 0, all: false, include: false };
const teamKey = 'unfold.handoffTeam';
const boardKey = 'unfold.startBoard';

function chosenBoard() {
  try { return globalThis.localStorage?.getItem(boardKey) || ''; } catch { return ''; }
}

function chooseBoard(element) {
  try { globalThis.localStorage?.setItem(boardKey, element.dataset.board || ''); } catch {}
  renderNow();
  document.querySelector(`[data-action="start-board"][data-board="${CSS.escape(element.dataset.board || '')}"]`)?.focus({ preventScroll: true });
}

function toggleStart(element) {
  const key = element.dataset.action === 'start-all' ? 'all' : 'include';
  start[key] = !start[key];
  renderNow();
  document.getElementById(element.dataset.action)?.focus({ preventScroll: true });
}
const weekFor = 5 * 60 * 1000;

function loopShown() {
  if (!enabled('now.loop')) return false;
  exposed('now.loop', { screen: 'now' });
  return true;
}

function clearShown() {
  if (!enabled('now.clear-page')) return false;
  exposed('now.clear-page', { screen: 'now' });
  return true;
}

const startsHere = () => clearShown() || loopShown();

const canStart = () => state.bootstrap?.user?.role !== 'viewer';
const canCancel = () => ['operator', 'admin'].includes(state.bootstrap?.user?.role);

function rememberedTeam(sourceId) {
  try { const saved = JSON.parse(globalThis.localStorage?.getItem(teamKey) ?? 'null'); return saved && typeof saved[sourceId] === 'string' ? saved[sourceId] : ''; } catch { return ''; }
}

function rememberTeam(sourceId, team) {
  try { const saved = JSON.parse(globalThis.localStorage?.getItem(teamKey) ?? 'null'); globalThis.localStorage?.setItem(teamKey, JSON.stringify({ ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}), [sourceId]: team })); } catch {}
}

function startInput(standings) {
  const sources = startSources();
  const lists = sources.map(source => ({ sourceId: source.id, tasks: start.lists.get(source.id)?.tasks || [] }));
  const errors = sources.map(source => start.lists.get(source.id)?.error).filter(Boolean);
  const errorCode = sources.map(source => start.lists.get(source.id)?.code).find(Boolean) || '';
  const failed = sources.length > 0 && errors.length === sources.length;
  const refused = refusedTasks(view.data);
  const queue = !start.loaded || failed ? null : startQueue(lists, standings, start.handed, { sources, connections: start.connections, refused });
  return { queue, sources, error: failed ? errors[0] : '', errorCode: failed ? errorCode : '', room: roomOf(view.data), demo: Boolean(view.data?.demo), board: chosenBoard(), all: start.all, include: start.include, manage: state.bootstrap?.user?.role === 'admin' };
}

const startLane = standings => canStart() ? startCard({ ...startInput(standings), singleKeys: singleKeysEnabled() }) : '';

function snoozeOptions() {
  return { snoozes: state.nowSnoozes ?? [], snoozeOpen: view.snoozeOpen, showSnoozed: view.showSnoozed, showOlder: view.showOlder };
}

function loopContent(yours, asks) {
  const standings = taskStandings(view.data);
  const pending = pendingHandoffs(start.handed, standings);
  start.handed = pending;
  return loopMarkup(view, { yours, asks, grafanaUrl: state.bootstrap?.observability?.grafanaUrl, singleKeys: singleKeysEnabled(), start: view.data ? startLane(standings) : '', handed: handedMarkup(pending, standings), hideQueued: new Set(pending.map(entry => entry.key)), retryHere: canStart(), retryTogether: canStart(), canCancel: canCancel(), sessions: state.sessions, ...snoozeOptions() });
}

function clearContent() {
  const standings = taskStandings(view.data);
  start.handed = pendingHandoffs(start.handed, standings);
  return clearNowMarkup(view, {
    start: view.data && canStart() ? startInput(standings) : null, pending: start.handed, handed: view.handed?.handoffs, linked: view.linked?.sessions, permissions: view.linked?.permissions, prepared: view.prepared, reports: state.reportDesk, unfinished: view.unfinished,
    mayStart: canStartWork(), retryHere: canStart(), retryTogether: canStart(), canCancel: canCancel(), sessions: state.sessions, grafanaUrl: state.bootstrap?.observability?.grafanaUrl, openRow: view.openRow, showAll: view.showAll, sections: openSections(), ...snoozeOptions(),
  });
}

function askingCards(left = '') { return view.data ? `${preparedStartsCard(view.prepared)}${offCourseCard(view.data, { answered: answeredAlerts })}${linkedWaitingCard(view.linked?.sessions, { permissions: view.linked?.permissions })}${reportsCard(state.reportDesk)}${left}` : ''; }

const handedCard = () => view.data ? handedOffCard(view.handed) : '';

function renderNow() {
  if (view.since === undefined) arrive();
  const handOver = state.bootstrap?.user?.role !== 'viewer' && taskSources().some(source => source.executionOwner === 'ploeg');
  const connect = state.bootstrap?.user?.role === 'admin' && !taskSources().length;
  const begins = beginningShown(askingCards() || handedCard());
  const asks = Boolean(askingCards());
  const asking = begins ? '' : askingCards(unfinishedCard(view.unfinished, { mayStart: canStartWork() }));
  const yours = begins ? '' : `${asking}${handedCard()}`;
  const clear = !begins && clearShown();
  const fleet = !begins && !clear && fleetShown();
  const loop = !begins && !clear && !fleet && loopShown();
  const offered = pushOfferMarkup(offerKind(), { moment: momentNow() ?? undefined, busy: offer.busy, administrator: state.bootstrap?.user?.role === 'admin' });
  const content = begins ? beginningMarkup(beginning.step, { practised: prefs.get('practised'), tasks: currentFacts().first?.tasks })
    : clear ? clearContent()
    : fleet && view.data
    ? fleetBoard(fleetModel({ now: view.data, summary: view.summary.data, linked: view.linked?.sessions, permissions: view.linked?.permissions, at: Date.now() }))
    : loop ? loopContent(yours, asks)
    : nowMarkup(view, { yours, asks, reports: state.reportDesk?.waiting ?? 0, practised: Boolean(offered) || prefs.get('practised'), grafanaUrl: state.bootstrap?.observability?.grafanaUrl, singleKeys: singleKeysEnabled(), handOver, connect, retryTogether: canStart(), canCancel: canCancel(), sessions: state.sessions, ...snoozeOptions() });
  const subtitle = begins ? 'What waits on you shows up here once agents work.' : clear ? '' : fleet ? 'Every Team you can read, from the gate to landed.' : loop ? 'Decide, unstick, then start: in that order.' : 'What waits on you, what runs and what finished, across your Teams.';
  const keep = focusedTarget();
  const broken = `${brokenConnectionsMarkup(state.brokenConnections)}${silentNoticesMarkup(state.silence)}${awayNotice(state.silence?.away)}`;
  const offersLast = begins || Boolean(asking || view.data?.waiting?.length || view.data?.refused?.length);
  renderHtml(shell(`${offersLast ? '' : offered}${broken ? `<div class="now-broken-connections">${broken}</div>` : ''}${content}${offersLast ? offered : ''}`, { title: 'Now', subtitle, actions: `${clear ? '' : modeSwitch(fleet)}${refreshButton()}${begins ? '' : startWorkButton()}` }));
  restoreFocus(keep);
}

function switchMode(element) {
  const mode = element.dataset.id;
  if (!prefs.set('nowView', mode)) return;
  track(`now.view_${mode}`);
  renderNow();
  announce(mode === 'fleet' ? 'Showing the fleet' : enabled('now.loop') ? 'Showing the loop' : 'Showing the desk');
  document.querySelector(`[data-action="now-mode"][data-id="${mode}"]`)?.focus({ preventScroll: true });
}

async function endAway() {
  await api('/api/me/notifications/away', { method: 'DELETE' });
  state.silence = { ...state.silence, away: null };
  renderNow();
  notify('Welcome back. You get your notices again.');
}

async function sayFine(element) {
  const { id, run } = element.dataset;
  const called = offCourseRuns(view.data, answeredAlerts).find(entry => String(entry.runId) === run);
  if (!id || !called) return;
  element.disabled = true;
  try {
    await answerAlerts(api, { workItemId: id, runId: run, problems: called.problems.map(entry => entry.problem) });
    applyNowCounts(view.data);
    renderNow();
    announce('Noted: the agent is fine. This alert stays quiet for the rest of its Run.');
    document.getElementById('page-title')?.focus({ preventScroll: true });
  } catch (error) { element.disabled = false; notify(error.message, true); }
}

async function loadSummary(fresh) {
  const request = ++view.summaryRequest;
  let next;
  try { next = { data: await api(`/api/ploeg/summary?window=24h${fresh ? '&refresh=1' : ''}`), error: null }; }
  catch (error) { next = { data: view.summary.data, error: { message: error.message, code: error.code || '' } }; }
  if (request !== view.summaryRequest) return;
  view.summary = next;
  if (onNow() && view.data) renderNow();
}

function announceArrivals(before, after) {
  const grown = after.waiting - before.waiting;
  if (grown > 0) announce(`${plural(grown, 'new Work Item')} ${grown === 1 ? 'waits' : 'wait'} on you. Select Show to list ${grown === 1 ? 'it' : 'them'}.`);
}

async function loadAsks() {
  try { view.asks = await api('/api/asks'); }
  catch (error) { if (!view.asks || view.asks.error) view.asks = { error: error.message || 'Unfold could not list your questions.' }; }
  if (onNow()) renderNow();
}

async function loadLinked() {
  const [sessions, permissions] = await Promise.all([api('/api/linked-sessions').then(answer => answer.sessions || [], () => null), api('/api/linked-permissions').then(answer => answer.requests || [], () => [])]);
  if (sessions) view.linked = { sessions, permissions };
  else if (!view.linked) view.linked = { sessions: [], permissions: [] };
  if (onNow() && view.data) renderNow();
}

async function loadHanded(fresh) {
  try { view.handed = await api(`/api/handoffs${fresh ? '?refresh=1' : ''}`); }
  catch { if (!view.handed) view.handed = { handoffs: [] }; }
  if (onNow() && view.data) renderNow();
}

async function loadPrepared() {
  if (!canStart()) return;
  try { view.prepared = (await api('/api/prepared-starts')).starts; } catch { return; }
  if (onNow() && view.data) renderNow();
}

async function loadUnfinished() {
  if (!canStart()) return;
  try { view.unfinished = await api('/api/client-projects/unfinished'); } catch { return; }
  if (onNow() && view.data) renderNow();
}

onStatusSignal(() => { if (onNow()) renderNow(); });

if (globalThis.window) {
  window.addEventListener(permissionsChangedEvent, () => { if (onNow()) void loadLinked(); });
  window.addEventListener(preparedStartsChanged, () => void loadPrepared());
}

function loadParts(fresh) {
  view.partsAt = Date.now();
  loadSummary(fresh);
  loadAsks();
  loadLinked();
  loadHanded(fresh);
  loadPrepared();
  loadUnfinished();
}

const signature = ({ data, error }) => JSON.stringify([data, error], (key, value) => key === 'fetchedAt' ? undefined : value);

async function loadNow(mode = 'open') {
  const request = ++view.request;
  const fresh = mode === 'manual';
  view.loading = true;
  view.refreshing = mode !== 'live' && Boolean(view.data);
  if (mode !== 'live' && onNow()) renderNow();
  const heldBefore = visibleNow(view.data, view.shown).held;
  const before = signature(view);
  const parts = mode !== 'live' || Date.now() - view.partsAt >= restingPace;
  if (parts) loadParts(fresh);
  try {
    const [data] = await Promise.all([api(`/api/ploeg/now${fresh ? '?refresh=1' : ''}`), loadSnoozes()]);
    if (request !== view.request) return;
    const first = !view.data;
    if (parts || first) {
      const read = readBeginning(data);
      if (first) await Promise.race([read, new Promise(resolve => { setTimeout(resolve, beginningWaitMs); })]);
      if (request !== view.request) return;
    }
    view.data = data;
    view.error = null;
    if (mode !== 'live' || first || !view.shown) view.shown = shownIds(data);
    else announceArrivals(heldBefore, visibleNow(data, view.shown).held);
    applyNowCounts(data);
    void loadOffer();
    live.touch('now');
  } catch (error) {
    if (request !== view.request) return;
    view.error = { message: error.message, code: error.code || '' };
    if (state.bootstrap) applyNowCounts(view.data, error);
    if (mode === 'live') throw error;
  } finally {
    if (request === view.request) {
      view.loading = false;
      view.refreshing = false;
      if (onNow() && (parts || signature(view) !== before)) renderNow();
      view.keepFocus = false;
    }
  }
}

function manualLoad(element) {
  if (view.refreshing || (view.loading && !view.data)) return undefined;
  view.keepFocus = element === document.activeElement || element.contains(document.activeElement);
  return loadNow('manual');
}

function rows() { return [...document.querySelectorAll('[data-now-row]')]; }

function currentRow(list) {
  const active = document.activeElement;
  if (!active) return -1;
  const direct = list.indexOf(active);
  if (direct !== -1) return direct;
  const item = active.closest('li');
  return item ? list.indexOf(item.querySelector('[data-now-row]')) : -1;
}

function openLink(row) {
  const href = row?.dataset.openUrl;
  if (!href) { announce('This row has no pull request or tracker link. Press Enter to open it.'); return; }
  window.open(href, '_blank', 'noopener,noreferrer');
  announce(`Opened the ${row.dataset.openLabel || 'link'} in a new tab`);
}

function nowKeys(event) {
  const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
  if (state.view !== 'now' || !['j', 'k', 'o'].includes(key) || !singleKeyAllowed(event)) return false;
  const list = rows();
  if (!list.length) return false;
  const index = currentRow(list);
  if (key === 'o' && index === -1) return false;
  event.preventDefault();
  if (key === 'o') { openLink(list[index]); return true; }
  const next = key === 'j' ? (index === -1 ? 0 : Math.min(list.length - 1, index + 1)) : Math.max(0, index === -1 ? 0 : index - 1);
  list[next].focus();
  return true;
}

function showNew() {
  const before = view.shown || shownIds(null);
  const held = visibleNow(view.data, view.shown).held;
  view.shown = shownIds(view.data);
  renderNow();
  const total = held.waiting + held.recent;
  announce(total ? `${plural(total, 'new row')} shown` : 'Everything is shown');
  const waiting = (view.data?.waiting || []).find(entry => !before.waiting.has(entry.id));
  const recent = (view.data?.recent || []).find(run => !before.recent.has(run.id));
  const first = waiting ? `now-row-w-${waiting.id}` : recent ? `now-row-f-${recent.id}` : null;
  (first && document.getElementById(first) || document.querySelector('[data-now-row]'))?.focus();
}

function caughtUp() {
  view.since = new Date().toISOString();
  view.caughtUp = true;
  keepBaseline();
  markSeen();
  renderNow();
  announce('Marked as caught up');
  document.getElementById('page-title')?.focus({ preventScroll: true });
}

function jumpToDigest(element) {
  const selector = digestSection(element.dataset.target);
  if (!selector) return;
  const held = visibleNow(view.data, view.shown).held;
  if (held.waiting || held.recent) { view.shown = shownIds(view.data); renderNow(); }
  const section = document.querySelector(selector);
  if (!section) return;
  const first = section.querySelector('[data-now-row][data-unread]') || section.querySelector('[data-now-row]');
  const heading = section.querySelector('h2, h3');
  section.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  if (first) first.focus({ preventScroll: true });
  else if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
}

function leave() { if (onNow()) markSeen(); }

globalThis.addEventListener?.('hashchange', leave);
globalThis.addEventListener?.('pagehide', leave);
globalThis.document?.addEventListener('visibilitychange', () => {
  if (!onNow()) return;
  if (document.visibilityState === 'hidden') { view.hiddenAt = Date.now(); markSeen(); return; }
  const away = view.hiddenAt !== null;
  view.hiddenAt = null;
  if (!away) return;
  const before = view.since;
  arrive();
  if (view.since !== before && view.data) renderNow();
});

async function loadStart() {
  if (!startsHere() || !canStart()) return;
  start.loading = true;
  Object.assign(start, await readStartTasks(start.lists), { loading: false, loaded: true });
  if (onNow()) renderNow();
}

const sheetDialog = () => $('#confirm-dialog');
const sheetTask = sheet => sheet.task || start.lists.get(sheet.sourceId)?.tasks.find(task => String(task.id) === String(sheet.taskId));
const statusPath = (sourceId, taskId, tail) => `/api/task-sources/${encodeURIComponent(sourceId)}/tasks/${encodeURIComponent(taskId)}/${tail}`;

function renderSheet() {
  const sheet = start.sheet;
  const dialog = sheetDialog();
  if (!sheet || !dialog?.open) return;
  const task = sheetTask(sheet);
  const source = taskSources().find(entry => entry.id === sheet.sourceId);
  if (!task || !source) { dialog.close(); return; }
  const focused = dialog.contains(document.activeElement) ? document.activeElement.id : '';
  const team = sheet.team || suggestedTeam(sheet.status?.teams, rememberedTeam(sheet.sourceId), labelledTeam(task));
  dialog.innerHTML = sheetMarkup({ task, source, repository: source.repositoryId ? repoName(source.repositoryId) : '', status: sheet.status, statusError: sheet.statusError, summary: start.week, team, remembered: rememberedTeam(sheet.sourceId), busy: sheet.busy, error: sheet.error, errorCode: sheet.errorCode, room: roomOf(view.data), singleKeys: singleKeysEnabled() });
  const target = (focused && document.getElementById(focused)) || document.querySelector('#sheet-submit:not([disabled])') || dialog.querySelector('[data-action="close-dialog"]');
  target?.focus();
}

async function loadSheet() {
  const sheet = start.sheet;
  if (!sheet) return;
  sheet.statusError = '';
  const week = Date.now() - start.weekAt > weekFor
    ? api('/api/ploeg/summary?window=7d').then(data => { start.week = data; start.weekAt = Date.now(); }).catch(() => {})
    : Promise.resolve();
  const read = sheetTask(sheet)?.titleOnly
    ? api(`/api/task-sources/${encodeURIComponent(sheet.sourceId)}/tasks/${encodeURIComponent(sheet.taskId)}`).then(task => { sheet.task = task; }).catch(() => {})
    : Promise.resolve();
  try { sheet.status = await api(statusPath(sheet.sourceId, sheet.taskId, 'ploeg')); }
  catch (error) { sheet.statusError = error.message || 'Ploeg did not answer.'; }
  await Promise.all([week, read]);
  if (start.sheet === sheet) renderSheet();
}

function openSheet(element) {
  const sheet = { sourceId: element.dataset.source, taskId: element.dataset.task, status: null, statusError: '', team: '', busy: false, error: '', opener: element.id };
  if (!sheetTask(sheet)) return;
  const dialog = sheetDialog();
  if (!dialog || dialog.open) return;
  start.sheet = sheet;
  dialog.className = 'dialog session-dialog sheet-dialog';
  dialog.addEventListener('close', () => { dialog.classList.remove('session-dialog', 'sheet-dialog'); const opener = start.sheet?.opener; start.sheet = null; if (opener) document.getElementById(opener)?.focus({ preventScroll: true }); }, { once: true });
  dialog.showModal();
  renderSheet();
  track('now.start_sheet');
  loadSheet();
}

function chooseTeam(element, event) {
  if (!start.sheet || event.target.name !== 'team') return;
  start.sheet.team = event.target.value;
  renderSheet();
}

async function handOff(data) {
  const sheet = start.sheet;
  const task = sheet && sheetTask(sheet);
  const team = data.team || sheet?.team || suggestedTeam(sheet?.status?.teams, rememberedTeam(sheet?.sourceId), labelledTeam(task));
  if (!sheet || !task || !team || sheet.busy) return;
  sheet.busy = true; sheet.error = ''; sheet.errorCode = '';
  renderSheet();
  try {
    const status = await api(statusPath(sheet.sourceId, task.id, 'handoff'), { method: 'POST', body: JSON.stringify({ team, revision: task.revision }) });
    rememberTeam(sheet.sourceId, team);
    start.handed = [{ key: taskKey(task), sourceId: sheet.sourceId, taskId: String(task.id), title: task.title || `Task ${task.id}`, team, at: Date.now() }, ...start.handed.filter(entry => entry.key !== taskKey(task))];
    sheet.opener = '';
    sheetDialog()?.close();
    track('now.start_handoff');
    notify(handedNotice(team, sheet.status?.teams?.find(entry => entry.id === team)?.assignee, taskSources().find(entry => entry.id === sheet.sourceId)?.provider));
    announce(`Handed to ${team}.`);
    for (const warning of status.warnings || []) notify(warning, true);
    renderNow();
    document.getElementById(`start-take-back-${sheet.sourceId}-${task.id}`)?.focus({ preventScroll: true });
    loadNow('manual');
  } catch (error) {
    sheet.busy = false;
    sheet.error = error.message || 'Ploeg did not answer.';
    sheet.errorCode = error.code || '';
    if (error.status === 409 && error.code === 'task_changed') { await loadStart(); sheet.error = `${sheet.error} The sheet now shows the current version.`; }
    renderSheet();
  }
}

async function takeBack(element) {
  const entry = start.handed.find(item => item.sourceId === element.dataset.source && item.taskId === element.dataset.task);
  if (!entry || entry.busy) return;
  entry.busy = true;
  renderNow();
  try {
    await api(`${statusPath(entry.sourceId, entry.taskId, 'handoff')}?team=${encodeURIComponent(entry.team)}`, { method: 'DELETE' });
    start.handed = start.handed.filter(item => item !== entry);
    track('now.start_take_back');
    notify(`Taken back from ${entry.team}. Nothing was spent.`);
    announce(`Taken back from ${entry.team}.`);
    await Promise.all([loadStart(), loadNow('manual')]);
  } catch (error) {
    entry.busy = false;
    notify(error.message, true);
    renderNow();
  }
}

function openRetry(element) {
  const entry = (view.data?.waiting || []).find(item => String(item.id) === element.dataset.id);
  const dialog = sheetDialog();
  if (!entry || !dialog || dialog.open) return;
  dialog.className = 'dialog session-dialog';
  dialog.innerHTML = retryMarkup(entry, { demo: Boolean(view.data?.demo) });
  dialog.addEventListener('close', () => { dialog.classList.remove('session-dialog'); document.getElementById(element.id)?.focus({ preventScroll: true }); }, { once: true });
  dialog.showModal();
  dialog.querySelector('#loop-retry-note')?.focus();
}

async function retry(data) {
  const entry = (view.data?.waiting || []).find(item => String(item.id) === data.id);
  const dialog = sheetDialog();
  if (!entry) { dialog?.close(); return; }
  const note = String(data.note || '').trim();
  dialog.innerHTML = retryMarkup(entry, { demo: Boolean(view.data?.demo), busy: true });
  try {
    const result = await api(`/api/ploeg/work-items/${encodeURIComponent(entry.id)}/requeue`, { method: 'POST', body: JSON.stringify({ commandId: crypto.randomUUID(), expectedState: entry.state, ...(note ? { note } : {}) }) });
    dialog.close();
    track('now.loop_retry');
    notify(retryNotice(entry, result));
    loadNow('manual');
  } catch (error) {
    dialog.innerHTML = retryMarkup(entry, { demo: Boolean(view.data?.demo), error: error.message || 'Ploeg did not answer.' });
    const field = dialog.querySelector('#loop-retry-note');
    if (field) field.value = note;
  }
}

const cancelling = new Set();

async function openCancel(element) {
  const id = element.dataset.id;
  const entry = (view.data?.waiting || []).find(item => String(item.id) === id);
  const dialog = sheetDialog();
  if (!entry || !dialog || dialog.open || !canCancel() || cancelling.has(id)) return;
  cancelling.add(id);
  element.setAttribute('aria-busy', 'true');
  let detail;
  try { detail = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}?refresh=1`); }
  catch (error) { notify(error.message || 'Ploeg did not answer.', true); return; }
  finally { cancelling.delete(id); element.removeAttribute('aria-busy'); }
  if (dialog.open || !onNow()) return;
  const demo = Boolean(detail.demo || view.data?.demo || state.bootstrap?.mode === 'demo');
  const previousClass = dialog.className;
  dialog.className = 'dialog work-cancel-dialog';
  dialog.innerHTML = cancelDialogMarkup(detail, { demo });
  dialog.returnValue = '';
  dialog.addEventListener('close', () => {
    dialog.className = previousClass;
    if (dialog.returnValue === 'cancel' && !demo) void submitCancel(entry);
    else document.getElementById(element.id)?.focus({ preventScroll: true });
  }, { once: true });
  dialog.showModal();
}

async function submitCancel(entry) {
  try {
    const result = await api(`/api/ploeg/work-items/${encodeURIComponent(entry.id)}/cancel`, { method: 'POST', body: '{}' });
    track('now.cancel');
    const summary = cancelSummary(result);
    notify(`“${entry.title || `Work Item ${entry.id}`}”: ${summary.title}`);
    announce(summary.title);
  } catch (error) {
    notify(error.message || 'Ploeg did not cancel this Work Item.', true);
  }
  await loadNow('manual');
}

function snoozeTarget(element) {
  const kind = element.dataset.target === 'task' ? 'task' : 'work';
  const list = kind === 'task' ? view.data?.refused : view.data?.waiting;
  const entry = (Array.isArray(list) ? list : []).find(item => snoozeKey(item, kind) === element.dataset.key);
  return entry ? { entry, kind, title: kind === 'task' ? entry.title || `Task ${entry.externalId}` : entry.title || `Work Item ${entry.id}` } : null;
}

function focusAfterSnooze(key) {
  const rows = [...document.querySelectorAll('[data-action="now-snooze-menu"]')];
  const next = rows.find(row => row.dataset.key !== key);
  (next || document.getElementById('now-snoozed-toggle') || document.getElementById('page-title'))?.focus({ preventScroll: true });
}

function toggleSnoozeMenu(element) {
  const key = element.dataset.key;
  view.snoozeOpen = view.snoozeOpen === key ? null : key;
  renderNow();
  const target = view.snoozeOpen ? document.querySelector(`[data-action="now-snooze"][data-key="${CSS.escape(key)}"]`) : document.querySelector(`[data-action="now-snooze-menu"][data-key="${CSS.escape(key)}"]`);
  target?.focus({ preventScroll: true });
}

const untilText = { '1d': 'for a day', '1w': 'for a week', change: 'until it changes' };

async function setAside(element, kind) {
  const found = snoozeTarget(element);
  if (!found) return;
  const until = kind === 'dismiss' ? 'change' : element.dataset.until;
  try {
    const answer = await snooze(found.entry, found.kind, until, kind);
    view.snoozeOpen = null;
    applyNowCounts(view.data);
    renderNow();
    track(kind === 'dismiss' ? 'now.dismiss' : 'now.snooze');
    const done = kind === 'dismiss' ? `Dismissed “${found.title}” until it changes.` : `Snoozed “${found.title}” ${untilText[until] || ''}; it comes back sooner if it changes.`;
    announce(`${done} Only your Now changed.${answer.demo ? ' This is the demo: nothing was written outside Unfold.' : ''}`);
    focusAfterSnooze(element.dataset.key);
  } catch (error) { notify(error.message || 'Unfold could not snooze this.', true); }
}

async function endSnooze(element) {
  const key = element.dataset.key;
  try {
    await unsnooze(key);
    applyNowCounts(view.data);
    if (!(state.nowSnoozes || []).length) view.showSnoozed = false;
    renderNow();
    track('now.unsnooze');
    announce('Unsnoozed. It shows on your Now again.');
    (document.querySelector('[data-action="now-unsnooze"]') || document.querySelector(`[data-action="now-snooze-menu"][data-key="${CSS.escape(key)}"]`) || document.getElementById('page-title'))?.focus({ preventScroll: true });
  } catch (error) { notify(error.message || 'Unfold could not unsnooze this.', true); }
}

function toggleQuiet(element, field) {
  view[field] = !view[field];
  renderNow();
  document.getElementById(element.id)?.focus({ preventScroll: true });
}

function openRow(element) {
  view.openRow = view.openRow === element.dataset.key ? null : element.dataset.key;
  view.snoozeOpen = null;
  renderNow();
  document.getElementById(element.id)?.focus({ preventScroll: true });
}

function showRest(element) {
  view.showAll = !view.showAll;
  renderNow();
  const next = view.showAll ? document.querySelectorAll('.nc-list[aria-labelledby="now-clear-head"] [data-now-row]')[firstRows] : null;
  (next || document.getElementById(element.id))?.focus({ preventScroll: Boolean(next) });
}

function snoozeKeys(event) {
  if (state.view !== 'now' || event.key !== 'Escape' || !view.snoozeOpen) return false;
  const key = view.snoozeOpen;
  event.preventDefault();
  view.snoozeOpen = null;
  renderNow();
  document.querySelector(`[data-action="now-snooze-menu"][data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  return true;
}

function startKeys(event) {
  const key = typeof event.key === 'string' ? event.key : '';
  const dialog = sheetDialog();
  if (start.sheet && dialog?.open && /^[1-9]$/.test(key) && singleKeysEnabled() && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const radio = dialog.querySelectorAll('input[name="team"]:not([disabled])')[Number(key) - 1];
    if (!radio) return false;
    event.preventDefault();
    radio.checked = true;
    start.sheet.team = radio.value;
    renderSheet();
    return true;
  }
  if (state.view !== 'now' || key !== 'h' || !singleKeyAllowed(event) || !startsHere()) return false;
  const focused = document.activeElement?.closest?.('[data-action="start-open"]');
  const row = focused || document.querySelector('[data-action="start-open"]');
  if (!row) return false;
  event.preventDefault();
  openSheet(row);
  return true;
}

onReportUpdates(() => { if (onNow() && view.data) renderNow(); });
onPloegReload('now', () => loadNow('manual'));

live.register('now', { interval: () => nowPace(view.data), refresh: () => loadNow('live') });

/** The Now page: the "Since you were away" digest, what waits on you, what runs now and what finished recently, across every Team you can read. `j`/`k` move between rows, Enter opens one and `o` opens its pull request or task. Refreshes every 30 seconds and holds new rows behind an "N new" button. */
export default {
  id: 'now',
  match: hash => hash === 'now' ? {} : null,
  load: () => { arrive(); loadStart(); void loadOffer(); return loadNow('open'); },
  render: renderNow,
  actions: {
    'now-retry': manualLoad,
    'now-refresh': element => { loadStart(); return manualLoad(element); },
    'now-show-new': showNew,
    'now-caught-up': caughtUp,
    'now-course-fine': sayFine,
    'now-digest-jump': jumpToDigest,
    'now-mode': switchMode,
    'now-push-accept': acceptOffer,
    'now-push-dismiss': declineOffer,
    'now-push-settings': chooseHow,
    'start-open': openSheet,
    'start-reload': () => loadStart(),
    'start-sheet-retry': () => { if (start.sheet) { start.sheet.status = null; renderSheet(); loadSheet(); } },
    'start-take-back': takeBack,
    'loop-retry': openRetry,
    'now-cancel': openCancel,
    'start-board': chooseBoard,
    'now-snooze-menu': toggleSnoozeMenu,
    'now-snooze': element => setAside(element, 'snooze'),
    'now-dismiss': element => setAside(element, 'dismiss'),
    'now-unsnooze': endSnooze,
    'now-away-end': endAway,
    'now-open-row': openRow,
    'now-show-rest': showRest,
    'now-snoozed-toggle': element => toggleQuiet(element, 'showSnoozed'),
    'now-older-toggle': element => toggleQuiet(element, 'showOlder'),
    'start-all': toggleStart,
    'start-include': toggleStart,
  },
  forms: { 'start-handoff': handOff, 'loop-retry': retry },
  changes: { '[data-form="start-handoff"]': chooseTeam },
  keys: [snoozeKeys, nowKeys, startKeys],
};
