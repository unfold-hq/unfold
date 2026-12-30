import { badge, button } from '../../components/index.js';
import { escape, safeUrl } from '../../core/dom.js';
import { markdown } from '../../core/markdown.js';
import { verdict } from '../../core/states.js';

/** Text a person or an agent wrote, as it was meant to read. */
export const prose = (text, { baseLevel = 4 } = {}) => String(text ?? '').trim() ? `<div class="prose" data-private>${markdown(text, { baseLevel })}</div>` : '';

/** What an agent concluded about the change. It is evidence, never the review of a person. */
export function agentVerdict(key) {
  const { tone, glyph, short, label } = verdict(key);
  return badge({ tone, glyph, label: short, title: `${label}. Agent review is evidence, not a human review.` });
}

/** A way out of Unfold, or '' when the address is not a safe one. */
export const outside = (label, url, { variant = 'ghost' } = {}) => safeUrl(url) ? button({ label, variant, size: 'sm', href: url, external: true }) : '';

export const duplicateButton = (variant = 'secondary') => button({ id: 'session-duplicate', label: 'Duplicate as a new session', icon: 'copy', variant, action: 'duplicate' });

export const downloadButton = ({ id, name }) => button({ label: 'Download', icon: 'download', variant: 'ghost', size: 'sm', action: 'download-artifact', data: { id }, ariaLabel: `Download ${name}` });

/** The first twelve characters of a commit or a digest, with all of it on hover. */
export const shortHash = value => `<code title="${escape(value)}">${escape(String(value ?? '').slice(0, 12))}</code>`;
