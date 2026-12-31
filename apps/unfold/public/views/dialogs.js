import { $, escape, notify } from '../core/dom.js';
import { button, dialogFrame } from '../core/ui.js';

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

/** The dialogs every page shares. */
export default {
  id: 'dialogs',
  actions: { 'close-dialog': control => control?.closest('dialog')?.close() },
};
