import { escape } from '../core/dom.js';
import { html, present } from './markup.js';

/**
 * Sentences as they were and as they are: what is gone is struck out, what is new stands out. `html` holds `<del>` and
 * `<ins>` around the words that differ.
 * @param {{ html: string, note?: string, lang?: string }[]} items `note` says why or where; escaped.
 * @returns {string}
 */
export function textChanges(items = []) {
  return items.length ? `<ul class="text-changes" data-private>${items.map(item => `<li><p${present(item.lang) ? ` lang="${escape(item.lang)}"` : ''}>${html(item.html)}</p>${present(item.note) ? `<p class="text-change-note">${escape(item.note)}</p>` : ''}</li>`).join('')}</ul>` : '';
}
