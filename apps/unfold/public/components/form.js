import { escape } from '../core/dom.js';
import { attr, dataAttrs, html, idAttr, present } from './markup.js';

/**
 * A form: its fields in one or two columns, then one line with what a person can do. The first action is the primary one.
 * @param {object} options
 * @param {string} options.name The `data-form` name a view handles.
 * @param {string} [options.id]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {string} [options.label] Accessible name.
 * @param {1|2} [options.columns]
 * @param {string|string[]} options.fields HTML.
 * @param {string} [options.note] Quiet text beside the actions; escaped.
 * @param {string} [options.noteHtml]
 * @param {string} [options.error] What went wrong with the whole form; escaped. With `id` it gets the id `<id>-error`.
 * @param {string|string[]} [options.actions] HTML.
 * @param {boolean} [options.compact] Fields and actions on one line where they fit, for a form with one question.
 * @param {boolean} [options.novalidate] Leaves checking to the view.
 * @returns {string}
 */
export function form({ name, id, data, label, columns = 1, fields, note, noteHtml, error, actions, compact = false, novalidate = false } = {}) {
  const words = present(noteHtml) ? html(noteHtml) : escape(note ?? '');
  const end = present(html(actions)) || words ? `<div class="form-end">${present(html(actions)) ? `<div class="form-actions">${html(actions)}</div>` : ''}${words ? present(noteHtml) ? `<div class="form-note">${words}</div>` : `<p class="form-note">${words}</p>` : ''}</div>` : '';
  return `<form class="form"${idAttr(id)}${attr('data-form', name)}${dataAttrs(data)}${attr('aria-label', label)}${compact ? ' data-compact' : ''}${novalidate ? ' novalidate' : ''}><div class="form-fields"${columns === 2 ? ' data-columns="2"' : ''}>${html(fields)}</div>${present(error) ? `<p class="field-error"${present(id) ? idAttr(`${id}-error`) : ''} role="alert">${escape(error)}</p>` : ''}${end}</form>`;
}
