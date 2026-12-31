import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { count } from './count.js';
import { dataAttrs, html, idAttr, present } from './markup.js';

/**
 * A titled part of a page, without a box around it. With `fold` it shows its title and one line until a person opens
 * it, for what they seldom need. `title` and `description` are text; `actions` and `body` are HTML.
 * @param {object} options
 * @param {string} [options.id] Element id; the title gets `<id>-title` and labels the section.
 * @param {string} options.title
 * @param {number|null} [options.count] Shown after the title; null or undefined hides it.
 * @param {string} [options.description]
 * @param {string|string[]} [options.actions] HTML.
 * @param {string|string[]} [options.body] HTML.
 * @param {2|3|4} [options.level] Heading level; defaults to 2.
 * @param {boolean} [options.fold]
 * @param {boolean} [options.open] For a `fold`.
 * @param {string} [options.note] HTML. What a person learns without opening the fold.
 * @param {string} [options.action] What opening the fold runs; defaults to `fold`, which remembers the choice under `id`. An empty string runs nothing, for a page that follows its folds itself.
 * @param {Record<string, string|number|boolean>} [options.data]
 * @returns {string}
 */
export function section({ id, title = '', count: total, description, actions, body, level = 2, fold = false, open = false, note, action = 'fold', data } = {}) {
  const heading = [2, 3, 4].includes(level) ? level : 2;
  const titleId = present(id) ? `${id}-title` : '';
  const labelled = titleId ? ` aria-labelledby="${escape(titleId)}"` : '';
  const name = `<h${heading} class="section-title"${idAttr(titleId)}>${escape(title)}${count(total)}</h${heading}>`;
  const about = present(description) ? `<p class="section-description">${escape(description)}</p>` : '';
  const buttons = present(html(actions)) ? `<div class="section-actions">${html(actions)}</div>` : '';
  if (fold) return `<details class="section section-fold"${idAttr(id)}${open ? ' open' : ''}><summary${present(action) ? ` data-action="${escape(action)}"${dataAttrs({ id, ...data })}` : ''}>${name}${present(html(note)) ? `<span class="section-note">${html(note)}</span>` : ''}${icon('chevron-down')}</summary><div class="section-body">${about}${html(body)}${buttons}</div></details>`;
  return `<section class="section"${idAttr(id)}${labelled}><header class="section-header"><div class="section-heading">${name}${about}</div>${buttons}</header><div class="section-body">${html(body)}</div></section>`;
}
