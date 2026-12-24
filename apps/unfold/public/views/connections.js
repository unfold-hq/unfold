import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, renderHtml, announce, notify } from '../core/dom.js';
import { button, callout, demoNote, ploegUnconfigured, skeleton } from '../core/ui.js';
import { installMessage, setupHeadline, setupMarkup } from '../core/setup.js';
import { shell } from '../shell.js';

const view = { data: null, error: '', loading: false };
onForget(() => Object.assign(view, { data: null, error: '', loading: false }));

function body() {
  if (state.ploegStatus === 'unconfigured') return ploegUnconfigured();
  if (view.error && !view.data) return callout({ tone: 'danger', title: 'Could not read the connections', body: `<p>${escape(view.error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'connections-refresh' }) });
  if (!view.data) return skeleton({ rows: 4 });
  return `${view.data.demo ? demoNote('Illustrative Ploeg connections. Nothing on this page was connected, and no model calls or charges were made.') : ''}${setupMarkup(view.data, { checksOpen: Boolean(document.getElementById('connections-checks')?.open) })}`;
}

function renderConnections() {
  const refresh = button({ id: 'connections-again', label: view.loading ? 'Checking…' : 'Check again', icon: 'refresh', size: 'sm', action: 'connections-refresh', busy: view.loading });
  const content = `<div class="settings-page connect-page connections-page"${view.loading ? ' aria-busy="true"' : ''}>${body()}<div class="connections-actions">${refresh}</div></div>`;
  renderHtml(shell(content, { title: 'Connections', subtitle: 'Where agents find your code and your tasks.' }));
}

async function load(fresh = false) {
  view.loading = true; view.error = '';
  if (state.view === 'connections') renderConnections();
  try { view.data = await api(`/api/onboarding${fresh ? '?refresh=1' : ''}`); }
  catch (error) { if (error.status !== 401) view.error = error.message || 'Ploeg did not answer.'; }
  view.loading = false;
  if (state.view !== 'connections') return;
  renderConnections();
  if (view.data) announce(setupHeadline(view.data));
  if (fresh && document.activeElement === document.body) (document.getElementById('setup-now') ?? document.getElementById('connections-again'))?.focus({ preventScroll: true });
}

async function enterConnections() {
  disconnect(); state.session = null; state.view = 'connections';
  renderConnections();
  await load();
}

async function confirmCap(control) {
  const { team, usd, period } = control.dataset;
  control.disabled = true;
  try {
    await api('/api/onboarding/spend-cap', { method: 'POST', body: JSON.stringify({ team, usd: Number(usd), period }) });
    notify(`Team ${team}’s spend cap is confirmed.`);
  } catch (error) {
    if (error.status !== 401) notify(error.message || 'Unfold could not record the confirmation.', true);
  } finally {
    control.disabled = false;
  }
  await load(true);
}

async function prepare(control) {
  const { target, team, usd } = control.dataset;
  control.disabled = true;
  try {
    const answer = await api('/api/onboarding/prepare', { method: 'POST', body: JSON.stringify({ target, team, usd: Number(usd) }) });
    notify(`Ploeg is preparing the repository as Work Item #${answer.prepare.workItemId}.`);
  } catch (error) {
    if (error.status !== 401) notify(error.message || 'Unfold could not ask Ploeg to prepare the repository.', true);
  } finally {
    control.disabled = false;
  }
  await load(true);
}

async function cancelPrepare(control) {
  const { target } = control.dataset;
  control.disabled = true;
  try {
    const answer = await api('/api/onboarding/prepare/cancel', { method: 'POST', body: JSON.stringify({ target }) });
    const pullRequest = answer.prepare.pullRequest;
    notify(!pullRequest ? 'The readiness Work Item is cancelled. Nothing starts again by itself.' : pullRequest.state === 'closed' ? 'The readiness Work Item is cancelled and Ploeg closed its pull request.' : 'The readiness Work Item is cancelled, but its pull request is still open. Close it before preparing again.');
  } catch (error) {
    if (error.status !== 401) notify(error.message || 'Unfold could not cancel the readiness Work Item.', true);
  } finally {
    control.disabled = false;
  }
  await load(true);
}

async function copyInstallMessage() {
  try { await navigator.clipboard.writeText(installMessage(view.data)); notify('Copied. Send it to the person who installed Unfold.'); }
  catch { notify('Unfold could not copy it. Open Show the settings and copy them from there.', true); }
}

/** Connections (`#settings/connections`): the one step to take while Unfold is being set up, what is connected, what to fix, and every check folded away. */
export default {
  id: 'connections',
  match: hash => hash === 'settings/connections' ? {} : null,
  enter: enterConnections,
  render: renderConnections,
  actions: { 'connections-refresh': () => load(true), 'connections-confirm-cap': confirmCap, 'connections-prepare': prepare, 'connections-cancel-prepare': cancelPrepare, 'connections-copy-install': copyInstallMessage },
};
