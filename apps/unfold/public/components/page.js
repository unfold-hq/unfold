import { attr, html, idAttr, present } from './markup.js';

const widths = new Set(['full', 'reading', 'form']);
const gaps = new Set(['xs', 'sm', 'md', 'lg', 'xl']);
const alignments = new Set(['start', 'center', 'end', 'between']);
const minimums = new Set(['sm', 'md', 'lg']);

const parts = items => [items].flat(Infinity).filter(present);
const gapClass = gap => gaps.has(gap) ? ` gap-${gap}` : '';

/**
 * The body of a screen under its page header: one column with one distance between its parts, so no screen sets its own.
 * @param {string|string[]} body HTML.
 * @param {object} [options]
 * @param {'full'|'reading'|'form'} [options.width] `reading` holds a line of text, `form` a form or a page of settings.
 * @param {string} [options.id]
 * @param {string} [options.label] Names the body as a region.
 * @returns {string}
 */
export function page(body, { width = 'full', id, label } = {}) {
  return `<div class="page-body"${idAttr(id)}${widths.has(width) && width !== 'full' ? ` data-width="${width}"` : ''}${present(label) ? ` role="region"${attr('aria-label', label)}` : ''}>${html(parts(body))}</div>`;
}

/**
 * Parts below each other with one distance between them.
 * @param {string|string[]} items HTML; empty parts leave no gap.
 * @param {{ gap?: 'xs'|'sm'|'md'|'lg'|'xl' }} [options]
 * @returns {string}
 */
export function stack(items, { gap } = {}) {
  return `<div class="stack${gapClass(gap)}">${html(parts(items))}</div>`;
}

/**
 * Parts next to each other that wrap when they no longer fit.
 * @param {string|string[]} items HTML; empty parts leave no gap.
 * @param {{ gap?: 'xs'|'sm'|'md'|'lg'|'xl', align?: 'start'|'center'|'end'|'between' }} [options]
 * @returns {string}
 */
export function cluster(items, { gap, align } = {}) {
  return `<div class="cluster${gapClass(gap)}"${alignments.has(align) ? ` data-align="${align}"` : ''}>${html(parts(items))}</div>`;
}

/**
 * Equal columns, as many as fit: `min` is the width below which a column goes to the next line.
 * @param {string|string[]} items HTML.
 * @param {{ min?: 'sm'|'md'|'lg' }} [options]
 * @returns {string}
 */
export function columns(items, { min = 'md' } = {}) {
  return `<div class="columns" data-min="${minimums.has(min) ? min : 'md'}">${html(parts(items))}</div>`;
}

/**
 * A list beside the item that is open. On a narrow screen only one of the two shows: the detail while `open`, else the list.
 * @param {object} options
 * @param {string|string[]} options.list HTML.
 * @param {string|string[]} options.detail HTML.
 * @param {boolean} [options.open] An item is open.
 * @param {string} [options.id]
 * @returns {string}
 */
export function split({ list, detail, open = false, id } = {}) {
  return `<div class="split"${idAttr(id)}${open ? ' data-open' : ''}><div class="split-list">${html(list)}</div><div class="split-detail">${html(detail)}</div></div>`;
}

/**
 * Something that stays in view, such as a card, beside the parts that choose or change it. In a narrow place it stands
 * above them and scrolls along.
 * @param {{ shown: string|string[], body: string|string[] }} options HTML.
 * @returns {string}
 */
export function inView({ shown, body } = {}) {
  return `<div class="in-view-frame"><div class="in-view"><div class="in-view-shown">${html(parts(shown))}</div><div class="in-view-body">${html(parts(body))}</div></div></div>`;
}
