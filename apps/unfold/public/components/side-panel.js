import { escape } from '../core/dom.js';
import { button } from './button.js';
import { html } from './markup.js';

/**
 * What stands in a panel beside the page, which stays in use: a name with a way out, one part that stays in place, a
 * body that scrolls and a last line. The panel itself is an `<aside class="side-panel">` in the page.
 * @param {object} options
 * @param {string} options.title
 * @param {string} options.titleId
 * @param {string} options.closeAction
 * @param {string} options.closeId
 * @param {string|string[]} [options.top] HTML that stays in place above the body.
 * @param {string|string[]} [options.body] HTML.
 * @param {string} [options.bodyId] For a body that is drawn again while the panel is open.
 * @param {string|string[]} [options.foot] HTML.
 * @returns {string}
 */
export function sidePanel({ title, titleId, closeAction, closeId, top, body, bodyId, foot }) {
  const close = button({ icon: 'x', variant: 'ghost', size: 'sm', action: closeAction, id: closeId, ariaLabel: `Close ${title}`, title: `Close ${title}` });
  return `<header class="side-panel-head"><h2 class="side-panel-title" id="${escape(titleId)}">${escape(title)}</h2>${close}</header><div class="side-panel-top">${html(top)}</div><div class="side-panel-body"${bodyId ? ` id="${escape(bodyId)}" aria-live="polite"` : ''}>${html(body)}</div><footer class="side-panel-foot">${html(foot)}</footer>`;
}
