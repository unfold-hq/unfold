import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { kbd } from './kbd.js';
import { html, present, attr, idAttr, actionAttrs, linkTarget, externalAttrs, newTab, programTarget } from './markup.js';

const variants = new Set(['primary', 'secondary', 'ghost', 'danger', 'danger-ghost']);
const sizes = new Set(['xs', 'sm', 'md', 'lg']);

/**
 * A button, or a link styled as one when `href` is set. Text params (`label`, `ariaLabel`, `title`) are escaped;
 * `href` must be an in-app path (`#…`, `?…` or `/…` that resolves to this origin, with no backslash or control character) or pass `safeUrl()`; otherwise the control renders disabled.
 * @param {object} options
 * @param {string} [options.label] Visible text.
 * @param {string} [options.icon] Leading glyph name from core/icons.js.
 * @param {'primary'|'secondary'|'ghost'|'danger'|'danger-ghost'} [options.variant] Defaults to `secondary`.
 * @param {'xs'|'sm'|'md'|'lg'} [options.size] Defaults to `md`.
 * @param {string} [options.action] Value of `data-action`.
 * @param {Record<string, string|number|boolean>} [options.data] Extra `data-*` attributes; camelCase keys become kebab-case.
 * @param {string} [options.href] Renders an `<a>`.
 * @param {string} [options.program] An address that another program on this computer opens instead of the browser: VS Code or the ntfy app. Any other address renders disabled.
 * @param {boolean} [options.external] Opens `href` in a new tab with `rel="noopener noreferrer"`.
 * @param {boolean|string} [options.download] Saves `href` as a file; a string names it.
 * @param {boolean} [options.disabled]
 * @param {boolean} [options.busy] Shows a spinner, sets `aria-busy` and disables the button.
 * @param {string|string[]} [options.kbd] Keyboard hint shown after the label, hidden from the accessible name.
 * @param {string} [options.trail] HTML after the label, such as a mark that there is news.
 * @param {'button'|'submit'|'reset'} [options.type] Defaults to `button`.
 * @param {boolean} [options.pressed] For a button that switches something on or off; writes `aria-pressed`.
 * @param {string} [options.id]
 * @param {string} [options.ariaLabel]
 * @param {string} [options.title]
 * @param {string} [options.value] The `value` of a submit button, for example inside `<form method="dialog">`.
 * @param {boolean} [options.autofocus] Takes the focus when its dialog opens.
 * @returns {string}
 */
export function button({ label = '', icon: glyph, variant = 'secondary', size = 'md', action, data = {}, href, program, external = false, download, disabled = false, busy = false, kbd: keys, trail, type = 'button', pressed, id, ariaLabel, title, value, autofocus = false } = {}) {
  const labelled = present(label);
  const classes = ['button', variants.has(variant) ? variant : 'secondary', sizes.has(size) && size !== 'md' ? size : '', !labelled && glyph ? 'icon-only' : ''].filter(Boolean).join(' ');
  const lead = busy ? '<span class="spinner" aria-hidden="true"></span>' : glyph ? icon(glyph) : '';
  const hint = present(keys) ? kbd(keys).replace('<span class="kbd-group"', '<span class="kbd-group" aria-hidden="true"') : '';
  const end = `${hint}${html(trail)}`;
  const opensTab = present(href) && external && !labelled && present(ariaLabel);
  const common = `${idAttr(id)}${attr('aria-label', opensTab ? `${ariaLabel} (opens in a new tab)` : ariaLabel)}${attr('title', title)}${actionAttrs(action, data)}`;
  if (present(href) || present(program)) {
    const target = present(program) ? programTarget(program) : linkTarget(href, external);
    const inner = `${lead}${labelled ? `<span class="button-label">${escape(label)}</span>` : ''}${end}${external && target && labelled ? `${icon('external', 'button-external')}${newTab}` : ''}`;
    if (!target || disabled) return `<a class="${classes}" role="link" aria-disabled="true"${common}>${inner}</a>`;
    return `<a class="${classes}" href="${escape(target)}"${externalAttrs(external)}${attr('download', download)}${common}>${inner}</a>`;
  }
  const inner = `${lead}${labelled ? `<span class="button-label">${escape(label)}</span>` : ''}${end}`;
  const safeType = ['button', 'submit', 'reset'].includes(type) ? type : 'button';
  return `<button type="${safeType}" class="${classes}"${pressed === undefined ? '' : ` aria-pressed="${pressed ? 'true' : 'false'}"`}${common}${attr('value', value)}${autofocus ? ' autofocus' : ''}${disabled || busy ? ' disabled' : ''}${busy ? ' aria-busy="true"' : ''}>${inner}</button>`;
}

/**
 * A square button that shows only a glyph; `label` becomes its accessible name and tooltip. With `external`, the
 * accessible name also says that the link opens in a new tab.
 * @param {object} options
 * @param {string} options.icon Glyph name.
 * @param {string} options.label Accessible name (escaped).
 * @param {string} [options.action]
 * @param {Record<string, string|number|boolean>} [options.data]
 * @param {string} [options.href]
 * @param {boolean} [options.external]
 * @param {'primary'|'secondary'|'ghost'|'danger'|'danger-ghost'} [options.variant] Defaults to `ghost`.
 * @param {'xs'|'sm'|'md'|'lg'} [options.size]
 * @param {boolean} [options.disabled]
 * @param {boolean} [options.pressed]
 * @param {string} [options.id]
 * @returns {string}
 */
export function iconButton({ icon: glyph, label, action, data, href, external, variant = 'ghost', size = 'md', disabled = false, pressed, id } = {}) {
  return button({ icon: glyph || 'circle', variant, size, action, data, href, external, disabled, pressed, id, ariaLabel: label, title: label });
}

/**
 * A button that puts a text on the clipboard and says so.
 * @param {object} options
 * @param {string} options.text What it copies.
 * @param {string} [options.label] Escaped; defaults to "Copy".
 * @param {string} [options.said] What the page says afterwards; defaults to "Copied".
 * @param {boolean} [options.iconOnly] Shows the glyph and keeps the label for screen readers.
 * @param {'primary'|'secondary'|'ghost'} [options.variant]
 * @param {'xs'|'sm'|'md'|'lg'} [options.size]
 * @param {string} [options.id]
 * @returns {string}
 */
export function copyButton({ text = '', label = 'Copy', said = 'Copied', iconOnly = false, variant = iconOnly ? 'ghost' : 'secondary', size = 'sm', id } = {}) {
  const data = { copy: text, said };
  if (iconOnly) return iconButton({ icon: 'copy', label, action: 'copy-text', data, variant, size, id });
  return button({ label, icon: 'copy', action: 'copy-text', data, variant, size, id });
}

/**
 * A short text a person has to take somewhere else, with the button that copies it.
 * @param {object} options
 * @param {string} options.text Escaped.
 * @param {string} [options.label] What it is; escaped.
 * @param {string} [options.said]
 * @param {boolean} [options.multiline]
 * @returns {string}
 */
export function copyLine({ text = '', label, said, multiline = false } = {}) {
  return `<div class="copy-line"${multiline ? ' data-multiline' : ''}>${present(label) ? `<span class="copy-line-label">${escape(label)}</span>` : ''}<code class="copy-line-text" data-private>${escape(text)}</code>${copyButton({ text, label: present(label) ? `Copy ${label}` : 'Copy', said, iconOnly: true })}</div>`;
}
