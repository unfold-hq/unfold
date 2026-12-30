import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { attr, html } from './markup.js';

/**
 * A picture to draw on: the tools above it, the picture whole in its frame, and one line that says what to do. The view
 * puts its canvas in `[data-mark-frame]`, writes in `[data-mark-hint]` and presses the chosen tool.
 * @param {object} options
 * @param {string} options.label Names the picture as a region; escaped.
 * @param {string} options.toolsLabel Accessible name of the tools; escaped.
 * @param {{ id: string, label: string, icon: string, key: string, hint: string }[]} options.tools `key` is the letter that picks the tool.
 * @param {string} options.tool The tool that is chosen.
 * @param {string} options.action What a tool runs; it gets the tool as `data-id`.
 * @param {string|string[]} [options.more] HTML of the buttons at the end of the tools, such as **Undo**.
 * @param {string} options.waiting What the frame says until the picture is there; escaped.
 * @param {string} [options.hint] Escaped.
 * @param {{ label: string, action: string }} [options.again] Goes back to drawing where a screen shows the picture small, beside the words about it. The screen shows `.mark-again` there and hides the tools.
 * @returns {string}
 */
export function markStage({ label, toolsLabel, tools = [], tool, action, more, waiting = '', hint = '', again } = {}) {
  const buttons = tools.map(entry => `<button type="button" class="segment" data-action="${escape(action)}" data-id="${escape(entry.id)}" aria-pressed="${entry.id === tool}" aria-label="${escape(entry.label)}" aria-keyshortcuts="${escape(entry.key)}" title="${escape(`${entry.hint} (${entry.key.toUpperCase()})`)}">${icon(entry.icon)}<span class="mark-tool" aria-hidden="true">${escape(entry.label)}</span></button>`).join('');
  return `<section class="mark-stage"${attr('aria-label', label)}><div class="mark-tools"><div class="segmented" role="toolbar"${attr('aria-label', toolsLabel)}>${buttons}</div><div class="mark-more">${html(more)}</div></div><div class="mark-frame" data-mark-frame>${markWaiting(waiting)}</div>${again ? `<button type="button" class="mark-again" data-action="${escape(again.action)}"><span class="button sm">${icon('marker')}<span class="button-label">${escape(again.label)}</span></span></button>` : ''}<p class="mark-hint" data-mark-hint>${escape(hint)}</p></section>`;
}

/** What the frame says while there is no picture. `failed` when none is coming. */
export function markWaiting(text, { failed = false } = {}) {
  return `<p class="mark-waiting" role="status">${failed ? icon('alert') : '<span class="spinner" aria-hidden="true"></span>'}${escape(text)}</p>`;
}
