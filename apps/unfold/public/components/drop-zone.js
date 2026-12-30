import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { dataAttrs, html, present } from './markup.js';

/**
 * A button that opens the file chooser. The view gets the chosen files from the `change` of the input under `id`.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.label Escaped.
 * @param {'primary'|'secondary'} [options.variant]
 * @param {boolean} [options.multiple]
 * @param {boolean} [options.folder] Chooses a whole folder.
 * @param {string} [options.accept]
 * @param {boolean} [options.disabled]
 * @param {string} [options.describedBy] Ids of the words that explain it.
 * @param {Record<string, string|number|boolean>} [options.data] `data-*` attributes on the input.
 * @returns {string}
 */
export function filePick({ id, label = '', variant = 'secondary', multiple = false, folder = false, accept, disabled = false, describedBy, data } = {}) {
  return `<label class="button${variant === 'primary' ? ' primary' : ''} file-pick"${disabled ? ' data-disabled' : ''}><span class="button-label">${escape(label)}</span><input class="sr-only" id="${escape(id)}" type="file"${present(accept) ? ` accept="${escape(accept)}"` : ''}${multiple ? ' multiple' : ''}${folder ? ' webkitdirectory' : ''}${disabled ? ' disabled' : ''}${present(describedBy) ? ` aria-describedby="${escape(describedBy)}"` : ''}${dataAttrs(data)}></label>`;
}

/**
 * The place that takes files, dropped or chosen. The view marks it with `data-over` while files hang above it.
 * @param {object} options
 * @param {string} options.title One line; escaped.
 * @param {string} [options.text] What may go in; escaped.
 * @param {string|string[]} [options.picks] HTML from `filePick`.
 * @param {boolean} [options.compact] One line, for a page that holds files already.
 * @param {boolean} [options.busy] Files are on their way; `title` says which.
 * @param {Record<string, string|number|boolean>} [options.data]
 * @returns {string}
 */
export function dropZone({ title = '', text, picks, compact = false, busy = false, data } = {}) {
  return `<div class="drop-zone"${compact ? ' data-compact' : ''}${busy ? ' aria-busy="true"' : ''}${dataAttrs(data)}>${icon('download')}<p class="drop-zone-title"${busy ? ' role="status"' : ''}>${escape(title)}</p>${present(text) ? `<p class="drop-zone-text">${escape(text)}</p>` : ''}${present(html(picks)) && !busy ? `<div class="drop-zone-picks">${html(picks)}</div>` : ''}</div>`;
}
