import { escape } from '../core/dom.js';

/** The one demo disclaimer for Ploeg's illustrative records, on every Ploeg page and Environment. */
export const demoRecordsText = 'Illustrative records · no model calls, no spend';

/**
 * The one-line demo disclaimer: a Demo tag and the text (escaped). Only a dialog shows it: on a page the Demo badge
 * in the top bar already says it.
 * @param {string} [text] Defaults to `demoRecordsText`.
 * @returns {string}
 */
export function demoNote(text = demoRecordsText) {
  return `<p class="demo-note"><span class="demo-note-tag">Demo</span><span>${escape(text)}</span></p>`;
}
