import { escape } from '../core/dom.js';
import { iconButton } from './button.js';
import { attr, dataAttrs, html, present } from './markup.js';

/**
 * What stands inside a `<dialog class="dialog">`: the title with a close button, the body, and one line with the
 * actions. Name the dialog itself with `aria-labelledby="<titleId>"`.
 * @param {object} options
 * @param {string} options.title Escaped; for a decision, the question itself.
 * @param {string} [options.titleId] Defaults to `confirm-title`.
 * @param {string} [options.subtitle] One line under the title; escaped.
 * @param {string} [options.subtitleHtml]
 * @param {string|string[]} [options.tools] HTML beside the close button, such as the way to another window.
 * @param {string} [options.form] The `data-form` name a view handles; without it the frame is not a form.
 * @param {boolean} [options.answers] The buttons close the dialog themselves and leave their `value` in its `returnValue`, for a question with a yes and a no.
 * @param {string} [options.id]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {string|string[]} options.body HTML.
 * @param {string|string[]} [options.actions] HTML; the action the title names last, the way out before it.
 * @param {string} [options.note] Quiet text beside the actions; escaped.
 * @param {string} [options.noteHtml]
 * @param {string} [options.closeAction] Defaults to `close-dialog`.
 * @param {boolean} [options.closable]
 * @returns {string}
 */
export function dialogFrame({ title = '', titleId = 'confirm-title', subtitle, subtitleHtml, tools, form, answers = false, id, data, body, actions, note, noteHtml, closeAction = 'close-dialog', closable = true } = {}) {
  const under = present(subtitleHtml) ? html(subtitleHtml) : escape(subtitle ?? '');
  const quiet = present(noteHtml) ? html(noteHtml) : escape(note ?? '');
  const tag = present(form) || answers ? 'form' : 'div';
  const footer = present(html(actions)) || quiet ? `<footer class="dialog-footer">${quiet ? `<p class="dialog-note">${quiet}</p>` : ''}${html(actions)}</footer>` : '';
  return `<${tag} class="dialog-frame"${answers ? ' method="dialog"' : ''}${attr('id', id)}${attr('data-form', form)}${dataAttrs(data)}${tag === 'form' ? ' novalidate' : ''}><header class="dialog-header"><div class="dialog-heading"><h2 id="${escape(titleId)}">${escape(title)}</h2>${under ? `<p class="dialog-subtitle">${under}</p>` : ''}</div>${html(tools)}${closable ? iconButton({ icon: 'x', label: 'Close', action: closeAction }) : ''}</header><div class="dialog-body">${html(body)}</div>${footer}</${tag}>`;
}
