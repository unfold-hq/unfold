import { escape } from '../core/dom.js';
import { lockupSvg } from '../core/brand.js';
import { present } from './markup.js';

/**
 * Unfold's name on its own dark ground, for a page somebody sees before they are signed in.
 * @param {object} options
 * @param {string} options.title One line that says what Unfold is for.
 * @param {string} [options.text]
 * @returns {string}
 */
export function brandPanel({ title, text } = {}) {
  return `<section class="brand-panel">${lockupSvg({ className: 'brand-panel-lockup', label: 'Unfold' })}<div class="brand-panel-words"><p class="brand-panel-title">${escape(title)}</p>${present(text) ? `<p class="brand-panel-text">${escape(text)}</p>` : ''}</div></section>`;
}
