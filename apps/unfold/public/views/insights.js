import { canDecide, insightsWindow, ploegWindows } from '../core/insights.js';
import { openSections } from '../core/folds.js';
import { insightsPage, windowSwitch } from '../screens/insights/page.js';
import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { announce, download, renderHtml } from '../core/dom.js';
import { fetchCostFile } from '../core/cost-file.js';
import { buildHash } from '../core/route.js';
import { live } from '../core/live.js';
import { count, plural } from '../core/format.js';
import { shell } from '../shell.js';
import { enterPloegView, liveRefresh, loadPloegTeams, onPloegReload, ploegFailure, ploegVisible, refreshButton, settle, track } from './ploeg-common.js';

const windows = ploegWindows.map(([id]) => id);

function renderInsights() {
  const view = state.ploegSummary;
  const actions = `${windowSwitch(view.window)}${refreshButton({ busy: view.loading, shown: Boolean(view.data) || !view.error })}`;
  renderHtml(shell(insightsPage({ ...view, open: openSections() }, { mayExport: canDecide(state.bootstrap?.user) }), { title: 'Insights', subtitle: 'What the work brings, what it costs and where it stands.', actions }));
}

const summaryPath = (view, fresh) => `/api/ploeg/summary?window=${encodeURIComponent(view.window)}${fresh ? '&refresh=1' : ''}`;
const economicsPath = (window, fresh) => `/api/ploeg/economics?window=${encodeURIComponent(window)}${fresh ? '&refresh=1' : ''}`;
const courseAlertsPath = (window, fresh) => `/api/ploeg/course-alerts?window=${encodeURIComponent(window)}${fresh ? '&refresh=1' : ''}`;
const deliveriesPath = (window, fresh) => `/api/ploeg/deliveries?window=${encodeURIComponent(window)}${fresh ? '&refresh=1' : ''}`;

async function loadEconomics(fresh) {
  const view = state.ploegSummary;
  const window = view.window;
  const request = (view.economicsRequest || 0) + 1;
  view.economicsRequest = request;
  const current = () => request === view.economicsRequest && window === view.window;
  try {
    const economics = await api(economicsPath(window, fresh));
    if (!current()) return;
    Object.assign(view, { economics, economicsError: null });
  } catch (error) {
    if (!current()) return;
    view.economicsError = ploegFailure(error);
  }
  if (ploegVisible('insights')) renderInsights();
}

async function loadOnboarding(fresh) {
  if (state.bootstrap?.user?.role !== 'admin') return;
  const view = state.ploegSummary;
  try { view.onboarding = await api(`/api/onboarding/clocks${fresh ? '?refresh=1' : ''}`); } catch { return; }
  if (ploegVisible('insights')) renderInsights();
}

async function loadCourseAlerts(fresh) {
  const view = state.ploegSummary;
  const window = view.window;
  let summary;
  try { summary = await api(courseAlertsPath(window, fresh)); } catch { return; }
  if (window !== view.window) return;
  view.courseAlerts = summary;
  if (ploegVisible('insights')) renderInsights();
}

async function loadUptake() {
  if (state.bootstrap?.user?.role !== 'admin' || state.bootstrap.mode === 'demo') return;
  const view = state.ploegSummary;
  const window = view.window;
  try {
    const uptake = await api(`/api/insight/uptake?window=${encodeURIComponent(window)}`);
    if (window !== view.window) return;
    view.uptake = uptake;
  } catch { return; }
  if (ploegVisible('insights')) renderInsights();
}

async function loadDeliveries(fresh) {
  const view = state.ploegSummary;
  const window = view.window;
  const request = (view.deliveriesRequest || 0) + 1;
  view.deliveriesRequest = request;
  const current = () => request === view.deliveriesRequest && window === view.window;
  try {
    const deliveries = await api(deliveriesPath(window, fresh));
    if (!current()) return;
    Object.assign(view, { deliveries, deliveriesError: null });
  } catch (error) {
    if (!current()) return;
    view.deliveriesError = ploegFailure(error);
  }
  if (ploegVisible('insights')) renderInsights();
}

const signature = view => { const { generatedAt, fetchedAt, ...data } = view.data || {}; return JSON.stringify([data, view.error]); };

async function load(fresh) {
  const view = state.ploegSummary;
  const request = ++state.ploegRequest;
  view.loading = true;
  renderInsights();
  void loadEconomics(fresh);
  void loadCourseAlerts(fresh);
  void loadDeliveries(fresh);
  void loadOnboarding(fresh);
  void loadUptake();
  try {
    const data = await api(summaryPath(view, fresh));
    if (request !== state.ploegRequest) return;
    Object.assign(view, { data, error: null, loadedAt: Date.now() });
    live.touch('insights');
  } catch (error) {
    if (request !== state.ploegRequest) return;
    view.error = ploegFailure(error);
  } finally {
    if (request === state.ploegRequest) { view.loading = false; if (ploegVisible('insights')) renderInsights(); }
  }
}

const loadSummary = (fresh = false) => track('insights', load(fresh));

async function poll() {
  const view = state.ploegSummary;
  const request = state.ploegRequest;
  const before = signature(view);
  let data;
  try { data = await api(summaryPath(view, true)); }
  catch (error) {
    if (request !== state.ploegRequest) return settle('insights');
    view.error = ploegFailure(error);
    if (ploegVisible('insights') && signature(view) !== before) renderInsights();
    throw error;
  }
  if (request !== state.ploegRequest) return settle('insights');
  Object.assign(view, { data, error: null, loadedAt: Date.now() });
  if (ploegVisible('insights') && signature(view) !== before) renderInsights();
}

function keepWindowInHash(window) {
  const hash = `#${buildHash('insights', { window: window === insightsWindow ? '' : window })}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

async function enterInsights({ query = {} } = {}) {
  enterPloegView('insights');
  const window = windows.includes(query.window) ? query.window : state.ploegSummary.window || insightsWindow;
  keepWindowInHash(window);
  if (window !== state.ploegSummary.window || state.ploegSummary.data?.window !== window) Object.assign(state.ploegSummary, { data: null, economics: null, economicsError: null, courseAlerts: null, deliveries: null, deliveriesError: null });
  state.ploegSummary.window = window;
  if (state.ploegTeams === null) void loadPloegTeams();
  return await loadSummary();
}

async function selectWindow(button) {
  if (!windows.includes(button.dataset.id) || button.dataset.id === state.ploegSummary.window) return;
  Object.assign(state.ploegSummary, { window: button.dataset.id, data: null, error: null, economics: null, economicsError: null, courseAlerts: null, deliveries: null, deliveriesError: null });
  keepWindowInHash(button.dataset.id);
  await loadSummary();
  const view = state.ploegSummary;
  if (!ploegVisible('insights') || view.window !== button.dataset.id) return;
  const label = ploegWindows.find(([id]) => id === view.window)?.[1] || view.window;
  const finished = view.data?.totals?.runs?.finished;
  announce(view.data ? `Last ${label}: ${typeof finished === 'number' ? `${count(finished)} ${finished === 1 ? 'Run' : 'Runs'} finished` : 'Runs not reported'}, ${plural(view.data.teams?.length || 0, 'Team')}` : `Could not load Insights for the last ${label}`);
}

function selectCostMonth(select) {
  state.ploegSummary.costMonth = select.value;
  renderInsights();
}

async function saveCostFile(link, event) {
  if (event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  const view = state.ploegSummary;
  if (view.costFile?.loading) return;
  const { label } = link.dataset;
  view.costFile = { label, loading: true };
  renderInsights();
  try {
    const { content, type, name, figures } = await fetchCostFile(link.href);
    view.costFile = { label, ...figures };
    download(name, content, type);
  } catch (error) {
    view.costFile = null;
    throw error;
  } finally {
    if (ploegVisible('insights')) renderInsights();
  }
}

onPloegReload('insights', () => loadSummary(true));
live.register('insights', { interval: 60000, refresh: liveRefresh('insights', poll, () => state.ploegSummary.error) });

/** Insights: merge rate, cost per merged Work Item and clean-merge rate for the window (`/api/ploeg/economics`, read on entry, window switch and Refresh), each attempted Work Item's Acceptance and Token Charge base (`/api/ploeg/deliveries`, read with it), what went wrong with running agents (`/api/ploeg/course-alerts`), Run counts and spend per Team for a 24 hour, 7 day (the default) or 30 day window, and Work Items per state right now (`#insights?window=`). Refreshes every minute. */
export default {
  id: 'insights',
  match: hash => hash === 'insights' ? {} : null,
  enter: enterInsights,
  render: renderInsights,
  actions: { 'ploeg-window': selectWindow, 'cost-file': saveCostFile },
  changes: { '#insights-focus-month': selectCostMonth },
};
