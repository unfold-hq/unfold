import { escape } from '../core/dom.js';
import { html, idAttr, present } from './markup.js';

/**
 * The answer a long page is about, on one line that stays in view once the page is scrolled past it. The view takes
 * `data-covered` off when the answer itself is out of sight.
 * @param {object} options
 * @param {string} [options.id]
 * @param {{ value: string, was?: string }[]} options.items `was` is what it said before the last change; both escaped.
 * @param {string|string[]} [options.end] HTML after them, such as a `badge`.
 * @param {boolean} [options.covered] The answer itself is in view, so this line hides.
 * @returns {string}
 */
export function pinnedBar({ id, items = [], end, covered = true } = {}) {
  return `<div class="pinned-bar"${idAttr(id)}${covered ? ' data-covered' : ''}><p>${items.map(({ value, was }) => `<span><strong>${escape(value)}</strong>${present(was) ? ` <span class="pinned-bar-was">was <s>${escape(was)}</s></span>` : ''}</span>`).join('')}${html(end)}</p></div>`;
}
