import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { $, escape, notify } from '../core/dom.js';
import { callout } from '../core/ui.js';
import { permissionBody, permissionProblems, permissionValues } from '../core/start-permission-form.js';
import { permissionAgreement, permissionForm } from '../screens/projects/permissions.js';
import { openPloegDialog } from './ploeg-common.js';
import { confirmAction, fieldError } from './dialogs.js';

const address = (project, id = '') => `/api/client-projects/${encodeURIComponent(project)}/start-permissions${id ? `/${encodeURIComponent(id)}` : ''}`;
const inputs = ['permission-per-day', 'permission-budget', 'permission-until'];
let editing = null;

/** Opens the sheet that lets the person's AI clients start work in `project`. `done` gets the permissions of the project once they agreed. */
export async function openStartPermission(project, permissions, done) {
  const now = Date.now();
  const model = { project, done, now, demo: state.bootstrap?.mode === 'demo', values: permissionValues(permissions.find(permission => permission.mine), project.budgetUsd, now), offer: null, message: '' };
  editing = model;
  const dialog = openPloegDialog(permissionForm(model));
  dialog.classList.add('sheet-dialog');
  dialog.addEventListener('close', () => { if (editing === model) editing = null; }, { once: true });
  try { Object.assign(model, await api(address(project.id))); }
  catch (error) { model.message = error.message; }
  if (editing !== model) return;
  dialog.innerHTML = permissionForm(model);
  dialog.querySelector('#permission-per-day, .dialog-footer button')?.focus();
}

/** Keeps what the person types, takes back what was wrong once it is right, and shows the text they would agree to. */
export function readStartPermission({ form }) {
  if (!editing?.offer) return;
  const data = new FormData(form);
  editing.values = { perDay: String(data.get('perDay') ?? ''), budget: String(data.get('budget') ?? ''), until: String(data.get('until') ?? '') };
  const problems = permissionProblems(editing.values, editing.now);
  for (const id of inputs) if (!problems[id]) fieldError(form, id);
  const text = $('#permission-text');
  if (text) text.innerHTML = permissionAgreement(editing);
}

/** Saves what the person agreed to, or shows which limit is missing. */
export async function saveStartPermission(_, form) {
  const { project, values, offer, now, done } = editing;
  const problems = permissionProblems(values, now);
  const wrong = inputs.map(id => fieldError(form, id, problems[id])).find(control => control?.getAttribute('aria-invalid') === 'true');
  if (wrong) { wrong.focus(); return; }
  let answer;
  try { answer = await api(address(project.id), { method: 'POST', body: JSON.stringify(permissionBody(values, offer)) }); }
  catch (error) { const failure = $('#permission-failure'); if (failure) failure.innerHTML = callout({ tone: 'danger', title: 'Not allowed yet', body: `<p>${escape(error.message)}</p>` }); else notify(error.message, true); return; }
  form.closest('dialog')?.close();
  notify(`Your AI clients can now start work in ${project.name}.`);
  done(answer.permissions);
}

/** Asks first, then ends a permission. `done` gets the permissions that are left. */
export function endStartPermission(project, { permission, person }, done) {
  confirmAction(person ? `Stop the AI clients of ${person}?` : 'Stop starting without asking?', `From now on ${person ? `${person} confirms` : 'you confirm'} each job an AI client starts in ${project.name}. Work that already started keeps running.`, 'Stop', async () => {
    done((await api(address(project.id, permission), { method: 'DELETE' })).permissions);
  }, { tone: 'danger' });
}
