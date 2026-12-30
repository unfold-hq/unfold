import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { html, present, toneAttr, linkTarget } from './markup.js';

/**
 * A stat tile that summarises one number and, with `href`, links to the list behind it; a linked tile shows a
 * chevron so it reads differently from a summary tile. Text params are escaped.
 * @param {object} options
 * @param {string} options.label
 * @param {string|number} options.value Already formatted, for example `money(12.4)`.
 * @param {string} [options.detail]
 * @param {string} [options.detailHtml] Markup instead of `detail`; the caller escapes it.
 * @param {string} [options.href] In-app link.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Colours the label glyph.
 * @param {string} [options.icon] Glyph before the label.
 * @param {boolean} [options.quiet] Mutes the value, for a dash or a placeholder rather than a number.
 * @param {boolean} [options.text] Sets a word value (for example "Not reported") smaller than a number.
 * @param {string} [options.className] Extra classes on the tile.
 * @param {{ icon?: (name: string) => string }} [render] Glyph renderer; defaults to core/icons.js.
 * @returns {string}
 */
export function stat({ label = '', value = '', detail, detailHtml, href, tone, icon: glyph, quiet = false, text = false, className } = {}, { icon: draw = icon } = {}) {
  const extra = present(detailHtml) ? html(detailHtml) : present(detail) ? escape(detail) : '';
  const inner = `<span class="stat-label">${glyph ? draw(glyph) : ''}${escape(label)}</span><strong class="stat-value${text ? ' is-text' : ''}"${quiet ? ' data-quiet' : ''}>${escape(value)}</strong>${extra ? `<span class="stat-detail">${extra}</span>` : ''}`;
  const target = linkTarget(href, false);
  const classes = `stat${present(className) ? ` ${escape(className)}` : ''}`;
  return target ? `<a class="${classes}" href="${escape(target)}"${toneAttr(tone)}>${inner}<span class="stat-go" aria-hidden="true">${draw('chevron')}</span></a>` : `<div class="${classes}"${toneAttr(tone)}>${inner}</div>`;
}
