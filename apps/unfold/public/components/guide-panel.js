import { escape } from '../core/dom.js';
import { button } from './button.js';

/**
 * What stands in the small panel that walks along on the real screens. The view fills in the words for every step.
 * @param {{ title?: string, count?: string, text?: string, note?: string }} [words] What a step says; empty until the view says it.
 * @returns {string}
 */
export function guidePanel({ title = '', count = '', text = '', note = '' } = {}) {
  return `<header class="guide-head"><div><h2 class="guide-title" id="guide-title">${escape(title)}</h2><p class="meta" id="guide-count">${escape(count)}</p></div>${button({ icon: 'x', variant: 'ghost', size: 'sm', action: 'guide-close', id: 'guide-close', ariaLabel: 'Close this guide', title: 'Close this guide' })}</header><div class="guide-body" aria-live="polite"><p id="guide-text">${escape(text)}</p><p class="guide-note" id="guide-note"${note ? '' : ' hidden'}>${escape(note)}</p></div><footer class="guide-foot">${button({ label: 'Back', variant: 'ghost', size: 'sm', action: 'guide-back', id: 'guide-back' })}${button({ label: 'Next', variant: 'primary', size: 'sm', action: 'guide-next', id: 'guide-next' })}</footer>`;
}
