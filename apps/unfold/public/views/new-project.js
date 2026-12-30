import { state, disconnect, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { announce, notify } from '../core/dom.js';
import { focusOn } from '../core/focus.js';
import { accountsOf, addToProjectMarkup, nameFrom, newProjectMarkup, openStep, repositoryChoices, setupBody, withOnlyChoices } from '../core/new-project.js';
import { freshPicker, listIdFrom, onlyWayDown } from '../core/list-picker.js';
import { dropDraft, freshDraft, leaveProject, returnedToProject, saveDraft, savedDraft } from '../core/project-draft.js';
import { renderSettings } from './settings-page.js';

const freshPage = () => ({ project: null, what: '', options: null, error: '', denied: '', draft: freshDraft(), reached: {}, query: '', picker: freshPicker(), busy: '', busySince: 0, problem: '' });
const view = { ...freshPage(), page: 0, level: 0 };
onForget(() => Object.assign(view, freshPage(), { page: view.page + 1 }));

const showing = () => state.view === 'new-project';
const path = () => view.project ? `projects/${view.project.id}/${view.what}` : 'projects/new';
const address = (id, rest = '') => `/api/client-projects/${encodeURIComponent(id)}${rest}`;
const picking = () => view.project ? view.what : openStep(view.draft, view.options);

function page() {
  const all = { label: 'Projects', href: '#projects' };
  if (!view.project) return [newProjectMarkup(view), { title: 'New project', subtitle: 'Point Unfold at your code and your tasks. You can change all of it later.', back: all, breadcrumbs: [all, { label: 'New project' }] }];
  const project = { label: view.project.name || 'Project', href: `#projects/${view.project.id}` };
  const title = view.what === 'code' ? 'Add a repository' : 'Add a List';
  return [addToProjectMarkup({ ...view, named: view.project.targets }, view.what), { title, back: project, breadcrumbs: [all, project, { label: title }] }];
}

function render() {
  if (!showing()) return;
  const scrolled = document.getElementById('project-repositories')?.scrollTop ?? 0;
  const [content, header] = page();
  renderSettings(content, header);
  const list = document.getElementById('project-repositories');
  if (list) list.scrollTop = scrolled;
}

function keep(changes) {
  view.draft = { ...view.draft, ...changes };
  if (view.options) view.draft = withOnlyChoices(view.draft, view.options);
  saveDraft(view.draft);
}

async function readRepositories(again = false) {
  const { page: mine } = view;
  await Promise.all(accountsOf(view.options.forges).filter(({ id }) => again || !view.reached[id]).map(async ({ id, tool }) => {
    let repositories = [];
    let after = null;
    do {
      let reached;
      try {
        const next = await api(`/api/onboarding/${tool.kind}/connections/${encodeURIComponent(id)}/repositories${after ? `?after=${encodeURIComponent(after)}` : ''}`);
        repositories = [...repositories, ...next.repositories];
        after = next.nextCursor ?? null;
        reached = { repositories, more: Boolean(after) };
      } catch (error) {
        after = null;
        reached = { repositories, error: error.message };
      }
      if (mine !== view.page) return;
      view.reached = { ...view.reached, [id]: reached };
      if (picking() === 'code') render();
    } while (after);
  }));
}

const trackerOf = account => accountsOf(view.options.trackers).find(entry => entry.id === account)?.tool.kind;

async function readLists(after) {
  const { picker, page: mine } = view;
  const reading = ++view.level;
  const parent = picker.trail.at(-1)?.ref;
  const query = new URLSearchParams({ ...(parent ? { parent } : {}), ...(after ? { after } : {}) });
  let level, failure;
  try { level = await api(`/api/onboarding/${trackerOf(picker.account)}/connections/${encodeURIComponent(picker.account)}/lists${query.size ? `?${query}` : ''}`); }
  catch (error) { failure = error; }
  if (reading !== view.level || mine !== view.page) return;
  if (failure) { if (failure.status !== 401) picker.error = `${failure.message} You can paste a link to the List instead.`; return render(); }
  const only = after ? null : onlyWayDown(level);
  if (only) {
    picker.trail = [...picker.trail, { ref: only.ref, name: only.untrusted?.name || only.id, skipped: true }];
    return readLists();
  }
  picker.level = after && picker.level ? { ...level, scopes: [...picker.level.scopes, ...level.scopes] } : level;
  render();
}

async function readStep() {
  if (picking() === 'code') return readRepositories();
  if (picking() !== 'tasks' || view.picker.level) return;
  const [account] = accountsOf(view.options.trackers);
  if (!account) return;
  if (!view.picker.account) view.picker = freshPicker(account.id);
  await readLists();
}

async function load() {
  const { page: mine } = view;
  view.error = '';
  try {
    const [options, project] = await Promise.all([api('/api/client-projects/options'), view.project ? api(address(view.project.id)).then(answer => answer.project) : null]);
    if (mine !== view.page) return;
    Object.assign(view, { options, project });
    if (!project) keep({});
  } catch (error) { if (mine === view.page && error.status !== 401) view[error.status === 403 && !view.project ? 'denied' : 'error'] = error.message; }
  render();
  if (view.options) await readStep();
}

async function enter({ id = '', what = '' }) {
  disconnect(); state.session = null; state.view = 'new-project';
  Object.assign(view, freshPage(), { page: view.page + 1, project: id ? { id, name: '', targets: [] } : null, what, draft: id ? freshDraft() : savedDraft() });
  returnedToProject();
  render();
  await load();
}

function goToStep(step) {
  keep({ open: step });
  view.problem = '';
  render();
  focusOn(`project-step-${step}`);
  void readStep();
}

function answer(changes) {
  keep({ ...changes, open: '' });
  view.problem = '';
  render();
  const next = openStep(view.draft, view.options);
  focusOn(next === 'finish' ? 'project-name' : `project-step-${next}`);
  void readStep();
}

async function add(rest, body, done) {
  const { project, page: mine } = view;
  Object.assign(view, { busy: 'add', busySince: Date.now(), problem: '' });
  render();
  try {
    const { problem } = await api(address(project.id, rest), { method: 'POST', body: JSON.stringify(body) });
    if (mine !== view.page) return;
    notify(problem ? problem.message : done, Boolean(problem));
    location.hash = `projects/${project.id}/settings`;
  } catch (error) {
    if (mine !== view.page) return;
    Object.assign(view, { busy: '', problem: error.status === 401 ? '' : error.message });
    render();
  }
}

function pickRepository(control) {
  const chosen = repositoryChoices(view.options, view.reached, view.project?.targets).find(entry => entry.id === control.dataset.choice);
  if (!chosen) return;
  if (view.project) return add('/repositories', chosen.choice, `${chosen.name} is added.`);
  answer({ repository: { name: chosen.name, choice: chosen.choice }, ...(view.draft.named ? {} : { name: nameFrom(chosen.name) }) });
}

function pickList(id, name) {
  const list = { tracker: trackerOf(view.picker.account), connection: view.picker.account, id, name };
  if (view.project) return add('/lists', list, `${name || 'The List'} is added.`);
  answer({ tasks: 'list', list });
}

function openLevel(trail) {
  Object.assign(view.picker, { trail, level: null });
  render();
  return readLists().then(() => focusOn('list-picker'));
}

function typeLink(typing) {
  Object.assign(view.picker, { typing, typed: '', error: '', refused: false });
  render();
  if (typing) return focusOn('list-link');
  return view.picker.level ? focusOn('list-picker') : readLists();
}

function useLink({ link }) {
  view.picker.typed = String(link).trim();
  const id = listIdFrom(view.picker.typed);
  if (id) return pickList(id, `List ${id}`);
  view.picker.refused = true;
  render();
  focusOn('list-link');
}

async function create() {
  const { page: mine } = view;
  Object.assign(view, { busy: 'create', busySince: Date.now(), problem: '' });
  render();
  try {
    const { project, problem } = await api('/api/client-projects/setup', { method: 'POST', body: JSON.stringify(setupBody(view.draft)) });
    dropDraft();
    if (mine !== view.page) return;
    notify(problem ? problem.message : `${project.name} is made.`, Boolean(problem));
    announce(`${project.name} is made.`);
    location.hash = `projects/${project.id}`;
  } catch (error) {
    if (mine !== view.page) return;
    Object.assign(view, { busy: '', problem: error.status === 401 ? '' : error.message });
    render();
    focusOn('project-name');
  }
}

/**
 * Makes a project (`#projects/new`): where the code is, where the tasks come from and a name. The same two choices add a
 * repository (`#projects/<id>/code`) or a List (`#projects/<id>/tasks`) to a project that exists. What a person chose
 * survives the trip to a forge or tracker and back.
 */
export default {
  id: 'new-project',
  match: hash => {
    if (hash === 'projects/new') return {};
    const [, id, what] = /^projects\/(cp-[0-9a-f]{12})\/(code|tasks)$/.exec(hash) ?? [];
    return id ? { id, what } : null;
  },
  enter,
  render,
  actions: {
    'project-reload': load,
    'project-look': () => { view.reached = {}; render(); return view.options.manage ? readRepositories(true) : load(); },
    'project-leave': () => leaveProject(path()),
    'project-step': control => goToStep(control.dataset.step),
    'project-pick-repository': pickRepository,
    'project-start-here': () => answer({ tasks: 'here', list: null }),
    'list-open': control => openLevel([...view.picker.trail, { ref: control.dataset.ref, name: control.dataset.name }]),
    'list-level': control => openLevel(view.picker.trail.slice(0, Number(control.dataset.depth))),
    'list-more': () => readLists(view.picker.level?.nextCursor),
    'list-pick': control => pickList(control.dataset.id, control.dataset.name),
    'list-type': () => typeLink(true),
    'list-browse': () => typeLink(false),
  },
  forms: { 'project-create': create, 'list-link': useLink },
  inputs: {
    '[data-project-query]': element => { view.query = element.value; render(); },
    '[data-project-name]': element => { keep({ name: element.value, named: Boolean(element.value.trim()) }); render(); },
    '[data-list-link]': element => { view.picker.typed = element.value.trim(); },
  },
  changes: {
    '[data-project-field]': element => { keep({ [element.dataset.projectField]: element.value }); render(); },
    '[data-project-tracker]': element => { view.picker = freshPicker(element.value); render(); return readLists(); },
  },
};
