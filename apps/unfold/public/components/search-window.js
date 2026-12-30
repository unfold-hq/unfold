import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { joinRanges } from '../core/search-match.js';
import { iconButton } from './button.js';
import { kbd } from './kbd.js';
import { attr, dataAttrs, html, present, toneAttr } from './markup.js';
import { skeleton } from './skeleton.js';

/**
 * Words with the letters that a search found in them made to stand out.
 * @param {string} words Escaped.
 * @param {number[][]} [ranges] Start and end of each piece, in UTF-16 units.
 * @returns {string}
 */
export function matched(words, ranges = []) {
  const source = String(words ?? '');
  let markup = '', at = 0;
  for (const [start, end] of joinRanges(ranges)) {
    if (start < at || end > source.length) continue;
    markup += `${escape(source.slice(at, start))}<mark>${escape(source.slice(start, end))}</mark>`;
    at = end;
  }
  return markup + escape(source.slice(at));
}

/**
 * The inside of the window in which a person types to find a thing or run a command. The view fills its parts by their
 * ids: `<id>-notice`, `<id>-empty`, `<id>-list` for the results and `<id>-status` for what a screen reader hears.
 * @param {object} options
 * @param {string} options.id The dialog around it is labelled by `<id>-title`.
 * @param {string} options.title Read out only; escaped.
 * @param {string} options.label Accessible name of the field; escaped.
 * @param {string} options.placeholder Escaped.
 * @param {string} options.help How to use it, read out only; escaped.
 * @param {string} options.closeAction
 * @param {[string[], string][]} [options.keys] Keys and what they do, for the foot.
 * @param {string} [options.tip] What else a person can type; escaped.
 * @returns {string}
 */
export function searchWindow({ id, title = '', label = '', placeholder = '', help = '', closeAction, keys = [], tip } = {}) {
  const hints = keys.map(([caps, does]) => `<span class="search-key">${kbd(caps)}<span>${escape(does)}</span></span>`).join('');
  return `<div class="search-frame"><h2 id="${escape(id)}-title" class="sr-only">${escape(title)}</h2><div class="search-line">${icon('search')}<input id="${escape(id)}-input" type="text" role="combobox" aria-expanded="true" aria-controls="${escape(id)}-list" aria-autocomplete="list" aria-describedby="${escape(id)}-help" aria-label="${escape(label)}" placeholder="${escape(placeholder)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">${iconButton({ icon: 'x', label: 'Close search', action: closeAction })}</div><div class="search-notice" id="${escape(id)}-notice" hidden></div><div class="search-empty" id="${escape(id)}-empty" hidden></div><div class="search-results" id="${escape(id)}-list" role="listbox" aria-label="Results" tabindex="-1"></div><div class="search-foot" aria-hidden="true"><span class="search-keys">${hints}</span>${present(tip) ? `<span class="search-tip">${escape(tip)}</span>` : ''}</div><p class="sr-only" id="${escape(id)}-help">${escape(help)}</p><p class="sr-only" id="${escape(id)}-status" role="status" aria-live="polite"></p></div>`;
}

function resultMarkup({ key, icon: glyph = 'circle', tone, above, title, state, facts = [], trail, action, value, disabled = false }, id, selected) {
  const where = present(above) ? `<span class="search-result-above"><span>${html(above)}</span>${icon('chevron')}</span>` : '';
  const quiet = facts.filter(present).map(fact => `<span>${html(fact)}</span>`).join('');
  return `<div class="search-result" role="option" id="${escape(id)}"${dataAttrs({ entry: key })} aria-selected="${selected}"${disabled ? ' aria-disabled="true"' : `${attr('data-action', action)}${attr('data-value', value)}`}><span class="search-result-icon"${toneAttr(tone)}>${icon(glyph)}</span><span class="search-result-words"><span class="search-result-title">${where}<span class="search-result-name">${html(title)}</span></span>${state ? `<span class="search-result-state"${toneAttr(state.tone)}>${escape(state.label)}</span>` : ''}${quiet ? `<span class="search-result-facts">${quiet}</span>` : ''}</span>${present(html(trail)) ? `<span class="search-result-trail">${html(trail)}</span>` : ''}</div>`;
}

/**
 * What a search found, in groups. The results are numbered through all groups in reading order: `<id>-option-<n>`.
 * @param {{ label: string, note?: string, loading?: boolean, results: { key: string, title: string, above?: string, icon?: string, tone?: string, state?: { label: string, tone: string }, facts?: string[], trail?: string|string[], action?: string, value?: string, disabled?: boolean }[] }[]} groups
 * `title`, `above` (the place it is in), `facts` and `trail` are HTML, from `matched` for example.
 * @param {{ id: string, active?: number }} options `active` is the result that Enter opens.
 * @returns {string}
 */
export function searchResults(groups = [], { id, active = 0 } = {}) {
  let index = 0;
  return groups.map(({ label, note, loading = false, results }) => {
    const lines = results.map(result => resultMarkup(result, `${id}-option-${index}`, index++ === active)).join('');
    return `<div class="search-group" role="group" aria-label="${escape(label)}"${loading ? ' aria-busy="true"' : ''}><div class="search-group-label" aria-hidden="true"><span>${escape(label)}</span>${present(note) ? `<span>${escape(note)}</span>` : ''}</div>${loading && !results.length ? skeleton({ rows: 2 }) : lines}</div>`;
  }).join('');
}
