import { escape } from '../core/dom.js';
import { attr } from './markup.js';

/**
 * The last things a model wrote down while it works, newest first. The list keeps its height, so what stands under it
 * does not move with every line.
 * @param {string[]} items Escaped, newest first.
 * @param {{ lang?: string, label?: string }} [options]
 * @returns {string}
 */
export function latestLines(items = [], { lang, label } = {}) {
  return items.length ? `<ol class="latest-lines"${attr('lang', lang)}${attr('aria-label', label)} data-private>${items.map(item => `<li>${escape(item)}</li>`).join('')}</ol>` : '';
}
