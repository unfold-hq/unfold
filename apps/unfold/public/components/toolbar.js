import { html } from './markup.js';

/**
 * A single row of controls (filters, refresh) that wraps on narrow screens. `html` is markup.
 * @param {string|string[]} markup
 * @returns {string}
 */
export function toolbar(markup) {
  return `<div class="toolbar">${html(markup)}</div>`;
}
