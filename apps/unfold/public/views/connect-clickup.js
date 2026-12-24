import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { renderHtml, announce, notify } from '../core/dom.js';
import { clickupMarkup, freshView } from '../core/clickup.js';
import { backToProject, projectBackLink } from '../core/project-draft.js';
import { shell, underConnections } from '../shell.js';
import { confirmAction } from './dialogs.js';

const base = '/api/onboarding/clickup';
const view = freshView();
onForget(() => Object.assign(view, freshView()));

const words = {
  'tracker_unavailable': 'ClickUp did not answer just now. Try again in a minute.',
  'unknown_connection': 'Unfold may not look inside this ClickUp connection yet. The person who installed Unfold allows it with readTrackers.',
};
const explain = error => words[error.code] ?? error.message;
const members = () => view.data?.connections ?? [];
const lists = () => members().flatMap(connection => connection.sources);

function render() {
  if (state.view !== 'connect-clickup') return;
  const title = members().length ? 'ClickUp' : 'Connect ClickUp';
  renderHtml(shell(`<div class="settings-page connect-page">${clickupMarkup(view)}</div>`, { ...underConnections(title), ...projectBackLink(title), subtitle: 'Assign a ClickUp task to Unfold, and an agent opens a pull request for it.' }));
}

const focus = id => document.getElementById(id)?.focus({ preventScroll: true });

/** Says how signing in to ClickUp went. Answers whether it ended back in the project a person left for it. */
function returnedFromClickUp() {
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  const failure = params.get('clickup_error');
  if (params.get('clickup') !== 'connected' && !failure) return false;
  history.replaceState(null, '', `${location.pathname}${location.hash}`);
  if (!failure) { notify('ClickUp is connected.'); announce('ClickUp is connected.'); return backToProject(); }
  view.tokenError = failure === 'onboarding_state_invalid' ? 'That sign-in took too long or started in another browser. Try again.' : failure === 'connection_token_personal' ? 'That was your own ClickUp account. Sign in as the member you made for Unfold.' : `ClickUp was not connected (${failure}). Try again.`;
  return false;
}

async function load() {
  view.error = '';
  if (returnedFromClickUp()) return;
  const sources = api('/api/task-sources').catch(() => null);
  try { view.data = await api(base); }
  catch (error) {
    if (error.code === 'static_demo') view.data = { demo: true, connections: [] };
    else if (error.status !== 401) view.error = error.message;
  }
  const listed = await sources;
  if (listed && state.bootstrap) state.bootstrap.taskSources = listed;
  render();
}

async function reload() {
  Object.assign(view, freshView());
  render();
  await load();
}

async function saveToken(data, form) {
  view.busy = 'token'; view.busySince = Date.now(); view.tokenError = ''; render();
  try {
    await api(`${base}/token`, { method: 'POST', body: JSON.stringify({ token: data.token.trim() }) });
    form.reset(); view.replacing = '';
    notify('ClickUp is connected.'); announce('ClickUp is connected.');
    if (backToProject()) { view.busy = ''; return; }
  } catch (error) { if (error.status !== 401) view.tokenError = explain(error); }
  view.busy = '';
  await load();
  focus(view.tokenError ? 'clickup-token' : 'clickup-project');
}

async function signIn() {
  view.busy = 'oauth'; view.tokenError = ''; render();
  try { const { authorizeUrl } = await api(`${base}/oauth`, { method: 'POST', body: '{}' }); globalThis.location.assign(authorizeUrl); }
  catch (error) {
    if (error.status !== 401) view.tokenError = explain(error);
    view.busy = '';
    await load();
  }
}

async function act(busy, path, method, done) {
  view.busy = busy; render();
  try { await api(`${base}/${path}`, { method, ...(method === 'POST' ? { body: '{}' } : {}) }); if (done) notify(done); }
  catch (error) { if (error.status !== 401) notify(explain(error), true); }
  view.busy = '';
  await load();
}

function removeList(control) {
  const source = lists().find(entry => entry.id === control.dataset.source);
  if (!source) return;
  confirmAction(`Remove ${source.name}?`, `Tasks you assign in ${source.name} no longer start an agent. Nothing changes in ClickUp, and you can add the List again.`, 'Remove the List', () => act('', `bindings/${encodeURIComponent(source.id)}`, 'DELETE', `${source.name} is removed.`), { tone: 'danger' });
}

async function takeDown(connection) {
  try {
    for (const source of connection.sources) await api(`${base}/bindings/${encodeURIComponent(source.id)}`, { method: 'DELETE' });
    await api(`${base}/connections/${encodeURIComponent(connection.id)}`, { method: 'DELETE' });
    notify('ClickUp is disconnected.');
  } catch (error) { if (error.status !== 401) notify(explain(error), true); }
  await load();
}

function disconnect(control) {
  const connection = members().find(entry => entry.id === control.dataset.connection);
  if (!connection) return;
  confirmAction('Disconnect ClickUp?', 'Unfold stops working in ClickUp. Its member and token stay there; delete them in ClickUp if you no longer need them.', 'Disconnect', () => takeDown(connection), { tone: 'danger', details: connection.sources.map(source => `${source.name} no longer starts an agent.`) });
}

function discard(control) {
  confirmAction('Discard this connection?', 'Unfold forgets it, and you can connect ClickUp again from the start.', 'Discard', () => act('', `unrecorded/${encodeURIComponent(control.dataset.connection)}`, 'DELETE', 'The connection is discarded.'), { tone: 'danger' });
}

/** Connect ClickUp (`#settings/connect-clickup`): make the member Unfold works as and connect it, see which Lists send it work, repair it or take it away. A person who came from a project goes back there. */
export default {
  id: 'connect-clickup',
  match: hash => hash === 'settings/connect-clickup' ? {} : null,
  load,
  render,
  actions: {
    'clickup-reload': reload,
    'clickup-oauth': signIn,
    'clickup-replace': control => { view.replacing = view.replacing ? '' : control.dataset.connection; view.tokenError = ''; render(); focus('clickup-token'); },
    'clickup-check': control => act(`check-${control.dataset.source}`, `bindings/${encodeURIComponent(control.dataset.source)}/check`, 'POST'),
    'clickup-unbind': removeList,
    'clickup-adopt': control => act(`adopt-${control.dataset.connection}`, `unrecorded/${encodeURIComponent(control.dataset.connection)}/adopt`, 'POST', 'ClickUp is connected.'),
    'clickup-forget': discard,
    'clickup-disconnect': disconnect,
  },
  forms: { 'clickup-token': saveToken },
};
