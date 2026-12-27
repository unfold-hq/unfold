import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkExpired, ownAccountsCard, ownAppsCard, signedInText } from '../public/core/own-connections.js';

const link = (provider, fields = {}) => ({ provider, host: `${provider}.example.org`, linked: false, oauth: false, approval: false, ...fields });
const linked = (provider, login, fields = {}) => link(provider, { linked: true, method: 'oauth', login, ...fields });
const claude = (...teams) => ({ demo: false, served: true, refused: null, teams: teams.map(([team, routine]) => ({ team, routine: routine ? { team } : null })) });
const hrefs = html => [...html.matchAll(/href="([^"]+)"/g)].map(([, href]) => href);

test('a person reads what each of their own accounts is good for, and opens only that one', () => {
  const html = ownAccountsCard({ links: [linked('gitlab', 'ada'), link('clickup')], claude: claude(['delivery', true]), role: 'operator' });
  assert.match(html, /Your own accounts<\/h2>[^]*Unfold uses these only for you\. Agents never get them\./);
  assert.match(html, /GitLab<\/h3>[^]*You are ada there\.[^]*Lets you add the repositories you maintain to a project\.[^]*Linked[^]*Claude<\/h3>[^]*Runs work of Team delivery on your own Claude, when you start it\.[^]*Link more[^]*ClickUp/);
  assert.deepEqual(hrefs(html), ['#settings/accounts/gitlab', '#settings/accounts/claude', '#settings/accounts/clickup']);
});

test('nothing linked is no task: Unfold asks when it needs an account', () => {
  const html = ownAccountsCard({ links: [link('gitlab'), link('clickup')], claude: claude(['delivery', false]), role: 'operator' });
  assert.match(html, /You have linked none\. Unfold asks when it needs one\.[^]*aria-label="Link GitLab"[^]*aria-label="Link ClickUp"[^]*aria-label="Link Claude"/);
  assert.doesNotMatch(html, /connect-lists/);
});

test('an installation that links no personal accounts shows no card for them, and a viewer no Claude', () => {
  assert.equal(ownAccountsCard({ links: [], claude: null, role: 'admin' }), '');
  assert.equal(ownAccountsCard({ links: [], claude: claude(['delivery', false]), role: 'viewer' }), '');
  assert.match(ownAccountsCard({ links: null, role: 'admin' }), /Your own accounts/);
  assert.match(ownAccountsCard({ links: null, failure: { message: 'Unfold did not answer.', code: '' }, role: 'admin' }), /Could not read your accounts[^]*data-action="connections-own"/);
});

test('only a pasted token expires: an approved link renews itself', () => {
  const past = '2026-01-01T00:00:00Z';
  assert.equal(linkExpired(linked('gitlab', 'ada', { method: 'token', expiresAt: past })), true);
  assert.equal(linkExpired(linked('gitlab', 'ada', { expiresAt: past })), false);
  assert.match(ownAccountsCard({ links: [linked('gitlab', 'ada', { method: 'token', expiresAt: past })], role: 'admin' }), /Expired/);
});

test('an app that works as a person says when it was used and when it signs out, and can be signed out', () => {
  const now = new Date(2026, 9, 17, 12, 0).getTime();
  const app = { id: 'e1', label: 'Claude Code on <ada>', createdAt: new Date(2026, 9, 10, 9, 0).toISOString(), lastUsedAt: new Date(2026, 9, 17, 10, 0).toISOString(), expiresAt: new Date(2026, 10, 9, 9, 0).toISOString(), idleExpiresAt: new Date(2026, 9, 31, 10, 0).toISOString() };
  assert.deepEqual(signedInText(app, now), ['Approved on 10 Oct 2026, last used 2 hours ago.', 'Signs out on 9 Nov 2026, or after 14 days without use.']);
  assert.deepEqual(signedInText({ ...app, lastUsedAt: undefined, idleExpiresAt: app.expiresAt }, now), ['Approved on 10 Oct 2026, not used yet.', 'Signs out on 9 Nov 2026.']);
  const html = ownAppsCard({ apps: [app], now });
  assert.match(html, /Your apps<\/h2>[^]*Claude Code on &lt;ada&gt;[^]*data-action="app-sign-out"[^]*data-id="e1"[^]*Connect more/);
  assert.deepEqual(hrefs(html), ['#settings/editors', '#settings/claude-code']);
  assert.match(ownAppsCard({ apps: [] }), /None is signed in as you\.[^]*>Connect</);
});
