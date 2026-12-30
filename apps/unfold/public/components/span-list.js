import { escape } from '../core/dom.js';
import { attr, present } from './markup.js';

const place = (from, to, of) => `x="${Math.round((from - 1) / of * 10000) / 100}" width="${Math.round((to - from + 1) / of * 10000) / 100}"`;

/**
 * When each part of the work happens: a line for each part on one shared stretch of time. The time is always written
 * out; the line only makes the order visible.
 * @param {{ label: string, lang?: string, from: number, to: number, room?: number, text: string, until?: string }[]} items `from` and `to` count from 1; `room` is how far the part may run out, drawn lighter. `until` is one more written time.
 * @param {{ of: number, label?: string, heads?: [string, string, string?] }} options `of` is the length of the stretch; `heads` names the columns: the part, the time and `until`.
 * @returns {string}
 */
export function spanList(items = [], { of, label, heads } = { of: 1 }) {
  if (!items.length) return '';
  const wide = items.some(({ until }) => present(until));
  const head = heads ? `<li class="span-list-head" aria-hidden="true"><span>${escape(heads[0])}</span><span></span><span>${escape(heads[1])}</span>${wide ? `<span>${escape(heads[2] ?? '')}</span>` : ''}</li>` : '';
  const one = ({ label: name, lang, from, to, room, text, until }) => `<li><span class="span-list-name"${attr('lang', lang)}>${escape(name)}</span><svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="span-list-track" width="100" height="4"/>${room >= from ? `<rect class="span-list-room" ${place(from, room, of)} height="4"/>` : ''}<rect class="span-list-span" ${place(from, to, of)} height="4"/></svg><span class="span-list-when">${escape(text)}</span>${wide ? `<span class="span-list-when">${heads?.[2] ? `<span class="span-list-until">${escape(heads[2])} </span>` : ''}${escape(until ?? '')}</span>` : ''}</li>`;
  return `<ul class="span-list"${wide ? ' data-wide' : ''}${attr('aria-label', label)}>${head}${items.map(one).join('')}</ul>`;
}
