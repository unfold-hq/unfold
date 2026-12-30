import { escape } from '../core/dom.js';
import { actionAttrs, dataAttrs, html, present } from './markup.js';

const sheet = '<svg class="card-sleeve" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path class="sheet" d="M52.625 9.758L11.079 27.437A1.8 1.8 0 0 0 10.949 30.688L28.354 39.805A1.5 1.5 0 0 0 30.199 39.44L53.782 11.321A1 1 0 0 0 52.625 9.758Z"/><path class="fold" d="M53.371 19.067L43.778 53.011A1.8 1.8 0 0 1 40.773 53.795L31.398 44.42A1.5 1.5 0 0 1 31.309 42.395L51.642 18.152A1 1 0 0 1 53.371 19.067Z"/></svg>';

/**
 * The picture of a Run card, as wide as its place. A screen reader hears the words beside it instead.
 * @param {object} [options]
 * @param {Record<string, string>} [options.canvas] `data-*` attributes of a canvas that the view paints the card on.
 * @param {string[]} [options.sealed] The card lies face down; these lines say where it waits. Escaped.
 * @param {string[]} [options.words] What stands on the card, for a browser that cannot paint it. Escaped.
 * @returns {string}
 */
export function cardPicture({ canvas, sealed, words = [] } = {}) {
  if (canvas) return `<canvas class="card-picture"${dataAttrs(canvas)} aria-hidden="true"></canvas>`;
  const lines = (sealed ?? words).map(line => `<span>${escape(line)}</span>`).join('');
  return `<span class="card-picture"${sealed ? ' data-sealed' : ''} aria-hidden="true">${sealed ? sheet : ''}<span class="card-lines">${lines}</span></span>`;
}

/**
 * One card with its name under it. With `action` it can be chosen.
 * @param {object} options
 * @param {string} options.title Escaped; wraps.
 * @param {string} options.picture HTML from `cardPicture`.
 * @param {string|string[]} [options.meta] HTML, quiet facts on lines under the title.
 * @param {string} [options.action]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {boolean} [options.pressed] It is the one that is shown.
 * @param {string} [options.label] Accessible name of the button; escaped.
 * @returns {string}
 */
export function cardTile({ title, picture, meta, action, data, pressed = false, label } = {}) {
  const facts = [meta].flat().filter(present).map(fact => `<span class="card-tile-meta">${html(fact)}</span>`).join('');
  const inner = `${picture}<span class="card-tile-title">${escape(title)}</span>${facts}`;
  return `<li>${present(action) ? `<button type="button" class="card-tile"${actionAttrs(action, data)} aria-pressed="${pressed ? 'true' : 'false'}"${present(label) ? ` aria-label="${escape(label)}"` : ''}>${inner}</button>` : `<div class="card-tile">${inner}</div>`}</li>`;
}

/**
 * Cards beside each other, as many as fit.
 * @param {string[]} items HTML from `cardTile`.
 * @param {{ label?: string }} [options]
 * @returns {string}
 */
export function cardTiles(items = [], { label } = {}) {
  return `<ul class="card-tiles"${present(label) ? ` aria-label="${escape(label)}"` : ''}>${items.filter(present).join('')}</ul>`;
}
