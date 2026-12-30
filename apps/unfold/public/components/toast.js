import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { attr, html, present, toneOf } from './markup.js';

const toastIcons = { neutral: 'info', success: 'check-circle', danger: 'x-circle' };

/**
 * One sentence about what just happened, over the page, that leaves by itself or with one press. Something a person
 * must act on is a `callout` in the page.
 * @param {object} options
 * @param {'neutral'|'success'|'danger'} [options.tone] Defaults to `neutral`.
 * @param {string} [options.text] Escaped.
 * @param {string} [options.html] The same as markup.
 * @param {string|string[]} [options.actions] HTML; small buttons.
 * @param {string} [options.role] `status` for one that is drawn after the page.
 * @returns {string}
 */
export function toast({ tone = 'neutral', text, html: markup, actions, role } = {}) {
  const shade = toneOf(tone);
  const words = present(markup) ? html(markup) : escape(text ?? '');
  return `<div class="toast" data-tone="${shade}"${attr('role', role)}>${icon(toastIcons[shade] ?? toastIcons.neutral)}<span class="toast-message">${words}</span>${present(html(actions)) ? `<div class="toast-actions">${html(actions)}</div>` : ''}</div>`;
}
