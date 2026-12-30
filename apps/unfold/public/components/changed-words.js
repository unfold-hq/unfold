import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';

const gone = text => text ? `<del><span class="sr-only">Old: </span>${escape(text)}</del>` : '';
const added = text => text ? `<ins><span class="sr-only">New: </span>${escape(text)}</ins>` : '';

/**
 * Words or an amount before and after a change, on one line. With `start` or `end` only the part that differs is
 * marked inside the sentence around it; without them the old value points to the new one. All text is escaped.
 * @param {{ before?: string, after?: string, about?: string, start?: string, end?: string }} change `about` names what the value is of.
 * @returns {string}
 */
export function changedWords({ before = '', after = '', about = '', start = '', end = '' }) {
  const within = Boolean(start || end);
  const arrow = before && after && !within ? `<span class="changed-words-to" aria-hidden="true">${icon('arrow')}</span>` : '';
  const parts = [about ? `<span class="changed-words-about">${escape(about)}</span>` : '', escape(start), gone(before), arrow, added(after), escape(end)];
  return `<span class="changed-words"${before && after ? '' : ' data-one-sided'} data-private>${parts.filter(Boolean).join(' ')}</span>`;
}
