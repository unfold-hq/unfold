import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { attr, html, linkTarget, present, toneAttr } from './markup.js';

/**
 * A few numbers, each with one sentence that says what it means. Without boxes; above four, use a `table`.
 * @param {{ label: string, value: string|number, means?: string, meansHtml?: string, href?: string, quiet?: boolean, tone?: string }[]} items `quiet` mutes a value that is no number, such as "Not reported".
 * @param {object} [options]
 * @param {string} [options.label] Accessible name.
 * @returns {string}
 */
export function figures(items = [], { label } = {}) {
  const one = ({ label: name, value, means, meansHtml, href, quiet = false, tone }) => {
    const target = linkTarget(href, false);
    const words = present(meansHtml) ? html(meansHtml) : escape(means ?? '');
    return `<div class="figure"${toneAttr(tone)}><dt class="figure-label">${target ? `<a href="${escape(target)}" class="figure-link">${escape(name)}</a>` : escape(name)}</dt><dd class="figure-value"${quiet ? ' data-quiet' : ''}>${escape(value)}</dd>${words ? `<dd class="figure-means">${words}</dd>` : ''}</div>`;
  };
  return `<dl class="figures"${attr('aria-label', label)}>${items.filter(Boolean).map(one).join('')}</dl>`;
}

const checkGlyphs = { success: 'check-circle', danger: 'x-circle', severe: 'alert', attention: 'alert', live: 'circle-half', review: 'eye', neutral: 'circle-dashed' };

/**
 * What speaks for and against something: the question, its answer, and what the answer rests on.
 * @param {{ about: string, answer?: string, answerHtml?: string, tone?: string, icon?: string, evidence?: string, actions?: string|string[] }[]} items `evidence` and `actions` are HTML.
 * @param {{ label?: string }} [options]
 * @returns {string}
 */
export function checks(items = [], { label } = {}) {
  const one = ({ about, answer, answerHtml, tone = 'neutral', icon: glyph, evidence, actions }) => {
    const words = present(answerHtml) ? html(answerHtml) : escape(answer ?? '');
    return `<li class="check"${toneAttr(tone)}><span class="check-mark" aria-hidden="true">${icon(glyph ?? checkGlyphs[tone] ?? 'circle-dashed')}</span><span class="check-about">${escape(about)}</span><div class="check-words"><p class="check-answer">${words}</p>${present(html(evidence)) ? `<div class="check-evidence">${html(evidence)}</div>` : ''}</div>${present(html(actions)) ? `<div class="check-actions">${html(actions)}</div>` : ''}</li>`;
  };
  return `<ul class="checks"${attr('aria-label', label)}>${items.filter(Boolean).map(one).join('')}</ul>`;
}
