import { escape } from '../core/dom.js';

const errorLine = /(?:error|exception)\b|\b(?:traceback|failed|fatal|panic)\b/i;

function linesMarkup(text) {
  return text.split('\n').map(line => `<span class="console-line"${errorLine.test(line) ? ' data-tone="danger"' : ''}>${escape(line) || ' '}</span>`).join('');
}

/**
 * Text a program printed, as a terminal shows it: dark in both themes, monospace, each section under a muted label,
 * lines that name an error in the danger colour. `label` names the block for a screen reader.
 * @param {string|{ label: string, text: string }[]} sections The text, or its parts from `core/console-sections.js`.
 * @param {{ label: string }} options
 * @returns {string}
 */
export function printedText(sections, { label }) {
  const body = (typeof sections === 'string' ? [{ label: '', text: sections }] : sections).map(section => `<div class="console-section">${section.label ? `<p class="console-label">${escape(section.label)}</p>` : ''}<pre data-private class="console-text">${linesMarkup(section.text)}</pre></div>`).join('');
  return `<div class="console" data-private tabindex="0" role="region" aria-label="${escape(label)}">${body}</div>`;
}
