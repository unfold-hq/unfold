import { claudeStanding, teamsInWords } from './connect-claude.js';
import { failureCallout } from './failure.js';
import { namedDate, relativeWords } from './format.js';
import { providerLabels } from './lookup.js';
import { badge, button, card, cluster, controlRow, row, rows, skeleton } from '../components/index.js';

const dayMs = 86_400_000;
const gives = {
  gitlab: 'Lets you add the repositories you maintain to a project.',
  clickup: 'Shows you the Lists and tasks you may see there, and makes tickets as you.',
};
const nameOf = provider => providerLabels[provider] ?? provider;
const more = (label, verb, links) => links.length ? controlRow({ label, control: cluster(links.map(([name, href]) => button({ label: name, ariaLabel: `${verb} ${name}`, size: 'sm', href }))) }) : '';
const open = (name, href) => button({ label: 'Open', ariaLabel: `Open your ${name} account`, size: 'sm', href });

/** The page of one of a person's own accounts. */
export const ownAccountPage = provider => `#settings/accounts/${encodeURIComponent(provider)}`;

/** Whether the token somebody pasted for their own account is past its date. */
export function linkExpired(link, now = Date.now()) {
  return Boolean(link.linked && link.method !== 'oauth' && link.expiresAt && Date.parse(link.expiresAt) <= now);
}

const standing = (tone, label) => badge({ tone, label, size: 'sm' });

function accountRow(link) {
  const name = nameOf(link.provider);
  const text = [link.login ? `You are ${link.login} there.` : '', gives[link.provider]].filter(Boolean).join(' ');
  return row({ level: 3, title: name, text, meta: linkExpired(link) ? standing('danger', 'Expired') : standing('success', 'Linked'), controls: open(name, ownAccountPage(link.provider)) });
}

const claudeRow = teams => row({ level: 3, title: 'Claude', text: `Runs work of ${teamsInWords(teams)} on your own Claude, when you start it.`, meta: standing('success', 'Linked'), controls: open('Claude', ownAccountPage('claude')) });

/**
 * A person's own accounts at other tools, on the Connections page: the linked ones, and what they can still link. ''
 * when this Unfold links none.
 * @param {{ links: object[] | null, failure?: object | null, claude?: object | null, role?: string }} own
 */
export function ownAccountsCard({ links, failure = null, claude = null, role }) {
  const own = body => card({ id: 'own-accounts', title: 'Your own accounts', subtitle: 'Unfold uses these only for you. Agents never get them.', ...body });
  if (!links) return own({ body: failure ? failureCallout({ title: 'Could not read your accounts', failure, action: 'connections-own' }) : skeleton({ rows: 1 }) });
  const linkedClaude = claudeStanding(claude, role);
  if (!links.length && !linkedClaude) return '';
  const linked = [...links.filter(link => link.linked).map(accountRow), ...(linkedClaude?.connected.length ? [claudeRow(linkedClaude.connected.map(entry => entry.team))] : [])];
  const left = [...links.filter(link => !link.linked).map(link => [nameOf(link.provider), ownAccountPage(link.provider)]), ...(linkedClaude && !linkedClaude.connected.length ? [['Claude', ownAccountPage('claude')]] : [])];
  const none = linked.length ? [] : [row({ title: 'You have linked none', text: 'Unfold asks when it needs one.' })];
  return own({ flush: true, body: rows([...none, ...linked, more(linked.length ? 'Link more' : 'Link', 'Link', left)].filter(Boolean)) });
}

/** When an app signed in as a person was approved and used, and when it signs out, in two sentences. */
export function signedInText(app, now = Date.now()) {
  const approved = `Approved on ${namedDate(app.createdAt)}`;
  const used = app.lastUsedAt ? `last used ${relativeWords(app.lastUsedAt, now)}` : 'not used yet';
  const idle = Date.parse(app.idleExpiresAt);
  const days = Math.round((idle - Date.parse(app.lastUsedAt ?? app.createdAt)) / dayMs);
  const earlier = idle < Date.parse(app.expiresAt) ? `, or after ${days} days without use` : '';
  return [`${approved}, ${used}.`, `Signs out on ${namedDate(app.expiresAt)}${earlier}.`];
}

const appRow = (app, now) => row({ level: 3, title: app.label, text: signedInText(app, now).join(' '), controls: button({ label: 'Sign out', size: 'sm', action: 'app-sign-out', data: { id: app.id }, ariaLabel: `Sign out ${app.label}` }) });

/**
 * The apps that work in Unfold as this person, on the Connections page: each with its sign-out, and the ways to connect
 * one.
 * @param {{ apps: object[] | null, failure?: object | null, now?: number }} own
 */
export function ownAppsCard({ apps, failure = null, now = Date.now() }) {
  const own = body => card({ id: 'own-apps', title: 'Your apps', subtitle: 'These work in Unfold as you, from your own computer.', ...body });
  if (!apps && !failure) return own({ body: skeleton({ rows: 1 }) });
  const connect = more(apps?.length ? 'Connect more' : 'Connect', 'Connect', [['VS Code', '#settings/editors'], ['Claude Code', '#settings/claude-code']]);
  if (!apps) return own({ flush: true, body: `${failureCallout({ title: 'Could not read which apps are signed in', failure, action: 'connections-own' })}${rows([connect])}` });
  return own({ flush: true, body: rows([...(apps.length ? apps.map(app => appRow(app, now)) : [row({ title: 'None is signed in as you' })]), connect]) });
}
