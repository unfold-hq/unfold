import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { html, idAttr } from './markup.js';

/**
 * A native `<details>` disclosure. `summary` is text; `body` is HTML.
 * @param {object} options
 * @param {string} options.summary
 * @param {string|string[]} [options.body] HTML.
 * @param {boolean} [options.open]
 * @param {string} [options.id]
 * @param {boolean} [options.plain] Drops the border, for inline "show more" use.
 * @param {boolean} [options.remembered] Opening it runs the `fold` action, which remembers the choice under `id`.
 * @returns {string}
 */
export function disclosure({ summary = '', body, open = false, id, plain = false, remembered = false } = {}) {
  return `<details class="disclosure${plain ? ' plain' : ''}"${idAttr(id)}${open ? ' open' : ''}><summary${remembered ? ` data-action="fold" data-id="${escape(id)}"` : ''}><span class="disclosure-summary">${escape(summary)}</span>${icon('chevron-down')}</summary><div class="disclosure-body">${html(body)}</div></details>`;
}
