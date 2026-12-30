import { escape } from '../core/dom.js';
import { actionAttrs, attr, html, idAttr, present, toneAttr } from './markup.js';

const bar = (share, tone) => `<svg class="score-bar"${toneAttr(tone)} viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="${Math.round(share * 100)}" height="6"/></svg>`;
const words = (value, note) => `<span class="score-value">${escape(value)}</span>`.concat(present(note) ? `<span class="score-note">${escape(note)}</span>` : '');

/**
 * One result in a `scoreTable`: a figure with a bar, or in words why there is none yet. Press it to read more.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.label What the result is about, for a screen reader; escaped.
 * @param {string} options.value Escaped.
 * @param {string} [options.note] Escaped.
 * @param {number|null} [options.share] How long the bar is, from 0 to 1.
 * @param {'success'|'neutral'} [options.tone] Colours the bar.
 * @param {boolean} [options.known] It has enough numbers to go by; without them it is quiet.
 * @param {string[]} [options.badges] HTML from `badge`.
 * @param {boolean} [options.pressed]
 * @param {boolean} [options.blocked] There can be no result here; `note` says why, and nothing can be pressed.
 * @param {string} [options.action]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @returns {string}
 */
export function score({ id, label, value, note, share = null, tone, known = false, badges = [], pressed = false, blocked = false, action, data }) {
  if (blocked) return `<span class="score" data-blocked>${words(value, note)}</span>`;
  const tags = badges.filter(present);
  return `<button type="button" class="score"${idAttr(id)}${known ? ' data-known' : ''}${actionAttrs(action, data)} aria-pressed="${pressed ? 'true' : 'false'}"><span class="sr-only">${escape(label)}: </span>${tags.length ? `<span class="score-badges">${tags.join('')}</span>` : ''}<span class="score-value">${escape(value)}</span>${known && typeof share === 'number' ? bar(share, tone) : ''}${present(note) ? `<span class="score-note">${escape(note)}</span>` : ''}</button>`;
}

/**
 * Results of several things on several points, one square for each pair of them. On a phone each row becomes a list with
 * the name of the column before each square.
 * @param {object} options
 * @param {string} options.label Accessible name.
 * @param {string} options.corner What the rows are; escaped.
 * @param {{ name: string, head?: string }[]} options.columns `name` is escaped, `head` is HTML in its place above the column.
 * @param {{ head: string, scores: string[] }[]} options.rows HTML, with a `score` for each column.
 * @returns {string}
 */
export function scoreTable({ label, corner, columns, rows }) {
  const heads = columns.map(({ name, head }) => `<th scope="col">${present(head) ? html(head) : escape(name)}</th>`).join('');
  const lines = rows.map(({ head, scores }) => `<tr><th scope="row">${html(head)}</th>${scores.map((each, at) => `<td><span class="score-column" aria-hidden="true">${escape(columns[at].name)}</span>${each}</td>`).join('')}</tr>`).join('');
  return `<div class="score-frame"><div class="score-scroll" tabindex="0" role="region"${attr('aria-label', label)}><table class="score-table"${columns.length > 3 ? ' data-many' : ''}><thead><tr><th scope="col">${escape(corner)}</th>${heads}</tr></thead><tbody>${lines}</tbody></table></div></div>`;
}

/**
 * What the pressed square says in full, with what a person can do about it. It stays in view at the bottom of the window.
 * @param {{ title: string, text: string, actions?: string|string[] }} options `title` and `text` are escaped, `actions` is HTML.
 * @returns {string}
 */
export function scorePanel({ title, text, actions }) {
  return `<section class="score-panel" aria-live="polite"><div class="score-panel-words"><h2>${escape(title)}</h2><p>${escape(text)}</p></div>${present(html(actions)) ? `<div class="score-panel-actions">${html(actions)}</div>` : ''}</section>`;
}
