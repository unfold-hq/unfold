import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { count } from './count.js';
import { html, present, toneAttr, idAttr } from './markup.js';

/**
 * A bordered surface with an optional header. `title` and `subtitle` are text; `actions` and `body` are HTML.
 * @param {object} options
 * @param {string} [options.id] Element id; the title gets `<id>-title`.
 * @param {string} [options.title]
 * @param {string|number|null} [options.count] Count after the title; null or undefined hides it.
 * @param {string} [options.subtitle]
 * @param {string|string[]} [options.actions] HTML.
 * @param {string|string[]} [options.body] HTML.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Tints the header.
 * @param {boolean} [options.flush] Removes the body padding, for lists and tables.
 * @param {string} [options.icon] Glyph before the title.
 * @param {2|3|4} [options.level] Heading level of the title; defaults to 2.
 * @param {boolean} [options.region] Names the card by its title so it becomes a region landmark; keep it for the one
 *   or two cards a person jumps to, so landmark navigation stays short.
 * @returns {string}
 */
export function card({ id, title, count: total, subtitle, actions, body, tone, flush = false, icon: glyph, level = 2, region = false } = {}) {
  const heading = [2, 3, 4].includes(level) ? level : 2;
  const titleId = present(id) && present(title) ? `${id}-title` : '';
  const labelled = region && titleId;
  const header = present(title) || present(html(actions)) ? `<header class="card-header"><div class="card-heading">${present(title) ? `<h${heading} class="card-title"${idAttr(titleId)}>${glyph ? icon(glyph) : ''}${escape(title)}${count(total)}</h${heading}>` : ''}${present(subtitle) ? `<p class="card-subtitle">${escape(subtitle)}</p>` : ''}</div>${present(html(actions)) ? `<div class="card-actions">${html(actions)}</div>` : ''}</header>` : '';
  const tag = present(title) ? 'section' : 'div';
  return `<${tag} class="card${flush ? ' flush' : ''}"${idAttr(id)}${labelled ? ` aria-labelledby="${escape(titleId)}"` : ''}${toneAttr(tone)}>${header}<div class="card-body">${html(body)}</div></${tag}>`;
}
