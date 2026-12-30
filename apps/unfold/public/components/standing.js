import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { html, idAttr, present, toneAttr } from './markup.js';

/**
 * Actions a person seldom needs, behind one button. The page closes it on Escape and on a press outside it.
 * @param {object} options
 * @param {string|string[]} options.items HTML, buttons below each other.
 * @param {string} [options.label] Escaped; defaults to "More".
 * @param {boolean} [options.iconOnly] Shows three dots and keeps the label for screen readers.
 * @param {'start'|'end'} [options.align]
 * @param {string} [options.id]
 * @returns {string}
 */
export function menu({ items, label = 'More', iconOnly = false, align = 'end', id } = {}) {
  return `<details class="menu" data-menu data-align="${align === 'start' ? 'start' : 'end'}"${idAttr(id)}><summary class="button ghost${iconOnly ? ' icon-only' : ''}"${iconOnly ? ` aria-label="${escape(label)}" title="${escape(label)}"` : ''}>${iconOnly ? icon('more') : `<span class="button-label">${escape(label)}</span>${icon('chevron-down')}`}</summary><div class="menu-items">${html(items)}</div></details>`;
}

/**
 * Where something stands: one sentence, what it means, and the one thing a person can do about it. It opens a page and
 * is the only place on it where a strong colour may stand.
 * @param {object} options
 * @param {string} options.head One sentence; escaped.
 * @param {string} [options.id] The heading gets `<id>-title`.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'} [options.tone]
 * @param {string} [options.icon]
 * @param {boolean} [options.live] Shows the dot of something that runs.
 * @param {string} [options.sub] Escaped.
 * @param {string} [options.subHtml]
 * @param {string|string[]} [options.actions] HTML; the primary button first.
 * @param {string|string[]} [options.more] HTML, buttons behind **More**.
 * @param {string|string[]} [options.extra] HTML below the sentence, such as a question to answer.
 * @param {1|2|3} [options.level] Heading level; defaults to 2.
 * @returns {string}
 */
export function standing({ head = '', id, tone, icon: glyph, live = false, sub, subHtml, actions, more, extra, level = 2 } = {}) {
  const words = present(subHtml) ? html(subHtml) : escape(sub ?? '');
  const heading = [1, 2, 3].includes(level) ? level : 2;
  const mark = live ? '<span class="live-dot" aria-hidden="true"></span>' : present(glyph) ? icon(glyph) : '';
  const buttons = `${html(actions)}${present(html(more)) ? menu({ items: more }) : ''}`;
  return `<section class="standing"${idAttr(id)}${toneAttr(tone)}${present(id) ? ` aria-labelledby="${escape(id)}-title"` : ''}>${mark ? `<span class="standing-mark" aria-hidden="true">${mark}</span>` : ''}<div class="standing-words"><h${heading} class="standing-head"${present(id) ? ` id="${escape(id)}-title"` : ''}>${escape(head)}</h${heading}>${words ? `<div class="standing-sub">${words}</div>` : ''}</div>${buttons ? `<div class="standing-actions">${buttons}</div>` : ''}${present(html(extra)) ? `<div class="standing-extra">${html(extra)}</div>` : ''}</section>`;
}

/**
 * One sentence about what happens now, for a place where `standing` would be too much.
 * @param {object} options
 * @param {string} options.text Escaped.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'} [options.tone]
 * @param {boolean} [options.live]
 * @param {string} [options.icon]
 * @param {string} [options.detail] Quieter words after it; escaped.
 * @param {string} [options.detailHtml]
 * @param {string} [options.time] HTML.
 * @returns {string}
 */
export function statusLine({ text = '', tone, live = false, icon: glyph, detail, detailHtml, time } = {}) {
  const mark = live ? '<span class="live-dot" aria-hidden="true"></span>' : present(glyph) ? icon(glyph) : '';
  const quiet = present(detailHtml) ? html(detailHtml) : escape(detail ?? '');
  return `<p class="statusline"${toneAttr(tone)}>${mark ? `<span class="statusline-mark" aria-hidden="true">${mark}</span>` : ''}<span class="statusline-text">${escape(text)}</span>${quiet ? `<span class="statusline-detail">${quiet}</span>` : ''}${present(html(time)) ? `<span class="statusline-time">${html(time)}</span>` : ''}</p>`;
}
