import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { $, escape, notify } from '../core/dom.js';
import { money, parseAmount } from '../core/format.js';
import { button, dialogFrame } from '../core/ui.js';
import { singleKeyAllowed } from '../core/keys.js';
import { budgetDialog, modelWords, newSessionDialog, reviewDialog } from '../screens/session/dialogs.js';

const round2 = value => Math.round(value * 100) / 100;

function showModel() {
  const hint = document.querySelector('[data-model-hint]');
  const chosen = document.querySelector('[data-model-select]');
  if (hint && chosen) hint.textContent = modelWords(state.models, chosen.value, state.bootstrap.models[0]?.id);
}

async function loadModels() {
  if (state.models) return;
  try { state.models = (await api('/api/models')).models; } catch { state.models = []; }
  showModel();
}

function open(dialog, { size = '', body, focus }) {
  dialog.className = `dialog${size ? ` ${size}` : ''}`;
  dialog.innerHTML = body;
  dialog.showModal();
  dialog.querySelector(focus)?.focus();
}

/**
 * Marks the field or the set of choices `id` of an open dialog form invalid with `message`, or clears it when `message`
 * is empty. Returns what the caller can focus: the field, or the first choice.
 * @param {HTMLFormElement} form
 * @param {string} id
 * @param {string} [message]
 * @returns {HTMLElement|null}
 */
export function fieldError(form, id, message = '') {
  const control = form.querySelector(`#${CSS.escape(id)}`);
  const group = control?.matches('fieldset') ?? false;
  const error = form.querySelector(`[data-error-for="${id}"]`) ?? form.querySelector(`#${CSS.escape(id)}-error`) ?? errorLine(control, id, message);
  if (control && !group) { if (message) control.setAttribute('aria-invalid', 'true'); else control.removeAttribute('aria-invalid'); }
  if (error) { error.textContent = message; error.hidden = !message; }
  return group ? control.querySelector('input') : control;
}

function errorLine(control, id, message) {
  const holder = control?.closest('.field, .composer, .choices');
  if (!holder || !message) return null;
  const line = Object.assign(document.createElement('p'), { id: `${id}-error`, className: 'field-error' });
  line.setAttribute('role', 'alert');
  holder.append(line);
  control.setAttribute('aria-describedby', [control.getAttribute('aria-describedby'), line.id].filter(Boolean).join(' '));
  return line;
}

/** Opens the new-session dialog, prefilled with the demonstration brief in demo mode. */
export function openNew() {
  const { bootstrap, models } = state;
  open($('#new-session'), { size: 'lg', body: newSessionDialog({ bootstrap, models, budget: Math.min(5, bootstrap.maxBudgetUsd) }), focus: '#new-title-input' });
  void loadModels();
}

/**
 * Opens the confirmation dialog and runs `callback` when the person confirms. Focus starts on the safe button, so a
 * second Enter never confirms; `tone: 'danger'` styles the confirm button as destructive and `details` lists consequences.
 * A `callback` that fails shows its message in the error toast.
 * @param {string} title
 * @param {string} description
 * @param {string} label The confirm button.
 * @param {() => unknown} callback
 * @param {{ tone?: 'primary' | 'danger', dismiss?: string, details?: string[] }} [options]
 */
export function confirmAction(title, description, label, callback, { tone = 'primary', dismiss = 'Cancel', details = [] } = {}) {
  const dialog = $('#confirm-dialog');
  dialog.addEventListener('close', () => { if (dialog.returnValue === 'confirm') Promise.resolve().then(callback).catch(error => notify(error.message, true)); }, { once: true });
  dialog.returnValue = '';
  open(dialog, { size: 'sm', body: dialogFrame({
    title, answers: true, closable: false,
    body: [`<p>${escape(description)}</p>`, details.length ? `<ul class="prose">${details.map(item => `<li>${escape(item)}</li>`).join('')}</ul>` : ''],
    actions: [button({ label: dismiss, type: 'submit', value: 'cancel', autofocus: true }), button({ label, variant: tone === 'danger' ? 'danger' : 'primary', type: 'submit', value: 'confirm' })],
  }) });
}

/** Opens the review dialog that records `decision` (accepted or rejected) with a note; rejecting needs one. */
export function openReviewDialog(decision) {
  open($('#confirm-dialog'), { body: reviewDialog(decision), focus: decision === 'accepted' ? '.dialog-footer [type="submit"]' : '#review-note' });
}

/** Opens the dialog that authorizes additional budget for the open session: spent, current authorization, the new total and the ceiling. */
export function openBudgetDialog() {
  open($('#confirm-dialog'), { body: budgetDialog(state.session, state.bootstrap.maxBudgetUsd), focus: '#budget-amount, .dialog-footer .button:not([disabled])' });
}

async function createSession(data, form) {
  const title = String(data.title || '').trim();
  const objective = String(data.objective || '').trim();
  const budget = parseAmount(data.budgetUsd);
  const invalid = [
    fieldError(form, 'new-title-input', title ? '' : 'Give the session a title.'),
    fieldError(form, 'new-objective', objective ? '' : 'Describe what the team should do and how you will know it is done.'),
    fieldError(form, 'new-budget', Number.isFinite(budget) && budget > 0 && budget <= state.bootstrap.maxBudgetUsd ? '' : `Enter an amount above zero and at most ${money(state.bootstrap.maxBudgetUsd)}.`),
  ].find(control => control?.getAttribute('aria-invalid') === 'true');
  if (invalid) { invalid.focus(); return; }
  const body = { ...data, title, objective, budgetUsd: budget };
  if (!body.model) delete body.model;
  let session;
  try { session = await api('/api/sessions', { method: 'POST', body: JSON.stringify(body) }); }
  catch (error) {
    const target = error.code === 'objective_too_thin' ? 'new-objective' : error.code === 'budget' ? 'new-budget' : null;
    if (!target) throw error;
    fieldError(form, target, error.message).focus();
    return;
  }
  $('#new-session').close(); state.sessions.unshift(session); state.tab = 'stream'; location.hash = `session/${session.id}`;
}

function showBudgetTotal(input) {
  const form = input.form;
  const total = form?.querySelector('[data-budget-total]');
  if (!total) return;
  const amount = parseAmount(input.value);
  const current = Number(input.dataset.current);
  const ceiling = Number(input.dataset.ceiling);
  const next = Number.isFinite(amount) && amount > 0 ? round2(current + amount) : current;
  total.textContent = money(next);
  fieldError(form, 'budget-amount', next > ceiling + 1e-9 ? `That is ${money(round2(next - ceiling))} above the ceiling of ${money(ceiling)}.` : '');
}

function openNewFromKeyboard(event) {
  if (event.key.toLowerCase() === 'n' && singleKeyAllowed(event) && state.bootstrap && state.bootstrap.user.role !== 'viewer' && ['sessions', 'session'].includes(state.view)) { event.preventDefault(); openNew(); return true; }
  return false;
}

/** The new-session, confirmation, review and budget dialogs. `n` opens a new session on the Sessions pages. */
export default {
  id: 'dialogs',
  actions: {
    new: () => openNew(),
    'close-dialog': control => control?.closest('dialog')?.close(),
  },
  forms: { new: createSession },
  inputs: { '#budget-amount': showBudgetTotal },
  changes: { '[data-model-select]': showModel },
  keys: [openNewFromKeyboard],
};
