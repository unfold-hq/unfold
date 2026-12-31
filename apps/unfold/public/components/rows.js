import { escape } from '../core/dom.js';
import { icon as draw } from '../core/icons.js';
import { count } from './count.js';
import { actionAttrs, attr, dataAttrs, externalAttrs, html, idAttr, linkTarget, newTab, present, toneAttr } from './markup.js';
import { toggleInput } from './toggle.js';

/**
 * A list with one line between its items. `items` come from `row`, `controlRow` or `switchRow`.
 * @param {string[]} items HTML.
 * @param {object} [options]
 * @param {string} [options.empty] What the list says without items; escaped.
 * @param {string} [options.emptyHtml] The same as markup.
 * @param {string} [options.label] Accessible name of the list.
 * @param {boolean} [options.ordered]
 * @param {boolean} [options.framed] Draws the line above the first and below the last item too, for a list that stands on the page itself.
 * @returns {string}
 */
export function rows(items = [], { empty, emptyHtml, label, ordered = false, framed = false } = {}) {
  const tag = ordered ? 'ol' : 'ul';
  const list = items.flat().filter(present);
  const nothing = present(emptyHtml) ? html(emptyHtml) : escape(empty ?? '');
  if (!list.length) return nothing ? `<p class="row-empty"${framed ? ' data-framed' : ''}>${nothing}</p>` : '';
  return `<${tag} class="row-list"${framed ? ' data-framed' : ''}${attr('aria-label', label)}>${list.join('')}</${tag}>`;
}

function titleMarkup({ title, titleHtml, titleId, titleData, href, external, action, data, level, check }) {
  const tag = [2, 3, 4].includes(level) ? `h${level}` : 'p';
  const target = linkTarget(href, external);
  const common = `${idAttr(titleId)}${dataAttrs(titleData)}`;
  const words = present(titleHtml) ? html(titleHtml) : escape(title);
  const inner = check ? `<label class="row-link" for="${escape(check.id)}"${common}>${words}</label>`
    : target ? `<a class="row-link" href="${escape(target)}"${externalAttrs(external)}${common}${actionAttrs(action, data)}>${words}${external ? newTab : ''}</a>`
    : present(action) ? `<button type="button" class="row-link"${common}${actionAttrs(action, data)}>${words}</button>`
    : common ? `<span${common}>${words}</span>` : words;
  return `<${tag} class="row-title">${inner}</${tag}>`;
}

/**
 * One item of a list: what it is, one sentence about it, when, and what a person can do. The whole item follows the
 * title's link. With `more` it opens in place.
 * @param {object} options
 * @param {string} options.title Escaped. Also names the arrow of `expand`.
 * @param {string} [options.titleHtml] Shown in place of `title`, for a title with code in it.
 * @param {string} [options.id]
 * @param {string} [options.titleId]
 * @param {Record<string, string|number|boolean>} [options.titleData] Extra `data-*` attributes on the title.
 * @param {2|3|4} [options.level] Makes the title a heading.
 * @param {string} [options.href]
 * @param {boolean} [options.external] Opens `href` in a new tab.
 * @param {string} [options.action] Makes the title a button, or adds an action to its link.
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {string} [options.icon] Glyph name before the title.
 * @param {string} [options.lead] HTML in place of `icon`, such as an avatar.
 * @param {{ id: string, name?: string, value?: string, checked?: boolean, disabled?: boolean, data?: Record<string, string|number|boolean> }} [options.check] A box to tick before the title, for a list to choose several from.
 * @param {boolean} [options.live] Shows the dot of something that runs.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone] Colours the lead only.
 * @param {string} [options.badge] HTML beside the title.
 * @param {string} [options.text] One sentence; escaped.
 * @param {string} [options.textHtml]
 * @param {string|string[]} [options.meta] HTML, quiet facts on one line with a dot between them.
 * @param {string} [options.time] HTML, from `timeAgo` for example.
 * @param {string|string[]} [options.controls] HTML.
 * @param {string|string[]} [options.extra] HTML below the text that always shows.
 * @param {string|string[]} [options.more] HTML that opens below the item.
 * @param {boolean} [options.open]
 * @param {{ action: string, data?: Record<string, string|number|boolean>, label?: string }} [options.expand] The arrow that opens `more`.
 * @param {boolean} [options.selected]
 * @param {boolean} [options.unread] Says that it is new since the last visit.
 * @returns {string}
 */
export function row({ id, title = '', titleHtml, titleId, titleData, level, href, external = false, action, data, icon, lead, check, live = false, tone, badge, text, textHtml, meta, time, controls, extra, more, open = false, expand, selected = false, unread = false } = {}) {
  const mark = live ? '<span class="live-dot" aria-hidden="true"></span>' : present(html(lead)) ? html(lead) : present(icon) ? draw(icon) : '';
  const sentence = present(textHtml) ? html(textHtml) : escape(text ?? '');
  const facts = [meta].flat().filter(present);
  const opens = present(expand?.action);
  const name = id ?? titleId ?? expand?.data?.id;
  const moreId = `${name ?? 'row'}-more`;
  const shown = open && present(html(more));
  const head = `<div class="row-head">${titleMarkup({ title, titleHtml, titleId, titleData, href, external, action, data, level, check })}${html(badge)}${unread ? '<span class="sr-only">New since your last visit.</span>' : ''}</div>`;
  const main = `<div class="row-main">${head}${sentence ? `<p class="row-text">${sentence}</p>` : ''}${facts.length ? `<p class="row-meta">${facts.map(fact => `<span>${fact}</span>`).join('')}</p>` : ''}${present(html(extra)) ? `<div class="row-extra">${html(extra)}</div>` : ''}</div>`;
  const arrow = opens ? `<button type="button" class="row-expand"${idAttr(present(name) ? `${name}-expand` : undefined)} aria-expanded="${open ? 'true' : 'false'}"${shown ? ` aria-controls="${escape(moreId)}"` : ''} aria-label="${escape(expand.label ?? `More about ${title}`)}"${actionAttrs(expand.action, expand.data)}>${draw('chevron-down')}</button>` : '';
  const end = `${present(html(time)) ? `<span class="row-time">${html(time)}</span>` : ''}${present(html(controls)) ? `<div class="row-controls">${html(controls)}</div>` : ''}${arrow}`;
  return `<li class="row-item"${idAttr(id)}${toneAttr(tone)}${selected ? ' aria-current="true"' : ''}${unread ? ' data-unread' : ''}${open ? ' data-open' : ''}>${check ? `<span class="row-lead">${toggleInput(check)}</span>` : mark ? `<span class="row-lead" aria-hidden="true">${mark}</span>` : ''}${main}${end}${shown ? `<div class="row-more" id="${escape(moreId)}">${html(more)}</div>` : ''}</li>`;
}

/**
 * An item that opens in place without the screen's help: the line of `row`, with its body under it. Use `row` with
 * `more` where the screen has to know what is open, for example to load it.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.title Escaped.
 * @param {string} [options.titleHtml] Shown in place of `title`.
 * @param {string} [options.icon] Glyph name before the title.
 * @param {string} [options.lead] HTML in place of `icon`.
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone]
 * @param {string} [options.badge] HTML beside the title.
 * @param {string} [options.text] Escaped.
 * @param {string} [options.textHtml]
 * @param {string|string[]} [options.meta] HTML.
 * @param {string} [options.time] HTML.
 * @param {string|string[]} [options.body] HTML.
 * @param {boolean} [options.open]
 * @param {boolean} [options.remembered] Opening it runs the `fold` action, which remembers the choice under `id`.
 * @param {string} [options.name] Of the items with one name, only one stands open.
 * @param {Record<string, string|number|boolean>} [options.data] `data-*` attributes on the item that opens.
 * @param {number|null} [options.count] Shown after the title.
 * @param {2|3|4} [options.level] Makes the title a heading.
 * @param {boolean} [options.unread] Says that it is new since the last visit.
 * @returns {string}
 */
export function openRow({ id, title = '', titleHtml, icon, lead, tone, badge, text, textHtml, meta, time, body, open = false, remembered = false, name, data, count: total, level, unread = false } = {}) {
  const tag = [2, 3, 4].includes(level) ? `h${level}` : 'span';
  const mark = present(html(lead)) ? html(lead) : present(icon) ? draw(icon) : '';
  const sentence = present(textHtml) ? html(textHtml) : escape(text ?? '');
  const facts = [meta].flat().filter(present);
  return `<li class="row-fold"${toneAttr(tone)}><details${idAttr(id)}${attr('name', name)}${dataAttrs(data)}${open ? ' open' : ''}><summary class="row-item"${unread ? ' data-unread' : ''}${remembered ? ` data-action="fold" data-id="${escape(id)}"` : ''}>${mark ? `<span class="row-lead" aria-hidden="true">${mark}</span>` : ''}<span class="row-main"><span class="row-head"><${tag} class="row-title">${present(titleHtml) ? html(titleHtml) : escape(title)}${count(total)}</${tag}>${html(badge)}${unread ? '<span class="sr-only">New since your last visit.</span>' : ''}</span>${sentence ? `<span class="row-text">${sentence}</span>` : ''}${facts.length ? `<span class="row-meta">${facts.map(fact => `<span>${fact}</span>`).join('')}</span>` : ''}</span>${present(html(time)) ? `<span class="row-time">${html(time)}</span>` : ''}<span class="row-expand" aria-hidden="true">${draw('chevron-down')}</span></summary><div class="row-fold-body">${html(body)}</div></details></li>`;
}

/**
 * A setting: its name and what it does, then its control.
 * @param {object} options
 * @param {string} options.id Id of the control; the hint gets `<id>-hint`, which the control names in `aria-describedby`.
 * @param {string} options.label Escaped.
 * @param {string} [options.hint] Escaped.
 * @param {string} [options.hintHtml]
 * @param {string|string[]} [options.control] HTML. Without `id` it may hold several buttons.
 * @param {string|string[]} [options.extra] HTML below the hint.
 * @returns {string}
 */
export function controlRow({ id, label = '', hint, hintHtml, control, extra } = {}) {
  const words = present(hintHtml) ? html(hintHtml) : escape(hint ?? '');
  const name = present(id) ? `<label class="row-title" for="${escape(id)}">${escape(label)}</label>` : `<p class="row-title">${escape(label)}</p>`;
  return `<li class="row-item" data-kind="control"><div class="row-main">${name}${words ? `<p class="row-text"${present(id) ? ` id="${escape(id)}-hint"` : ''}>${words}</p>` : ''}${present(html(extra)) ? `<div class="row-extra">${html(extra)}</div>` : ''}</div>${present(html(control)) ? `<div class="row-controls">${html(control)}</div>` : ''}</li>`;
}

/**
 * A setting that is on or off.
 * @param {object} options
 * @param {string} options.id
 * @param {string} options.label Escaped.
 * @param {string} [options.name]
 * @param {string} [options.value]
 * @param {string} [options.hint] Escaped.
 * @param {string} [options.hintHtml]
 * @param {boolean} [options.checked]
 * @param {boolean} [options.disabled]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {Record<string, string|number|boolean>} [options.attrs]
 * @param {string|string[]} [options.extra] HTML below the hint.
 * @returns {string}
 */
export function switchRow({ id, label = '', name, value, hint, hintHtml, checked = false, disabled = false, data, attrs, extra } = {}) {
  const described = present(hint) || present(hintHtml) ? `${id}-hint` : undefined;
  return controlRow({ id, label, hint, hintHtml, extra, control: toggleInput({ id, name, value, checked, disabled, data, attrs: { 'aria-describedby': described, ...attrs }, kind: 'switch' }) });
}
