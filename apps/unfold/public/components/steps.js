import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { attr, idAttr, present, toneAttr } from './markup.js';

const spoken = Object.freeze({ done: 'done', current: 'now', ahead: 'still to come' });

/**
 * How far something is on a road of a few known steps, on one line; under 40 rem the steps stand below each other. For
 * steps with the time they took, use `timedSteps`; for steps a person does, `guidedSteps`.
 * @param {{ label: string, state: 'done'|'current'|'ahead', tone?: 'live'|'attention'|'review'|'success'|'danger' }[]} items
 * @param {object} options
 * @param {string} options.label Accessible name of the list.
 * @param {string} [options.id]
 * @returns {string}
 */
export function steps(items, { label, id } = {}) {
  const drawn = items.map(step => {
    const tone = step.state === 'done' ? 'success' : step.state === 'current' ? step.tone : undefined;
    const mark = step.state === 'done' ? icon('check') : step.state === 'current' && step.tone === 'live' ? '<span class="live-dot"></span>' : '';
    return `<li class="step"${toneAttr(tone)}${step.state === 'current' ? ' aria-current="step"' : ''}><span class="step-marker" aria-hidden="true">${mark}</span><span class="step-label">${escape(step.label)}${present(spoken[step.state]) ? `<span class="sr-only">, ${spoken[step.state]}</span>` : ''}</span></li>`;
  });
  return `<ol class="steps"${idAttr(id)}${attr('aria-label', label)}>${drawn.join('')}</ol>`;
}
