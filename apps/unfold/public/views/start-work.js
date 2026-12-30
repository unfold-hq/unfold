import { state, onForget } from '../core/state.js';
import { api, unauthorized, uploadRefusal } from '../core/api.js';
import { $, notify } from '../core/dom.js';
import { button } from '../core/ui.js';
import { asksRepository, chosenProject, chosenWhere, chosenWorkers, lateFiles, requestFor, startBody, startedNotice, titleFrom } from '../core/start-work.js';
import { startWorkCheck, startWorkFacts, startWorkFailure, startWorkFiles, startWorkMarkup, startWorkProject } from '../screens/start-work/sheet.js';
import { startRequestId } from '../core/start-request.js';
import { pickedAgents } from '../core/agent-picker.js';
import { buildersOf } from '../core/agents.js';
import { ownComputer } from '../core/own-computer-rules.js';
import { contextErrors } from '../core/context-files.js';
import { openPloegDialog } from './ploeg-common.js';
import { fieldError } from './dialogs.js';
import { openOwnWork } from './own-work.js';

const whereKey = () => view.draft.ofUnfold ? 'unfold.startWork.unfold' : 'unfold.startWork';
const pictureWidth = 960;
const emptyDraft = () => ({ brief: '', title: '', titled: false, project: null, team: '', target: '', agents: null, steps: {}, runsOn: '', files: [], request: null, started: null, prepared: null });
const view = { draft: emptyDraft(), kept: [], prepared: new Map(), options: null, error: '', opened: 0, sending: false };
onForget(() => Object.assign(view, { draft: emptyDraft(), kept: [], prepared: new Map(), options: null, error: '', opened: view.opened + 1 }));

/** Whether the signed-in person can start work from the browser: they are no viewer and Ploeg is connected. */
export const canStartWork = () => Boolean(state.bootstrap?.user) && state.bootstrap.user.role !== 'viewer' && state.ploegStatus !== 'unconfigured';

/** Fires on `window` when a start an AI client prepared was started or put away here. */
export const preparedStartsChanged = 'unfold:prepared-starts';

/** The Start work button of a page header, or '' when the person cannot start work. */
export const startWorkButton = ({ quiet = false } = {}) => canStartWork() ? button({ label: 'Start work', icon: 'plus', variant: quiet ? 'secondary' : 'primary', action: 'start-work' }) : '';

function remembered() {
  try { const saved = JSON.parse(globalThis.localStorage?.getItem(whereKey()) ?? 'null'); return saved && typeof saved === 'object' ? saved : {}; } catch { return {}; }
}

function remember(where) {
  try { globalThis.localStorage?.setItem(whereKey(), JSON.stringify(where)); } catch { return; }
}

const model = () => ({ options: view.options, error: view.error, draft: view.draft, remembered: remembered(), demo: state.bootstrap?.mode === 'demo' });

function renderFacts() {
  const facts = $('#start-work-facts');
  if (!facts) return;
  const focused = facts.contains(document.activeElement) ? document.activeElement.id : '';
  facts.innerHTML = startWorkFacts(model());
  if (focused) document.getElementById(focused)?.focus();
  renderSubmit();
}

function renderProject() {
  const project = $('#start-work-project');
  if (project) project.innerHTML = startWorkProject(model());
}

function renderSubmit() {
  const submit = $('#start-work-submit');
  if (!submit) return;
  const chosen = chosenWhere(view.options, view.draft, remembered());
  submit.disabled = view.sending || !chosen.team || !(chosen.target || asksRepository(view.options, view.draft, remembered()));
  submit.querySelector('.button-label').textContent = view.sending ? 'Starting…' : 'Start work';
}

async function loadOptions() {
  const opened = view.opened;
  view.error = '';
  renderFacts();
  try { const options = await api('/api/ploeg/start-options'); if (opened === view.opened) view.options = options; }
  catch (error) { if (opened === view.opened) { view.options = null; view.error = error.message; } }
  if (opened !== view.opened) return;
  renderProject();
  renderFacts();
}

function pickProject(id) { Object.assign(view.draft, { project: id, team: '', target: '' }); }

function openStartWork(element) {
  if (!canStartWork()) return;
  view.opened += 1;
  if (view.kept.length && !view.draft.brief.trim()) nextDraft();
  const { project } = element?.dataset ?? {};
  if (project && project !== view.draft.project) pickProject(project);
  else if (!project && !view.draft.brief.trim()) pickProject(null);
  if (project && !chosenProject(view.options, view.draft)) view.options = null;
  const dialog = openPloegDialog(startWorkMarkup(model()));
  dialog.classList.add('sheet-dialog');
  void drawPictures();
  if (!view.draft.prepared) dialog.querySelector('#start-work-brief')?.focus();
  void loadOptions();
}

function nextDraft() { view.draft = view.kept.pop() ?? emptyDraft(); }

/**
 * Opens the sheet with text and files made elsewhere, such as a marked-up screenshot. What the person was writing
 * before comes back once this work has started or its text is cleared. `started` hears the number of the Work Item, so
 * that what the text came from can stay linked to it. `ofUnfold` says that it is about a page of Unfold itself: the
 * repository used last for other work says nothing about that, so it is remembered apart and starts without a project.
 * `project` is the Client Project it belongs to. `where` says that it is about one repository, for the Team that worked there, and starts without a project too.
 * @param {{ title: string, brief: string, files?: File[], ofUnfold?: boolean, where?: { team: string, repository: string, baseBranch: string }, project?: string | null, started?: (workItemId: string) => Promise<unknown> }} given
 */
export function startWorkFrom({ title, brief, files = [], ofUnfold = false, where = null, project = null, started = null }) {
  if (!canStartWork()) return;
  if (view.draft.brief.trim()) view.kept.push(view.draft);
  view.draft = { ...emptyDraft(), title, titled: true, brief, files, started, project, ...(ofUnfold ? { ofUnfold, project: '' } : {}), ...(where ? { ...where, project: '' } : {}) };
  openStartWork();
}

const preparedPath = id => `/api/prepared-starts/${encodeURIComponent(id)}`;

function preparedDraft(start) {
  const kept = view.prepared.get(start.id);
  if (kept) return kept;
  const draft = { ...emptyDraft(), title: start.title, titled: true, brief: start.brief, project: start.project?.id ?? '', team: start.team, target: start.target, agents: buildersOf({ agent: start.agent?.key, versions: start.versions?.map(({ key }) => key) }), prepared: start };
  view.prepared.set(start.id, draft);
  return draft;
}

/**
 * Opens what an AI client prepared, with what the person changed in it before. Once it has started its link leads to
 * the Work Item. Closing the sheet brings back what the person was writing themselves.
 */
async function openPrepared({ id }) {
  location.replace('#now');
  if (!id) { if (canStartWork()) openStartWork(); return; }
  let start;
  try { ({ start } = await api(preparedPath(id))); } catch (error) { notify(error.message, true); return; }
  if (start.workItemId) { location.hash = `work/${start.workItemId}`; return; }
  if (!canStartWork()) return;
  view.kept.push(view.draft);
  view.draft = preparedDraft(start);
  openStartWork();
  $('#confirm-dialog').addEventListener('close', () => { if (view.draft.prepared?.id === id) nextDraft(); }, { once: true });
}

async function putAway(element) {
  const { id } = view.draft.prepared;
  await api(preparedPath(id), { method: 'DELETE' });
  view.prepared.delete(id);
  element.closest('dialog')?.close();
  globalThis.dispatchEvent?.(new Event(preparedStartsChanged));
  notify('Put away. Nothing started.');
}

function writeBrief(textarea) {
  view.draft.brief = textarea.value;
  $('#start-work-brief-check').innerHTML = startWorkCheck(textarea.value);
  if (!view.draft.titled) { view.draft.title = titleFrom(textarea.value); $('#start-work-title').value = view.draft.title; }
  renderFacts();
}

function writeTitle(input) {
  view.draft.title = input.value;
  view.draft.titled = Boolean(input.value.trim());
}

function addDoneWhen() {
  const brief = $('#start-work-brief');
  brief.value = `${brief.value.trimEnd()}${brief.value.trim() ? '\n\n' : ''}Done when:\n- `;
  brief.focus();
  brief.setSelectionRange(brief.value.length, brief.value.length);
  writeBrief(brief);
}

/** Draws the pictures among the files. An image element would need a `blob:` address, which the content security policy of Unfold refuses. */
async function drawPictures() {
  const { files } = view.draft;
  await Promise.all([...document.querySelectorAll('#start-work-files canvas[data-picture]')].map(async canvas => {
    try {
      const picture = await createImageBitmap(files[Number(canvas.dataset.picture)]);
      const ratio = Math.min(1, pictureWidth / picture.width);
      Object.assign(canvas, { width: Math.round(picture.width * ratio), height: Math.round(picture.height * ratio) });
      canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
      picture.close();
      canvas.hidden = false;
    } catch { canvas.remove(); }
  }));
}

function renderFiles() {
  $('#start-work-files').innerHTML = startWorkFiles(view.draft.files);
  void drawPictures();
  renderFacts();
}

function addFiles(input) {
  const refused = [];
  for (const file of input.files) {
    const error = contextErrors(file, '').file;
    if (error) refused.push(`${file.name}: ${error}`);
    else view.draft.files = [...view.draft.files.filter(entry => entry.name !== file.name), file];
  }
  input.value = '';
  fieldError(input.form, 'start-work-file', refused.join(' '));
  renderFiles();
}

function removeFile(element) {
  view.draft.files = view.draft.files.filter((_, index) => index !== Number(element.dataset.index));
  renderFiles();
  $('#start-work-file').focus();
}

async function sendFile(id, file) {
  const response = await fetch(`/api/ploeg/work-items/${encodeURIComponent(id)}/context?${new URLSearchParams({ name: file.name })}`, { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream', 'X-Unfold-Request': '1' }, credentials: 'same-origin' });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) unauthorized();
  if (!response.ok) throw new Error(uploadRefusal(response.status, result, 'Ploeg did not store the file.'));
  return { name: file.name, addedAt: result.context?.addedAt };
}

async function sendFiles(id, files, projectFiles = { stored: [], failed: [] }) {
  const stored = [...projectFiles.stored], failed = [...projectFiles.failed];
  for (const file of files) {
    try { stored.push(await sendFile(id, file)); }
    catch (error) { failed.push({ name: file.name, message: error.message }); }
  }
  if (!stored.length) return { failed, late: [] };
  const detail = await api(`/api/ploeg/work-items/${encodeURIComponent(id)}?refresh=1`).catch(() => null);
  return { failed, late: lateFiles(stored, detail?.runs) };
}

async function sendToEach(started, files) {
  const sent = await Promise.all(started.map(({ workItem, projectFiles }) => sendFiles(workItem.id, files, projectFiles)));
  const failed = new Map(sent.flatMap(entry => entry.failed).map(file => [file.name, file]));
  return { failed: [...failed.values()], late: [...new Set(sent.flatMap(entry => entry.late))] };
}

async function submit(data, form) {
  if (view.sending) return;
  view.sending = true;
  try { await start(form); } finally { view.sending = false; renderSubmit(); }
}

function unwritten(form, { title, brief }) {
  return [
    fieldError(form, 'start-work-brief', brief ? '' : 'Say what should be done.'),
    fieldError(form, 'start-work-title', title || !brief ? '' : 'Give the work a title.'),
  ].find(control => control?.getAttribute('aria-invalid') === 'true');
}

async function keepWithOwnWork(draft, id) {
  if (view.draft === draft) nextDraft();
  const { failed } = await sendToEach([{ workItem: { id } }], draft.files);
  if (failed.length) notify(`These files did not go along: ${failed.map(file => file.name).join(', ')}.`, true);
  await draft.started?.(id).catch(error => notify(`It is not linked to the report: ${error.message}`, true));
}

function doItMyself({ form }) {
  if (view.sending) return;
  const draft = view.draft;
  const text = { title: draft.title.trim(), brief: draft.brief.trim() };
  const missing = unwritten(form, text);
  if (missing) { missing.focus(); return; }
  const { team, target } = chosenWhere(view.options, draft, remembered());
  const dialog = form.closest('dialog');
  dialog.addEventListener('close', () => openOwnWork({ kind: 'text', ...text, team, target }, { started: id => void keepWithOwnWork(draft, id) }), { once: true });
  dialog.close();
}

async function start(form) {
  const draft = view.draft;
  const where = chosenWhere(view.options, draft, remembered());
  const project = chosenProject(view.options, draft);
  const { builders, steps, overrules, runsOn } = chosenWorkers(view.options, draft, where, project);
  const body = startBody(draft, where, project, builders, steps, overrules, runsOn);
  const invalid = unwritten(form, body);
  if (invalid) { invalid.focus(); return; }
  if (body.team && asksRepository(view.options, draft, remembered())) { fieldError(form, 'start-work-target', 'Choose a repository first.')?.focus(); return; }
  if (!body.team || !body.target) return;
  draft.request = requestFor(draft.request, body, () => startRequestId(body.title, crypto.randomUUID()));
  $('#start-work-failure').innerHTML = '';
  renderSubmit();
  let workItem, projectFiles, versions;
  try { ({ workItem, projectFiles, versions = [] } = await api('/api/ploeg/work-items', { method: 'POST', body: JSON.stringify({ ...body, requestId: draft.request.id }) })); }
  catch (error) { const failure = $('#start-work-failure'); if (failure) failure.innerHTML = startWorkFailure(error.message); else notify(error.message, true); if (['project_changed', 'agent_changed', 'agent_not_found', 'agent_unfit'].includes(error.code)) void loadOptions(); return; }
  remember(where);
  const files = await sendToEach([{ workItem, projectFiles }, ...versions.filter(version => version.workItem)], draft.files);
  const unlinked = await draft.started?.(String(workItem.id)).then(() => '', error => ` It is not linked to the report: ${error.message}`) ?? '';
  if (draft.prepared) view.prepared.delete(draft.prepared.id);
  nextDraft();
  form.closest('dialog')?.close();
  if (draft.prepared) globalThis.dispatchEvent?.(new Event(preparedStartsChanged));
  const notice = startedNotice({ id: workItem.id, team: workItem.team, yours: Boolean(runsOn), versions, ...files });
  location.hash = `work/${workItem.id}`;
  notify(`${notice.text}${unlinked}`, notice.problem || Boolean(unlinked));
}

function pickAgents(element) {
  view.draft.agents = pickedAgents(element.form);
  renderFacts();
}

function pickStep({ value, dataset }) {
  view.draft.steps = { ...view.draft.steps, [dataset.startStep]: value };
  renderFacts();
}

function pickComputer({ checked }) {
  view.draft.runsOn = checked ? ownComputer : '';
  renderFacts();
}

const keepWhere = key => element => { view.draft[key] = element.value; renderFacts(); };

/**
 * Start work: a sheet that starts a Work Item from what the person writes, without a tracker task. A draft survives
 * closing the sheet until the work starts or the person signs out. `#start/<id>` opens what an AI client prepared.
 */
export default {
  id: 'start-work',
  match(path) { const found = /^start(?:\/(ps-[0-9a-f]{12}))?$/.exec(path); return found ? { id: found[1] ?? '' } : null; },
  enter: openPrepared,
  actions: { 'start-work': openStartWork, 'start-work-own': doItMyself, 'start-work-put-away': putAway, 'start-work-retry': () => void loadOptions(), 'start-work-done-when': addDoneWhen, 'start-work-file-remove': removeFile },
  inputs: { '#start-work-brief': writeBrief, '#start-work-title': writeTitle },
  changes: { '#start-work-project-choice': element => { pickProject(element.value); renderFacts(); }, '#start-work-team': keepWhere('team'), '#start-work-target': keepWhere('target'), '[data-agents="start-work-agent"]': pickAgents, '[data-start-step]': pickStep, '#start-work-computer': pickComputer, '#start-work-file': addFiles },
  forms: { 'start-work': submit },
};
