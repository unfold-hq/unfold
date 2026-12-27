import { claudeStanding, teamsInWords } from './connect-claude.js';
import { connectionCard, connectionRow, connectMoreFooter } from './connection-card.js';
import { failureCallout } from './failure.js';
import { namedDate, relativeWords } from './format.js';
import { providerLabels } from './lookup.js';
import { button, skeleton } from './ui.js';

const dayMs = 86_400_000;
const gives = {
  gitlab: 'Lets you add the repositories you maintain to a project.',
  clickup: 'Shows you the Lists and tasks you may see there, and makes tickets as you.',
};
const nameOf = provider => providerLabels[provider] ?? provider;
const more = (name, href, verb) => button({ label: name, ariaLabel: `${verb} ${name}`, size: 'sm', variant: 'ghost', href });
const open = (name, href) => button({ label: 'Open', ariaLabel: `Open your ${name} account`, size: 'sm', href });

/** The page of one of a person's own accounts. */
export const ownAccountPage = provider => `#settings/accounts/${encodeURIComponent(provider)}`;

/** Whether the token somebody pasted for their own account is past its date. */
export function linkExpired(link, now = Date.now()) {
  return Boolean(link.linked && link.method !== 'oauth' && link.expiresAt && Date.parse(link.expiresAt) <= now);
}

function accountRow(link) {
  const name = nameOf(link.provider);
  const state = linkExpired(link) ? { tone: 'danger', label: 'Expired' } : { tone: 'success', label: 'Linked' };
  return connectionRow({ name, text: [link.login ? `You are ${link.login} there.` : '', gives[link.provider]], state, actions: open(name, ownAccountPage(link.provider)) });
}

function claudeRow(teams) {
  return connectionRow({ name: 'Claude', text: [`Runs work of ${teamsInWords(teams)} on your own Claude, when you start it.`], state: { tone: 'success', label: 'Linked' }, actions: open('Claude', ownAccountPage('claude')) });
}

/**
 * A person's own accounts at other tools, on the Connections page: the linked ones, and what they can still link. ''
 * when this Unfold links none.
 * @param {{ links: object[] | null, failure?: object | null, claude?: object | null, role?: string }} own
 */
export function ownAccountsCard({ links, failure = null, claude = null, role }) {
  const card = extra => connectionCard({ id: 'own-accounts-title', title: 'Your own accounts', subtitle: 'Unfold uses these only for you. Agents never get them.', ...extra });
  if (!links) return card({ body: `<div class="card-body">${failure ? failureCallout({ title: 'Could not read your accounts', failure, action: 'connections-own' }) : skeleton({ rows: 1 })}</div>` });
  const standing = claudeStanding(claude, role);
  if (!links.length && !standing) return '';
  const rows = [...links.filter(link => link.linked).map(accountRow), ...(standing?.connected.length ? [claudeRow(standing.connected.map(entry => entry.team))] : [])];
  const left = [...links.filter(link => !link.linked).map(link => [nameOf(link.provider), ownAccountPage(link.provider)]), ...(standing && !standing.connected.length ? [['Claude', ownAccountPage('claude')]] : [])];
  return card({
    rows, body: '<div class="card-body"><p class="meta">You have linked none. Unfold asks when it needs one.</p></div>',
    more: left.length ? connectMoreFooter(rows.length ? 'Link more' : 'Link', left.map(([name, href]) => more(name, href, 'Link')).join('')) : '',
  });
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

const appRow = (app, now) => connectionRow({ name: app.label, text: signedInText(app, now), actions: button({ label: 'Sign out', icon: 'logout', variant: 'danger-ghost', size: 'sm', action: 'app-sign-out', data: { id: app.id }, ariaLabel: `Sign out ${app.label}` }) });

/**
 * The apps that work in Unfold as this person, on the Connections page: each with its sign-out, and the ways to connect
 * one.
 * @param {{ apps: object[] | null, failure?: object | null, now?: number }} own
 */
export function ownAppsCard({ apps, failure = null, now = Date.now() }) {
  const connect = connectMoreFooter(apps?.length ? 'Connect more' : 'Connect', `${more('VS Code', '#settings/editors', 'Connect')}${more('Claude Code', '#settings/claude-code', 'Connect')}`);
  const body = failure && !apps ? failureCallout({ title: 'Could not read which apps are signed in', failure, action: 'connections-own' }) : !apps ? skeleton({ rows: 1 }) : '<p class="meta">None is signed in as you.</p>';
  return connectionCard({ id: 'own-apps-title', title: 'Your apps', subtitle: 'These work in Unfold as you, from your own computer.', rows: (apps ?? []).map(app => appRow(app, now)), body: `<div class="card-body">${body}</div>`, more: connect });
}
