import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { stateMeta } from '../core/states.js';
import { present, toneOf, attr } from './markup.js';

/**
 * A status lozenge: glyph plus label on a tone tint. Text params are escaped.
 * @param {object} options
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'|'accent'} [options.tone]
 * @param {string} [options.glyph] Glyph name; omit for a text-only badge.
 * @param {string} options.label
 * @param {string} [options.lead] Words a screen reader hears before the label, not shown, such as "Health: ".
 * @param {string} [options.title] Tooltip.
 * @param {'sm'|'md'} [options.size]
 * @param {'solid'|'outline'|'plain'} [options.style]
 * @returns {string}
 */
export function badge({ tone, glyph, label = '', lead = '', title, size, style } = {}) {
  const classes = ['badge', size === 'sm' ? 'sm' : '', ['solid', 'outline', 'plain'].includes(style) ? style : ''].filter(Boolean).join(' ');
  return `<span class="${classes}" data-tone="${toneOf(tone)}"${attr('title', title)}>${glyph ? icon(glyph) : ''}${lead ? `<span class="sr-only">${escape(lead)}</span>` : ''}${escape(label)}</span>`;
}

/**
 * The badge of a state from the shared vocabulary in core/states.js, with an optional reason after it (for example
 * the reason a Work Item needs you). `stateKey` is a key that `stateMeta` reads (`'needs_human'`, or with a kind
 * prefix such as `'session:queued'` or `'run:running'`) or a state meta object `{ key, label, tone, glyph, live }`.
 * Running states show the live dot instead of a glyph.
 * @param {string|{key: string, label: string, tone: string, glyph?: string, live?: boolean}} stateKey
 * @param {object} [options]
 * @param {string} [options.reason] Plain text (escaped).
 * @param {'neutral'|'live'|'attention'|'review'|'success'|'danger'|'severe'} [options.reasonTone] Defaults to the state's tone.
 * @returns {string}
 */
export function stateBadge(stateKey, { reason, reasonTone } = {}) {
  const meta = stateKey && typeof stateKey === 'object' ? stateKey : stateMeta(stateKey);
  const tone = toneOf(meta.tone);
  const lead = meta.live ? '<span class="live-dot" aria-hidden="true"></span>' : icon(meta.glyph || 'circle');
  const pill = `<span class="badge" data-tone="${tone}" data-state="${escape(meta.key)}">${lead}${escape(meta.label)}</span>`;
  if (!present(reason)) return pill;
  return `<span class="state-badge">${pill}<span class="state-reason" data-tone="${toneOf(reasonTone || tone)}">${escape(reason)}</span></span>`;
}
