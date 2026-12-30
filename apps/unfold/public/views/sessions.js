import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { $, renderHtml } from '../core/dom.js';
import { singleKeysEnabled } from '../core/keys.js';
import { live } from '../core/live.js';
import { buildHash, parseHash } from '../core/route.js';
import { button, iconButton } from '../core/ui.js';
import { sessionFilters, sessionsCounted, sessionsFilter, sessionsFound, sessionsPage, workbenchPart } from '../screens/sessions/page.js';
import { shell, updateChrome } from '../shell.js';

const demoSession = { title: 'Fix order total rounding', objective: 'Reproduce the rounding regression. Apply a minimal fix, preserve the tests, and independently verify the patch.' };

const canOperate = () => state.bootstrap.user.role !== 'viewer';

function listState() {
  const { query } = parseHash(location.hash);
  const filter = sessionFilters.some(({ id }) => id === query.filter) ? query.filter : 'all';
  const search = typeof query.q === 'string' ? query.q.slice(0, 200) : '';
  state.filter = filter;
  state.search = search;
  return { filter, search };
}

const model = () => ({ ...listState(), sessions: state.sessions, bootstrap: state.bootstrap, canOperate: canOperate() });

function writeListState(filter, search) {
  state.filter = filter;
  state.search = search;
  history.replaceState(null, '', `#${buildHash('sessions', { filter: filter === 'all' ? '' : filter, q: search })}`);
}

function headerActions() {
  const refresh = iconButton({ id: 'sessions-refresh', icon: 'refresh', label: 'Refresh', variant: 'secondary', action: 'sessions-refresh' });
  if (!canOperate()) return refresh;
  const demonstration = state.bootstrap.mode === 'demo' && state.sessions.length ? button({ id: 'sessions-demo-run', label: 'Run the demonstration', icon: 'play', action: 'quick-demo' }) : '';
  return `${refresh}${demonstration}${button({ label: 'New session', icon: 'plus', variant: 'primary', action: 'new', kbd: singleKeysEnabled() ? 'N' : undefined })}`;
}

function renderDashboard() {
  renderHtml(shell(sessionsPage(model()), { title: 'Sessions', subtitle: 'Teams you start and supervise from the workbench, each with its own brief and budget.', actions: headerActions() }));
  live.touch('sessions');
}

const drawn = new WeakMap();

function swap(element, markup) {
  if (!element || drawn.get(element) === markup) return;
  element.innerHTML = markup;
  drawn.set(element, markup);
}

function updateRegions({ focusFilter } = {}) {
  const results = $('#session-results');
  if (!results) return renderDashboard();
  const active = document.activeElement;
  const focused = active && active !== document.body && active.closest?.('#session-results, #sessions-filter, #sessions-aside') ? (active.closest('#sessions-filter') ? { filter: active.dataset.id } : { id: active.id }) : null;
  const shown = model();
  swap(results, sessionsFound(shown));
  swap($('#sessions-filter'), sessionsFilter(shown));
  swap($('#sessions-aside'), workbenchPart(shown));
  const summary = $('#sessions-summary');
  const text = sessionsCounted(shown);
  if (summary && summary.textContent !== text) summary.textContent = text;
  const filter = focusFilter || focused?.filter;
  const target = filter ? $(`#sessions-filter [data-id="${CSS.escape(filter)}"]`) : focused?.id ? document.getElementById(focused.id) : null;
  if (target && target !== document.activeElement) target.focus();
  else if (focused && document.activeElement === document.body) ($('#session-search') || document.getElementById('page-title'))?.focus();
}

function filterSessions(button) {
  writeListState(button.dataset.id, listState().search);
  updateRegions({ focusFilter: button.dataset.id });
}

function searchSessions(input) {
  writeListState(listState().filter, input.value.slice(0, 200));
  updateRegions();
}

function clearSearch() {
  writeListState(listState().filter, '');
  const input = $('#session-search');
  if (input) input.value = '';
  updateRegions();
  input?.focus();
}

async function refreshSessions() {
  const epoch = state.epoch;
  const sessions = await api('/api/sessions');
  if (state.view !== 'sessions' || !state.bootstrap || state.epoch !== epoch) return;
  state.sessions = sessions;
  updateRegions();
  updateChrome();
}

async function runDemonstration(control) {
  control.disabled = true;
  const session = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ ...demoSession, repositoryId: state.bootstrap.repositories[0].id, teamId: state.bootstrap.teams[0].id, runtime: 'demo', budgetUsd: Math.min(5, state.bootstrap.maxBudgetUsd) }) });
  await api(`/api/sessions/${session.id}/start`, { method: 'POST', body: '{}' });
  state.sessions.unshift(session); state.tab = 'stream'; location.hash = `session/${session.id}`;
}

live.register('sessions', { interval: 30000, refresh: refreshSessions });

/** The Sessions list: sessions grouped by what they need, one filter, a search that updates only the list, and what the workbench has room for. */
export default {
  id: 'sessions',
  match: hash => hash === 'sessions' ? {} : null,
  render: renderDashboard,
  actions: { filter: filterSessions, 'quick-demo': runDemonstration, 'sessions-clear': clearSearch, 'sessions-refresh': () => refreshSessions().then(() => live.touch('sessions')) },
  inputs: { '#session-search': searchSessions },
};
