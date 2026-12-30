import { escape } from '../core/dom.js';
import { attr, html, linkTarget, present, toneAttr } from './markup.js';

const known = value => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : null;
const width = (value, of) => of > 0 ? Math.round(value / of * 10000) / 100 : 0;
const bar = (value, of) => `<svg class="bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="bar-track" width="100" height="6"/>${value ? `<rect class="bar-fill" width="${Math.min(100, width(value, of))}" height="6"/>` : ''}</svg>`;

/**
 * Amounts that belong together, longest first or in the order given. The amount is always written out; the bar only
 * makes the difference visible. A value of `null` is not known and gets no bar.
 * @param {{ label: string, value: number|null, text: string, detailHtml?: string, href?: string, tone?: string }[]} items `text` is the written amount.
 * @param {{ label?: string, max?: number }} [options] `max` is the full width; defaults to the largest value.
 * @returns {string}
 */
export function barList(items = [], { label, max } = {}) {
  const top = max ?? Math.max(0, ...items.map(({ value }) => known(value) ?? 0));
  const one = ({ label: name, value, text, detailHtml, href, tone }) => {
    const target = linkTarget(href, false);
    return `<li class="bar-item"${toneAttr(tone)}><span class="bar-name">${target ? `<a href="${escape(target)}">${escape(name)}</a>` : escape(name)}</span><span class="bar-value"${known(value) === null ? ' data-quiet' : ''}>${escape(text)}</span>${bar(known(value), top)}${present(html(detailHtml)) ? `<span class="bar-detail">${html(detailHtml)}</span>` : ''}</li>`;
  };
  return `<ul class="bar-list"${attr('aria-label', label)}>${items.filter(Boolean).map(one).join('')}</ul>`;
}

/**
 * One amount as a part of a whole, such as a progress or a quota.
 * @param {{ label: string, value: number|null, max: number, text: string, tone?: string }} options `text` is what a person and a screen reader read.
 * @returns {string}
 */
export function shareBar({ label = '', value, max, text = '', tone } = {}) {
  const now = known(value);
  const reads = now === null ? '' : ` role="meter" aria-label="${escape(label)}" aria-valuemin="0" aria-valuemax="${escape(max)}" aria-valuenow="${Math.min(now, max)}" aria-valuetext="${escape(text)}"`;
  return `<div class="share-bar"${toneAttr(tone)}${reads}><span class="bar-name">${escape(label)}</span><span class="bar-value"${now === null ? ' data-quiet' : ''}>${escape(text)}</span>${bar(now, max)}</div>`;
}

/**
 * How one amount went over time: a column for each period. The table under it holds the same numbers for who cannot see
 * the columns; the first and last period are written below.
 * @param {{ label: string, value: number|null, text: string }[]} points
 * @param {{ label: string, tone?: string }} options
 * @returns {string}
 */
export function trend(points = [], { label = '', tone } = {}) {
  if (!points.length) return '';
  const top = Math.max(0, ...points.map(({ value }) => known(value) ?? 0));
  const step = 100 / points.length;
  const columns = points.map(({ value, text, label: when }, index) => {
    const height = known(value) ? Math.max(1, width(known(value), top) * 0.4) : 0;
    const x = Math.round((index + 0.1) * step * 100) / 100;
    return `<g><title>${escape(`${when}: ${text}`)}</title><rect class="trend-hit" x="${Math.round(index * step * 100) / 100}" width="${Math.round(step * 100) / 100}" height="40"/><rect class="trend-column" x="${x}" y="${Math.round((40 - (height || 0.5)) * 100) / 100}" width="${Math.round(step * 80) / 100}" height="${Math.round((height || 0.5) * 100) / 100}"${height ? '' : ' data-empty'}/></g>`;
  }).join('');
  const table = `<table class="sr-only"><caption>${escape(label)}</caption><tbody>${points.map(({ label: when, text }) => `<tr><th scope="row">${escape(when)}</th><td>${escape(text)}</td></tr>`).join('')}</tbody></table>`;
  return `<figure class="trend"${toneAttr(tone)}><svg class="trend-columns" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true" focusable="false">${columns}</svg><figcaption class="trend-ends"><span>${escape(points[0].label)}</span>${points.length > 1 ? `<span>${escape(points.at(-1).label)}</span>` : ''}</figcaption>${table}</figure>`;
}
