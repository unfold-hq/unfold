import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { count } from './count.js';
import { dataAttrs, actionAttrs, linkTarget } from './markup.js';

/**
 * A segmented control for one filter or view switch. Items with `href` are links (`aria-current="true"` when
 * selected); otherwise toggle buttons with `aria-pressed` and `data-id`. Labels are escaped.
 * @param {object} options
 * @param {string} options.label Accessible name of the group.
 * @param {{id: string, label: string, count?: number|null, selected?: boolean, href?: string, icon?: string, data?: object}[]} options.items
 * @param {string} [options.action] Value of `data-action` on button items.
 * @returns {string}
 */
export function segmented({ label = '', items = [], action } = {}) {
  const parts = items.map(item => {
    const inner = `${item.icon ? icon(item.icon) : ''}${escape(item.label)}${count(item.count)}`;
    const target = linkTarget(item.href, false);
    if (target) return `<a class="segment" href="${escape(target)}"${item.selected ? ' aria-current="true"' : ''}${dataAttrs({ id: item.id, ...item.data })}>${inner}</a>`;
    return `<button type="button" class="segment" aria-pressed="${item.selected ? 'true' : 'false'}"${actionAttrs(action, { id: item.id, ...item.data })}>${inner}</button>`;
  }).join('');
  return `<div class="segmented" role="group" aria-label="${escape(label)}">${parts}</div>`;
}
