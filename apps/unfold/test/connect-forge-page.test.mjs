import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectionsOf, forgeMarkup, forgeWords, freshForge } from '../public/core/forge.js';

const connection = extra => ({ id: 'c1', state: 'active', invalidReason: null, account: 'acme', app: 'app-1', method: 'gitlab_service_account', source: 'runtime', canMint: true, ...extra });
const account = extra => ({ id: 'ia-c1', connection: 'c1', account: 'acme', state: 'active', ...extra });
const added = (id, repository, extra = {}) => ({ id, repository, connection: 'c1', ...extra });
const both = { demo: false, manage: true, served: { connect: true, register: true }, secondForge: null, refused: null, connections: [], accounts: [], repositories: [] };
const forges = {
  github: { ...both, callbackUrl: 'https://unfold.example/callback', apps: [] },
  gitlab: { ...both, gitlabUrl: 'https://gitlab.example', tokenPage: 'https://gitlab.example/tokens', serviceAccountDocs: 'https://docs.example', methods: ['gitlab_service_account', 'token'].map(method => ({ method, served: true, refused: null })) },
};
const show = (kind, data = {}, view = {}) => forgeMarkup({ ...freshForge(kind), data: { ...forges[kind], ...data }, ...view });
const buttons = markup => [...markup.matchAll(/<span class="button-label">([^<]+)</g)].map(([, label]) => label);
const connected = { connections: [connection()], accounts: [account()] };

test('before anything is connected the page asks one thing, and names no choice nobody has to make', () => {
  const github = show('github');
  assert.deepEqual(buttons(github), ['Continue to GitHub']);
  assert.equal(github.match(/<li>/g).length, 2);
  const gitlab = show('gitlab');
  assert.deepEqual(buttons(gitlab), ['Make a token in GitLab', 'Connect', 'I already have a service account']);
  assert.match(gitlab, /The part after gitlab\.example\/ in its address/);
  assert.match(gitlab, /type="password"/);
});

test('a GitLab whose repositories cannot be added says so instead of asking for a token', () => {
  const addressRefused = 'Unfold adds repositories only from a GitLab on a public host name. gitlab.acme.internal is an IP address or a name only your own network knows.';
  const first = show('gitlab', { addressRefused });
  assert.match(first, /Repositories of this GitLab cannot be added here[\s\S]*gitlab\.acme\.internal[\s\S]*in the configuration instead/);
  assert.doesNotMatch(first, /<form/);
  const already = show('gitlab', { ...connected, addressRefused });
  assert.match(already, /cannot be added here/);
  assert.deepEqual(buttons(already), ['Disconnect'], 'it offers no project and no other group');
});

test('an App that already exists only has to be installed', () => {
  const markup = show('github', { apps: [{ id: 'app-1', slug: 'unfold-acme', owner: 'acme' }] });
  assert.deepEqual(buttons(markup), ['Continue to GitHub', 'Use another GitHub organisation']);
  assert.match(markup, /data-action="forge-install"/);
  assert.doesNotMatch(markup, /data-form="forge-app"/);
});

test('someone with a service account of their own pastes only its token', () => {
  const markup = show('gitlab', {}, { way: 'token' });
  assert.doesNotMatch(markup, /forge-group/);
  assert.match(markup, /Token of that account/);
  assert.ok(buttons(markup).includes('Let Unfold make the account'));
});

test('a way this installation refused before is not the one it offers first', () => {
  const [service, token] = forges.gitlab.methods;
  const refused = { ...service, refused: { code: 'method_not_allowed', instance: 'gitlab', at: '2026-12-01T10:00:00Z' } };
  assert.match(show('gitlab', { methods: [refused, token] }), /Token of that account/);
  assert.match(show('gitlab', { methods: [refused, token] }, { way: 'gitlab_service_account' }), /did not allow this the last time/);
});

test('a colleague who is not an administrator sees the repositories and nothing to press', () => {
  for (const kind of ['github', 'gitlab']) {
    assert.match(show(kind, { manage: false }), /Ask an administrator to connect it/);
    const repositories = show(kind, { ...connected, manage: false, repositories: [added('r1', 'acme/shop')] });
    assert.match(repositories, /acme\/shop/);
    assert.doesNotMatch(repositories, /<button|Connected as|Installed on/);
  }
});

test('a colleague whose Team shows nothing of the connection still sees the repositories, and never that nothing is connected', () => {
  const unread = { manage: false, served: { connect: null, register: null }, accounts: [account()] };
  const repositories = show('gitlab', { ...unread, repositories: [added('r1', 'acme/shop')] });
  assert.match(repositories, /acme\/shop/);
  assert.doesNotMatch(repositories, /Paused|not connected yet|could not check|<button/);
  assert.match(show('gitlab', unread), /GitLab has no repositories here yet/);
  const refused = { code: 'permission_required', message: 'x', install: 'manageConnections: true' };
  assert.doesNotMatch(show('gitlab', { ...unread, refused }), /manageConnections/);
});

test('when Ploeg does not say whether it can connect, an administrator still sees the repositories', () => {
  const markup = show('gitlab', { ...connected, served: { connect: null, register: null }, repositories: [added('r1', 'acme/shop')] });
  assert.match(markup, /could not check whether GitLab can be connected/);
  assert.match(markup, /acme\/shop/);
  assert.ok(!buttons(markup).includes('New project'));
});

test('after connecting, the way on is a project, until a repository hangs on one', () => {
  const github = show('github', { ...connected, apps: [{ id: 'app-1' }] });
  assert.match(github, /GitHub is connected[\s\S]*href="#projects\/new" id="forge-project"/);
  assert.deepEqual(buttons(github), ['New project', 'Change access on GitHub', 'Disconnect', 'Connect another organisation']);
  assert.doesNotMatch(show('gitlab', { ...connected, repositories: [added('r1', 'acme/shop')] }), /forge-project/);
});

test('a broken connection shows its repair first and pauses its repositories', () => {
  const broken = { connections: [connection({ state: 'invalid', invalidReason: 'credential_refused' })], accounts: [account({ group: 'acme/web' })], repositories: [added('r1', 'acme/web/shop')] };
  const gitlab = show('gitlab', broken);
  assert.match(gitlab, /GitLab no longer accepts Unfold’s token/);
  assert.match(gitlab, />Paused</);
  assert.equal(buttons(gitlab)[0], 'Reconnect');
  const form = show('gitlab', broken, { replacing: 'c1' });
  assert.match(form, /data-form="forge-token"[^>]*data-connection="c1"/);
  assert.match(form, /value="acme\/web"/);
  assert.ok(!buttons(gitlab).includes('New project'));
  const ownAccount = show('gitlab', { connections: [connection({ state: 'invalid', invalidReason: 'credential_refused', method: 'token' })] }, { replacing: 'c1' });
  assert.match(ownAccount, /Make a new token for the GitLab account <strong>acme<\/strong>/);
  const github = show('github', { ...broken, apps: [{ id: 'app-1' }] });
  assert.match(github, /data-action="forge-install" data-app="app-1" data-connection="c1"/);
  assert.match(show('gitlab', { ...broken, manage: false }), /Ask an administrator to connect GitLab again/);
});

test('repairing an account somebody made by hand offers no way that would act as another account', () => {
  const broken = { connections: [connection({ state: 'invalid', invalidReason: 'credential_refused', method: 'token' })], accounts: [account()], repositories: [added('r1', 'acme/web/shop')] };
  for (const way of ['', 'gitlab_service_account']) {
    const form = show('gitlab', broken, { replacing: 'c1', way });
    assert.match(form, /data-way="token"/);
    assert.ok(!buttons(form).includes('Let Unfold make the account'), 'an Owner’s token would be used up for nothing');
    assert.match(form, /must still be Maintainer of the repositories below[\s\S]*choose <strong>Connect another group<\/strong>/);
    assert.ok(buttons(form).includes('Connect another group'));
  }
  const made = show('gitlab', { ...broken, connections: [connection({ state: 'invalid', invalidReason: 'credential_refused' })] }, { replacing: 'c1' });
  assert.match(made, /makes a new token for <strong>acme<\/strong>/);
});

test('while the only connection is broken, another group or organisation can still be connected, and no form is open that would repair the wrong one', () => {
  const broken = { connections: [connection({ state: 'invalid', invalidReason: 'credential_refused' })], accounts: [account({ group: 'acme/web' })] };
  assert.doesNotMatch(show('gitlab', broken), /data-form/);
  assert.ok(buttons(show('gitlab', broken)).includes('Connect another group'));
  const another = show('gitlab', broken, { another: true });
  assert.equal(another.match(/data-form/g).length, 1);
  assert.doesNotMatch(another, /<form[^>]*data-connection/, 'the token would go to the broken connection');
  assert.doesNotMatch(another, /value="acme\/web"/, 'the group of the broken connection is filled in for the new one');
  assert.ok(buttons(show('github', { ...broken, apps: [{ id: 'app-1' }] })).includes('Connect another organisation'));
});

test('beside a working connection a broken one asks before it opens its form, and only one form is open', () => {
  const two = { connections: [connection(), connection({ id: 'c2', account: 'beta', state: 'invalid', invalidReason: 'credential_refused' })] };
  assert.doesNotMatch(show('gitlab', two), /data-form/);
  assert.ok(buttons(show('gitlab', two)).includes('Reconnect'));
  assert.equal(show('gitlab', two, { replacing: 'c2' }).match(/data-form/g).length, 1);
  assert.equal(show('gitlab', two, { another: true }).match(/data-form/g).length, 1);
});

test('a connection that waits, vanished or is set by the installation says so and offers only what helps', () => {
  assert.match(show('github', { connections: [connection({ state: 'awaiting_consent' })] }), /An owner of acme still has to approve Unfold/);
  const vanished = { accounts: [account({ state: 'removed' })] };
  assert.equal(connectionsOf({ ...both, ...vanished })[0].state, 'removed');
  assert.deepEqual(buttons(show('gitlab', vanished)), ['Remove it']);
  const fixed = show('gitlab', { connections: [connection({ source: 'static' })] });
  assert.match(fixed, /Set by the installation/);
  assert.ok(!buttons(fixed).includes('Disconnect'));
});

test('a repository Lists still use stays, and the page keeps saying why with the way to those Lists', () => {
  const kept = show('gitlab', { ...connected, repositories: [added('r1', 'acme/shop')] }, { inUse: 'Website still sends tasks to this repository. Remove that List first.' });
  assert.match(kept, /Lists still use a repository/);
  assert.match(kept, /Website still sends tasks to this repository/);
  assert.match(kept, /href="#settings\/connections"[^>]*>.*?Open Connections/);
});

test('what the person must still do at the forge is on the page with a link', () => {
  const warned = show('gitlab', connected, { warnings: [{ code: 'owner_token_not_revoked', message: '' }] });
  assert.match(warned, /Revoke your token in GitLab now/);
  assert.match(warned, /href="https:\/\/gitlab\.example\/-\/user_settings\/personal_access_tokens"/);
  const left = show('gitlab', {}, { left: [{ kind: 'service_account', id: 'unfold-acme', url: 'https://gitlab.example/groups/acme' }] });
  assert.match(left, /The account unfold-acme is still in your GitLab group/);
});

test('an installation that cannot connect from the screen says who can change that', () => {
  assert.match(show('github', { served: { connect: false, register: false } }), /cannot be connected from this screen yet/);
  assert.match(show('github', { served: { connect: null, register: null } }), /could not check whether GitHub can be connected/);
  assert.match(show('github', { demo: true }), /The demo connects nothing/);
  assert.match(show('github', { callbackUrl: null }), /does not know its own address yet/);
  assert.match(show('gitlab', { refused: { code: 'permission_required', message: 'x', install: 'manageConnections: true' } }), /manageConnections: true/);
  assert.match(show('gitlab', { ...connected, served: { connect: true, register: false } }), /Repositories cannot be added from this screen yet/);
});

test('a forge this installation does not offer is not asked for, and one connected before stays without a way to add more', () => {
  for (const manage of [true, false]) assert.match(show('github', { offered: false, manage }), /This installation does not connect GitHub/);
  assert.deepEqual(buttons(show('github', { offered: false })), ['Open Connections']);
  assert(buttons(show('gitlab', connected)).includes('Connect another group'));
  assert(!buttons(show('gitlab', { ...connected, offered: false })).includes('Connect another group'));
});

test('a forge Unfold has no page for has no words', () => { assert.equal(forgeWords('forgejo'), undefined); });

const plain = markup => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

test('while the forge answers, the page says what it checks and for how long', () => {
  const busySince = Date.now() - 4000;
  const own = show('gitlab', {}, { busy: 'connect', busySince, group: 'acme' });
  assert.match(plain(own), /GitLab checks your token and gives Unfold an account in acme\. +4 s/);
  assert.match(own, /<span role="status">GitLab checks/);
  assert.match(plain(show('gitlab', {}, { way: 'token', busy: 'connect', busySince })), /GitLab checks the token\. +4 s/);
  assert.doesNotMatch(show('gitlab'), /wait-note/);
});
