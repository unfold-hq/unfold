import { escape } from '../core/dom.js';
import { present, toneAttr } from './markup.js';

/**
 * A round count badge. Returns an empty string when `n` is null or undefined (unknown is not zero).
 * @param {number|string|null|undefined} n
 * @param {object} [options]
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Filled emphasis when set.
 * @param {string} [options.label] Accessible text that replaces the bare number, for example "3 waiting".
 * @returns {string}
 */
export function count(n, { tone, label } = {}) {
  if (n === null || n === undefined || n === '') return '';
  return `<span class="count"${toneAttr(tone)}${present(label) ? ` aria-label="${escape(label)}"` : ''}>${escape(n)}</span>`;
}
