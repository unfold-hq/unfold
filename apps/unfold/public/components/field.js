import { escape } from '../core/dom.js';
import { amountText } from '../core/format.js';
import { attr, dataAttrs, html, idAttr, present } from './markup.js';

const inputTypes = new Set(['text', 'url', 'email', 'search', 'password', 'number', 'date', 'time', 'datetime-local', 'file', 'color', 'range', 'tel']);
const unspelled = new Set(['url', 'email', 'password']);
const fieldWidths = new Set(['xs', 'sm', 'md', 'full']);

const attributes = attrs => Object.entries(attrs ?? {}).map(([name, value]) => attr(name, value)).join('');

function optionMarkup(option, chosen) {
  if (option && typeof option === 'object' && Array.isArray(option.options)) return `<optgroup label="${escape(option.group)}"${option.disabled ? ' disabled' : ''}>${option.options.map(inner => optionMarkup(inner, chosen)).join('')}</optgroup>`;
  const { value, label = value, disabled = false } = option && typeof option === 'object' ? option : { value: option };
  return `<option value="${escape(value)}"${chosen.has(String(value)) ? ' selected' : ''}${disabled ? ' disabled' : ''}>${escape(label)}</option>`;
}

function controlMarkup(options, common) {
  const { type = 'text', currency = 'US$', value, rows, choices, multiple, min, max, step, minlength, maxlength, pattern, placeholder, autocomplete, inputmode, spellcheck, accept } = options;
  const typed = `${attr('placeholder', placeholder)}${attr('minlength', minlength)}${attr('maxlength', maxlength)}${attr('autocomplete', autocomplete)}${spellcheck === undefined ? '' : ` spellcheck="${spellcheck ? 'true' : 'false'}"`}`;
  if (type === 'select') return `<select${common}${multiple ? ' multiple' : ''}>${(choices ?? []).map(option => optionMarkup(option, new Set([value].flat().filter(item => item !== undefined && item !== null).map(String)))).join('')}</select>`;
  if (type === 'textarea') return `<textarea${common}${attr('rows', rows ?? 3)}${typed}>${escape(value ?? '')}</textarea>`;
  if (type === 'money') return `<span class="money-input"><span class="money-input-prefix" aria-hidden="true">${escape(currency)}</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false"${common}${attr('placeholder', placeholder)} value="${escape(typeof value === 'number' ? amountText(value) : value ?? '')}"></span>`;
  const safeType = inputTypes.has(type) ? type : 'text';
  const plain = unspelled.has(safeType) && spellcheck === undefined ? ' spellcheck="false"' : '';
  return `<input type="${safeType}"${common}${attr('min', min)}${attr('max', max)}${attr('step', step)}${attr('pattern', pattern)}${attr('inputmode', inputmode)}${attr('accept', accept)}${typed}${plain}${safeType === 'file' ? '' : attr('value', value ?? undefined)}>`;
}

/**
 * A question to a person: its label, the control, a hint and what is wrong with the answer. It wires `id`, `for`,
 * `aria-describedby` and `aria-invalid` itself.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.label Escaped.
 * @param {string} [options.name]
 * @param {'text'|'url'|'email'|'search'|'password'|'number'|'date'|'time'|'datetime-local'|'file'|'color'|'range'|'tel'|'money'|'select'|'textarea'} [options.type]
 * @param {string} [options.currency] The sign before the amount of a `money` field; defaults to `US$`.
 * @param {string|number|string[]} [options.value]
 * @param {string} [options.hint] Escaped.
 * @param {string} [options.hintHtml]
 * @param {string} [options.error] Escaped; marks the control invalid.
 * @param {boolean} [options.optional] Says so after the label.
 * @param {boolean} [options.required]
 * @param {boolean} [options.disabled]
 * @param {boolean} [options.readonly]
 * @param {boolean} [options.autofocus]
 * @param {(string|{ value: string, label?: string, disabled?: boolean }|{ group: string, options: object[] })[]} [options.options] For `select`.
 * @param {boolean} [options.multiple] For `select`.
 * @param {number} [options.rows] For `textarea`.
 * @param {string|number} [options.min]
 * @param {string|number} [options.max]
 * @param {string|number} [options.step]
 * @param {number} [options.minlength]
 * @param {number} [options.maxlength]
 * @param {string} [options.pattern]
 * @param {string} [options.placeholder] An example, never the only explanation.
 * @param {string} [options.autocomplete]
 * @param {string} [options.inputmode]
 * @param {boolean} [options.spellcheck]
 * @param {string} [options.accept] For `file`.
 * @param {'xs'|'sm'|'md'|'full'} [options.width] As wide as the answer; defaults to `full`.
 * @param {boolean} [options.labelHidden] Keeps the label for screen readers only.
 * @param {boolean} [options.inline] Puts the label before the control, for a filter.
 * @param {Record<string, string|number|boolean>} [options.data] `data-*` attributes on the control.
 * @param {Record<string, string|number|boolean>} [options.attrs] Other attributes on the control.
 * @param {string} [options.lead] HTML before the control on its line.
 * @param {string} [options.trail] HTML after the control on its line, such as a button.
 * @param {(wiring: { id: string, describedBy: string, invalid: boolean }) => string} [options.control] Draws another control in the same frame.
 * @returns {string}
 */
export function field({ id, label = '', name, hint, hintHtml, error, optional = false, required = false, disabled = false, readonly = false, autofocus = false, options: choices, width, labelHidden = false, inline = false, data, attrs, lead, trail, control, ...rest } = {}) {
  const words = present(hintHtml) ? html(hintHtml) : escape(hint ?? '');
  const wrong = present(error);
  const { 'aria-describedby': also, ...others } = attrs ?? {};
  const describedBy = [words ? `${id}-hint` : '', wrong ? `${id}-error` : '', also].filter(Boolean).join(' ');
  const common = `${idAttr(id)}${attr('name', name)}${required ? ' required' : ''}${disabled ? ' disabled' : ''}${readonly ? ' readonly' : ''}${autofocus ? ' autofocus' : ''}${wrong ? ' aria-invalid="true"' : ''}${describedBy ? attr('aria-describedby', describedBy) : ''}${dataAttrs(data)}${attributes(others)}`;
  const drawn = control ? control({ id, describedBy, invalid: wrong }) : controlMarkup({ ...rest, choices }, common);
  const line = present(html(lead)) || present(html(trail)) ? `<div class="field-line">${html(lead)}${drawn}${html(trail)}</div>` : drawn;
  return `<div class="field${inline ? ' inline' : ''}"${fieldWidths.has(width) && width !== 'full' ? ` data-width="${width}"` : ''}><label class="field-label${labelHidden ? ' sr-only' : ''}" for="${escape(id)}">${escape(label)}${optional ? '<span class="field-optional"> optional</span>' : ''}</label>${line}${words ? `<p class="field-hint" id="${escape(id)}-hint">${words}</p>` : ''}${wrong ? `<p class="field-error" id="${escape(id)}-error" role="alert">${escape(error)}</p>` : ''}</div>`;
}

/**
 * Several controls that answer one question together.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.legend Escaped.
 * @param {string} [options.hint] Escaped.
 * @param {string} [options.hintHtml]
 * @param {string} [options.error] Escaped.
 * @param {boolean} [options.legendHidden]
 * @param {boolean} [options.disabled]
 * @param {boolean} [options.hidden] It waits for an answer to another field; the view shows it with that answer.
 * @param {string|string[]} options.body HTML.
 * @returns {string}
 */
export function fieldset({ id, legend = '', hint, hintHtml, error, legendHidden = false, disabled = false, hidden = false, body } = {}) {
  const words = present(hintHtml) ? html(hintHtml) : escape(hint ?? '');
  const describedBy = [words ? `${id}-hint` : '', present(error) ? `${id}-error` : ''].filter(Boolean).join(' ');
  return `<fieldset class="fieldset"${idAttr(id)}${disabled ? ' disabled' : ''}${hidden ? ' hidden' : ''}${describedBy ? attr('aria-describedby', describedBy) : ''}><legend class="field-label${legendHidden ? ' sr-only' : ''}">${escape(legend)}</legend>${words ? `<p class="field-hint" id="${escape(id)}-hint">${words}</p>` : ''}<div class="fieldset-body">${html(body)}</div>${present(error) ? `<p class="field-error" id="${escape(id)}-error" role="alert">${escape(error)}</p>` : ''}</fieldset>`;
}
