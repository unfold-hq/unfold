import { escape } from '../core/dom.js';
import { attr, present } from './markup.js';

/**
 * Pictures beside each other, such as a screen before and after a change. Each opens at full size in a new tab.
 * @param {{ src: string, alt: string, caption?: string, opens: string }[]} items `opens` names the link for a screen reader; all text is escaped.
 * @param {{ label?: string }} [options] Accessible name of the group.
 * @returns {string}
 */
export function pictures(items = [], { label } = {}) {
  const shown = items.filter(Boolean);
  if (!shown.length) return '';
  const one = ({ src, alt, caption, opens }) => `<figure class="picture" data-private><a href="${escape(src)}" target="_blank" rel="noopener" aria-label="${escape(opens)} (opens in a new tab)"><img src="${escape(src)}" loading="lazy" alt="${escape(alt)}"></a>${present(caption) ? `<figcaption>${escape(caption)}</figcaption>` : ''}</figure>`;
  return `<div class="pictures"${present(label) ? ' role="group"' : ''}${attr('aria-label', label)}>${shown.map(one).join('')}</div>`;
}
