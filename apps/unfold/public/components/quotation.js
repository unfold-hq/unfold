import { escape } from '../core/dom.js';
import { actionAttrs, html, present } from './markup.js';

/**
 * The words something rests on, with where they stand. With `action` the whole quote opens that place.
 * @param {object} options
 * @param {string} [options.text] The words; escaped. Without them only the place shows.
 * @param {string} options.source Where they stand; escaped.
 * @param {string} [options.label] Whose words they are; escaped.
 * @param {string} [options.lang] Language of the words, when it is not that of the page.
 * @param {string} [options.action]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @returns {string}
 */
export function quotation({ text, source = '', label, lang, action, data } = {}) {
  const words = `${present(label) ? `<span class="quote-label">${escape(label)}</span>` : ''}${present(text) ? `<q class="quote-text"${present(lang) ? ` lang="${escape(lang)}"` : ''}>${escape(text)}</q>` : ''}<span class="quote-source">${escape(source)}</span>`;
  return present(action) ? `<button type="button" class="quote"${actionAttrs(action, data)}>${words}</button>` : `<span class="quote">${words}</span>`;
}

/**
 * Quotes under each other, or `beside` each other to compare what two places say.
 * @param {string[]} items HTML from `quotation`.
 * @param {{ beside?: boolean }} [options]
 * @returns {string}
 */
export function quotes(items = [], { beside = false } = {}) {
  const list = items.filter(present);
  return list.length ? `<ul class="quotes"${beside ? ' data-beside' : ''} data-private>${list.map(item => `<li>${html(item)}</li>`).join('')}</ul>` : '';
}
