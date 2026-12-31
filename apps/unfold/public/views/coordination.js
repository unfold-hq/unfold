import { api } from '../core/api.js';
import { $, escape, notify } from '../core/dom.js';
import { callout } from '../core/ui.js';
import { coordinationForm, tellForm } from '../screens/projects/together.js';
import { openPloegDialog } from './ploeg-common.js';
import { confirmAction, fieldError } from './dialogs.js';

const address = (project, rest = '') => `/api/client-projects/${encodeURIComponent(project)}/coordination${rest}`;
let editing = null;

/** Reads how the agents of a project work together, or null when that cannot be read now. */
export const readCoordination = project => api(address(project)).catch(() => null);

function openSheet(model, markup) {
  editing = model;
  const dialog = openPloegDialog(markup);
  dialog.classList.add('sheet-dialog');
  dialog.addEventListener('close', () => { if (editing === model) editing = null; }, { once: true });
  dialog.querySelector('textarea, input:checked')?.focus();
}

/** Opens the sheet that switches the coordinator on. `done` gets how the agents work together after it. */
export const openCoordination = (project, coordination, done) => openSheet({ project, done }, coordinationForm(coordination));
/** Opens the sheet in which a person tells every agent something. */
export const openTell = (project, coordination, done) => openSheet({ project, done }, tellForm(coordination?.others));

async function save(form, rest, method, body, said) {
  const { project, done } = editing;
  let answer;
  try { answer = await api(address(project.id, rest), { method, body: JSON.stringify(body) }); }
  catch (error) { const failure = $('#coordination-failure'); if (failure) failure.innerHTML = callout({ tone: 'danger', title: 'Not saved', body: `<p>${escape(error.message)}</p>` }); else notify(error.message, true); return; }
  form.closest('dialog')?.close();
  notify(said);
  done(answer);
}

/** Switches the coordinator on, or changes how it answers. */
export const saveCoordination = (_, form) => save(form, '', 'PUT', { mode: new FormData(form).get('mode') }, 'The agents of this project now work together.');

/** Tells every agent of the project what the person wrote. */
export function saveTell(_, form) {
  const given = new FormData(form), client = given.has('client');
  const text = String(given.get('text') ?? '').trim();
  const field = fieldError(form, 'coordination-text', text ? '' : 'Write what every agent has to know.');
  if (!text) { field?.focus(); return undefined; }
  return save(form, '/messages', 'POST', client ? { text, client } : { text }, 'Every agent gets it.');
}

/** Asks first, then stops the coordinator. */
export function stopCoordination(project, done) {
  confirmAction('Stop the coordinator?', 'Agents no longer reach each other, and their questions wait for a person. What was passed on stays here.', 'Stop', async () => { done(await api(address(project.id), { method: 'DELETE' })); }, { tone: 'danger' });
}

/** Sends the answer the coordinator found, or leaves the question to a person. */
export async function decideAnswer(project, message, send, done) {
  try { done(await api(address(project.id, `/messages/${encodeURIComponent(message)}`), { method: 'POST', body: JSON.stringify({ send }) })); }
  catch (error) { notify(error.message, true); }
}
