import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, notify, safeUrl } from '../core/dom.js';
import { checkRow } from '../core/check-row.js';
import { focusOn } from '../core/focus.js';
import { date } from '../core/format.js';
import { button, callout, card, cluster, copyLine, disclosure, emptyState, field, form, guidedSteps, note, row, rows, skeleton, stack, timeAgo } from '../components/index.js';
import { confirmAction } from './dialogs.js';
import { failureOf } from '../core/failure.js';
import { notReadYet, renderSettings } from './settings-page.js';

const fresh = () => ({ providers: null, error: '', provider: '', steps: [], picked: '', check: null, checking: false, checkError: '', repository: '', name: '', sources: null, connections: null, manageTenants: [], tenant: '', tests: {}, replacing: false, connectionBusy: false, connectionError: '', connectionTest: null, saving: false, saveError: '', saved: null });
const view = fresh();
onForget(() => Object.assign(view, fresh()));

const looks = {
  ok: { tone: 'success', glyph: 'check-circle', label: 'Works' },
  warning: { tone: 'attention', glyph: 'alert', label: 'Check' },
  problem: { tone: 'danger', glyph: 'x-circle', label: 'Broken' },
};

const current = () => (view.providers || []).find(entry => entry.provider === view.provider);
const levelLabel = (provider, kind) => provider.levels.find(level => level.kind === kind)?.label || kind;
const projectLabel = provider => provider.levels.at(-1)?.label || 'project';
const article = word => (/^[aeiou]/i.test(word) ? 'an' : 'a');
const connectionOf = provider => (view.connections || []).find(entry => entry.provider === provider.provider);

/**
 * The `taskSources` entry an administrator adds for a checked project, with the repository the person chose.
 * @param {object|undefined} entry The entry `GET /api/task-setup/{provider}/projects/{project}` drafted.
 * @param {string} repositoryId
 * @returns {string}
 */
export function sourceEntry(entry, repositoryId) {
  if (!entry) return '';
  return JSON.stringify({ ...entry, repositoryId: repositoryId || 'REPOSITORY-ID' }, null, 2);
}

/**
 * The check list of a connection check: each finding with its badge, and the fix under one that is not fine.
 * @param {{ checks: object[] }} result
 * @param {string} prefix
 * @returns {string}
 */
export function checkList(result, prefix) {
  return rows(result.checks.map(entry => checkRow({ id: `${prefix}-${entry.id}`, title: entry.title, look: looks[entry.status] || looks.warning, level: 4, textHtml: `${escape(entry.text)}${entry.code ? ` <code>${escape(entry.code)}</code>` : ''}`, next: entry.status === 'ok' ? '' : entry.fix })), { ordered: true });
}

/**
 * The tasks an import would read, as a short list: reference, title, assignees, labels and due date.
 * @param {{ tasks: object[], more: boolean }} preview
 * @returns {string}
 */
export function previewList(preview) {
  if (!preview.tasks.length) return '';
  const lines = preview.tasks.map(task => {
    const facts = [task.assignees.length ? `Assigned to ${task.assignees.join(', ')}` : 'Nobody assigned', task.labels.length ? task.labels.join(', ') : '', task.dueAt ? `Due ${date(task.dueAt)}` : ''].filter(Boolean).join(' · ');
    const excerpt = task.excerpt || 'No description. An agent gets only the title.';
    return row({ level: 4, title: `${task.reference} ${task.title}`, ...(safeUrl(task.url) ? { href: task.url, external: true } : {}), text: task.titleOnly ? '' : facts, extra: task.titleOnly ? '' : `<p class="meta">${escape(excerpt)}</p>` });
  });
  return rows([row({ title: `What Unfold reads${preview.more ? ', the first few' : ''}` }), ...lines]);
}

/**
 * Why Unfold needs a tracker account of its own and how to make one, in the tracker's own steps.
 * @param {{ label: string, serviceAccount: { noun: string, steps: string[], docs: string } }} provider
 * @returns {string}
 */
export function serviceAccountGuide(provider) {
  const guide = provider.serviceAccount;
  const label = escape(provider.label);
  const why = `<p>Handing a task to an agent means Unfold assigns it to a Team's ${label} user and leaves a note on it. Unfold does that as a ${escape(guide.noun)} of its own, so a hand-off does not depend on who happens to be signed in, and keeps working when people leave. Everyone still links their own ${label} account to look around; this account only acts when someone hands work off.</p>`;
  const docs = safeUrl(guide.docs);
  const more = docs ? `<p class="meta"><a href="${escape(docs)}" target="_blank" rel="noopener noreferrer">How ${label} tokens work<span class="sr-only"> (opens in a new tab)</span></a></p>` : '';
  return `${why}${guidedSteps(guide.steps.map(title => ({ title })), { all: true })}${more}`;
}

/**
 * The card for the tracker account Unfold acts as: who it is and when its token was set, or how to add one.
 * @param {object} provider One entry of `GET /api/task-setup`.
 * @param {object|undefined} connection The provider's entry of `GET /api/tracker-connections`.
 * @param {{ manageTenants: string[], tenant?: string, replacing?: boolean, busy?: boolean, error?: string, test?: object|null }} options
 * @returns {string}
 */
export function connectionCard(provider, connection, { manageTenants = [], tenant = '', replacing = false, busy = false, error = '', test = null } = {}) {
  const guide = provider.serviceAccount;
  if (!guide) return '';
  const title = `Unfold's ${guide.noun}`;
  const tokenForm = submit => form({
    name: 'connection-token', error,
    fields: [field({ id: 'setup-token', name: 'token', label: guide.tokenLabel, type: 'password', autocomplete: 'off', spellcheck: false, required: true, hint: `Unfold checks it with ${provider.label}, stores it encrypted and never shows it again.` }), tenantField(manageTenants, tenant)].filter(Boolean),
    actions: [button({ type: 'submit', label: submit, variant: 'primary', busy })],
  });
  if (!connection) {
    const add = manageTenants.length ? tokenForm('Check and save') : note({ text: 'Only an administrator adds it. Send them this page.' });
    return card({ id: 'setup-service', title, subtitle: `Not added yet. Saved ${projectLabel(provider)}s can be read, but not handed to agents from Unfold.`, body: stack([serviceAccountGuide(provider), add]) });
  }
  const missing = connection.token !== 'set';
  const who = connection.account ? `<strong>${escape(connection.account)}</strong>` : 'an account Unfold could not name';
  const standing = missing
    ? callout({ tone: 'danger', icon: 'x-circle', title: 'No token stored', body: `<p>Unfold cannot hand tasks off until an administrator pastes the token of ${who} again, for example after this Tenant was imported.</p>` })
    : note({ icon: 'check-circle', html: `Unfold hands tasks off as ${who}. Token added ${timeAgo(connection.tokenSetAt || connection.updatedAt)} by ${escape(connection.updatedBy)}.` });
  const tested = test ? `<div role="status">${testAnswer(test, 'connection-test')}</div>` : '';
  const inUse = connection.sources.length > 0;
  const manage = connection.manage ? cluster([
    button({ label: missing ? 'Paste the token' : 'Replace token', size: 'sm', action: 'connection-replace', disabled: replacing }),
    button({ label: 'Remove', size: 'sm', variant: 'danger-ghost', action: 'connection-remove', data: { id: connection.id }, disabled: inUse, title: inUse ? 'Remove the task sources that use it first.' : '' }),
  ]) : '';
  const uses = connection.sources.length === 1 ? 'One task source uses it.' : `${connection.sources.length || 'No'} task sources use it.`;
  return card({
    id: 'setup-service', title, subtitle: `${connection.tenant === 'default' ? '' : `Tenant ${connection.tenant}. `}${uses}`,
    actions: button({ label: 'Test', icon: 'refresh', size: 'sm', action: 'connection-test', data: { id: connection.id }, busy: Boolean(test?.busy) }),
    body: stack([standing, tested, connection.manage && (replacing || missing) ? tokenForm('Check and replace') : '', manage, disclosure({ summary: `Why Unfold needs a ${guide.noun} of its own`, plain: true, body: serviceAccountGuide(provider) })].filter(Boolean)),
  });
}

function testAnswer({ busy, error, result }, prefix) {
  if (busy) return `<div aria-busy="true">${skeleton({ rows: 2 })}</div>`;
  if (error) return `<p role="alert">${escape(error)}</p>`;
  return `${checkList(result, prefix)}${result.preview ? previewList(result.preview) : ''}`;
}

function tenantField(tenants, chosen) {
  if (tenants.length < 2) return '';
  return field({ id: 'setup-tenant', name: 'tenant', label: 'Tenant', type: 'select', value: chosen, options: tenants.map(tenant => ({ value: tenant, label: tenant })), data: { setupTenant: '' } });
}

/**
 * Where a task source is kept, for the Connected now list.
 * @param {{ managedBy?: string }} source
 * @returns {string}
 */
export function sourceOrigin(source) {
  return source.managedBy === 'unfold' ? 'Added here' : 'Set by the installation';
}

function providerIntro(provider) {
  if (provider.linked) return note({ icon: 'check-circle', html: `Looking through ${escape(provider.label)} as <strong>${escape(provider.login || 'your linked account')}</strong>. You see only what that account sees.` });
  return callout({ tone: 'attention', icon: 'link', title: `Link your ${provider.label} account first`, body: `<p>Unfold looks through ${escape(provider.label)} with your own account, so you pick by name instead of copying ids. It only reads while you set up.</p>`, actions: button({ label: `Link ${provider.label}`, href: `#settings/accounts/${encodeURIComponent(provider.linkProvider)}`, variant: 'primary', size: 'sm' }) });
}

function stepField(provider, step, index) {
  const kinds = [...new Set((step.entries || []).map(entry => entry.kind))];
  const label = index === 0 ? levelLabel(provider, kinds[0] || provider.levels[0].kind) : kinds.map(kind => levelLabel(provider, kind)).join(' or ') || 'Next';
  if (step.error) return callout({ tone: 'danger', icon: 'x-circle', title: `Could not read ${label}`, body: `<p role="alert">${escape(step.error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'setup-retry', data: { step: index } }) });
  if (!step.entries) return `<div aria-busy="true">${skeleton({ rows: 1 })}</div>`;
  if (!step.entries.length) return emptyState({ compact: true, icon: 'inbox', title: 'Nothing here your account can see', body: `Archived items are left out. Choose another one above, or ask for access in ${escape(provider.label)}.` });
  const entriesOf = kind => step.entries.filter(entry => entry.kind === kind).map(entry => ({ value: `${entry.kind}:${entry.id}`, label: entry.name }));
  const options = kinds.length > 1 ? kinds.map(kind => ({ group: levelLabel(provider, kind), options: entriesOf(kind) })) : entriesOf(kinds[0]);
  return field({ id: `setup-step-${index}`, label, type: 'select', value: step.picked, options: [{ value: '', label: `Choose ${article(label)} ${label.toLowerCase()}` }, ...options], data: { setupStep: index } });
}

const pickers = provider => provider.linked ? view.steps.map((step, index) => stepField(provider, step, index)) : [];

function configurationEntry(provider) {
  const last = projectLabel(provider);
  const entry = copyLine({ label: 'Entry for the administrator', text: sourceEntry(view.check.entry, view.repository), multiline: true });
  return stack([entry, guidedSteps([
    { title: 'Add it to the configuration', body: `<p>An administrator adds this entry to <code>taskSources</code> and restarts Unfold. The entry holds no token: everyone reads with their own linked ${escape(provider.label)} account.</p>` },
    { title: 'Let Ploeg route it', body: `<p>Handing a task over assigns a Team's ${escape(provider.label)} user. Ploeg starts only when its tracker configuration routes this ${escape(last)} to a Team, the Team's user is a member of the ${escape(last)}, and ${escape(provider.label)} tells Ploeg about assignments. <a href="#settings/connections">Connections</a> shows each of these after the restart.</p>` },
  ], { all: true })]);
}

function saveForm(provider, fields) {
  const { check } = view;
  const noun = provider.serviceAccount.noun;
  const connection = check.connection ? (view.connections || []).find(entry => entry.id === check.connection.id) : undefined;
  if (!connection) return stack([...fields, note({ text: `Saving here needs Unfold's ${noun} first, above.` })]);
  if (!connection.manage) return stack([...fields, note({ text: 'Only an administrator saves it. Send them this page.' })]);
  const save = button({ type: 'submit', label: 'Save', variant: 'primary', data: { setupSave: '' }, disabled: !view.repository || !view.name.trim(), busy: view.saving });
  return form({ name: 'setup-save', fields, error: view.saveError, actions: [save], note: `Unfold keeps it in its own database and reads it with ${connection.account || `its ${noun}`}. Its tasks show on Tasks at once; no restart.` });
}

function addSection(provider) {
  const { check } = view;
  if (!check?.entry) return '';
  const last = projectLabel(provider);
  if (view.saved) return callout({ tone: 'success', icon: 'check-circle', title: `Saved as ${view.saved.name}`, body: `<p>Its tasks are on <a href="#tasks">Tasks</a>. Ploeg starts work on one only once its tracker configuration routes this ${escape(last)} to a Team; <a href="#settings/connections">Connections</a> shows whether it does.</p>` });
  if (check.registered.length) return callout({ tone: 'success', icon: 'check-circle', title: 'Already connected', body: `<p>${escape(check.registered.map(entry => entry.name).join(', '))} already ${check.registered.length === 1 ? 'reads' : 'read'} this ${escape(last)}. Its tasks are on <a href="#tasks">Tasks</a>.</p>` });
  const repositories = state.bootstrap?.repositories || [];
  const repository = repositories.length
    ? field({ id: 'setup-repository', label: 'Repository the work goes to', type: 'select', value: view.repository, options: [{ value: '', label: 'Choose a repository' }, ...repositories.map(entry => ({ value: entry.id, label: entry.name }))], hint: 'Agents open their pull requests here.', data: { setupRepository: '' } })
    : note({ icon: 'alert', text: 'No repository is registered yet. An administrator registers one first.' });
  const saves = Boolean(provider.serviceAccount);
  const name = field({ id: 'setup-name', label: 'Name', maxlength: 100, value: view.name, hint: `How this ${last} is named on Tasks and Now.`, data: { setupName: '' } });
  const body = saves ? [saveForm(provider, [repository, name]), disclosure({ summary: 'Keep it in the server configuration instead', plain: true, body: configurationEntry(provider) })] : [repository, configurationEntry(provider)];
  return card({ id: 'setup-add', title: 'Add it to Unfold', subtitle: saves ? 'Save it here, or hand an administrator the entry for the server configuration.' : 'Connections live in the server configuration, so an administrator adds this one.', body: stack(body) });
}

function checkSection(provider) {
  if (view.checking) return card({ title: `Checking ${projectLabel(provider)}`, body: `<div aria-busy="true">${skeleton({ rows: 3 })}</div>` });
  if (view.checkError) return callout({ tone: 'danger', icon: 'x-circle', title: 'Could not check it', body: `<p role="alert">${escape(view.checkError)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'setup-check-again' }) });
  const { check } = view;
  if (!check) return '';
  const where = check.project ? [...check.project.path, check.project.name].join(' › ') : '';
  const found = card({
    id: 'setup-check', title: where || 'Connection check', subtitle: check.ok ? 'Unfold can read it. Nothing was changed.' : 'Fix what is broken, then check again. Nothing was changed.',
    actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'setup-check-again' }), flush: true, body: `${checkList(check, 'setup-check')}${previewList(check.preview)}`,
  });
  return `${found}${check.ok ? addSection(provider) : ''}`;
}

function removable(source) {
  if (source.managedBy !== 'unfold') return false;
  return Boolean((view.connections || []).find(entry => entry.id === source.connection)?.manage);
}

function sourceRow(source) {
  const test = view.tests[source.id];
  const remove = removable(source) ? button({ label: 'Remove', ariaLabel: `Remove ${source.name}`, size: 'sm', variant: 'ghost', action: 'source-remove', data: { id: source.id, connection: source.connection } }) : '';
  const again = button({ label: 'Test connection', size: 'sm', action: 'setup-test', data: { id: source.id }, busy: Boolean(test?.busy) });
  return row({ id: `source-${source.id}`, level: 3, title: source.name, meta: sourceOrigin(source), controls: `${again}${remove}`, extra: test ? `<div role="status">${testAnswer(test, `test-${source.id}`)}</div>` : '' });
}

const registered = () => view.sources?.length ? card({ id: 'setup-sources', title: 'Connected now', count: view.sources.length, subtitle: 'Test one to see whether Unfold can read it, as whom, and what it reads. A test changes nothing.', flush: true, body: rows(view.sources.map(sourceRow)) }) : '';

function parts() {
  if (view.error || !view.providers) return [notReadYet({ error: view.error, title: 'Could not load tracker setup', retry: 'setup-reload' })];
  const provider = current();
  if (!provider) return [card({ body: emptyState({ icon: 'link', title: 'No tracker can be set up by name here', body: 'Setting up by name needs a tracker whose accounts people link to this workbench. Until an administrator configures one, connections are added to the server configuration by hand.' }) }), registered()];
  const choose = view.providers.length > 1 ? field({ id: 'setup-provider', label: 'Tracker', type: 'select', value: view.provider, options: view.providers.map(entry => ({ value: entry.provider, label: entry.label })), data: { setupProvider: '' } }) : '';
  return [
    card({ id: 'setup-pick', title: 'Choose where the tasks are', subtitle: `Pick by name, down to the ${projectLabel(provider).toLowerCase()} whose open tasks Unfold should show.`, body: stack([choose, providerIntro(provider), ...pickers(provider)].filter(Boolean)) }),
    connectionCard(provider, connectionOf(provider), { manageTenants: view.manageTenants, tenant: view.tenant, replacing: view.replacing, busy: view.connectionBusy, error: view.connectionError, test: view.connectionTest }),
    checkSection(provider),
    registered(),
  ];
}

function render() {
  if (state.view !== 'task-setup') return;
  renderSettings(parts(), { title: 'Connect a tracker', subtitle: 'Pick a board by name, check that Unfold can read it, see what it would import, and save it.' });
}

async function loadStep(index, parent) {
  const provider = current();
  view.steps = view.steps.slice(0, index);
  view.steps[index] = { parent, entries: null, picked: '', error: '' };
  render();
  const query = parent ? `?kind=${encodeURIComponent(parent.kind)}&id=${encodeURIComponent(parent.id)}` : '';
  try { view.steps[index].entries = (await api(`/api/task-setup/${encodeURIComponent(provider.provider)}/scopes${query}`)).entries; }
  catch (error) { if (view.steps[index]) view.steps[index].error = error.message; }
  const only = view.steps[index]?.entries;
  if (only?.length === 1 && only[0].children && !only[0].project) { view.steps[index].picked = `${only[0].kind}:${only[0].id}`; return loadStep(index + 1, only[0]); }
  render();
}

async function checkProject(id) {
  const provider = current();
  view.picked = id; view.check = null; view.checkError = ''; view.checking = true; view.saved = null; view.saveError = '';
  render();
  try {
    view.check = await api(`/api/task-setup/${encodeURIComponent(provider.provider)}/projects/${encodeURIComponent(id)}`);
    if (view.check.entry) view.name = view.check.entry.name;
  }
  catch (error) { view.checkError = error.message; }
  finally { view.checking = false; render(); }
}

function pick(element) {
  const index = Number(element.dataset.setupStep);
  const step = view.steps[index];
  if (!step) return;
  step.picked = element.value;
  view.steps = view.steps.slice(0, index + 1);
  view.check = null; view.checkError = ''; view.saved = null;
  const entry = (step.entries || []).find(item => `${item.kind}:${item.id}` === element.value);
  if (!entry) return render();
  if (entry.project) return void checkProject(entry.id);
  return void loadStep(index + 1, entry);
}

async function test(control) {
  const id = control.dataset.id;
  view.tests[id] = { busy: true };
  render();
  try { view.tests[id] = { result: await api(`/api/task-sources/${encodeURIComponent(id)}/check`) }; }
  catch (error) { view.tests[id] = { error: error.message }; }
  render();
}

async function refreshLists() {
  const [sources, connections] = await Promise.all([api('/api/task-sources'), api('/api/tracker-connections')]);
  view.sources = sources;
  if (state.bootstrap) state.bootstrap.taskSources = sources;
  view.connections = connections.connections;
  view.manageTenants = connections.manageTenants;
  if (!view.manageTenants.includes(view.tenant)) view.tenant = view.manageTenants[0] || '';
}

async function saveToken(data, form) {
  const provider = current();
  const connection = connectionOf(provider);
  view.connectionBusy = true; view.connectionError = '';
  render();
  try {
    if (connection) await api(`/api/tracker-connections/${encodeURIComponent(connection.id)}/token`, { method: 'PUT', body: JSON.stringify({ token: data.token }) });
    else await api('/api/tracker-connections', { method: 'POST', body: JSON.stringify({ provider: provider.provider, token: data.token, ...(view.tenant ? { tenant: view.tenant } : {}) }) });
    form.reset();
    view.replacing = false; view.connectionTest = null;
    notify(connection ? 'Token replaced. Unfold uses the new one from now on.' : `Unfold's ${provider.serviceAccount.noun} is added.`);
    await refreshLists();
    if (view.picked) await checkProject(view.picked);
  } catch (error) { view.connectionError = error.message; }
  finally { view.connectionBusy = false; render(); }
}

async function testConnection(control) {
  view.connectionTest = { busy: true };
  render();
  try { view.connectionTest = { result: await api(`/api/tracker-connections/${encodeURIComponent(control.dataset.id)}/check`) }; }
  catch (error) { view.connectionTest = { error: error.message }; }
  render();
}

function removeConnection(control) {
  const provider = current();
  confirmAction(`Remove Unfold's ${provider.serviceAccount.noun}?`, 'Unfold forgets its token at once. Task sources saved here can no longer be handed off until it is added again.', 'Remove', async () => {
    try {
      await api(`/api/tracker-connections/${encodeURIComponent(control.dataset.id)}`, { method: 'DELETE' });
      notify(`Unfold's ${provider.serviceAccount.noun} is removed and its token forgotten.`);
      view.connectionTest = null;
      await refreshLists();
    } catch (error) { notify(error.message, true); }
    render();
  }, { tone: 'danger' });
}

function removeSource(control) {
  const source = (view.sources || []).find(entry => entry.id === control.dataset.id);
  confirmAction(`Remove ${source?.name || 'this task source'}?`, 'Its tasks stop showing in Unfold. Work Items it already started stay in Ploeg, and nothing changes in the tracker.', 'Remove', async () => {
    try {
      await api(`/api/tracker-connections/${encodeURIComponent(control.dataset.connection)}/sources/${encodeURIComponent(control.dataset.id)}`, { method: 'DELETE' });
      notify(`${source?.name || 'The task source'} is removed.`);
      await refreshLists();
    } catch (error) { notify(error.message, true); }
    render();
  }, { tone: 'danger' });
}

async function save() {
  const check = view.check;
  if (!check?.connection || !check.project) return;
  view.saving = true; view.saveError = '';
  render();
  try {
    const { source } = await api(`/api/tracker-connections/${encodeURIComponent(check.connection.id)}/sources`, { method: 'POST', body: JSON.stringify({ project: check.project.id, name: view.name.trim(), repositoryId: view.repository }) });
    view.saved = source;
    notify(`${source.name} is saved. Its tasks are on Tasks.`);
    await refreshLists();
  } catch (error) { view.saveError = error.message; }
  finally { view.saving = false; render(); }
}

async function load() {
  view.error = '';
  try {
    const [setup] = await Promise.all([api('/api/task-setup'), refreshLists()]);
    view.providers = setup.providers;
    if (!current()) view.provider = view.providers[0]?.provider || '';
  } catch (error) { view.error = failureOf(error); }
  render();
  if (current()?.linked && !view.steps.length) await loadStep(0, undefined);
}

/** Connect a tracker (`#settings/task-setup`): add the tracker account Unfold acts as, pick a board by name with your linked account, test it, preview what an import reads and save it, or copy the entry an administrator adds; test and remove the connections already there. */
export default {
  id: 'task-setup',
  match: hash => hash === 'settings/task-setup' ? {} : null,
  load,
  render,
  actions: {
    'setup-reload': () => { Object.assign(view, fresh()); render(); return load(); },
    'setup-retry': control => { const index = Number(control.dataset.step); return loadStep(index, view.steps[index]?.parent); },
    'setup-check-again': () => view.picked ? checkProject(view.picked) : undefined,
    'setup-test': test,
    'connection-test': testConnection,
    'connection-replace': () => { view.replacing = true; view.connectionError = ''; render(); focusOn('setup-token'); },
    'connection-remove': removeConnection,
    'source-remove': removeSource,
  },
  forms: { 'connection-token': saveToken, 'setup-save': save },
  changes: {
    '[data-setup-step]': pick,
    '[data-setup-repository]': element => { view.repository = element.value; render(); },
    '[data-setup-tenant]': element => { view.tenant = element.value; },
    '[data-setup-provider]': element => { view.provider = element.value; view.steps = []; view.check = null; view.replacing = false; view.connectionTest = null; render(); if (current()?.linked) void loadStep(0, undefined); },
  },
  inputs: {
    '[data-setup-name]': element => { view.name = element.value; const save = document.querySelector('[data-setup-save]'); if (save) save.disabled = !view.repository || !view.name.trim(); },
  },
};
