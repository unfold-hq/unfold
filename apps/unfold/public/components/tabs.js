import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { count } from './count.js';
import { actionAttrs } from './markup.js';

/**
 * An ARIA tablist. Tab ids are `<id>-tab-<item>` and each tab controls `<id>-panel-<item>` (the session view keeps
 * `evidence-tab-*` and `evidence-panel-*` with `id: 'evidence'`). The selected tab (the first when none is marked)
 * is the only one in the tab order; the view handles arrow keys. Labels are escaped.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.label Accessible name of the tablist.
 * @param {{id: string, label: string, icon?: string, count?: number|null, selected?: boolean}[]} options.items
 * @param {string} [options.action] Value of `data-action` on every tab; the tab id is in `data-id`.
 * @returns {string}
 */
export function tabs({ id = 'tabs', label = '', items = [], action } = {}) {
  const selected = items.findIndex(item => item.selected);
  const current = selected >= 0 ? selected : 0;
  const buttons = items.map((item, index) => {
    const on = index === current;
    return `<button type="button" role="tab" class="tab${on ? ' selected' : ''}" id="${escape(`${id}-tab-${item.id}`)}" aria-controls="${escape(`${id}-panel-${item.id}`)}" aria-selected="${on ? 'true' : 'false'}" tabindex="${on ? '0' : '-1'}"${actionAttrs(action, { id: item.id })}>${item.icon ? icon(item.icon) : ''}${escape(item.label)}${count(item.count)}</button>`;
  }).join('');
  return `<div class="tabs" role="tablist" aria-label="${escape(label)}">${buttons}</div>`;
}
