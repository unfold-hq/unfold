import { api } from './api.js';
import { providerLabels } from './lookup.js';
import { leaveProject } from './project-draft.js';
import { button, callout } from './ui.js';
import { escape } from './dom.js';

/** The name of a provider people link their own account at. */
export const nameOf = provider => providerLabels[provider] ?? provider;

const linkButton = ({ provider, oauth }, { label, variant }) => button({ id: 'project-own-account', label, icon: 'link', size: 'sm', variant, action: 'project-own-account', data: { provider, ...(oauth ? { oauth: '1' } : {}) } });

/** The button that takes a person to link their own account. `you` is their standing at that forge. */
export const linkOwnButton = (you, variant = 'secondary') => linkButton(you, { label: `Link ${nameOf(you.provider)}`, variant });

/** What a person reads when their link shows nothing any more, or their forge does not answer: why, and the way on. '' while nothing is wrong. */
export function ownAccountProblem(you) {
  const name = nameOf(you?.provider);
  if (you?.state === 'relink') return callout({ tone: 'attention', title: `Unfold cannot see what you maintain in ${name}`, body: `<p>${escape(you.text)}</p>`, actions: linkButton(you, { label: `Link ${name} again`, variant: 'primary' }) });
  if (you?.state === 'unread') return callout({ tone: 'attention', title: `${name} did not answer`, body: `<p>${escape(you.text)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'project-look' }) });
  return '';
}

/** Takes a person to where they link their own account: the forge itself where that is possible, else the page that takes a token. Both bring them back to the page of the project they are on. */
export async function linkOwnAccount({ provider, oauth }) {
  leaveProject(globalThis.location.hash.slice(1));
  if (!oauth) { globalThis.location.hash = 'settings/accounts'; return; }
  const { url } = await api(`/api/links/${encodeURIComponent(provider)}`, { method: 'POST', body: '{}' });
  globalThis.location.assign(url);
}
