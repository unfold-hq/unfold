import { escape } from '../core/dom.js';
import { html, present, toneAttr, idAttr, dataAttrs, actionAttrs, linkTarget } from './markup.js';

/**
 * A list row: a link with `href`, a button with `action`, otherwise a plain row. `title` is text; `lead`
 * (status glyph), `meta` (second line) and `trail` (time, chips) are HTML. `selected` sets `aria-current="true"`.
 * Pass `data: { unread: true }` for the unread dot; the row then also says "New since your last visit." to screen readers.
 * @param {object} options
 * @param {string} [options.href]
 * @param {string} [options.action]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {boolean} [options.selected]
 * @param {string|string[]} [options.lead] HTML.
 * @param {string} options.title
 * @param {string|string[]} [options.meta] HTML.
 * @param {string|string[]} [options.trail] HTML.
 * @param {string} [options.id]
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Colours the lead glyph.
 * @returns {string}
 */
export function listRow({ href, action, data, selected = false, lead, title = '', meta, trail, id, tone } = {}) {
  const note = data?.unread ? '<span class="sr-only">New since your last visit.</span>' : '';
  const facts = `${html(meta)}${note}`;
  const inner = `<span class="list-row-lead">${html(lead)}</span><span class="list-row-main"><span class="list-row-title">${escape(title)}</span>${present(facts) ? `<span class="list-row-meta">${facts}</span>` : ''}</span><span class="list-row-trail">${html(trail)}</span>`;
  const common = `${idAttr(id)}${selected ? ' aria-current="true"' : ''}${toneAttr(tone)}`;
  const target = linkTarget(href, false);
  if (target) return `<a class="list-row" href="${escape(target)}"${common}${actionAttrs(action, data)}>${inner}</a>`;
  if (present(action)) return `<button type="button" class="list-row"${common}${actionAttrs(action, data)}>${inner}</button>`;
  return `<div class="list-row"${common}${dataAttrs(data)}>${inner}</div>`;
}
