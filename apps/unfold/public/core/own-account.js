import { api } from './api.js';
import { forgetApproval, startApproval } from './approval.js';
import { providerLabels } from './lookup.js';
import { leaveProject } from './project-draft.js';
import { button, callout } from '../components/index.js';
import { escape } from './dom.js';

/** The name of a provider people link their own account at. */
export const nameOf = provider => providerLabels[provider] ?? provider;

/** What a button that links someone's own account carries, for `linkOwnAccount` to read back. */
export const linkData = ({ provider, oauth, approval }) => ({ provider, ...(oauth ? { oauth: '1' } : {}), ...(approval ? { approval: '1' } : {}) });

const linkButton = (you, { label, variant }) => button({ id: 'project-own-account', label, icon: 'link', size: 'sm', variant, action: 'project-own-account', data: linkData(you) });

/** The button that takes a person to link their own account. `you` is their standing at that forge. */
export const linkOwnButton = (you, variant = 'secondary') => linkButton(you, { label: `Link ${nameOf(you.provider)}`, variant });

/** What a person reads when their link shows nothing any more, or their forge does not answer: why, and the way on. '' while nothing is wrong. */
export function ownAccountProblem(you) {
  const name = nameOf(you?.provider);
  if (you?.state === 'relink') return callout({ tone: 'attention', title: `Unfold cannot see what you maintain in ${name}`, body: `<p>${escape(you.text)}</p>`, actions: linkButton(you, { label: `Link ${name} again`, variant: 'primary' }) });
  if (you?.state === 'unread') return callout({ tone: 'attention', title: `${name} did not answer`, body: `<p>${escape(you.text)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'project-look' }) });
  return '';
}

const listeners = new Set();
const tell = news => { for (const listener of listeners) listener(news); };

/**
 * Calls `listener` while a person approves linking their own account: with `{ linked }` once `provider` is linked, with
 * `{ provider, problem, code }` when it did not work, and with `{}` for everything in between.
 */
export function onOwnApproval(listener) { listeners.add(listener); return () => listeners.delete(listener); }

/** The key of the approval that links a person's own account at `provider`. */
export const ownApprovalKey = provider => `own-account:${provider}`;

/** Lets a person link their own account at `provider` by approving Unfold there. Call it from a click. */
export const approveOwnAccount = provider => startApproval({
  key: ownApprovalKey(provider), name: nameOf(provider), path: `/api/links/${encodeURIComponent(provider)}/approvals`,
  changed: () => tell({}),
  approved: () => { forgetApproval(); tell({ linked: provider }); },
  failed: (problem, code) => tell({ provider, problem, code }),
});

/** Links the account of the person who clicked a button with `linkData`, and brings them back to the page they are on: at the forge itself where that is possible, else on the page that takes a token. */
export async function linkOwnAccount({ provider, oauth, approval }) {
  leaveProject(globalThis.location.hash.slice(1));
  if (!oauth) {
    if (approval) void approveOwnAccount(provider);
    globalThis.location.hash = `settings/accounts/${encodeURIComponent(provider)}`;
    return;
  }
  const { url } = await api(`/api/links/${encodeURIComponent(provider)}`, { method: 'POST', body: '{}' });
  globalThis.location.assign(url);
}
