import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { attr, html, idAttr, present } from './markup.js';

/**
 * What stands in a menu, in groups with a line between them. The menu on a phone's navigation shows the same groups
 * without a button around them.
 * @param {{ label?: string, items: string|string[] }[]} groups `label` is escaped; `items` is HTML: buttons, links, a `segmented` or a paragraph.
 * @returns {string}
 */
export function menuGroups(groups = []) {
  return groups.map(({ label, items }) => `<div class="menu-group"${present(label) ? ` role="group"${attr('aria-label', label)}` : ''}>${present(label) ? `<p class="menu-heading" aria-hidden="true">${escape(label)}</p>` : ''}${html(items)}</div>`).join('');
}

/**
 * Actions a person seldom needs, behind one button. The page closes it on Escape, on a press outside it and when the
 * focus leaves it.
 * @param {object} options
 * @param {string|string[]} [options.items] HTML, buttons below each other.
 * @param {{ label?: string, items: string|string[] }[]} [options.groups] In place of `items`, for a menu of several kinds of things.
 * @param {string} [options.label] Escaped; defaults to "More".
 * @param {boolean} [options.iconOnly] Shows three dots and keeps the label for screen readers.
 * @param {string} [options.face] HTML the button shows in place of its label, such as an avatar; the label stays for screen readers.
 * @param {'start'|'end'} [options.align]
 * @param {string} [options.id] A redraw keeps an open menu open by its id, so a page that draws itself again needs one.
 * @returns {string}
 */
export function menu({ items, groups, label = 'More', iconOnly = false, face, align = 'end', id } = {}) {
  const named = iconOnly || present(face);
  const shown = present(face) ? html(face) : iconOnly ? icon('more') : `<span class="button-label">${escape(label)}</span>${icon('chevron-down')}`;
  const look = present(face) ? 'menu-face' : `button ghost${iconOnly ? ' icon-only' : ''}`;
  return `<details class="menu" data-menu data-align="${align === 'start' ? 'start' : 'end'}"${idAttr(id)}><summary class="${look}"${named ? ` aria-label="${escape(label)}" title="${escape(label)}"` : ''}>${shown}</summary><div class="menu-items">${groups ? menuGroups(groups) : html(items)}</div></details>`;
}
