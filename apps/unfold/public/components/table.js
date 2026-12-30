import { escape } from '../core/dom.js';
import { html, present } from './markup.js';

/**
 * A data table in a horizontally scrollable, focusable region. Column labels and the caption are text; cells
 * are HTML keyed by column. Numeric columns are right-aligned and tabular. `empty` (HTML) shows when there are
 * no rows.
 * @param {object} options
 * @param {string} options.caption Accessible name of the table (visually hidden).
 * @param {{key: string, label: string, numeric?: boolean}[]} options.columns
 * @param {Record<string, string>[]} [options.rows]
 * @param {string} [options.empty] HTML.
 * @param {boolean} [options.compact]
 * @param {boolean} [options.contained] Scrolls vertically inside the region so the header stays in view.
 * @param {boolean} [options.rowHeader] Renders the first column as row headers (`<th scope="row">`).
 * @param {boolean} [options.firstStays] With `rowHeader`: the first column stays in view while the table scrolls
 *   sideways, so a comparison of many columns stays readable on a phone.
 * @param {boolean} [options.region] Makes a captioned table a focusable scroll region; defaults to true. Pass false
 *   when the table never scrolls sideways, so it adds no tab stop.
 * @param {string} [options.className] Extra classes on the wrapper.
 * @returns {string}
 */
export function table({ caption = '', columns = [], rows = [], empty, compact = false, contained = false, rowHeader = false, firstStays = false, region: scrolls = true, className } = {}) {
  const head = columns.map(column => `<th scope="col"${column.numeric ? ' class="num"' : ''}>${escape(column.label)}</th>`).join('');
  const cell = (column, index, value) => rowHeader && index === 0 ? `<th scope="row"${column.numeric ? ' class="num"' : ''}>${value}</th>` : `<td${column.numeric ? ' class="num"' : ''}>${value}</td>`;
  const body = rows.length
    ? rows.map(row => `<tr>${columns.map((column, index) => cell(column, index, html(row?.[column.key]))).join('')}</tr>`).join('')
    : `<tr><td class="table-empty" colspan="${Math.max(1, columns.length)}">${present(html(empty)) ? html(empty) : 'Nothing to show.'}</td></tr>`;
  const region = present(caption) && scrolls ? ` role="region" tabindex="0" aria-label="${escape(caption)}"` : '';
  return `<div class="table-wrap${contained ? ' contained' : ''}${present(className) ? ` ${escape(className)}` : ''}"${region}><table class="table${compact ? ' compact' : ''}${rowHeader && firstStays ? ' first-stays' : ''}">${present(caption) ? `<caption class="sr-only">${escape(caption)}</caption>` : ''}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
