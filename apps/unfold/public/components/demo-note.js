import { escape } from '../core/dom.js';

/** The one demo disclaimer for Ploeg's illustrative records, on every Ploeg page and Environment. */
export const demoRecordsText = 'Illustrative records · no model calls, no spend';

/** The demo disclaimer where a person starts a session, which runs real Git changes and checks in the demo. */
export const demoSessionsText = 'Demo sessions run real Git changes and checks · no model calls, no spend';

/**
 * The one-line demo disclaimer: a hatched DEMO tag and the text (escaped), in the same inline layout everywhere.
 * Pages drop it below 720 px, where the top bar's DEMO badge already says it; dialogs keep it.
 * @param {string} [text] Defaults to `demoRecordsText`.
 * @returns {string}
 */
export function demoNote(text = demoRecordsText) {
  return `<p class="demo-note"><span class="demo-note-tag">Demo</span><span>${escape(text)}</span></p>`;
}
