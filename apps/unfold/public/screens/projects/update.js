import { escape } from '../../core/dom.js';
import { updateLanguages, updatePeriods, updateText } from '../../core/project-update.js';
import { button, callout, columns, dialogFrame, field, note, skeleton } from '../../components/index.js';

function missing({ truncated, unread }) {
  return note({ text: [truncated ? 'Only the newest work of this project was read, so older work can be missing.' : '', unread ? 'Some work could not be read, or is done by Teams you are not in.' : ''].filter(Boolean).join(' ') });
}

function written({ update, language, error }) {
  if (error) return callout({ tone: 'danger', title: 'Could not write the update', body: `<p>${escape(error)}</p>` });
  if (!update) return skeleton({ rows: 6, variant: 'text' });
  return [field({ id: 'update-text', label: 'The update', type: 'textarea', rows: 18, value: updateText(update, language), data: { private: true }, attrs: { 'aria-describedby': 'update-hint' } }), missing(update)];
}

/**
 * The sheet that shows an update to read, change and copy. `update` is null while Unfold reads it.
 * @param {{ name: string, days: number, language: string, update?: object | null, error?: string }} model
 */
export function updateSheet(model) {
  const { name, days, language, update = null } = model;
  return dialogFrame({
    title: `Update on ${name}`, titleId: 'confirm-title',
    body: [
      '<p id="update-hint">For your client or your colleagues: what was done, what waits and what is in progress. Unfold adds no price, code or link. Agents wrote the explanations, so read it before you send it.</p>',
      columns([
        field({ id: 'update-days', label: 'Period', type: 'select', value: days, options: updatePeriods.map(value => ({ value, label: `Last ${value} days` })) }),
        field({ id: 'update-language', label: 'Headings in', type: 'select', value: language, options: updateLanguages }),
      ], { min: 'sm' }),
      ...[written(model)].flat(),
    ],
    actions: [button({ label: 'Close', variant: 'ghost', action: 'close-dialog' }), button({ label: 'Copy', variant: 'primary', action: 'project-update-copy', disabled: !update })],
  });
}
