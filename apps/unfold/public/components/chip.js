import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { present, toneAttr, attr, dataAttrs, actionAttrs, linkTarget, externalAttrs, newTab } from './markup.js';

/**
 * A small tag for metadata (team, repository, reason). A link with `href`, a button with `action`, otherwise a span.
 * @param {object} options
 * @param {string} options.label Escaped.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Omit for the plain outline chip.
 * @param {string} [options.icon] Glyph name.
 * @param {string} [options.title]
 * @param {string} [options.href]
 * @param {boolean} [options.external]
 * @param {string} [options.action]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @returns {string}
 */
export function chip({ label = '', tone, icon: glyph, title, href, external = false, action, data } = {}) {
  const inner = `${glyph ? icon(glyph) : ''}<span>${escape(label)}</span>`;
  const common = `${toneAttr(tone)}${attr('title', title)}`;
  const target = linkTarget(href, external);
  if (target) return `<a class="chip" href="${escape(target)}"${externalAttrs(external)}${common}${actionAttrs(action, data)}>${inner}${external ? newTab : ''}</a>`;
  if (present(action)) return `<button type="button" class="chip"${common}${actionAttrs(action, data)}>${inner}</button>`;
  return `<span class="chip"${common}${dataAttrs(data)}>${inner}</span>`;
}
