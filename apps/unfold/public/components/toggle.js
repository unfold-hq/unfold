import { escape } from '../core/dom.js';
import { attr, dataAttrs, html, idAttr, present } from './markup.js';

const attributes = attrs => Object.entries(attrs ?? {}).map(([name, value]) => attr(name, value)).join('');

/** The bare box or switch of `toggle` and `switchRow`; a screen uses those. */
export function toggleInput({ id, name, value, checked = false, disabled = false, required = false, kind = 'checkbox', data, attrs } = {}) {
  return `<input type="checkbox"${kind === 'switch' ? ' role="switch"' : ''}${idAttr(id)}${attr('name', name)}${attr('value', value)}${checked ? ' checked' : ''}${disabled ? ' disabled' : ''}${required ? ' required' : ''}${dataAttrs(data)}${attributes(attrs)}>`;
}

/**
 * One thing a person turns on or off, with its label beside it. A `switch` acts at once; a `checkbox` waits for the form.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.label Escaped.
 * @param {string} [options.name]
 * @param {string} [options.value]
 * @param {string} [options.hint] Escaped.
 * @param {string} [options.hintHtml]
 * @param {boolean} [options.checked]
 * @param {boolean} [options.disabled]
 * @param {boolean} [options.required]
 * @param {'switch'|'checkbox'} [options.kind]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {Record<string, string|number|boolean>} [options.attrs]
 * @returns {string}
 */
export function toggle({ id, label = '', name, value, hint, hintHtml, checked, disabled, required, kind = 'checkbox', data, attrs } = {}) {
  const words = present(hintHtml) ? html(hintHtml) : escape(hint ?? '');
  const input = toggleInput({ id, name, value, checked, disabled, required, kind, data, attrs: { ...(words ? { 'aria-describedby': `${id}-hint` } : {}), ...attrs } });
  return `<div class="toggle">${input}<div class="toggle-words"><label class="toggle-label" for="${escape(id)}">${escape(label)}</label>${words ? `<p class="toggle-hint" id="${escape(id)}-hint">${words}</p>` : ''}</div></div>`;
}

/**
 * One choice out of a few, or several with `multiple`. `lines` puts the choices below each other, `tiles` beside each
 * other with a picture. Above seven choices, use a `field` of type `select`.
 * @param {object} options
 * @param {string} options.name Name of the inputs; ids are `<name>-<value>` unless `id` replaces `<name>`.
 * @param {string} [options.id]
 * @param {string} options.legend Escaped.
 * @param {boolean} [options.legendHidden]
 * @param {string} [options.hint] Escaped.
 * @param {string|string[]} [options.value] What is chosen; an empty text chooses the option whose value is empty.
 * @param {{ value: string, label: string, hint?: string, detailHtml?: string, pictureHtml?: string, disabled?: boolean, data?: object }[]} options.options
 * @param {'lines'|'tiles'} [options.look]
 * @param {boolean} [options.multiple]
 * @param {boolean} [options.disabled]
 * @param {boolean} [options.required]
 * @param {Record<string, string|number|boolean>} [options.data] `data-*` attributes on every input.
 * @returns {string}
 */
export function choices({ name, id, legend = '', legendHidden = false, hint, value, options = [], look = 'lines', multiple = false, disabled = false, required = false, data } = {}) {
  const base = id ?? name;
  const chosen = new Set([value].flat().filter(one => one !== undefined && one !== null).map(String));
  const hintId = present(hint) ? `${base}-hint` : '';
  const items = options.map(option => {
    const optionId = `${base}-${option.value}`;
    const words = present(option.hint) ? `<span class="choice-hint">${escape(option.hint)}</span>` : '';
    return `<label class="choice" for="${escape(optionId)}">${html(option.pictureHtml)}<input type="${multiple ? 'checkbox' : 'radio'}" id="${escape(optionId)}"${attr('name', name)} value="${escape(option.value)}"${chosen.has(String(option.value)) ? ' checked' : ''}${disabled || option.disabled ? ' disabled' : ''}${required && !multiple ? ' required' : ''}${dataAttrs({ ...data, ...option.data })}><span class="choice-words"><span class="choice-label">${escape(option.label)}</span>${words}</span>${present(html(option.detailHtml)) ? `<span class="choice-detail">${html(option.detailHtml)}</span>` : ''}</label>`;
  }).join('');
  return `<fieldset class="choices"${idAttr(id)} data-look="${look === 'tiles' ? 'tiles' : 'lines'}"${hintId ? ` aria-describedby="${escape(hintId)}"` : ''}><legend class="field-label${legendHidden ? ' sr-only' : ''}">${escape(legend)}</legend>${hintId ? `<p class="field-hint" id="${escape(hintId)}">${escape(hint)}</p>` : ''}<div class="choice-list">${items}</div></fieldset>`;
}
