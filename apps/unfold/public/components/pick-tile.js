import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { partTag } from './agent-pair.js';
import { actionAttrs, attr, html, idAttr, present } from './markup.js';

/**
 * One thing to choose from several that need some explanation. Press it, or drag it to where it goes. The one that is
 * chosen has a check, so that colour is not the only sign.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.title Escaped; also what a drag carries.
 * @param {string} [options.kind] What sort of thing it is, such as **Harness**; escaped.
 * @param {string} [options.mark] HTML before the title.
 * @param {string} [options.by] Quiet words below the title; escaped.
 * @param {string} [options.text] Escaped.
 * @param {string|string[]} [options.body] HTML below the text, without anything to press.
 * @param {boolean} [options.pressed]
 * @param {boolean} [options.draggable]
 * @param {string} options.action
 * @param {Record<string, string|number|boolean>} [options.data]
 * @returns {string}
 */
export function pickTile({ id, title, kind, mark = '', by, text, body, pressed = false, draggable = false, action, data }) {
  const name = `<span class="pick-tile-name">${mark}<span><strong>${escape(title)}</strong>${present(by) ? `<span class="pick-tile-by">${escape(by)}</span>` : ''}</span></span>`;
  return `<li><button type="button" class="pick-tile"${idAttr(id)}${attr('draggable', draggable ? 'true' : undefined)}${actionAttrs(action, data)} aria-pressed="${pressed ? 'true' : 'false'}">${present(kind) ? partTag(kind) : ''}${name}${present(text) ? `<span class="pick-tile-text">${escape(text)}</span>` : ''}${html(body)}${pressed ? icon('check', 'pick-tile-check') : ''}</button></li>`;
}

/**
 * Tiles beside each other, as many as fit.
 * @param {string[]} items HTML from `pickTile`.
 * @param {object} options
 * @param {string} options.label Accessible name.
 * @param {boolean} [options.toDrag] They are a second way to do what a field on the same page does, for who can drag. A phone leaves them out, with the `section` that only holds them.
 * @returns {string}
 */
export function pickTiles(items, { label, toDrag = false }) {
  return `<ul class="pick-tiles"${attr('aria-label', label)}${toDrag ? ' data-to-drag' : ''}>${items.join('')}</ul>`;
}
