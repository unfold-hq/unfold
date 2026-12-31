import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';

/**
 * An avatar. People are round with initials; agents are square with the bot glyph. Neither has a colour of its own: a colour says how something stands.
 * @param {object} options
 * @param {string} options.name Escaped; also the accessible name.
 * @param {'person'|'agent'} [options.kind] Defaults to `person`.
 * @param {'sm'|'md'|'lg'|'xl'} [options.size]
 * @returns {string}
 */
export function avatar({ name = '', kind = 'person', size } = {}) {
  const text = String(name ?? '');
  const words = text.split(/[\s._@-]+/).filter(Boolean);
  const initials = words.slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase() || '?';
  const agent = kind === 'agent';
  const classes = `avatar${['sm', 'lg', 'xl'].includes(size) ? ` ${size}` : ''}`;
  const labelText = agent ? `${text || 'Agent'} (agent)` : text || 'Unknown person';
  return `<span class="${classes}"${agent ? ' data-kind="agent"' : ''} role="img" aria-label="${escape(labelText)}" title="${escape(text)}">${agent ? icon('bot') : escape(initials)}</span>`;
}
