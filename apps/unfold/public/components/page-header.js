import { escape } from '../core/dom.js';
import { html, present } from './markup.js';

/**
 * The page heading block with the page's single `<h1>` (focusable with `tabindex="-1"` for route changes).
 * `overline`, `title` and `subtitle` are text; `actions` and `meta` are HTML.
 * @param {object} options
 * @param {string} [options.overline]
 * @param {string} options.title
 * @param {string} [options.subtitle]
 * @param {string|string[]} [options.actions] HTML.
 * @param {string|string[]} [options.meta] HTML, for example badges and times.
 * @returns {string}
 */
export function pageHeader({ overline, title = '', subtitle, actions, meta } = {}) {
  return `<header class="page-header"><div class="page-header-text">${present(overline) ? `<p class="overline">${escape(overline)}</p>` : ''}<h1 class="page-title" tabindex="-1">${escape(title)}</h1>${present(subtitle) ? `<p class="page-subtitle">${escape(subtitle)}</p>` : ''}${present(html(meta)) ? `<div class="page-meta">${html(meta)}</div>` : ''}</div>${present(html(actions)) ? `<div class="page-actions">${html(actions)}</div>` : ''}</header>`;
}
