import * as format from '../core/format.js';
import { escape } from '../core/dom.js';
import { present } from './markup.js';

function timeElement(iso, display) {
  if (!present(iso)) return '';
  return format.timeHtml(iso, { display }) || `<span class="subtle">${escape(iso)}</span>`;
}

/**
 * A relative time ("5 min ago") inside `<time>` with the ISO value and the absolute date in `title`.
 * Returns '' for a missing value and the escaped raw text for an invalid one.
 * @param {string|number|Date|null|undefined} iso
 * @returns {string}
 */
export function timeAgo(iso) {
  return timeElement(iso, 'relative');
}

/**
 * An absolute date and time (`30-09-2026 21:30`) inside `<time>` with the ISO value.
 * Returns '' for a missing value and the escaped raw text for an invalid one.
 * @param {string|number|Date|null|undefined} iso
 * @returns {string}
 */
export function timeAt(iso) {
  return timeElement(iso, 'absolute');
}
