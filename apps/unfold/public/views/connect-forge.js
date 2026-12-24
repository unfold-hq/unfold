import { state, onForget, disconnect as closeStream } from '../core/state.js';
import { api } from '../core/api.js';
import { renderHtml, announce, notify } from '../core/dom.js';
import { addable, addedText, connectionsOf, forgeMarkup, forgeWords, freshForge, suggestedName, usableOf } from '../core/forge.js';
import { shell, underConnections } from '../shell.js';
import { confirmAction } from './dialogs.js';

const view = freshForge();
onForget(() => Object.assign(view, freshForge()));
const routes = { github: '/api/onboarding/github', gitlab: '/api/onboarding/gitlab' };
const base = () => routes[view.kind];
const focus = id => document.getElementById(id)?.focus({ preventScroll: true });
const reasonAfter = ' (Ploeg: ';
const plainly = error => String(error.message || 'That did not work. Try again in a minute.').split(reasonAfter)[0];
let reading = 0;

function render() {
  if (state.view !== 'connect-forge') return;
  const { name, subtitle } = forgeWords(view.kind);
  const scrolled = document.getElementById('forge-list')?.scrollTop ?? 0;
  renderHtml(shell(`<div class="settings-page connect-page">${forgeMarkup(view)}</div>`, { ...underConnections(view.data && (connectionsOf(view.data).length || view.data.accounts.length) ? name : `Connect ${name}`), subtitle }));
  const list = document.getElementById('forge-list');
  if (list) list.scrollTop = scrolled;
}

const returned = {
  connected: 'GitHub is connected.',
  awaiting_consent: 'GitHub asked an owner of the organisation to approve Unfold.',
  app_created: 'The GitHub App is made. Continue to choose the repositories.',
};
const returnFailures = {
  onboarding_state_invalid: 'That took longer than ten minutes or started in another browser. Try again.',
  connection_unavailable: 'GitHub did not answer just now. Try again in a minute.',
};

function returnedFromForge() {
  const params = new URLSearchParams(location.search);
  const outcome = params.get('github');
  const failure = params.get('github_error');
  if (!outcome && !failure) return;
  history.replaceState(null, '', `${location.pathname}${location.hash}`);
  if (failure) view.formError = returnFailures[failure] ?? `GitHub was not connected (${failure}). Try again.`;
  else if (returned[outcome]) { notify(returned[outcome]); announce(returned[outcome]); view.picking = outcome === 'connected'; }
}

async function read() {
  const mine = view.data;
  view.error = '';
  try { view.data = await api(base()); }
  catch (error) {
    if (error.code === 'static_demo') view.data = { demo: true, connections: [], accounts: [] };
    else if (error.status !== 401 && view.data === mine) view.error = plainly(error);
  }
}

async function load() {
  const { kind } = view;
  await read();
  if (view.kind !== kind) return;
  const ready = view.data?.manage && !view.data.demo && !view.data.refused && view.data.served.register === true && usableOf(view.data).length > 0;
  if (ready && (view.picking || !view.data.repositories.length)) return pick();
  view.picking = false;
  render();
}

async function enter({ kind }) {
  Object.assign(view, freshForge(kind));
  closeStream(); state.session = null; state.view = 'connect-forge';
  returnedFromForge();
  render();
  await load();
}

async function reload() {
  Object.assign(view, freshForge(view.kind));
  render();
  await load();
}

async function pick() {
  const usable = usableOf(view.data);
  const connection = usable.find(entry => entry.id === view.connection) ?? usable[0];
  const mine = ++reading;
  Object.assign(view, { picking: true, connection: connection.id, granted: null, grantedError: '', refused: {} });
  render();
  try {
    const granted = await api(`${base()}/connections/${encodeURIComponent(connection.id)}/repositories`);
    if (mine === reading) view.granted = granted;
  } catch (error) { if (mine === reading && error.status !== 401) view.grantedError = plainly(error); }
  if (mine === reading) render();
}

async function openPicker() {
  Object.assign(view, { query: '', justAdded: [] });
  await pick();
  focus('forge-picker-title');
}

async function lookAgain() {
  await pick();
  focus('forge-look');
}

async function add(repository) {
  const name = view.names[repository] ?? suggestedName(repository);
  delete view.refused[repository];
  try {
    const result = await api(`${base()}/targets`, { method: 'POST', body: JSON.stringify({ connection: view.connection, repository, key: name, dryRun: false }) });
    if (!result.repository) {
      if (result.reason === 'key_taken') view.names[repository] = `${name}-2`;
      view.refused[repository] = { ...result, message: plainly(result) };
      return { stop: false };
    }
    view.justAdded.push({ repository, readiness: result.readiness });
    const row = view.granted?.repositories.find(entry => entry.repository === repository);
    if (row) row.stored = true;
    return { stop: false };
  } catch (error) {
    if (error.status !== 401) view.refused[repository] = { reason: error.code ?? '', message: plainly(error), checks: [] };
    return { stop: true };
  }
}

async function addThese(busy, repositories) {
  Object.assign(view, { busy, busySince: Date.now(), justAdded: [] });
  for (const [index, repository] of repositories.entries()) {
    view.adding = { number: index + 1, of: repositories.length, repository };
    render();
    const { stop } = await add(repository);
    if (stop) break;
  }
  Object.assign(view, { busy: '', adding: null });
  if (view.justAdded.length) {
    const text = addedText(view.justAdded.map(entry => entry.repository));
    notify(text); announce(text);
    await read();
    view.picking = addable(view.granted).length > 0 && Object.keys(view.refused).length > 0;
  }
  render();
  if (view.justAdded.length) { focus('forge-next'); document.getElementById('forge-next')?.scrollIntoView({ block: 'nearest' }); }
  else focus(`forge-name-${suggestedName(repositories[0])}`);
}

function notRemoved(error) {
  if (error.status === 401) return;
  if (error.code === 'repository_in_use') view.inUse = plainly(error);
  else notify(plainly(error), true);
}

async function afterRemoving() {
  await load();
  if (view.inUse) focus('forge-in-use');
}

function removeRepository(control) {
  const found = view.data.repositories.find(entry => entry.id === control.dataset.repository);
  if (!found) return;
  confirmAction(`Remove ${found.repository}?`, `Agents no longer work in ${found.repository}. Nothing changes on ${forgeWords(view.kind).name}, and you can add it again.`, 'Remove the repository', async () => {
    view.inUse = '';
    try { await api(`${base()}/targets/${encodeURIComponent(found.id)}`, { method: 'DELETE' }); notify(`${found.repository} is removed.`); }
    catch (error) { notRemoved(error); }
    view.justAdded = [];
    await afterRemoving();
  }, { tone: 'danger' });
}

async function takeDown(connection, repositories) {
  Object.assign(view, { inUse: '', justAdded: [] });
  try {
    for (const entry of repositories) await api(`${base()}/targets/${encodeURIComponent(entry.id)}`, { method: 'DELETE' });
    const done = await api(`${base()}/connections/${encodeURIComponent(connection.id)}`, { method: 'DELETE' });
    Object.assign(view, freshForge(view.kind), { data: view.data, left: done.leftAtVendor });
    notify(`${forgeWords(view.kind).name} is disconnected.`);
  } catch (error) { notRemoved(error); }
  await afterRemoving();
}

function disconnect(control) {
  const connection = connectionsOf(view.data).find(entry => entry.id === control.dataset.connection);
  if (!connection) return;
  const { name, leaving } = forgeWords(view.kind);
  const repositories = view.data.repositories.filter(entry => entry.connection === connection.id);
  confirmAction(`Disconnect ${connection.account || name}?`, `Unfold stops working there. ${leaving}`, 'Disconnect', () => takeDown(connection, repositories), { tone: 'danger', details: repositories.map(entry => `Agents no longer work in ${entry.repository}.`) });
}

async function connectWithToken(data, form) {
  const { connection } = form.dataset;
  const method = data.group === undefined ? 'token' : 'service_account';
  Object.assign(view, { busy: 'connect', busySince: Date.now(), formError: '', warnings: [], left: [], group: data.group ?? view.group, way: form.dataset.way });
  render();
  try {
    const done = await api(`${base()}/connections`, { method: 'POST', body: JSON.stringify({ method, token: data.token.trim(), ...(data.group === undefined ? {} : { group: data.group.trim() }), ...(connection ? { connection } : {}) }) });
    Object.assign(view, freshForge(view.kind), { data: view.data, warnings: done.warnings, connection: done.connection.id, picking: view.another });
    notify('GitLab is connected.'); announce('GitLab is connected.');
  } catch (error) { if (error.status !== 401) view.formError = plainly(error); }
  view.busy = '';
  await load();
  focus(view.formError ? 'forge-token' : 'forge-picker-title');
}

async function toGitHub(busy, input) {
  Object.assign(view, { busy, formError: '' });
  render();
  try { const { continue: next } = await api(`${base()}/flows`, { method: 'POST', body: JSON.stringify(input) }); location.assign(next); }
  catch (error) {
    if (error.status !== 401) view.formError = plainly(error);
    view.busy = '';
    render();
  }
}

/** Connect GitHub or GitLab (`#settings/connections/github`, `#settings/connections/gitlab`): give Unfold access, then choose the repositories agents may work in. */
export default {
  id: 'connect-forge',
  match: hash => { const [, kind] = /^settings\/connections\/([a-z]+)$/.exec(hash) ?? []; return forgeWords(kind) ? { kind } : null; },
  enter,
  render,
  actions: {
    'forge-reload': reload,
    'forge-way': control => { Object.assign(view, { way: control.dataset.way, formError: '' }); render(); focus('forge-way'); },
    'forge-install': control => toGitHub(`install-${control.dataset.app}`, { method: 'install', app: control.dataset.app, ...(control.dataset.connection ? { connection: control.dataset.connection } : {}) }),
    'forge-another': () => { Object.assign(view, { another: !view.another, picking: false, replacing: '', formError: '', group: '', way: view.another ? '' : 'new' }); render(); focus(view.another ? 'forge-connect-title' : 'forge-another'); },
    'forge-replace': control => { Object.assign(view, { replacing: view.replacing === control.dataset.connection ? '' : control.dataset.connection, another: false, formError: '', way: '', group: '' }); render(); focus('forge-token'); },
    'forge-open': openPicker,
    'forge-close': () => { view.picking = false; render(); focus('forge-open'); },
    'forge-look': lookAgain,
    'forge-add': control => addThese(`add-${control.dataset.repository}`, [control.dataset.repository]),
    'forge-add-all': () => addThese('add-all', addable(view.granted).map(entry => entry.repository)),
    'forge-remove': removeRepository,
    'forge-disconnect': disconnect,
  },
  forms: { 'forge-token': connectWithToken, 'forge-app': data => toGitHub('connect', { method: 'manifest', ...(data.owner.trim() ? { owner: data.owner.trim() } : {}) }) },
  changes: { '[data-forge-connection]': element => { Object.assign(view, { connection: element.value, query: '' }); return pick(); } },
  inputs: {
    '[data-forge-query]': element => { view.query = element.value; render(); },
    '[data-forge-name]': element => { view.names[element.dataset.forgeName] = element.value.trim(); },
  },
};
