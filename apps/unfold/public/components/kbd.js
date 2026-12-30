import { escape } from '../core/dom.js';

/**
 * Keyboard key caps. A string is split on spaces into a sequence (`'g n'`); an array is used as given.
 * @param {string|string[]} keys
 * @returns {string}
 */
export function kbd(keys) {
  const list = (Array.isArray(keys) ? keys : String(keys ?? '').split(/\s+/)).map(key => String(key)).filter(Boolean);
  return `<span class="kbd-group">${list.map(key => `<kbd class="kbd">${escape(key)}</kbd>`).join('')}</span>`;
}
