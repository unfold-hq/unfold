import { escape } from '../core/dom.js';
import { attr, dataAttrs, html, idAttr, present } from './markup.js';

/**
 * One thing said in a conversation. What the reader said stands to the right in a tint; what an agent or Unfold says is
 * plain text over the full width.
 * @param {object} options
 * @param {string} [options.id]
 * @param {boolean} [options.own] The reader said it.
 * @param {string} [options.who] Named when it is not clear from the place; escaped.
 * @param {string} [options.time] HTML.
 * @param {string} [options.text] Escaped; keeps its line breaks.
 * @param {string|string[]} [options.body] HTML in place of `text`, such as rendered Markdown.
 * @param {string|string[]} [options.extra] HTML after it: an offer, a button.
 * @returns {string}
 */
export function message({ id, own = false, who, time, text, body, extra } = {}) {
  const said = present(html(body)) ? `<div class="message-body prose" data-private>${html(body)}</div>` : present(text) ? `<div class="message-body" data-private>${escape(text)}</div>` : '';
  const from = present(who) || present(html(time)) ? `<p class="message-from">${present(who) ? `<span>${escape(who)}</span>` : ''}${html(time)}</p>` : '';
  return `<li class="message"${idAttr(id)}${own ? ' data-own' : ''}>${from}${said}${present(html(extra)) ? `<div class="message-extra">${html(extra)}</div>` : ''}</li>`;
}

/**
 * A conversation, oldest first.
 * @param {string[]} items HTML from `message`.
 * @param {{ label?: string, live?: boolean }} [options] `live` reads new messages aloud.
 * @returns {string}
 */
export function messageList(items = [], { label, live = false } = {}) {
  return `<ol class="message-list"${live ? ' role="log" aria-live="polite"' : ''}${attr('aria-label', label)}>${items.filter(present).join('')}</ol>`;
}

/**
 * The field where a person says something, with its buttons on one line under it.
 * @param {object} options
 * @param {string} options.form The `data-form` name a view handles.
 * @param {string} options.id Id of the text area.
 * @param {string} options.label Accessible name; escaped.
 * @param {string} [options.name] Defaults to `text`.
 * @param {string} [options.value]
 * @param {string} [options.placeholder]
 * @param {number} [options.maxlength]
 * @param {number} [options.rows]
 * @param {string|string[]} [options.lead] HTML at the start of the line, such as dictation.
 * @param {string|string[]} options.actions HTML at the end of the line.
 * @param {string} [options.note] Escaped.
 * @param {boolean} [options.sticky] Stays at the bottom of the screen while the conversation scrolls.
 * @param {boolean} [options.disabled]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @returns {string}
 */
export function composer({ form, id, label = '', name = 'text', value = '', placeholder, maxlength, rows = 2, lead, actions, note, sticky = false, disabled = false, data } = {}) {
  return `<form class="composer"${attr('data-form', form)}${dataAttrs(data)}${sticky ? ' data-sticky' : ''}><label class="sr-only" for="${escape(id)}">${escape(label)}</label><textarea${idAttr(id)}${attr('name', name)}${attr('rows', rows)}${attr('maxlength', maxlength)}${attr('placeholder', placeholder)} enterkeyhint="send"${disabled ? ' disabled' : ''}>${escape(value)}</textarea><div class="composer-line">${present(html(lead)) ? `<div class="composer-lead">${html(lead)}</div>` : ''}${present(note) ? `<p class="composer-note">${escape(note)}</p>` : ''}<div class="composer-actions">${html(actions)}</div></div></form>`;
}
