import { freshRuns, mergeRuns, runFilter, runsMarkup } from '../ploeg-activity.js';
import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { announce, renderHtml } from '../core/dom.js';
import { buildHash } from '../core/route.js';
import { runOutcomes, runStates } from '../core/states.js';
import { plural } from '../core/format.js';
import { live } from '../core/live.js';
import { shell } from '../shell.js';
import { onCountsChange } from '../core/counts.js';
import { autoPages, listStart, reachesEnd, reachesStart, runInRange, runSpan, topCursor } from '../controls/range-filter.js';
import { listRangeControl } from './time-range-control.js';
import { editing, enterPloegView, liveRefresh, loadPloegTeams, onPloegReload, ploegFailure, ploegHelpers, ploegVisible, refreshButton, settle, track } from './ploeg-common.js';

let range = null;
const unfolded = new Set();

function renderRuns() {
  const view = state.ploegRuns;
  const actions = refreshButton({ busy: view.mode === 'reset' || view.mode === 'refresh', shown: Boolean(view.runs) || !view.error });
  const shown = { ...view, stopped: state.stoppedWork, unfolded, ...(range ? { range: range.resolved(), rangeControl: range.markup(), rangeFilling: view.filling } : {}) };
  renderHtml(shell(runsMarkup(shown, state.ploegTeams || [], ploegHelpers()), { title: 'Runs', subtitle: 'Each Run is one Role working once on a Work Item. Running work first, then newest.', actions }));
}

function query(view, { before = view.until ? topCursor(view.runs) : null, fresh } = {}) {
  const params = new URLSearchParams(Object.entries(runFilter(view.filter)).filter(([key, value]) => value && key !== 'since'));
  if (before) params.set('before', before);
  else if (view.until) params.set('until', view.until);
  if (fresh) params.set('refresh', '1');
  return params;
}

const signature = view => JSON.stringify([view.runs, view.nextBefore, view.demo, view.error]);

async function load(mode) {
  const view = state.ploegRuns;
  const request = ++state.ploegRequest;
  view.mode = mode;
  view.loading = true;
  if (mode === 'reset') Object.assign(view, { runs: null, nextBefore: null, error: null, until: listStart(range?.resolved(), Date.now()) });
  renderRuns();
  try {
    const page = await api(`/api/ploeg/runs?${query(view, { fresh: mode === 'refresh' })}`);
    if (request !== state.ploegRequest) return;
    Object.assign(view, mode === 'refresh' ? freshRuns(view, page) : { runs: page.runs, nextBefore: page.nextBefore }, { demo: page.demo, error: null, loadedAt: Date.now() });
    live.touch('runs');
  } catch (error) {
    if (request !== state.ploegRequest) return;
    view.error = ploegFailure(error);
  } finally {
    if (request === state.ploegRequest) { view.mode = null; view.loading = false; if (ploegVisible('runs')) renderRuns(); }
  }
}

const loadRuns = mode => track('runs', load(mode));

async function loadOlder() {
  const view = state.ploegRuns;
  if (view.mode || !view.nextBefore) return;
  const request = state.ploegRequest;
  view.mode = 'older';
  view.loading = true;
  renderRuns();
  try {
    const page = await api(`/api/ploeg/runs?${query(view, { before: view.nextBefore })}`);
    if (request !== state.ploegRequest) return;
    Object.assign(view, { runs: mergeRuns(view.runs, page.runs), nextBefore: page.nextBefore, error: null });
  } catch (error) {
    if (request !== state.ploegRequest) return;
    view.error = ploegFailure(error);
  } finally {
    if (request === state.ploegRequest) { view.mode = null; view.loading = false; if (ploegVisible('runs')) renderRuns(); }
  }
}

async function poll() {
  const view = state.ploegRuns;
  const request = state.ploegRequest;
  const before = signature(view);
  let page;
  try { page = await api(`/api/ploeg/runs?${query(view, { fresh: true })}`); }
  catch (error) {
    if (request !== state.ploegRequest) return settle('runs');
    view.error = ploegFailure(error);
    if (ploegVisible('runs') && signature(view) !== before) renderRuns();
    throw error;
  }
  if (request !== state.ploegRequest) return settle('runs');
  Object.assign(view, freshRuns(view, page), { demo: page.demo, error: null, loadedAt: Date.now() });
  const running = view.runs.some(run => run.state === 'running');
  if (ploegVisible('runs') && (signature(view) !== before || (running && !editing()))) renderRuns();
}

function toggleFold(button) {
  const id = button?.dataset.workItem;
  if (!id) return;
  if (unfolded.has(id)) unfolded.delete(id); else unfolded.add(id);
  renderRuns();
}

function keepInHash() {
  history.replaceState(null, '', `#${buildHash('runs', { ...state.ploegRuns.filter, ...range?.query() })}`);
}

async function fillRange() {
  const view = state.ploegRuns;
  const request = state.ploegRequest;
  view.filling = true;
  try {
    for (let pages = 0; pages < autoPages; pages++) {
      const resolved = range?.resolved();
      if (!resolved || !view.runs || !view.nextBefore || request !== state.ploegRequest || reachesStart(view.runs, runStart, resolved, Boolean(view.nextBefore))) break;
      const cursor = view.nextBefore;
      await loadOlder();
      if (view.nextBefore === cursor) break;
    }
  } finally {
    view.filling = false;
    if (ploegVisible('runs')) renderRuns();
  }
}

const runStart = run => runSpan(run, Date.now()).start;

async function changeRange() {
  keepInHash();
  const view = state.ploegRuns;
  const resolved = range?.resolved();
  if (resolved && !reachesEnd(view.runs, view.until, runStart, resolved, Boolean(view.nextBefore), Date.now())) await loadRuns('reset');
  else renderRuns();
  await fillRange();
  if (ploegVisible('runs') && view.runs && resolved) announce(`${plural(view.runs.filter(run => runInRange(run, resolved, Date.now())).length, 'Run')} in this time range`);
}

async function filterRuns(field, element) {
  state.ploegRuns.filter = runFilter({ ...state.ploegRuns.filter, [field]: element.value, since: field === 'state' ? '' : state.ploegRuns.filter.since });
  keepInHash();
  const loading = loadRuns('reset').then(fillRange);
  const request = state.ploegRequest;
  await loading.catch(() => {});
  const view = state.ploegRuns;
  if (request !== state.ploegRequest || !ploegVisible('runs')) return;
  announce(view.runs ? `${plural(view.runs.length, 'Run')}${view.nextBefore ? ' loaded, more are older' : ''}` : 'Could not load Runs');
}

async function enterRuns({ query: hash = {} } = {}) {
  enterPloegView('runs');
  unfolded.clear();
  state.ploegRuns.filter = runFilter({ team: hash.team, state: Object.hasOwn(runStates, hash.state ?? '') ? hash.state : '', outcome: Object.hasOwn(runOutcomes, hash.outcome ?? '') ? hash.outcome : '', since: hash.since });
  range?.picker.destroy();
  range = listRangeControl('runs-range', hash, () => void changeRange());
  if (state.ploegTeams === null) void loadPloegTeams();
  const loaded = await loadRuns('reset');
  void fillRange();
  return loaded;
}

onCountsChange(() => { if (ploegVisible('runs') && !editing() && state.ploegRuns.runs?.some(run => run.state === 'running')) renderRuns(); });
onPloegReload('runs', () => loadRuns(state.ploegRuns.runs ? 'refresh' : 'reset'));
live.register('runs', { interval: 30000, refresh: liveRefresh('runs', poll, () => state.ploegRuns.error) });

/** Runs: the Run history across your Teams, running work first, filtered by Team, state and outcome and by a time range (`#runs?team=&state=&outcome=&from=&to=`, the last 7 days by default); `since` lists only the Runs that finished after that moment. A range that ended earlier starts the list at its end; older pages load by themselves to reach its start. Refreshes every 30 seconds. */
export default {
  id: 'runs',
  match: hash => hash === 'runs' ? {} : null,
  enter: enterRuns,
  render: renderRuns,
  actions: { 'ploeg-runs-older': loadOlder, 'runs-fold': toggleFold,'runs-range-zoom-out': () => range?.picker.dispatch({ type: 'zoom-out' }) },
  changes: {
    '#ploeg-runs-team': element => filterRuns('team', element),
    '#ploeg-runs-state': element => filterRuns('state', element),
    '#ploeg-runs-outcome': element => filterRuns('outcome', element),
  },
};
