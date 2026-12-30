import { escape } from '../core/dom.js';
import { button } from './button.js';

/**
 * One line that offers something once and leaves by itself. It stands in an `<aside class="offer">` that the view
 * places under the control it is about.
 * @param {{ id: string, text: string, label: string, takeAction: string, closeAction: string }} options
 * @returns {string}
 */
export function offer({ id, text, label, takeAction, closeAction }) {
  return `<p>${escape(text)}</p>${button({ label, size: 'sm', variant: 'primary', action: takeAction, id: `${id}-take` })}${button({ icon: 'x', size: 'sm', variant: 'ghost', action: closeAction, id: `${id}-close`, ariaLabel: 'Do not offer this again', title: 'Do not offer this again' })}`;
}
