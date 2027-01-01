import { state, onForget } from '../core/state.js';
import { api, unauthorized, uploadRefusal } from '../core/api.js';
import { $, clearTyped, renderHtml, notify, updateHtml } from '../core/dom.js';
import { button } from '../core/ui.js';
import { live } from '../core/live.js';
import { readDeliveryForm } from '../core/project-delivery.js';
import { projectBody, projectFileError, projectProblems, projectValues } from '../core/projects.js';
import { projectsWaiting } from '../core/counts.js';
import { projectFailure, projectForm, projectTeams } from '../screens/projects/form.js';
import { projectList } from '../screens/projects/list.js';
import { nextMarkup } from '../screens/projects/next.js';
import { projectSettings } from '../screens/projects/settings.js';
import { talkKnows, talkWork } from '../screens/projects/beside.js';
import { projectTalk, talkButtons, talkTabs, talkTurns } from '../screens/projects/talk.js';
import { titleFrom } from '../core/start-work.js';
import { linkOwnAccount } from '../core/own-account.js';
import { updateLanguage } from '../core/project-update.js';
import { updateSheet } from '../screens/projects/update.js';
import { page } from '../components/index.js';
import { shell } from '../shell.js';
import { openPloegDialog } from './ploeg-common.js';
import { canStartWork, startWorkFrom } from './start-work.js';
import { decideAnswer, openCoordination, openTell, readCoordination, saveCoordination, saveTell, stopCoordination } from './coordination.js';
import { checkOrder, readOrder, waitInOrder } from './task-order.js';
import { endStartPermission, openStartPermission, readStartPermission, saveStartPermission } from './start-permission.js';
import { confirmAction, fieldError } from './dialogs.js';
import { pickedAgents } from '../core/agent-picker.js';

const linksPace = 20000;
const readingPace = 3000;
const answerPace = 1200;
const empty = () => ({ id: '', settings: false, conversation: null, tab: 'talk', messages: new Map(), tenants: null, detail: null, links: null, notices: null, coordination: null, order: null, ordering: '', error: '', repositories: null, teams: null, agents: null, uploading: false, busy: '', busySince: 0, editing: null, telling: null, drafts: new Map(), read: 0 });
const view = empty();
onForget(() => Object.assign(view, empty(), { read: view.read + 1 }));

const address = (id, rest = '') => `/api/client-projects/${encodeURIComponent(id)}${rest}`;
const visible = id => state.view === 'projects' && view.id === id;
const focus = id => document.getElementById(id)?.focus({ preventScroll: true });

function focusNextStep() {
  const title = document.getElementById('project-next-title');
  title?.setAttribute('tabindex', '-1');
  title?.focus({ preventScroll: true });
}

function renderList() {
  const actions = view.tenants?.some(tenant => tenant.mayEdit) ? button({ label: 'New project', variant: 'primary', href: '#projects/new' }) : '';
  renderHtml(shell(page(projectList({ ...view, waits: projectsWaiting(state.latestNow) })), { title: 'Projects', subtitle: 'Your code, your tasks and what every agent should know, per project.', actions }));
}

function renderSettings() {
  const { project } = view.detail ?? {};
  const name = project?.name ?? 'Project', home = `#projects/${view.id}`;
  renderHtml(shell(projectSettings({ ...view, mayStart: canStartWork() }), { title: 'Project settings', subtitle: project?.name, back: { label: name, href: home }, breadcrumbs: [{ label: 'Projects', href: '#projects' }, { label: name, href: home }, { label: 'Settings' }] }));
}

const talkModel = () => ({ ...view, me: state.bootstrap?.user?.name, dictation: state.bootstrap?.dictation, draft: view.messages.get(view.id), next: nextMarkup({ detail: view.detail, links: view.links, mayStart: canStartWork() }, view.busy, view.busySince, { setupOnly: true }) });
const talkParts = { 'talk-next': model => model.next, 'talk-tabs': talkTabs, 'talk-turns': talkTurns, 'talk-buttons': talkButtons, 'talk-work': talkWork, 'talk-knows': talkKnows };
const atTheEnd = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80;
const toTheEnd = () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });

/** Draws the conversation page once and from then on only what changed in it, so a message being typed or spoken stays as it is. */
function renderTalk() {
  if (!view.detail || !view.conversation) { renderSettled(view.error ? projectSettings(view) : projectSettings({ detail: null })); return; }
  const model = talkModel();
  if (!$(`[data-talk="${view.id}"]`)) { renderSettled(`<div data-talk="${view.id}">${projectTalk(model)}</div>`); if (view.conversation.turns.length && view.tab === 'talk') toTheEnd(); return; }
  const follows = atTheEnd();
  $('#project-talk').dataset.shown = view.tab === 'work' ? 'beside' : 'main';
  for (const [id, part] of Object.entries(talkParts)) { const place = document.getElementById(id); if (place) updateHtml(place, part(model)); }
  if (follows && view.tab === 'talk') toTheEnd();
}

function renderSettled(body) {
  const name = view.detail?.project.name ?? 'Project';
  renderHtml(shell(body, { title: name, actions: view.detail ? button({ label: 'Team conversation', href: `#projects/${view.id}/room` }) + button({ label: 'Settings', href: `#projects/${view.id}/settings` }) : '', back: { label: 'Projects', href: '#projects' }, breadcrumbs: [{ label: 'Projects', href: '#projects' }, { label: name }] }));
}

const renderProjects = () => !view.id ? renderList() : view.settings ? renderSettings() : renderTalk();

async function loadList() {
  const read = ++view.read;
  view.error = '';
  try { const { tenants } = await api('/api/client-projects'); if (read === view.read) view.tenants = tenants; }
  catch (error) { if (error.status !== 401 && read === view.read) view.error = error.message; }
  if (read === view.read && visible('')) renderProjects();
}

async function importProjects({ dataset: { tenant } }) {
  const choices = view.tenants?.find(entry => entry.tenant === tenant && entry.mayEdit)?.suggested;
  if (view.busy || !choices?.length) return;
  view.busy = 'import';
  renderList();
  try {
    for (const { name, targets } of choices) {
      if (!visible('') || view.busy !== 'import') return;
      await api('/api/client-projects', { method: 'POST', body: JSON.stringify({ tenant, name, targets }) });
    }
  } catch (error) {
    if (error.status !== 401) notify(error.message, true);
  } finally {
    if (view.busy === 'import') {
      view.busy = '';
      if (visible('')) await loadList();
    }
  }
}

async function loadNotices(id) {
  if (view.notices || !view.detail?.permissions?.some(permission => permission.mine)) return;
  view.notices = await api('/api/me/notifications').catch(() => null);
  if (view.notices && visible(id)) renderProjects();
}

const talkAddress = (rest = '') => address(view.id, `/conversation${rest}`);

function hear(id, conversation) {
  if (!visible(id)) return;
  clearTimeout(view.answerSoon);
  if (conversation.answering) view.answerSoon = setTimeout(() => void readTalk(id).catch(() => hear(id, conversation)), answerPace);
  const answered = view.conversation?.answering && !conversation.answering;
  view.conversation = conversation;
  if (!view.settings) renderProjects();
  if (answered) void refreshDetail().catch(() => undefined);
}

async function readTalk(id) { hear(id, await api(address(id, '/conversation'))); }

async function say(_, form) {
  const { id } = view, field = form.elements.text, text = field.value.trim();
  if (!text || view.conversation?.answering) { field.focus(); return; }
  hear(id, await api(talkAddress(), { method: 'POST', body: JSON.stringify({ text }) }));
  clearTyped(form);
  view.messages.delete(id);
  field.focus();
  toTheEnd();
}

const keepMessage = field => { if (field.value) view.messages.set(view.id, field.value); else view.messages.delete(view.id); };
const stopAnswer = async () => { const { id } = view; hear(id, await api(talkAddress('/stop'), { method: 'POST', body: '{}' })); focus('talk-text'); };

function press(offer, change) {
  view.conversation = { ...view.conversation, turns: view.conversation.turns.map(turn => ({ ...turn, parts: turn.parts.map(part => part.kind === 'offer' && part.id === offer ? { ...part, ...change } : part) })) };
  renderProjects();
}

async function decideOffer(offer, yes) {
  const { id } = view;
  if (yes) press(offer, { state: 'doing' });
  try { hear(id, await api(address(id, `/conversation/offers/${encodeURIComponent(offer)}`), { method: 'POST', body: JSON.stringify({ yes }) })); }
  catch (error) { await readTalk(id).catch(() => undefined); throw error; }
}

async function yesTo({ dataset }) { await decideOffer(dataset.offer, true); await refreshDetail(); }
async function startEach({ dataset }) {
  const open = view.conversation.turns.find(turn => turn.id === dataset.turn)?.parts.filter(part => part.kind === 'offer' && part.state === 'open' && part.title) ?? [];
  for (const { id } of open) await decideOffer(id, true);
  await refreshDetail();
}

function fillIn({ dataset }) {
  const brief = dataset.turn ? view.conversation.turns.find(turn => turn.id === dataset.turn)?.text ?? '' : $('#talk-text')?.value.trim() ?? '';
  startWorkFrom({ title: titleFrom(brief), brief, project: view.id, started: () => refreshDetail().catch(() => undefined) });
}

function showTab({ dataset }) { view.tab = dataset.id; renderProjects(); if (view.tab === 'talk') toTheEnd(); else window.scrollTo({ top: 0 }); }

async function removeNote({ dataset }) {
  const { id } = view;
  const { project } = await api(address(id, `/notes/${encodeURIComponent(dataset.note)}`), { method: 'DELETE' });
  if (!visible(id)) return;
  view.detail = { ...view.detail, project };
  renderProjects();
}

const coarse = () => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
function sendKey(event) {
  if (event.target.id !== 'talk-text' || event.key !== 'Enter' || event.shiftKey || event.isComposing || coarse()) return false;
  event.preventDefault();
  if (!view.conversation?.answering) event.target.form.requestSubmit();
  return true;
}

async function loadCoordination(id) {
  const coordination = await readCoordination(id);
  if (coordination && visible(id)) showCoordination(id, coordination);
}

function showCoordination(id, coordination) {
  if (!visible(id) || JSON.stringify(coordination) === JSON.stringify(view.coordination)) return;
  view.coordination = coordination;
  renderProjects();
}

async function loadOrder(id) {
  const order = await readOrder(id);
  if (order) showOrder(id, order);
}

function showOrder(id, order) {
  if (!visible(id)) return;
  const reading = order.checks.some(check => check.state === 'reading');
  clearTimeout(view.orderSoon);
  if (reading) view.orderSoon = setTimeout(() => void loadOrder(id), readingPace);
  if (JSON.stringify(order) === JSON.stringify(view.order)) return;
  view.order = order;
  renderProjects();
}

/** Asks for one change to the order of the tasks, `busy` while it is on its way, and keeps the keyboard on the button. */
async function orderStep(busy, focused, request) {
  const { id } = view;
  view.ordering = busy;
  renderProjects();
  const order = await request(id);
  view.ordering = '';
  if (order) showOrder(id, order);
  if (!visible(id)) return;
  renderProjects();
  focus(focused);
}

const compareTasks = ({ id, dataset }) => orderStep('check', id, project => checkOrder(project, dataset.list));
const putInOrder = ({ id, dataset }) => orderStep(dataset.group, id, project => waitInOrder(project, dataset));

async function loadDetail(id) {
  const read = ++view.read;
  view.error = '';
  const links = api(address(id, '/links')).catch(() => null);
  try { const detail = await api(address(id)); if (read === view.read) view.detail = detail; }
  catch (error) { if (error.status !== 401 && read === view.read) Object.assign(view, { detail: null, error: error.message }); }
  if (read === view.read && visible(id) && (view.settings || view.error)) renderProjects();
  if (!view.settings && !view.error) await readTalk(id);
  void loadNotices(id);
  void loadCoordination(id);
  void loadOrder(id);
  const found = await links;
  if (read !== view.read || !found) return;
  view.links = found;
  if (visible(id)) renderProjects();
}

const readRepositories = () => api('/api/ploeg/connections').then(answer => [...answer.repositories, ...answer.registered ?? []]);

async function refreshList() {
  const [{ tenants }, repositories] = await Promise.all([api('/api/client-projects'), readRepositories().catch(() => view.repositories)]);
  if (!visible('')) return false;
  const changed = JSON.stringify([tenants, repositories]) !== JSON.stringify([view.tenants, view.repositories]);
  Object.assign(view, { tenants, repositories, error: '' });
  if (changed) renderProjects();
}

async function refreshDetail() {
  if (view.busy || view.uploading) return false;
  const { id } = view;
  const [detail, links, read, ordered] = await Promise.all([api(address(id)), api(address(id, '/links')), readCoordination(id), readOrder(id)]);
  const coordination = read ?? view.coordination, order = view.ordering ? view.order : ordered ?? view.order;
  if (!visible(id) || view.busy) return false;
  const changed = JSON.stringify([detail, links, coordination, order]) !== JSON.stringify([view.detail, view.links, view.coordination, view.order]);
  Object.assign(view, { detail, links, coordination, order });
  if (!view.settings && !view.conversation?.answering) await readTalk(id);
  else if (changed) renderProjects();
}

async function enterProjects({ id = '', settings = false } = {}) {
  state.view = 'projects';
  view.settings = settings;
  if (id !== view.id) Object.assign(view, { id, detail: null, conversation: null, tab: 'talk', links: null, coordination: null, order: null, ordering: '', error: '', busy: '' });
  view.notices = null;
  renderProjects();
  if (!id) void loadRepositories();
  await (id ? loadDetail(id) : loadList());
}

async function loadRepositories() {
  view.repositories = await readRepositories().catch(() => []);
  if (visible('')) renderProjects();
}

/** Takes one step of the project's setup, shows what it answered and keeps the keyboard on the next step. */
async function step(busy, rest, request, done) {
  const { id } = view;
  Object.assign(view, { busy, busySince: Date.now() });
  renderProjects();
  let failure = '';
  try {
    const { project, links, problem } = await api(address(id, rest), request);
    if (visible(id)) Object.assign(view, { links, detail: { ...view.detail, project } });
    failure = problem?.message ?? '';
  } catch (error) { if (error.status !== 401) failure = error.message; }
  view.busy = '';
  if (failure || done) notify(failure || done, Boolean(failure));
  if (!visible(id)) return;
  renderProjects();
  focusNextStep();
}

const writeGuide = control => step('guide', '/guide', { method: 'POST', body: JSON.stringify({ repository: control.dataset.repository, usd: Number(control.dataset.usd), period: control.dataset.period, guideUsd: Number(control.dataset.guideUsd) }) });
const linkLists = () => step('lists', '/lists', { method: 'POST', body: '{}' }, 'Agents now take their tasks from the List.');

function removeRepository({ dataset: { key, name } }) {
  confirmAction(`Take ${name} off this project?`, 'It stays connected to Unfold, and other projects keep using it.', 'Take it off', () => step('removing', `/repositories/${encodeURIComponent(key)}`, { method: 'DELETE' }, `${name} is off this project.`), { tone: 'danger' });
}

async function linkSessions({ id, value, checked, dataset: { name } }) {
  await step('linking', `/repositories/${encodeURIComponent(value)}`, { method: 'PATCH', body: JSON.stringify({ sessionLinks: checked }) }, checked ? `New commits on ${name} name their session in Unfold.` : `New commits on ${name} no longer name Unfold.`);
  focus(id);
}

function removeList({ dataset: { list, name } }) {
  confirmAction(`Take ${name} off this project?`, 'A task you assign there no longer starts an agent. Nothing changes in the tracker.', 'Take it off', () => step('removing', `/lists/${encodeURIComponent(list)}`, { method: 'DELETE' }, `${name} is off this project.`), { tone: 'danger' });
}

async function checkAgain(control) {
  control.disabled = true;
  await loadDetail(view.id);
  focusNextStep();
}

const formModel = () => ({ ...view.editing, teams: view.teams, agents: view.agents, demo: state.bootstrap?.mode === 'demo' });

async function loadTeams() {
  ({ teams: view.teams, agents: view.agents } = await api('/api/ploeg/teams').catch(() => ({ teams: [], agents: null })));
  showTeams();
}

function showTeams() {
  const teams = $('#project-teams');
  if (teams && view.editing) teams.innerHTML = projectTeams(formModel());
}

function changeTeam(select) {
  keepDraft(select);
  showTeams();
  keepDraft($('#project-team'));
  focus('project-team');
}

function showCost(element) {
  keepDraft(element);
  const { id } = document.activeElement ?? {};
  showTeams();
  if (id) focus(id);
}

function openForm(project) {
  const kept = view.drafts.get(project.id);
  view.editing = { project, values: kept ?? projectValues(project), restored: Boolean(kept) };
  const dialog = openPloegDialog(projectForm(formModel()));
  dialog.classList.add('sheet-dialog');
  dialog.addEventListener('close', () => { view.editing = null; }, { once: true });
  dialog.querySelector(project.isDefault ? '#project-goal' : '#project-name')?.focus();
  if (!view.teams) void loadTeams();
}

function keepDraft(element) {
  if (!view.editing) return;
  const data = new FormData(element.form);
  const text = name => String(data.get(name) ?? '');
  view.editing.values = { name: text('name'), goal: text('goal'), brief: text('brief'), team: text('team'), agents: pickedAgents(element.form), budget: text('budget'), delivery: readDeliveryForm(data) };
  view.drafts.set(view.editing.project.id, view.editing.values);
}

async function discardDraft() {
  const { project } = view.editing;
  view.drafts.delete(project.id);
  $('#confirm-dialog').close();
  await loadDetail(project.id);
  openForm(view.detail.project);
}

async function saveProject(_, form) {
  const { project, values } = view.editing;
  const problems = projectProblems(values);
  const wrong = ['project-name', 'project-budget'].map(id => fieldError(form, id, problems[id])).find(control => control?.getAttribute('aria-invalid') === 'true');
  if (wrong) { wrong.focus(); return; }
  let saved, problem;
  try { ({ project: saved, problem } = await api(address(project.id), { method: 'PATCH', body: JSON.stringify(projectBody(values, project)) })); }
  catch (error) { const failure = $('#project-failure'); if (failure) failure.innerHTML = projectFailure(error); else notify(error.message, true); return; }
  view.drafts.delete(project.id);
  form.closest('dialog')?.close();
  notify(problem ? problem.message : `Saved ${saved.name}.`, Boolean(problem));
  await loadDetail(saved.id);
}

function removeProject() {
  const { project } = view.detail;
  confirmAction(`Remove ${project.name}?`, 'Its goal, brief and files are deleted. Work already started from it keeps running.', 'Remove project', async () => {
    await api(address(project.id), { method: 'DELETE' });
    notify(`Removed ${project.name}.`);
    location.hash = 'projects';
  }, { tone: 'danger' });
}

async function putFile(id, file, route) {
  const response = await fetch(address(id, `/${route}?${new URLSearchParams({ name: file.name })}`), { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream', 'X-Unfold-Request': '1' }, credentials: 'same-origin' });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) unauthorized();
  if (!response.ok) throw new Error(uploadRefusal(response.status, result, 'Unfold did not store the file.'));
}

async function addFiles(input) {
  const { id } = view;
  const field = input.id;
  const route = field === 'project-reference' ? 'references' : 'files';
  const files = [...input.files];
  const refused = files.map(projectFileError).filter(Boolean);
  const accepted = files.filter(file => !projectFileError(file));
  view.uploading = true;
  renderProjects();
  for (const file of accepted) {
    try { await putFile(id, file, route); }
    catch (error) { refused.push(`${file.name}: ${error.message}`); }
  }
  view.uploading = false;
  await loadDetail(id);
  const body = $('#project-files-body');
  if (!body || !visible(id)) return;
  fieldError(body, field, refused.join(' '));
  $(`#${field}`)?.focus();
}

function removeFile(element) {
  const { id } = view;
  const { file, name } = element.dataset;
  confirmAction(`Remove ${name}?`, 'New work no longer gets it. Work that already has it keeps it.', 'Remove file', async () => {
    await api(address(id, `/files/${encodeURIComponent(file)}`), { method: 'DELETE' });
    await loadDetail(id);
  }, { tone: 'danger' });
}

function showUpdate() {
  const dialog = $('#confirm-dialog');
  if (!view.telling || !dialog?.open) return;
  const chosen = document.activeElement?.id;
  dialog.innerHTML = updateSheet(view.telling);
  if (chosen) focus(chosen);
}

async function readUpdate(days) {
  const { id } = view;
  const telling = Object.assign(view.telling, { days, update: null, error: '' });
  showUpdate();
  try { telling.update = await api(address(id, `/update?days=${days}`)); }
  catch (error) { telling.error = error.message; }
  if (view.telling === telling && telling.days === days) showUpdate();
}

function openUpdate() {
  view.telling = { name: view.detail.project.name, days: 7, language: updateLanguage(), update: null, error: '' };
  const dialog = openPloegDialog(updateSheet(view.telling));
  dialog.classList.add('sheet-dialog');
  dialog.addEventListener('close', () => { view.telling = null; }, { once: true });
  void readUpdate(view.telling.days);
}

const chooseUpdateDays = select => readUpdate(Number(select.value));
function chooseUpdateLanguage(select) { view.telling.language = select.value; showUpdate(); }

async function copyUpdate() {
  const text = $('#update-text');
  try { await navigator.clipboard.writeText(text.value); notify('Update copied'); }
  catch { text.select(); notify('Could not copy the update. It is selected, so you can copy it yourself.', true); }
}

const fields = '[data-form="project"] :is(input, textarea, select)';
const limits = '[data-form="start-permission"] input';

function showPermissions(id, permissions) {
  if (!visible(id) || !view.detail) return;
  view.detail = { ...view.detail, permissions };
  renderProjects();
  void loadNotices(id);
}

const editPermission = () => { const { project, permissions } = view.detail; return openStartPermission(project, permissions, left => showPermissions(project.id, left)); };
const endPermission = ({ dataset }) => { const { project } = view.detail; endStartPermission(project, dataset, left => showPermissions(project.id, left)); };

const coordinated = () => { const { project } = view.detail; return [project, answer => showCoordination(project.id, answer)]; };
const tellAgents = () => { const [project, done] = coordinated(); openTell(project, view.coordination, done); };
const editCoordination = () => { const [project, done] = coordinated(); openCoordination(project, view.coordination, done); };
const decide = (message, send) => { const [project, done] = coordinated(); return decideAnswer(project, message, send, done); };
const leaveQuestion = async ({ dataset }) => { await decide(dataset.message, false); location.hash = `work/${dataset.item}`; };

live.register('projects', { interval: linksPace, refresh: () => view.id ? refreshDetail() : refreshList() });

/**
 * Projects (`#projects`), one project (`#projects/<id>`) and its settings (`#projects/<id>/settings`). A project is a
 * conversation in which a person says what should change and presses what Unfold makes of it, beside all its work and
 * what every agent knows. The settings hold its code, Lists, Team, files, budget and how its agents work together. An
 * edit survives closing its sheet until it is saved, and an unsent message until it is sent.
 */
export default {
  id: 'projects',
  match: hash => { const match = /^projects(?:\/(cp-[0-9a-f]{12})(\/settings)?)?$/.exec(hash); return match ? (match[1] ? { id: match[1], settings: Boolean(match[2]) } : {}) : null; },
  enter: enterProjects,
  render: renderProjects,
  keys: [sendKey],
  actions: {
    'talk-stop': stopAnswer,
    'talk-form': fillIn,
    'talk-tab': showTab,
    'offer-yes': yesTo,
    'offer-no': ({ dataset }) => decideOffer(dataset.offer, false),
    'offer-all': startEach,
    'note-remove': removeNote,
    'project-edit': () => openForm(view.detail.project),
    'project-discard': discardDraft,
    'project-remove': removeProject,
    'project-file-remove': removeFile,
    'project-update': openUpdate,
    'project-update-copy': copyUpdate,
    'project-guide': writeGuide,
    'project-own-account': control => linkOwnAccount(control.dataset),
    'project-link-lists': linkLists,
    'project-check': checkAgain,
    'project-repository-remove': removeRepository,
    'project-list-remove': removeList,
    'projects-reload': loadList,
    'projects-import': importProjects,
    'order-check': compareTasks,
    'order-wait': putInOrder,
    'coordination-edit': editCoordination,
    'coordination-tell': tellAgents,
    'coordination-stop': () => stopCoordination(...coordinated()),
    'coordination-send': ({ dataset }) => decide(dataset.message, true),
    'coordination-leave': leaveQuestion,
    'start-permission-edit': editPermission,
    'start-permission-end': endPermission,
  },
  inputs: { '#talk-text': keepMessage, [fields]: keepDraft, [limits]: readStartPermission },
  changes: { [fields]: keepDraft, [limits]: readStartPermission, '#project-team': changeTeam, '[data-agents="project-agent"]': showCost, '#project-budget': showCost, '[name="session-links"]': linkSessions, '#project-file': addFiles, '#project-reference': addFiles, '#update-days': chooseUpdateDays, '#update-language': chooseUpdateLanguage },
  forms: { talk: say, project: saveProject, 'start-permission': saveStartPermission, coordination: saveCoordination, 'coordination-tell': saveTell },
};
