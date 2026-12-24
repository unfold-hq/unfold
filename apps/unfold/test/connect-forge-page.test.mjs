import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addable, addedText, connectionsOf, forgeMarkup, forgeWords, freshForge, suggestedName } from '../public/core/forge.js';

const connection = extra => ({ id: 'c1', state: 'active', invalidReason: null, account: 'acme', app: 'app-1', method: 'gitlab_service_account', source: 'runtime', canMint: true, ...extra });
const account = extra => ({ id: 'ia-c1', connection: 'c1', account: 'acme', state: 'active', ...extra });
const added = (id, repository, extra = {}) => ({ id, repository, connection: 'c1', ...extra });
const open = (repository, extra = {}) => ({ repository, private: true, canWrite: true, registered: false, key: null, stored: false, ...extra });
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
  assert.ok(!buttons(markup).includes('Add a repository'));
});

test('after connecting, the one thing on the page is choosing repositories', () => {
  const granted = { connection: 'c1', repositories: [open('acme/shop'), open('acme/web'), open('acme/docs', { canWrite: false }), open('acme/api', { stored: true })] };
  const markup = show('github', { ...connected, apps: [{ id: 'app-1' }] }, { picking: true, connection: 'c1', granted });
  assert.match(markup, /Choose where agents may work/);
  assert.deepEqual(buttons(markup), ['Add', 'Add', 'Add all 2', 'Change access on GitHub', 'Look again', 'Disconnect', 'Connect another organisation']);
  assert.match(markup, /Unfold may only read it/);
  assert.match(markup, />Added</);
  assert.deepEqual(addable(granted).map(entry => entry.repository), ['acme/shop', 'acme/web']);
});

test('a long list is searched instead of scrolled, and nobody adds it all at once', () => {
  const repositories = Array.from({ length: 64 }, (_, index) => open(`acme/service-${index}`));
  const view = { picking: true, connection: 'c1', granted: { connection: 'c1', repositories } };
  const all = show('gitlab', connected, view);
  assert.match(all, /Showing 50 of 64/);
  assert.ok(!buttons(all).some(label => label.startsWith('Add all')));
  assert.equal(buttons(show('gitlab', connected, { ...view, query: 'SERVICE-63' })).filter(label => label === 'Add').length, 1);
  assert.match(show('gitlab', connected, { ...view, query: '<nothing>' }), /No repository has “&lt;nothing&gt;” in its name/);
});

test('a refused repository says only what failed, and asks for a short name when that is the problem', () => {
  const view = { picking: true, connection: 'c1', granted: { connection: 'c1', repositories: [open('acme/shop')] } };
  const checks = [{ name: 'granted', result: 'pass', text: 'Unfold may use it.' }, { name: 'not_archived', result: 'fail', text: 'The repository is <archived>.' }];
  const archived = show('github', connected, { ...view, refused: { 'acme/shop': { reason: 'target_not_ready', message: 'Agents cannot work here.', checks } } });
  assert.match(archived, /The repository is &lt;archived&gt;\./);
  assert.doesNotMatch(archived, /Unfold may use it|Short name/);
  const taken = show('github', connected, { ...view, names: { 'acme/shop': 'acme-shop-2' }, refused: { 'acme/shop': { reason: 'key_taken', message: 'Another repository has this name.', checks: [] } } });
  assert.match(taken, /Short name/);
  assert.match(taken, /value="acme-shop-2"/);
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
  assert.ok(!buttons(gitlab).includes('Add a repository'));
  const ownAccount = show('gitlab', { connections: [connection({ state: 'invalid', invalidReason: 'credential_refused', method: 'token' })] }, { replacing: 'c1' });
  assert.match(ownAccount, /Make a new token for the GitLab account <strong>acme<\/strong>/);
  const github = show('github', { ...broken, apps: [{ id: 'app-1' }] });
  assert.match(github, /data-action="forge-install" data-app="app-1" data-connection="c1"/);
  assert.match(show('gitlab', { ...broken, manage: false }), /Ask an administrator to connect GitLab again/);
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

test('names people never have to type are made for them', () => {
  assert.equal(suggestedName('Acme/Web Shop'), 'acme-web-shop');
  assert.equal(addedText(['acme/shop']), 'acme/shop is added.');
  assert.equal(addedText(['a/b', 'a/c']), '2 repositories are added.');
  assert.equal(forgeWords('forgejo'), undefined);
});

const plain = markup => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

test('while the forge answers, the page says what it checks and for how long, also per repository of several', () => {
  const busySince = Date.now() - 4000;
  const own = show('gitlab', {}, { busy: 'connect', busySince, group: 'acme' });
  assert.match(plain(own), /GitLab checks your token and gives Unfold an account in acme\. +4 s/);
  assert.match(own, /<span role="status">GitLab checks/);
  assert.match(plain(show('gitlab', {}, { way: 'token', busy: 'connect', busySince })), /GitLab checks the token\. +4 s/);
  const repositories = [open('acme/website'), open('acme/shop'), open('acme/tools')];
  const adding = { ...connected, repositories: [] };
  const three = show('gitlab', adding, { picking: true, granted: { repositories }, busy: 'add-all', busySince, adding: { number: 2, of: 3, repository: 'acme/shop' } });
  assert.match(plain(three), /2 of 3: GitLab checks what Unfold may do in acme\/shop\. +4 s/);
  const one = show('github', adding, { picking: true, granted: { repositories }, busy: 'add-acme/shop', busySince, adding: { number: 1, of: 1, repository: 'acme/shop' } });
  assert.equal(one.match(/class="wait-note"/g).length, 1);
  assert.match(plain(one), /GitHub checks what Unfold may do in acme\/shop\./);
  assert.doesNotMatch(show('gitlab', adding, { picking: true, granted: { repositories } }), /wait-note/);
});
