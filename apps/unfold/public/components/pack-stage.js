import { escape } from '../core/dom.js';
import { html, present } from './markup.js';

/**
 * The stage on which a person tears open a pack of cards: the pack to drag on, and beside it what it is, the buttons
 * and what came out so far. It is dark in both themes, like the cards. The view and the scene find its parts by their
 * ids: `pack-stage`, `pack-hint`, `pack-title`, `pack-progress` and `pack-tray`.
 * @param {object} options
 * @param {string} options.title Escaped.
 * @param {string} [options.sub] Escaped.
 * @param {string} [options.count] What stands on the pack where no scene can be drawn; escaped.
 * @param {string} [options.note] A line a person may not miss, such as that it is an example; escaped.
 * @param {string} options.hint How to open it; escaped.
 * @param {string} options.action What a press on the stage runs.
 * @param {string|string[]} options.actions HTML.
 * @param {string|string[]} [options.aside] HTML under the actions.
 * @param {boolean} [options.flat] The browser cannot draw the scene, so a drawing stands in for it.
 * @returns {string}
 */
export function packStage({ title = '', sub, count = '', note, hint = '', action, actions, aside, flat = false } = {}) {
  const drawing = flat ? `<div class="pack-flat" aria-hidden="true"><span class="pack-flat-strip"></span><b>${escape(title)}</b><span>${escape(count)}</span></div><div class="pack-flat-card" id="pack-flat-card" hidden></div>` : '';
  return `<section class="pack-open" aria-labelledby="pack-stage-title"><div class="pack-stage" id="pack-stage" data-phase="sealed" data-action="${escape(action)}">${drawing}<p class="pack-hint" id="pack-hint">${escape(hint)}</p><div class="pack-title" id="pack-title" aria-live="polite"></div></div><div class="pack-side"><h2 class="pack-heading" id="pack-stage-title">${escape(title)}</h2>${present(sub) ? `<p class="pack-sub">${escape(sub)}</p>` : ''}${present(note) ? `<p class="pack-note">${escape(note)}</p>` : ''}<div class="pack-actions">${html(actions)}</div><p class="pack-sub" id="pack-progress"></p><ol class="pack-tray" id="pack-tray" aria-label="Revealed so far"></ol>${present(html(aside)) ? `<div class="pack-aside">${html(aside)}</div>` : ''}</div></section>`;
}

/**
 * What a card turned out to be, over the stage.
 * @param {{ kind: string, main: string, level?: number, chance?: string, extras?: string[], about?: string, note?: string }} options All text is escaped. `level` is how rare it is, from 0 to 3.
 * @returns {string}
 */
export function packTitle({ kind, main, level = 0, chance, extras = [], about, note } = {}) {
  const line = (part, words) => present(words) ? `<p${part ? ` data-part="${part}"` : ''}>${escape(words)}</p>` : '';
  return `${line('', kind)}<p data-part="main"${level ? ` data-level="${escape(level)}"` : ''}>${escape(main)}</p>${line('chance', chance)}${line('extras', extras.join(' · '))}${line('', about)}${line('', note)}`;
}

/** One card that came out of the pack, for the list beside the stage. Both are escaped. */
export function packTrayItem({ title, pull }) {
  return `<li><span>${escape(title)}</span><small>${escape(pull)}</small></li>`;
}
