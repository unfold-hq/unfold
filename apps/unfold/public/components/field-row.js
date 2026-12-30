import { html, idAttr, present } from './markup.js';

/**
 * One line of a list that a person fills in, with its fields beside each other and its buttons at the end. Put it in
 * `rows`.
 * @param {object} options
 * @param {string} [options.id]
 * @param {string|string[]} options.fields HTML from `field`.
 * @param {string|string[]} [options.actions] HTML.
 * @param {string|string[]} [options.notes] HTML below the fields, such as why a choice does not hold.
 * @returns {string}
 */
export function fieldRow({ id, fields, actions, notes }) {
  const end = html(actions), below = html(notes);
  return `<li class="field-row"${idAttr(id)}><div class="field-row-line"><div class="field-row-fields">${html(fields)}</div>${present(end) ? `<div class="field-row-actions">${end}</div>` : ''}</div>${present(below) ? `<div class="field-row-notes">${below}</div>` : ''}</li>`;
}
