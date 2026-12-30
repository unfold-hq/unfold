import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { html, present, toneAttr } from './markup.js';

const states = new Set(['done', 'now', 'todo']);

/**
 * A few steps on one line, with a check for each finished one and the current one in ink. On a narrow screen only the
 * current step keeps its name.
 * @param {object} options
 * @param {string} options.label What the steps are of.
 * @param {{ title: string, state?: 'done'|'now'|'todo', tone?: 'live'|'attention'|'review'|'success'|'danger', textHtml?: string, meta?: string }[]} options.items `tone` colours the mark for a step that needs a look; `textHtml` and `meta` are HTML under the name and stay on a narrow screen.
 * @returns {string}
 */
export function progressSteps({ label, items = [] } = {}) {
  const step = ({ title, state, tone, textHtml, meta }, index) => {
    const shown = states.has(state) ? state : 'todo';
    const mark = shown === 'done' ? icon('check') : index + 1;
    const spoken = shown === 'done' ? '<span class="sr-only"> (done)</span>' : '';
    const detail = [textHtml, meta].filter(present).map(line => `<span class="progress-step-detail">${html(line)}</span>`).join('');
    return `<li class="progress-step" data-state="${shown}"${toneAttr(tone)}${shown === 'now' ? ' aria-current="step"' : ''}><span class="progress-step-mark" aria-hidden="true">${mark}</span><span class="progress-step-text"><span class="progress-step-title">${escape(title)}${spoken}</span>${detail}</span></li>`;
  };
  return `<ol class="progress-steps"${items.some(item => present(item.textHtml) || present(item.meta)) ? ' data-detailed' : ''} aria-label="${escape(label)}">${items.map(step).join('')}</ol>`;
}
