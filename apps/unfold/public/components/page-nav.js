import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { count } from './count.js';
import { attr } from './markup.js';

/** @typedef {{ href: string, label: string, current?: boolean|'page'|'true', count?: number|null }} PageLink `current` is 'true' on the page that holds the open one. `count` shows after the label of a tab. */

const link = ({ href, label, current, count: total }) => `<li><a href="${escape(href)}"${attr('aria-current', current === true ? 'page' : current || undefined)}>${escape(label)}${count(total)}</a></li>`;
const isCurrent = ({ current }) => Boolean(current);

/**
 * The pages that belong together, in named groups under each other, beside the page that is open. Where there is no
 * room beside it, the list folds behind one button that names the open page. `withSideNav` places it.
 * @param {object} options
 * @param {string} options.label Accessible name.
 * @param {string} [options.id]
 * @param {{ label?: string, pages: PageLink[] }[]} options.groups A group without `label` has no heading.
 * @returns {string}
 */
export function sideNav({ label = '', id = 'side-nav', groups = [] } = {}) {
  const here = groups.flatMap(group => group.pages).find(isCurrent)?.label ?? label;
  const list = groups.filter(group => group.pages.length).map((group, index) => {
    const heading = `${id}-group-${index + 1}`;
    return `<div class="side-nav-group">${group.label ? `<p class="side-nav-heading" id="${escape(heading)}">${escape(group.label)}</p>` : ''}<ul${group.label ? ` aria-labelledby="${escape(heading)}"` : ''}>${group.pages.map(link).join('')}</ul></div>`;
  }).join('');
  return `<nav class="side-nav" aria-label="${escape(label)}"><button type="button" class="side-nav-open" data-action="side-nav" aria-expanded="false" aria-controls="${escape(id)}-pages"><span class="side-nav-where">${escape(label)}</span><span class="side-nav-here">${escape(here)}</span>${icon('chevron-down')}</button><div class="side-nav-pages" id="${escape(id)}-pages">${list}</div></nav>`;
}

/**
 * A page with its `sideNav` beside it.
 * @param {string} nav HTML from `sideNav`.
 * @param {string} body HTML.
 * @returns {string}
 */
export function withSideNav(nav, body) {
  return `<div class="side-nav-layout">${nav}<div class="side-nav-body">${body}</div></div>`;
}

/**
 * Two to six pages that show the same thing from another side, or its steps in their order, on one line above the page.
 * @param {object} options
 * @param {string} options.label Accessible name.
 * @param {PageLink[]} options.pages
 * @returns {string}
 */
export function pageTabs({ label = '', pages = [] } = {}) {
  return `<nav class="page-tabs" aria-label="${escape(label)}"><ul>${pages.map(link).join('')}</ul></nav>`;
}
