import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';

/**
 * A small picture at the start of a line, for a list in which people know a thing by what it looks like. It says
 * nothing a screen reader needs. Without `src` it shows a glyph on the same spot.
 * @param {{ src?: string, icon?: string }} [options] `src` is escaped.
 * @returns {string}
 */
export function thumbnail({ src, icon: glyph = 'image' } = {}) {
  return src ? `<img class="thumbnail" data-private src="${escape(src)}" alt="" loading="lazy" decoding="async">` : `<span class="thumbnail">${icon(glyph)}</span>`;
}
