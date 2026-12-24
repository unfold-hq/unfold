import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { renderHtml, announce, notify } from '../core/dom.js';
import { clickupMarkup, formReady, freshForm, freshView, leadsNowhere, listIdFrom, onlyWayDown, withOnlyChoices } from '../core/clickup.js';
import { shell, underConnections } from '../shell.js';
import { confirmAction } from './dialogs.js';

const base = '/api/onboarding/clickup';
const view = freshView();
onForget(() => Object.assign(view, freshView()));
let reading = 0;

const words = {
  'tracker_unavailable': 'ClickUp did not answer just now. Try again in a minute.',
  'unknown_connection': 'Unfold may not look inside this ClickUp connection yet. The person who installed Unfold allows it with readTrackers.',
  'capability_missing': 'Unfold cannot show your Lists here.',
};
const explain = error => error.code === 'conflicts_with_static' ? `The installation’s own configuration already decides where tasks in this List go${error.staticEntry ? ` (${error.staticEntry})` : ''}.` : words[error.code] ?? error.message;
const members = () => view.data?.connections ?? [];
const lists = () => members().flatMap(connection => connection.sources);

function render() {
  if (state.view !== 'connect-clickup') return;
  renderHtml(shell(`<div class="settings-page connect-page">${clickupMarkup(view)}</div>`, { ...underConnections(members().length ? 'ClickUp' : 'Connect ClickUp'), subtitle: 'Assign a ClickUp task to Unfold, and an agent opens a pull request for it.' }));
}

const focus = id => document.getElementById(id)?.focus({ preventScroll: true });

function returnedFromClickUp() {
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  const failure = params.get('clickup_error');
  if (params.get('clickup') !== 'connected' && !failure) return;
  history.replaceState(null, '', `${location.pathname}${location.hash}`);
  if (!failure) { notify('ClickUp is connected.'); announce('ClickUp is connected.'); return; }
  view.tokenError = failure === 'onboarding_state_invalid' ? 'That sign-in took too long or started in another browser. Try again.' : failure === 'connection_token_personal' ? 'That was your own ClickUp account. Sign in as the member you made for Unfold.' : `ClickUp was not connected (${failure}). Try again.`;
}

async function load() {
  view.error = '';
  returnedFromClickUp();
  const sources = api('/api/task-sources').catch(() => null);
  try { view.data = await api(base); }
  catch (error) {
    if (error.code === 'static_demo') view.data = { demo: true, connections: [] };
    else if (error.status !== 401) view.error = error.message;
  }
  const listed = await sources;
  if (listed && state.bootstrap) state.bootstrap.taskSources = listed;
  render();
  const { data } = view;
  const first = data?.manage && !data.refused && !data.demo && data.steps.bind === true && !lists().length && members().some(connection => connection.ploeg?.state === 'active');
  if (first && !view.form.map) await openForm();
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
  } catch (error) { if (error.status !== 401) view.tokenError = explain(error); }
  view.busy = '';
  await load();
  focus(view.tokenError ? 'clickup-token' : 'clickup-form-title');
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

async function openForm() {
  view.form = { ...freshForm(), open: true };
  render();
  const form = view.form;
  try { form.map = await api(`${base}/map`); }
  catch (error) { if (error.status !== 401) form.error = explain(error); }
  if (view.form !== form) return;
  Object.assign(form, withOnlyChoices(form, view.data));
  render();
  if (form.map?.repositories.length && view.data.steps.lists === true) await readLevel();
}

async function addAnother() {
  await openForm();
  focus('clickup-form-title');
}

async function readLevel(after) {
  const { form } = view;
  const mine = ++reading;
  const parent = form.trail.at(-1)?.ref;
  const query = new URLSearchParams({ ...(parent ? { parent } : {}), ...(after ? { after } : {}) });
  try {
    const level = await api(`${base}/connections/${encodeURIComponent(form.connection)}/lists${query.size ? `?${query}` : ''}`);
    if (mine !== reading) return;
    const only = after ? null : onlyWayDown(level);
    if (only) {
      form.trail = [...form.trail, { ref: only.ref, name: only.untrusted?.name || only.id, skipped: true }];
      return readLevel();
    }
    form.level = after && form.level ? { ...level, scopes: [...form.level.scopes, ...level.scopes] } : level;
    form.levelError = '';
  } catch (error) {
    if (mine !== reading) return;
    if (error.status !== 401) form.levelError = `${explain(error)} You can paste a link to the List instead.`;
  }
  render();
}

async function go(trail) {
  view.form.trail = trail;
  view.form.level = null;
  render();
  await readLevel();
  focus('clickup-picker');
}

function pick(control) {
  Object.assign(view.form, { list: control.dataset.id, listName: control.dataset.name, typed: '', typing: false, problems: [], error: '' });
  render();
  focus(view.form.repository ? 'clickup-bind' : 'clickup-repository');
}

function change() {
  Object.assign(view.form, { list: '', listName: '' });
  render();
  focus('clickup-picker');
}

function typeLink(typing) {
  Object.assign(view.form, { typing, typed: '' });
  render();
  focus(typing ? 'clickup-link' : 'clickup-picker');
}

/** Where the tasks of a List just added move to while agents work, in the order they do. */
export function movesText(statuses = {}) {
  const names = ['active', 'awaiting_review', 'needs_human', 'done'].map(state => statuses[state]).filter(Boolean).map(name => name[0].toUpperCase() + name.slice(1));
  if (!names.length) return 'Its tasks keep their own status in ClickUp.';
  return `Its tasks move to ${new Intl.ListFormat('en', { type: 'disjunction' }).format(names)} by themselves.`;
}

async function bind() {
  const { form } = view;
  view.busy = 'bind'; view.busySince = Date.now(); form.problems = []; form.error = ''; render();
  const list = { id: form.list || listIdFrom(form.typed), ...(form.listName ? { name: form.listName } : {}) };
  try {
    const result = await api(`${base}/bindings`, { method: 'POST', body: JSON.stringify({ connection: form.connection, list, team: form.team, default: form.repository, allow: form.allow, dryRun: false }) });
    if (result.dryRun) form.problems = result.checks.filter(check => check.status === 'problem').map(check => check.text || check.id);
    else {
      view.form = freshForm();
      const text = `${result.source?.name ?? 'The List'} is added. ${movesText(result.statuses)}`;
      notify(text); announce(text);
    }
  } catch (error) {
    if (error.status !== 401) { form.error = explain(error); form.problems = (error.checks ?? []).filter(check => check.status === 'problem' && check.text).map(check => check.text); }
  }
  view.busy = '';
  await load();
  if (!view.form.open) focus('clickup-add');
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
    view.form = freshForm();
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

function choose(element) {
  const { form } = view;
  form[element.dataset.clickupField] = element.value;
  form.allow = form.allow.filter(key => key !== form.repository);
  if (element.dataset.clickupField === 'connection') { Object.assign(form, { list: '', listName: '', levelError: '' }); return go([]); }
  render();
}

/** Connect ClickUp (`#settings/connect-clickup`): make the member Unfold works as and connect it, then choose the Lists that send Unfold work. */
export default {
  id: 'connect-clickup',
  match: hash => hash === 'settings/connect-clickup' ? {} : null,
  load,
  render,
  actions: {
    'clickup-reload': reload,
    'clickup-oauth': signIn,
    'clickup-replace': control => { view.replacing = view.replacing ? '' : control.dataset.connection; view.tokenError = ''; render(); focus('clickup-token'); },
    'clickup-add': addAnother,
    'clickup-cancel': () => { view.form = freshForm(); render(); focus('clickup-add'); },
    'clickup-open': control => go([...view.form.trail, { ref: control.dataset.ref, name: control.dataset.name }]),
    'clickup-level': control => go(view.form.trail.slice(0, Number(control.dataset.depth))),
    'clickup-more': () => readLevel(view.form.level?.nextCursor),
    'clickup-pick': pick,
    'clickup-change': change,
    'clickup-type': () => typeLink(true),
    'clickup-browse': () => typeLink(false),
    'clickup-bind': bind,
    'clickup-check': control => act(`check-${control.dataset.source}`, `bindings/${encodeURIComponent(control.dataset.source)}/check`, 'POST'),
    'clickup-unbind': removeList,
    'clickup-adopt': control => act(`adopt-${control.dataset.connection}`, `unrecorded/${encodeURIComponent(control.dataset.connection)}/adopt`, 'POST', 'ClickUp is connected.'),
    'clickup-forget': discard,
    'clickup-disconnect': disconnect,
  },
  forms: { 'clickup-token': saveToken },
  changes: {
    '[data-clickup-field]': choose,
    '[data-clickup-link]': element => { document.getElementById('clickup-link-error').hidden = !leadsNowhere(element.value.trim()); },
    '[data-clickup-allow]': element => { view.form.allow = element.checked ? [...new Set([...view.form.allow, element.value])] : view.form.allow.filter(key => key !== element.value); },
  },
  inputs: {
    '[data-clickup-link]': element => { view.form.typed = element.value.trim(); const add = document.getElementById('clickup-bind'); if (add) add.disabled = !formReady(view.form); },
  },
};
