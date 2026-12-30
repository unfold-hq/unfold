import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { html, present, attr, idAttr, actionAttrs, dataAttrs } from './markup.js';

function pickItem({ id, icon: glyph, title = '', note = '', action, data, disabled = false, opens = false, check }) {
  const words = `<span class="pick-list-name">${escape(title)}</span>${present(note) ? `<span class="pick-list-note">${escape(note)}</span>` : ''}`;
  if (check) return `<li><label class="pick-list-item"><input type="checkbox"${idAttr(id)}${attr('value', check.value)}${dataAttrs(check.data)}${check.checked ? ' checked' : ''}${disabled ? ' disabled' : ''}>${words}</label></li>`;
  const inner = `${icon(glyph || 'circle')}${words}${opens ? icon('chevron', 'pick-list-opens') : ''}`;
  if (present(action)) return `<li><button type="button" class="pick-list-item"${idAttr(id)}${actionAttrs(action, data)}${disabled ? ' disabled' : ''}>${inner}</button></li>`;
  return `<li><span class="pick-list-item" data-fixed>${inner}</span></li>`;
}

/**
 * A list to choose from: a repository, a List, a group. Each line is one thing: press it to choose it or to look
 * inside, or tick it where several can be chosen. A line that cannot be chosen says why and stays where it is.
 * @param {object} options
 * @param {string} [options.id] Element id of the whole list, which can take the focus.
 * @param {string} [options.itemsId] Element id of the part that scrolls.
 * @param {string} [options.label] Accessible name.
 * @param {string} [options.labelledBy] Id of the text that names it instead.
 * @param {string} [options.head] HTML above the lines, such as where in the tracker they are.
 * @param {{ id?: string, icon?: string, title: string, note?: string, action?: string, data?: object, disabled?: boolean, opens?: boolean, check?: { value: string, checked?: boolean, data?: object } }[]} options.items
 * @param {string} [options.empty] What to say when there is nothing to choose.
 * @param {string} [options.reading] HTML below the lines while more are read.
 * @param {string} [options.foot] HTML below the lines, such as **Show more**.
 * @returns {string}
 */
export function pickList({ id, itemsId, label, labelledBy, head = '', items = [], empty = '', reading = '', foot = '' }) {
  const lines = items.length ? `<ul class="pick-list-items"${idAttr(itemsId)}>${items.map(pickItem).join('')}</ul>` : present(empty) && !reading ? `<p class="pick-list-empty">${escape(empty)}</p>` : '';
  const name = present(label) || present(labelledBy) ? ` role="group"${attr('aria-label', label)}${attr('aria-labelledby', labelledBy)}` : '';
  return `<div class="pick-list"${idAttr(id)}${present(id) ? ' tabindex="-1"' : ''}${name}${reading ? ' aria-busy="true"' : ''}>${present(html(head)) ? `<div class="pick-list-head">${html(head)}</div>` : ''}${lines}${reading ? `<div class="pick-list-reading">${html(reading)}</div>` : ''}${present(html(foot)) ? `<div class="pick-list-foot">${html(foot)}</div>` : ''}</div>`;
}

/**
 * Where a person is in something they walk down, with a button to each place above.
 * @param {{ label: string, steps: { title: string, action?: string, data?: object }[] }} trail
 * @returns {string}
 */
export function pickTrail({ label, steps }) {
  const last = steps.length - 1;
  return `<nav class="pick-list-trail"${attr('aria-label', label)}>${steps.map((step, depth) => depth === last ? `<span aria-current="location">${escape(step.title)}</span>` : step.action ? `<button type="button"${actionAttrs(step.action, step.data)}>${escape(step.title)}</button>` : `<span>${escape(step.title)}</span>`).join(icon('chevron'))}</nav>`;
}
