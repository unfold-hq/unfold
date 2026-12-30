import { escape } from './dom.js';
import { listed } from './format.js';
import { button, callout } from './ui.js';

const moments = { question: 'an agent has a question', needs_you: 'an agent stops', review: 'a pull request is ready for review' };
const settings = label => `<a href="#settings/notifications">${label}</a>`;

/**
 * Who Unfold tells that work of a project waits for a person, and a warning when that is nobody.
 * @param {{ you: boolean, others: string[], untold: string[], possible: boolean } | null | undefined} audience
 * @returns {string}
 */
export function workAudience(audience) {
  if (!audience) return '';
  const { you, others, untold, possible } = audience;
  const told = [...you ? ['you'] : [], ...others];
  if (told.length) {
    const missed = untold.length ? `, but nobody when ${listed(untold.map(moment => moments[moment]), 'or')}` : '';
    return `<p class="meta project-audience">${escape(`Unfold tells ${listed(told)} when work here waits for a person${missed}.`)} ${settings(you ? 'Change what you hear' : 'Tell me too')}</p>`;
  }
  const how = possible ? 'Turn on notifications to hear it on your phone or in your browser.' : 'This installation offers no way to send a notice yet; the Notifications page says what each one needs.';
  return callout({ tone: 'attention', icon: 'bell', title: 'Nobody is told when work here waits', body: `<p>A question from an agent or a pull request that is ready shows here and on Now, but only to someone who looks. At most, Unfold tells whoever started it here. ${how}</p>`, actions: button({ label: 'Set up notifications', size: 'sm', href: '#settings/notifications' }) });
}
