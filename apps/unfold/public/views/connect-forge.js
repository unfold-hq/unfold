import { state, onForget, disconnect as closeStream } from '../core/state.js';
import { api } from '../core/api.js';
import { renderHtml, announce, notify } from '../core/dom.js';
import { approvalFor, cancelApproval, forgetApproval, startApproval } from '../core/approval.js';
import { addedThrough, approvalKey, choosable, connectionsOf, forgeMarkup, forgeWords, freshForge, groupOf, repositoryOf, scopeOf } from '../core/forge.js';
import { andList } from '../core/setup.js';
import { backToProject, projectBackLink } from '../core/project-draft.js';
import { shell, underConnections } from '../shell.js';
import { confirmAction } from './dialogs.js';

const view = freshForge();
onForget(() => Object.assign(view, freshForge()));
const routes = { github: '/api/onboarding/github', gitlab: '/api/onboarding/gitlab' };
const base = () => routes[view.kind];
const focus = id => document.getElementById(id)?.focus({ preventScroll: true });
const reasonAfter = ' (Ploeg: ';
const plainly = error => String(error.message || 'That did not work. Try again in a minute.').split(reasonAfter)[0];

function render() {
  if (state.view !== 'connect-forge') return;
  view.approval = view.approved ? null : approvalFor(approvalKey(view.replacing));
  const { name, subtitle } = forgeWords(view.kind);
  const title = view.data && (connectionsOf(view.data).length || view.data.accounts.length) ? name : `Connect ${name}`;
  renderHtml(shell(`<div class="settings-page connect-page">${forgeMarkup(view)}</div>`, { ...underConnections(title), ...projectBackLink(title), subtitle }));
}

const returned = {
  connected: 'GitHub is connected.',
  awaiting_consent: 'GitHub asked an owner of the organisation to approve Unfold.',
  app_created: 'The GitHub App is made. Continue to choose the repositories on GitHub.',
};
const returnFailures = {
  onboarding_state_invalid: 'That took longer than ten minutes or started in another browser. Try again.',
  connection_unavailable: 'GitHub did not answer just now. Try again in a minute.',
};

/** Says how the trip to GitHub went. Answers whether it ended back in the project a person left for it. */
function returnedFromForge() {
  const params = new URLSearchParams(location.search);
  const outcome = params.get('github');
  const failure = params.get('github_error');
  if (!outcome && !failure) return false;
  history.replaceState(null, '', `${location.pathname}${location.hash}`);
  if (failure) { view.formError = returnFailures[failure] ?? `GitHub was not connected (${failure}). Try again.`; return false; }
  if (!returned[outcome]) return false;
  notify(returned[outcome]); announce(returned[outcome]);
  return outcome === 'connected' && backToProject();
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
  render();
}

async function enter({ kind }) {
  cancelApproval();
  Object.assign(view, freshForge(kind));
  closeStream(); state.session = null; state.view = 'connect-forge';
  if (returnedFromForge()) return;
  render();
  await load();
}

async function reload() {
  Object.assign(view, freshForge(view.kind));
  render();
  await load();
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
  const connection = connectionsOf(view.data).find(entry => entry.id === found.connection && repositoryOf(view.data, entry));
  const { name, leaving } = forgeWords(view.kind);
  if (connection) {
    confirmAction(`Remove ${found.repository}?`, `Agents no longer work in ${found.repository}, and Unfold disconnects the account it has there. ${leaving}`, 'Remove the repository', () => takeDown(connection, [found], `${found.repository} is removed.`), { tone: 'danger' });
    return;
  }
  confirmAction(`Remove ${found.repository}?`, `Agents no longer work in ${found.repository}. Nothing changes on ${name}, and you can add it again.`, 'Remove the repository', async () => {
    view.inUse = '';
    try { await api(`${base()}/targets/${encodeURIComponent(found.id)}`, { method: 'DELETE' }); notify(`${found.repository} is removed.`); }
    catch (error) { notRemoved(error); }
    await afterRemoving();
  }, { tone: 'danger' });
}

async function takeDown(connection, repositories, done = `${forgeWords(view.kind).name} is disconnected.`) {
  view.inUse = '';
  try {
    for (const entry of repositories) await api(`${base()}/targets/${encodeURIComponent(entry.id)}`, { method: 'DELETE' });
    const { leftAtVendor } = await api(`${base()}/connections/${encodeURIComponent(connection.id)}`, { method: 'DELETE' });
    Object.assign(view, freshForge(view.kind), { data: view.data, left: leftAtVendor });
    notify(done);
  } catch (error) { notRemoved(error); }
  await afterRemoving();
}

function disconnect(control) {
  const connection = connectionsOf(view.data).find(entry => entry.id === control.dataset.connection);
  if (!connection) return;
  const { name, leaving } = forgeWords(view.kind);
  const repositories = addedThrough(view.data, connection);
  confirmAction(`Disconnect ${connection.account || name}?`, `Unfold stops working there. ${leaving}`, 'Disconnect', () => takeDown(connection, repositories), { tone: 'danger', details: repositories.map(entry => `Agents no longer work in ${entry.repository}.`) });
}

async function connect(path, input, waiting) {
  const choosing = view.approved && !view.approved.connection;
  Object.assign(view, { busy: 'connect', busySince: Date.now(), formError: '', warnings: [], refused: [], left: [], ...waiting });
  render();
  try {
    const done = await api(`${base()}/${path}`, { method: 'POST', body: JSON.stringify(input) });
    forgetApproval();
    Object.assign(view, freshForge(view.kind), { data: view.data, warnings: done.warnings, refused: done.refused ?? [] });
    notify('GitLab is connected.'); announce('GitLab is connected.');
    if (!view.warnings.length && !view.refused.length && backToProject()) return;
  } catch (error) { if (error.status !== 401) view.formError = plainly(error); }
  view.busy = '';
  if (view.formError && !choosing) stopApproving();
  await load();
  focus(!view.formError ? 'forge-project' : choosing ? 'forge-connect-title' : 'token' in input ? 'forge-token' : 'forge-approve');
}

function connectWithToken(data, form) {
  const { connection, way } = form.dataset;
  const group = data.group?.trim();
  return connect('connections', { method: group === undefined ? 'token' : 'service_account', token: data.token.trim(), ...(group === undefined ? {} : { group }), ...(connection ? { connection } : {}) }, { group: group ?? view.group, way });
}

const connectEverything = (id, groups) => connect(`approvals/${encodeURIComponent(id)}/connections`, {}, { group: andList(groups) });

function connectGroup(group) {
  const { id, connection } = view.approved;
  return connect('connections', { method: 'service_account', approval: id, group, ...(connection ? { connection } : {}) }, { group });
}

/** Gives one repository after another an account of its own, and withdraws the approval once each had its turn. */
async function connectRepositories(paths) {
  const { id } = view.approved;
  const { kind } = view;
  const here = () => view.kind === kind && state.view === 'connect-forge' && view.approved?.id === id;
  const refused = [];
  let ended = false;
  Object.assign(view, { busy: 'connect', busySince: Date.now(), formError: '', warnings: [], refused: [], left: [] });
  for (const [index, repository] of paths.entries()) {
    view.progress = `GitLab gives ${repository} an account of its own${paths.length > 1 ? `, ${index + 1} of ${paths.length}` : ''}.`;
    render();
    try { await api(`${base()}/approvals/${encodeURIComponent(id)}/repositories`, { method: 'POST', body: JSON.stringify({ repository }) }); }
    catch (error) {
      if (error.status === 401) return;
      refused.push({ group: repository, message: plainly(error) });
      ended = error.code === 'approval_over' || error.code === 'ploeg_step_unavailable';
    }
    if (!here()) return;
    if (ended) { refused.push(...paths.slice(index + 1).map(group => ({ group, message: refused.at(-1).message }))); break; }
  }
  const connected = paths.length - refused.length;
  if (!connected && !ended) {
    Object.assign(view, { busy: '', progress: '', formError: refused.length === 1 ? refused[0].message : refused.map(({ group, message }) => `${group}: ${message}`).join(' ') });
    render();
    focus('forge-connect-title');
    return;
  }
  const { withdrawn = true } = await api(`${base()}/approvals/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => ({ withdrawn: false }));
  if (!here()) return;
  forgetApproval();
  Object.assign(view, freshForge(kind), { data: view.data, refused, warnings: withdrawn ? [] : [{ code: 'approval_not_withdrawn' }] });
  if (connected) { const done = connected === 1 ? 'The repository is connected.' : `${connected} repositories are connected.`; notify(done); announce(done); }
  if (!refused.length && withdrawn && backToProject()) return;
  await load();
  focus('forge-project');
}

function chooseAll() {
  const open = choosable(view.approved, view.query);
  const every = open.every(path => view.chosen.includes(path));
  view.chosen = [...view.chosen.filter(path => !open.includes(path)), ...(every ? [] : open)];
  render();
  focus('forge-choose-all');
}

function stopApproving() {
  cancelApproval();
  Object.assign(view, { approved: null, chosen: [], query: '' });
}

function notReached(message) {
  stopApproving();
  view.formError = message;
  render();
}

function chooseRepositories({ login, repositories, groupless = false }, id, connection, only) {
  if (only && !repositories.some(({ path }) => path === only)) { notReached(`${login} is not a Maintainer of ${only}. Approve Unfold as a Maintainer of that repository.`); return; }
  Object.assign(view, { approved: { id, login, repositories, connection, groupless, scope: 'repositories' }, chosen: groupless ? [] : repositories.filter(({ shared }) => shared).map(({ path }) => path), query: '' });
  if (only) { void connectRepositories([only]); return; }
  render();
  focus('forge-connect-title');
}

function approved({ login, groups, repositories }, id, connection) {
  if (state.view !== 'connect-forge') { cancelApproval(); return; }
  const repairs = connectionsOf(view.data).find(entry => entry.id === connection);
  const only = repairs ? repositoryOf(view.data, repairs) : '';
  if (only || !connection && scopeOf(view) === 'repositories') { chooseRepositories({ login, repositories }, id, connection, only); return; }
  if (!connection && !groups.length && repositories?.length && view.data.perRepository) { chooseRepositories({ login, repositories, groupless: true }, id, connection, only); return; }
  const known = repairs ? groupOf(view.data, repairs) : '';
  if (known && !groups.some(({ path }) => path === known)) { notReached(`${login} is not an Owner of ${known}. Approve Unfold as an Owner of that group.`); return; }
  const everything = connection || scopeOf(view) === 'group' ? [] : groups.map(({ path }) => path).filter(path => !path.includes('/'));
  if (everything.length) { void connectEverything(id, everything); return; }
  Object.assign(view, { approved: { id, login, groups, connection }, query: '' });
  if (known || groups.length === 1) { void connectGroup(known || groups[0].path); return; }
  render();
  focus(groups.length ? 'forge-group-query' : 'forge-connect-title');
}

function approve(control) {
  const connection = control.dataset.connection ?? '';
  Object.assign(view, { approved: null, chosen: [], formError: '', query: '', replacing: connection, another: !connection, ...(connection ? { way: '' } : {}) });
  return startApproval({
    key: approvalKey(connection), name: forgeWords(view.kind).name, path: `${base()}/approvals`, input: connection ? { connection } : {},
    changed: render, approved: (answer, id) => approved(answer, id, connection),
    failed: (reason, code) => {
      if (code === 'approval_unavailable') view.approvalRefused = reason; else view.formError = reason;
      render();
      focus('forge-approve');
    },
  });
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

/** Connect GitHub or GitLab (`#settings/connections/github`, `#settings/connections/gitlab`): give Unfold access, see what it reaches, repair it or take it away. A person who came from a project goes back there. */
export default {
  id: 'connect-forge',
  match: hash => { const [, kind] = /^settings\/connections\/([a-z]+)$/.exec(hash) ?? []; return forgeWords(kind) ? { kind } : null; },
  enter,
  render,
  actions: {
    'forge-reload': reload,
    'forge-approve': approve,
    'forge-scope': control => { Object.assign(view, { scope: control.dataset.scope, formError: '' }); render(); focus('forge-approve'); },
    'forge-choose-all': chooseAll,
    'forge-group': control => connectGroup(control.dataset.group),
    'forge-approve-cancel': () => { stopApproving(); render(); focus('forge-approve'); },
    'forge-way': control => { stopApproving(); Object.assign(view, { way: control.dataset.way, formError: '' }); render(); focus('forge-way'); },
    'forge-install': control => toGitHub(`install-${control.dataset.app}`, { method: 'install', app: control.dataset.app, ...(control.dataset.connection ? { connection: control.dataset.connection } : {}) }),
    'forge-another': () => { stopApproving(); Object.assign(view, { another: !view.another, replacing: '', formError: '', group: '', way: view.another ? '' : 'new' }); render(); focus(view.another ? 'forge-connect-title' : 'forge-another'); },
    'forge-replace': control => { stopApproving(); Object.assign(view, { replacing: view.replacing === control.dataset.connection ? '' : control.dataset.connection, another: false, formError: '', way: '', group: '' }); render(); focus('forge-token'); },
    'forge-remove': removeRepository,
    'forge-disconnect': disconnect,
  },
  inputs: {
    '[data-forge-query]': control => { view.query = control.value; render(); },
    '[data-forge-repository]': control => { view.chosen = [...view.chosen.filter(path => path !== control.value), ...(control.checked ? [control.value] : [])]; render(); },
  },
  forms: { 'forge-repositories': () => view.chosen.length && connectRepositories([...view.chosen]), 'forge-token': connectWithToken, 'forge-app': data => toGitHub('connect', { method: 'manifest', ...(data.owner.trim() ? { owner: data.owner.trim() } : {}) }) },
};
