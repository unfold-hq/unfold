import { escape } from '../core/dom.js';
import { html } from './markup.js';

/**
 * A definition list of facts. Each pair is `[term, value]` or `{ term, value }`; the term is text and the value is
 * HTML (format and escape it first). A null or undefined value shows a dash.
 * @param {([string, string|null|undefined] | {term: string, value: string|null|undefined})[]} pairs
 * @param {object} [options]
 * @param {boolean} [options.rows] Lays the pairs out as label and value rows instead of a grid.
 * @returns {string}
 */
export function dl(pairs = [], { rows = false } = {}) {
  const items = (pairs || []).map(pair => Array.isArray(pair) ? { term: pair[0], value: pair[1] } : pair || {}).map(({ term, value }) => `<div class="fact"><dt>${escape(term)}</dt><dd>${value === null || value === undefined || value === '' ? '<span class="subtle">—</span>' : html(value)}</dd></div>`).join('');
  return `<dl class="facts${rows ? ' rows' : ''}">${items}</dl>`;
}
