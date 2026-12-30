import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { html, idAttr, present } from './markup.js';

const kinds = new Set(['add', 'del', 'context', 'hunk', 'note']);
const signs = { add: '+', del: '−' };
const spoken = { add: 'Added: ', del: 'Removed: ' };

/**
 * How many lines a change adds and removes.
 * @param {number} added
 * @param {number} removed
 * @returns {string}
 */
export function changeCount(added, removed) {
  return `<span class="change-count"><span class="change-count-add"><span aria-hidden="true">+</span>${added}<span class="sr-only"> added</span></span> <span class="change-count-del"><span aria-hidden="true">−</span>${removed}<span class="sr-only"> removed</span></span></span>`;
}

/**
 * The change to one file, line by line. It folds under the file's name. Without a line added or removed it shows no count.
 * @param {object} options
 * @param {string} options.name The file's path.
 * @param {{ kind: 'add'|'del'|'context'|'hunk'|'note', text: string, old?: number, new?: number }[]} options.lines Line numbers show when any line has one.
 * @param {string} [options.id]
 * @param {boolean} [options.open] Defaults to true.
 * @param {boolean} [options.wrap] Breaks long lines instead of scrolling sideways.
 * @param {string|string[]} [options.meta] HTML after the count, for example a button.
 * @returns {string}
 */
export function codeChange({ name, lines = [], id, open = true, wrap = false, meta } = {}) {
  const numbered = lines.some(line => present(line.old) || present(line.new));
  const [added, removed] = ['add', 'del'].map(kind => lines.filter(line => line.kind === kind).length);
  const number = value => numbered ? `<td class="code-change-number" aria-hidden="true" data-n="${value ?? ''}"></td>` : '';
  const line = entry => {
    const kind = kinds.has(entry.kind) ? entry.kind : 'context';
    return `<tr data-kind="${kind}">${number(entry.old)}${number(entry.new)}<td class="code-change-sign" aria-hidden="true">${signs[kind] ?? ''}</td><td class="code-change-text">${spoken[kind] ? `<span class="sr-only">${spoken[kind]}</span>` : ''}${escape(entry.text) || ' '}</td></tr>`;
  };
  return `<details class="code-change" data-private${idAttr(id)}${open ? ' open' : ''}${wrap ? ' data-wrap' : ''}><summary>${icon('chevron-down')}<span class="code-change-name">${escape(name)}</span>${added || removed ? changeCount(added, removed) : ''}${html(meta)}</summary><div class="code-change-scroll" tabindex="0" role="region" aria-label="${escape(name)}"><table>${`<tbody>${lines.map(line).join('')}</tbody>`}</table></div></details>`;
}
