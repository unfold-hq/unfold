import { icon } from './icons.js';
import { escape } from './dom.js';
import { badge, row } from '../components/index.js';

/**
 * How something stands, for `row`: a badge while it asks for attention, plain words while it does not.
 * @param {{ tone?: string, label: string }|null|undefined} look
 * @returns {{ badge?: string, meta?: string }}
 */
export function howItStands(look) {
  if (!look) return {};
  return ['success', 'neutral', undefined].includes(look.tone) ? { meta: escape(look.label) } : { badge: badge({ tone: look.tone, label: look.label, size: 'sm' }) };
}

/**
 * One thing Unfold checked, as a row: what it is, how it stands, what that means and what to do about it. The same row
 * on Environment, on Connections and after a test of a tracker, so a check reads the same wherever it stands.
 * @param {object} check
 * @param {string} check.id
 * @param {string} check.title
 * @param {{ tone: string, glyph: string, label: string }} check.look
 * @param {2|3|4|5} [check.level]
 * @param {string} [check.lead] HTML in place of the glyph, such as the number of a stage.
 * @param {string|string[]} [check.marks] HTML after what it says.
 * @param {string} [check.text]
 * @param {string} [check.textHtml]
 * @param {string} [check.next] What to do, while there is something to do.
 * @param {string} [check.nextHtml]
 * @param {string} [check.controls] HTML.
 * @param {string} [check.extra] HTML below the row.
 * @returns {string}
 */
export function checkRow({ id, title, look, level = 3, lead, marks = [], text, textHtml, next, nextHtml, controls = '', extra = '' }) {
  const standing = howItStands(look);
  const step = nextHtml ?? (next ? escape(next) : '');
  return row({ id, lead: lead ?? icon(look.glyph), tone: look.tone, level, title, badge: standing.badge, meta: [standing.meta, ...[marks].flat()], text, textHtml, controls, extra: `${step ? `<p><strong>Next:</strong> ${step}</p>` : ''}${extra}` });
}
