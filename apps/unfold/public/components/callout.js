import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { html, present, toneOf } from './markup.js';

const calloutIcons = { neutral: 'info', accent: 'info', live: 'activity', attention: 'alert', review: 'eye', success: 'check-circle', danger: 'x-circle', severe: 'alert' };

/**
 * An inline notice inside a view. `title` is text; `body` and `actions` are HTML. Pass `icon: null` for no glyph.
 * @param {object} options
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Defaults to `neutral`.
 * @param {string|null} [options.icon] Defaults to the tone's glyph.
 * @param {string} [options.title]
 * @param {string|string[]} [options.body] HTML.
 * @param {string|string[]} [options.actions] HTML.
 * @returns {string}
 */
export function callout({ tone = 'neutral', icon: glyph, title, body, actions } = {}) {
  const shade = toneOf(tone);
  const mark = glyph === null ? '' : `<span class="callout-icon" aria-hidden="true">${icon(glyph || calloutIcons[shade])}</span>`;
  return `<div class="callout" data-tone="${shade}">${mark}<div class="callout-content">${present(title) ? `<p class="callout-title">${escape(title)}</p>` : ''}${present(html(body)) ? `<div class="callout-body">${html(body)}</div>` : ''}</div>${present(html(actions)) ? `<div class="callout-actions">${html(actions)}</div>` : ''}</div>`;
}

/**
 * One quiet sentence that a person can do without, such as where a number comes from. Something they must act on is a
 * `callout`.
 * @param {object} options
 * @param {string} [options.text] Escaped.
 * @param {string} [options.html] The same as markup.
 * @param {string|null} [options.icon] Glyph name.
 * @returns {string}
 */
export function note({ text, html: markup, icon: glyph } = {}) {
  const words = present(markup) ? html(markup) : escape(text ?? '');
  return words ? `<p class="note">${present(glyph) ? icon(glyph) : ''}<span>${words}</span></p>` : '';
}

/**
 * The error code a failure came with, as a line a person can quote when they ask for help; the code is listed on the
 * error codes page. Empty without a code.
 * @param {string} [code]
 * @returns {string}
 */
export function errorCodeNote(code) {
  const value = String(code ?? '').trim();
  return /^[a-z][a-z0-9_]{0,63}$/.test(value) ? `<p class="error-code">Error code <code>${escape(value)}</code></p>` : '';
}
