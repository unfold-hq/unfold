import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { attr, html, idAttr, present } from './markup.js';

const says = { done: 'Done', now: 'Now', wrong: 'Stopped here', todo: '' };

/**
 * What a person does one after the other. Only the step that is due stands open; a finished step keeps one line that says
 * what came out of it.
 * @param {{ title?: string, id?: string, state?: 'done'|'now'|'wrong'|'todo', result?: string, resultHtml?: string, body?: string|string[], actions?: string|string[] }[]} steps `title` and `result` are escaped; a step whose `body` says it all needs no title. `body` and `actions` are HTML and show for the step that is due.
 * @param {object} [options]
 * @param {string} [options.label] Accessible name.
 * @param {2|3|4} [options.level] Heading level of the titles; defaults to 3.
 * @param {boolean} [options.all] Shows the body of every step, for instructions a person reads through.
 * @returns {string}
 */
export function guidedSteps(steps = [], { label, level = 3, all = false } = {}) {
  const heading = [2, 3, 4].includes(level) ? level : 3;
  const one = ({ title, id, state = 'todo', result, resultHtml, body, actions }, index) => {
    const at = Object.hasOwn(says, state) ? state : 'todo';
    const due = at === 'now' || at === 'wrong';
    const outcome = present(resultHtml) ? html(resultHtml) : escape(result ?? '');
    const mark = at === 'done' ? icon('check') : at === 'wrong' ? icon('x') : String(index + 1);
    const inside = due || all ? `${present(html(body)) ? `<div class="guided-body">${html(body)}</div>` : ''}${present(html(actions)) ? `<div class="guided-actions">${html(actions)}</div>` : ''}` : '';
    return `<li class="guided-step" data-state="${at}"${idAttr(id)}${at === 'now' ? ' aria-current="step"' : ''}><span class="guided-mark" aria-hidden="true">${mark}</span><div class="guided-words">${present(title) ? `<h${heading} class="guided-title">${escape(title)}${says[at] ? `<span class="sr-only">. ${says[at]}</span>` : ''}</h${heading}>` : ''}${outcome ? `<p class="guided-result">${outcome}</p>` : ''}${inside}</div></li>`;
  };
  return `<ol class="guided-steps"${attr('aria-label', label)}>${steps.filter(Boolean).map(one).join('')}</ol>`;
}
