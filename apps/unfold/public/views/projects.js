import { state, onForget, disconnect } from '../core/state.js';
import { api, unauthorized, uploadRefusal } from '../core/api.js';
import { $, renderHtml, notify } from '../core/dom.js';
import { button, emptyState } from '../core/ui.js';
import { enabled, exposed } from '../core/flags.js';
import { projectBody, projectChoices, projectDetail, projectFailure, projectFileError, projectForm, projectList, projectProblems, projectValues } from '../core/projects.js';
import { shell } from '../shell.js';
import { openPloegDialog } from './ploeg-common.js';
import { canStartWork } from './start-work.js';
import { confirmAction, fieldError } from './dialogs.js';

const labsFlag = 'work.projects';
const newProject = 'new';
const empty = () => ({ id: '', tenants: null, detail: null, error: '', repositories: null, teams: null, uploading: false, editing: null, drafts: new Map(), read: 0 });
const view = empty();
onForget(() => Object.assign(view, empty(), { read: view.read + 1 }));

const address = (id, rest = '') => `/api/client-projects/${encodeURIComponent(id)}${rest}`;
const visible = id => state.view === 'projects' && view.id === id;
const editableTenants = () => (view.tenants ?? []).filter(tenant => tenant.mayEdit).map(tenant => tenant.tenant);

function labsNotice() {
  renderHtml(shell(emptyState({ icon: 'folder', title: 'Projects is a Labs feature', body: '<p>Turn on <strong>Projects</strong> under Settings › Labs to write a goal, a brief and files once and start work with them.</p>', actions: button({ label: 'Open Labs', href: '#settings/labs', variant: 'primary' }) }), { title: 'Projects' }));
}

function renderList() {
  const actions = editableTenants().length ? button({ label: 'New project', icon: 'plus', variant: 'primary', action: 'project-new' }) : '';
  renderHtml(shell(`<div class="projects">${projectList(view)}</div>`, { title: 'Projects', subtitle: 'What agents should know, written once. Work you start from a project gets it.', actions }));
}

function renderDetail() {
  const project = view.detail?.project;
  const start = project && canStartWork() ? button({ label: 'Start work', icon: 'plus', variant: 'primary', action: 'start-work', data: { project: project.id } }) : '';
  const edit = view.detail?.mayEdit ? button({ label: 'Edit', action: 'project-edit' }) : '';
  renderHtml(shell(projectDetail(view), { title: project?.name ?? 'Project', actions: `${edit}${start}`, back: { label: 'Projects', href: '#projects' }, breadcrumbs: [{ label: 'Projects', href: '#projects' }, { label: project?.name ?? 'Project' }] }));
}

function renderProjects() {
  if (!enabled(labsFlag)) return labsNotice();
  return view.id ? renderDetail() : renderList();
}

async function loadList() {
  const read = ++view.read;
  view.error = '';
  try { const { tenants } = await api('/api/client-projects'); if (read === view.read) view.tenants = tenants; }
  catch (error) { if (error.status !== 401 && read === view.read) view.error = error.message; }
  if (read === view.read && visible('')) renderProjects();
}

async function loadDetail(id) {
  const read = ++view.read;
  view.error = '';
  try { const detail = await api(address(id)); if (read === view.read) view.detail = detail; }
  catch (error) { if (error.status !== 401 && read === view.read) Object.assign(view, { detail: null, error: error.message }); }
  if (read === view.read && visible(id)) renderProjects();
}

async function loadPloeg() {
  const [repositories, teams] = await Promise.all([
    api('/api/ploeg/connections').then(answer => [...answer.repositories, ...answer.registered ?? []], () => []),
    api('/api/ploeg/teams').then(answer => answer.teams, () => []),
  ]);
  Object.assign(view, { repositories, teams });
}

function repositoriesLater() {
  const { id } = view;
  void loadPloeg().then(() => {
    if (visible(id) && !document.querySelector('dialog[open]')) renderProjects();
    if (view.editing) renderChoices();
  });
}

async function enterProjects({ id = '' } = {}) {
  disconnect(); state.session = null; state.view = 'projects';
  if (id !== view.id) Object.assign(view, { id, detail: null, error: '' });
  renderProjects();
  if (!enabled(labsFlag)) return;
  exposed(labsFlag, { screen: 'projects' });
  if (!view.repositories) repositoriesLater();
  await (id ? loadDetail(id) : loadList());
}

function formModel() {
  const { project, values, restored } = view.editing;
  return { project, values, restored, tenants: editableTenants(), repositories: view.repositories, teams: view.teams, demo: state.bootstrap?.mode === 'demo' };
}

function renderChoices() {
  const choices = $('#project-choices');
  if (choices) choices.innerHTML = projectChoices(formModel());
}

function openForm(project) {
  const key = project?.id ?? newProject;
  const values = view.drafts.get(key) ?? { ...projectValues(project), ...(project ? {} : { tenant: editableTenants()[0] ?? '' }) };
  view.editing = { key, project, values, restored: view.drafts.has(key) };
  const dialog = openPloegDialog(projectForm(formModel()));
  dialog.classList.add('sheet-dialog');
  dialog.addEventListener('close', () => { view.editing = null; }, { once: true });
  dialog.querySelector(project?.isDefault ? '#project-goal' : '#project-name')?.focus();
  if (!view.repositories) repositoriesLater();
}

function keepDraft(element) {
  if (!view.editing) return;
  const data = new FormData(element.form);
  const text = name => String(data.get(name) ?? '');
  view.editing.values = { name: text('name'), goal: text('goal'), brief: text('brief'), targets: data.getAll('targets').map(String), team: text('team'), budget: text('budget'), tenant: data.has('tenant') ? text('tenant') : view.editing.values.tenant };
  view.drafts.set(view.editing.key, view.editing.values);
}

async function discardDraft() {
  const { key, project } = view.editing;
  view.drafts.delete(key);
  $('#confirm-dialog').close();
  if (project) await loadDetail(project.id);
  openForm(project ? view.detail?.project : undefined);
}

async function saveProject(_, form) {
  const { key, project, values } = view.editing;
  const problems = projectProblems(values);
  const wrong = ['project-name', 'project-budget'].map(id => fieldError(form, id, problems[id])).find(control => control?.getAttribute('aria-invalid') === 'true');
  if (wrong) { wrong.focus(); return; }
  const body = JSON.stringify(projectBody(values, { project, tenant: values.tenant }));
  let saved;
  try { ({ project: saved } = project ? await api(address(project.id), { method: 'PATCH', body }) : await api('/api/client-projects', { method: 'POST', body })); }
  catch (error) { const failure = $('#project-failure'); if (failure) failure.innerHTML = projectFailure(error); else notify(error.message, true); return; }
  view.drafts.delete(key);
  form.closest('dialog')?.close();
  notify(project ? `Saved ${saved.name}.` : `Created ${saved.name}. Add its files here.`);
  if (project) await loadDetail(saved.id);
  else location.hash = `projects/${saved.id}`;
}

function removeProject() {
  const { project } = view.detail;
  confirmAction(`Remove ${project.name}?`, 'Its goal, brief and files are deleted. Work already started from it keeps running.', 'Remove project', async () => {
    await api(address(project.id), { method: 'DELETE' });
    notify(`Removed ${project.name}.`);
    location.hash = 'projects';
  }, { tone: 'danger' });
}

async function putFile(id, file) {
  const response = await fetch(address(id, `/files?${new URLSearchParams({ name: file.name })}`), { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream', 'X-Unfold-Request': '1' }, credentials: 'same-origin' });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) unauthorized();
  if (!response.ok) throw new Error(uploadRefusal(response.status, result, 'Unfold did not store the file.'));
}

async function addFiles(input) {
  const { id } = view;
  const files = [...input.files];
  const refused = files.map(projectFileError).filter(Boolean);
  const accepted = files.filter(file => !projectFileError(file));
  view.uploading = true;
  renderProjects();
  for (const file of accepted) {
    try { await putFile(id, file); }
    catch (error) { refused.push(`${file.name}: ${error.message}`); }
  }
  view.uploading = false;
  await loadDetail(id);
  const body = $('#project-files-body');
  if (!body || !visible(id)) return;
  fieldError(body, 'project-file', refused.join(' '));
  $('#project-file')?.focus();
}

function removeFile(element) {
  const { id } = view;
  const { file, name } = element.dataset;
  confirmAction(`Remove ${name}?`, 'New work no longer gets it. Work that already has it keeps it.', 'Remove file', async () => {
    await api(address(id, `/files/${encodeURIComponent(file)}`), { method: 'DELETE' });
    await loadDetail(id);
  }, { tone: 'danger' });
}

const fields = '[data-form="project"] :is(input, textarea, select)';

/**
 * Projects (`#projects` and `#projects/<id>`, the `work.projects` Labs flag): the goal, brief, files, repositories, Team
 * and budget people write once, and the work started from them. An edit survives closing its sheet until it is saved.
 */
export default {
  id: 'projects',
  match: hash => { const match = /^projects(?:\/(cp-[0-9a-f]{12}))?$/.exec(hash); return match ? (match[1] ? { id: match[1] } : {}) : null; },
  enter: enterProjects,
  render: renderProjects,
  actions: {
    'project-new': () => openForm(),
    'project-edit': () => openForm(view.detail.project),
    'project-discard': discardDraft,
    'project-remove': removeProject,
    'project-file-remove': removeFile,
    'projects-reload': loadList,
  },
  inputs: { [fields]: keepDraft },
  changes: { [fields]: keepDraft, '#project-file': addFiles },
  forms: { project: saveProject },
};
