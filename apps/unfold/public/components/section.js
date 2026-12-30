import { escape } from '../core/dom.js';
import { count } from './count.js';
import { html, present, idAttr } from './markup.js';

/**
 * A titled page section. `title` and `description` are text; `actions` and `body` are HTML.
 * @param {object} options
 * @param {string} [options.id] Element id; the title gets `<id>-title` and labels the section.
 * @param {string} options.title
 * @param {number|null} [options.count] Shown as a count badge after the title; null or undefined hides it.
 * @param {string} [options.description]
 * @param {string|string[]} [options.actions] HTML.
 * @param {string|string[]} [options.body] HTML.
 * @param {2|3|4} [options.level] Heading level; defaults to 2.
 * @returns {string}
 */
export function section({ id, title = '', count: total, description, actions, body, level = 2 } = {}) {
  const heading = [2, 3, 4].includes(level) ? level : 2;
  const titleId = present(id) ? `${id}-title` : '';
  return `<section class="section"${idAttr(id)}${titleId ? ` aria-labelledby="${escape(titleId)}"` : ''}><header class="section-header"><div class="section-heading"><h${heading} class="section-title"${idAttr(titleId)}>${escape(title)}${count(total)}</h${heading}>${present(description) ? `<p class="section-description">${escape(description)}</p>` : ''}</div>${present(html(actions)) ? `<div class="section-actions">${html(actions)}</div>` : ''}</header><div class="section-body">${html(body)}</div></section>`;
}
