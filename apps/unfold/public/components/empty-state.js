import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { html, present, toneAttr } from './markup.js';

/**
 * A centred empty state that says what to do next. `title` is text; `body` and `actions` are HTML.
 * @param {object} options
 * @param {string} [options.icon] Glyph name; defaults to `inbox`.
 * @param {string} options.title
 * @param {string|string[]} [options.body] HTML.
 * @param {string|string[]} [options.actions] HTML.
 * @param {boolean} [options.compact]
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] `success` for all-clear, `danger` for errors.
 * @param {{ icon?: (name: string) => string }} [render] Glyph renderer; defaults to core/icons.js.
 * @returns {string}
 */
export function emptyState({ icon: glyph = 'inbox', title = '', body, actions, compact = false, tone } = {}, { icon: draw = icon } = {}) {
  return `<div class="empty-state${compact ? ' compact' : ''}"${toneAttr(tone)}><span class="empty-state-icon" aria-hidden="true">${draw(glyph)}</span><p class="empty-state-title">${escape(title)}</p>${present(html(body)) ? `<div class="empty-state-body">${html(body)}</div>` : ''}${present(html(actions)) ? `<div class="empty-state-actions">${html(actions)}</div>` : ''}</div>`;
}
