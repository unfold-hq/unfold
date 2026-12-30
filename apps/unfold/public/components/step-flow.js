import { escape } from '../core/dom.js';
import { attr, dataAttrs, html, present } from './markup.js';

/**
 * Steps of the work in their order, beside each other with an arrow between them, and below each other where that does
 * not fit.
 * @param {{ title: string, note?: string, body: string|string[], data?: Record<string, string> }[]} steps `title` and `note` are escaped, `body` is HTML. A step with `data-wanted` or `data-over` shows that it takes what a person drags.
 * @param {{ label: string }} options
 * @returns {string}
 */
export function stepFlow(steps, { label }) {
  const step = ({ title, note, body, data }) => `<li class="step-flow-step"${dataAttrs(data)}><div class="step-flow-head"><h2>${escape(title)}</h2>${present(note) ? `<p>${escape(note)}</p>` : ''}</div>${html(body)}</li>`;
  return `<div class="step-flow-frame"><ol class="step-flow"${attr('aria-label', label)}${steps.length > 3 ? ' data-many' : ''}>${steps.map(step).join('')}</ol></div>`;
}
