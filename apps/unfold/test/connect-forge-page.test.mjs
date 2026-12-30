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
  assert.equal(github.match(/<li class="guided-step"/g).length, 2);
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

const approving = { ...both, ...forges.gitlab, approval: true };
const brokenOwn = { connections: [connection({ state: 'invalid', invalidReason: 'credential_refused' })], accounts: [account({ group: 'acme/web' })] };

test('where GitLab lets an Owner approve Unfold, one press asks for everything they own, without a token or a group', () => {
  const markup = show('gitlab', approving);
  assert.deepEqual(buttons(markup), ['Continue to GitLab', 'Connect one group only', 'I already have a service account']);
  assert.match(markup, /Approve Unfold in GitLab once, as an Owner/);
  assert.match(markup, /Agents only work in repositories you add to a project\. Each one gets a token for that one repository/);
  const narrow = show('gitlab', approving, { scope: 'group' });
  assert.match(narrow, /Then you choose the group it may reach/);
  assert.ok(buttons(narrow).includes('Connect everything I own'));
  assert.match(markup, /data-action="forge-approve"/);
  assert.doesNotMatch(markup, /<form|type="password"|connect-steps/);
  assert.match(show('gitlab', approving, { way: 'token' }), /Token of that account/, 'someone with their own service account still pastes its token');
});

const each = { ...approving, perRepository: true };
const maintained = [{ path: 'acme/shop', own: false, shared: true }, { path: 'acme/site', own: false, shared: false }, { path: 'acme/web', own: true, shared: false }];
const approvedAs = (repositories, extra = {}) => ({ approved: { id: 'a1', login: 'ada', connection: '', scope: 'repositories', repositories }, ...extra });

test('connecting everything once is what the page asks for, and an account per repository is another way', () => {
  const markup = show('gitlab', each);
  assert.match(markup, /everybody adds the repositories they maintain to a project themselves, without a new account or approval/);
  assert.match(markup, /To keep a repository away from agents, connect only the group it is not in/);
  assert.deepEqual(buttons(markup), ['Continue to GitLab', 'Connect one group only', 'Give each repository its own account', 'I already have a service account']);
  assert.match(show('gitlab', each, { scope: 'repositories' }), /then choose the repositories agents may work in/);
  assert.ok(!buttons(show('gitlab', approving, { scope: 'group' })).includes('Give each repository its own account'));
});

test('who owns no group chooses repositories after all, and reads why', () => {
  assert.match(show('gitlab', each, approvedAs(maintained, { approved: { id: 'a1', login: 'ada', connection: '', scope: 'repositories', repositories: maintained, groupless: true } })), /<strong>ada<\/strong> is not an Owner of a GitLab group, so you connect repositories one by one/);
  assert.doesNotMatch(show('gitlab', each, approvedAs(maintained)), /not an Owner/);
});

test('after approving, a person ticks repositories; those with an account of their own are done already', () => {
  const markup = show('gitlab', each, approvedAs(maintained, { chosen: ['acme/shop'] }));
  assert.deepEqual([...markup.matchAll(/value="(acme[^"]+)"[^>]*?( checked)?>/g)].map(([, path, on]) => [path, Boolean(on)]), [['acme/shop', true], ['acme/site', false]]);
  assert.match(markup, /acme\/web<[\s\S]*?Connected/);
  assert.match(markup, /Agents work here through a shared account/);
  assert.deepEqual(buttons(markup), ['Connect 1 repository', 'Choose all 2', 'Approve as someone else']);
  assert.ok(buttons(show('gitlab', each, approvedAs(maintained, { chosen: ['acme/shop', 'acme/site'] }))).includes('Choose none'));
  assert.match(show('gitlab', each, approvedAs(maintained)), /disabled[^>]*>(?:<[^>]*>)*Connect</);
  assert.match(show('gitlab', each, approvedAs([])), /<strong>ada<\/strong> is not a Maintainer of a GitLab repository/);
  const many = Array.from({ length: 60 }, (_, index) => ({ path: `acme/r${index}`, own: false, shared: false }));
  assert.match(show('gitlab', each, approvedAs(many)), /Find a repository[\s\S]*Showing 50 of 60\./);
  const found = show('gitlab', each, approvedAs(many, { query: 'R59' }));
  assert.equal(found.match(/data-forge-repository/g).length, 1);
  assert.match(show('gitlab', each, approvedAs(many, { query: '<b>' })), /No repository has “&lt;b&gt;” in its name/);
});

test('while repositories are connected the page says which one it is at', () => {
  assert.match(show('gitlab', each, { busy: 'connect', busySince: Date.now(), progress: 'GitLab gives acme/shop an account of its own, 2 of 3.' }), /acme\/shop an account of its own, 2 of 3/);
});

test('a repository with its own account is one row, and only a connected one without a project has an account line', () => {
  const own = { ...each, connections: [connection(), connection({ id: 'c2', account: 'unfold-site' })], accounts: [account({ repository: 'acme/shop' }), account({ id: 'ia-c2', connection: 'c2', repository: 'acme/site' })], repositories: [added('r1', 'acme/shop')] };
  const markup = show('gitlab', own);
  const accounts = markup.slice(markup.indexOf('id="forge-accounts"'));
  assert.doesNotMatch(accounts, /acme\/shop/);
  assert.match(markup, /aria-label="Remove acme\/shop"/);
  assert.match(accounts, /Connected to<[\s\S]*acme\/site</);
  assert.match(show('gitlab', { ...own, connections: [connection({ state: 'invalid', invalidReason: 'credential_refused' })] }), /Connect acme\/shop again/);
});

test('a repository says which others its account reads for its CI, and which CI a person starts', () => {
  const own = (more, state = {}) => ({ ...each, connections: [connection(state)], accounts: [account({ repository: 'acme/shop', ...more })], repositories: [added('r1', 'acme/shop')] });
  assert.match(show('gitlab', own({ reads: ['acme/ci', 'acme/tools'] })), /Its CI uses acme\/ci and acme\/tools, so its account may read those too/);
  assert.match(show('gitlab', own({ unread: ['acme/ci'] })), /Its CI uses acme\/ci, which its account may not read\. Unfold cannot start that CI/);
  assert.doesNotMatch(show('gitlab', own({})), /Its CI uses/);
});

test('repositories that share an account are fine as they are, and the page offers no account of their own', () => {
  const sharing = { ...each, connections: [connection()], accounts: [account({ group: 'acme' })], repositories: [added('r1', 'acme/shop'), added('r2', 'acme/site')] };
  assert.doesNotMatch(show('gitlab', sharing), /its own account|any more/);
  const wideAndOwn = { ...sharing, connections: [connection(), connection({ id: 'c2' })], accounts: [account({ group: 'acme' }), account({ id: 'ia-c2', connection: 'c2', repository: 'acme/shop' })], repositories: [added('r1', 'acme/shop', { connection: 'c2' })] };
  assert.doesNotMatch(show('gitlab', wideAndOwn), /its own account|any more/);
});

test('a colleague who maintains a repository is sent to a new project, not to an administrator', () => {
  const colleague = { ...each, manage: false, connections: [connection()], accounts: [account({ group: 'acme' })] };
  const markup = show('gitlab', colleague);
  assert.match(markup, /Are you a Maintainer of a repository in GitLab\? Make a project and choose it/);
  assert.match(markup, /href="#projects\/new"/);
  const broken = show('gitlab', { ...colleague, connections: [connection({ state: 'invalid', invalidReason: 'credential_refused' })] });
  assert.doesNotMatch(broken, /#projects\/new/);
});

test('once connected the administrator reads that whoever maintains a repository goes on without them', () => {
  assert.match(show('gitlab', { ...each, connections: [connection()], accounts: [account({ group: 'acme' })] }), /Whoever maintains a repository in it can do that too, without you/);
  assert.doesNotMatch(show('gitlab', { ...each, connections: [connection()], accounts: [account({ repository: 'acme/shop' })] }), /without you/);
});

test('a token of a working agent that could not be ended is named with the place to revoke it', () => {
  assert.match(show('gitlab', {}, { left: [{ kind: 'run_token', id: 'acme/shop:7' }] }), /An agent that was working can still reach its repository with the token acme\/shop:7[\s\S]*Access tokens/);
});

test('while a person approves, the page says what to press there, which code to expect and that it goes on by itself', () => {
  const approval = { name: 'GitLab', since: Date.now(), opened: true, request: { id: 'a1', url: 'https://gitlab.example/oauth/device?user_code=ABCD1234', code: 'ABCD1234' } };
  const markup = show('gitlab', approving, { approval });
  assert.match(markup, /<strong>Authorize<\/strong> and then <strong>Confirm<\/strong>[\s\S]*goes on by itself[\s\S]*ABCD1234[\s\S]*do not approve/);
  assert.deepEqual(buttons(markup), ['Open GitLab again', 'Cancel']);
  const blocked = show('gitlab', approving, { approval: { ...approval, opened: false } });
  assert.deepEqual(buttons(blocked), ['Open GitLab', 'Cancel'], 'a browser that blocks the tab leaves a button to press');
  assert.match(blocked, /class="button primary[^>]*href="https:\/\/gitlab\.example\/oauth\/device/);
  assert.match(show('gitlab', approving, { approval: { ...approval, request: null } }), /Asking GitLab for a page to approve Unfold/);
  const connecting = show('gitlab', approving, { approval, busy: 'connect', busySince: Date.now(), group: 'acme and garden' });
  assert.match(connecting, /GitLab gives Unfold an account in acme and garden/, 'once approved, the page no longer asks for the approval');
  assert.doesNotMatch(connecting, /Waiting for your approval|Open GitLab/);
});

test('after approving, one press on a group connects it, and somebody who owns none hears that', () => {
  const groups = names => ({ approved: { id: 'a1', login: 'ada', connection: '', groups: names.map(path => ({ path, name: path })) } });
  const few = show('gitlab', approving, groups(['acme', 'acme/web']));
  assert.deepEqual([...few.matchAll(/data-action="forge-group" data-group="([^"]+)"/g)].map(([, path]) => path), ['acme', 'acme/web']);
  assert.match(few, /You approved as ada/);
  assert.doesNotMatch(few, /data-forge-query/);
  const many = Array.from({ length: 60 }, (_, index) => `acme/team-${index}`);
  const long = show('gitlab', approving, groups(many));
  assert.match(long, /data-forge-query[\s\S]*Showing 50 of 60\./);
  assert.equal(show('gitlab', approving, { ...groups(many), query: 'TEAM-59' }).match(/forge-group"/g).length, 1);
  assert.match(show('gitlab', approving, { ...groups(many), query: '<b>' }), /No group has “&lt;b&gt;” in its name/);
  assert.match(show('gitlab', approving, groups([])), /<strong>ada<\/strong> is not an Owner of a top-level GitLab group[\s\S]*Approve as someone else/);
  assert.match(show('gitlab', approving, { ...groups(['acme']), busy: 'connect', busySince: Date.now(), group: 'acme' }), /GitLab gives Unfold an account in acme/);
  const refused = show('gitlab', approving, { ...groups(['acme', 'beta']), formError: 'GitLab did not let Unfold make its account in this group.' });
  assert.match(refused, /did not let Unfold[\s\S]*data-group="beta"/, 'another group is one press away');
});

test('Reconnect goes straight to GitLab for an account Unfold made, and keeps the token way for one made by hand', () => {
  const own = show('gitlab', { ...approving, ...brokenOwn });
  assert.match(own, /data-action="forge-approve"[^>]*data-connection="c1"[^>]*>[\s\S]*Reconnect/);
  const failed = show('gitlab', { ...approving, ...brokenOwn }, { replacing: 'c1', formError: 'ada is not an Owner of acme/web.' });
  assert.match(failed, /ada is not an Owner of acme\/web\.[\s\S]*data-action="forge-approve"[^>]*data-connection="c1"/);
  const byHand = show('gitlab', { ...approving, connections: [connection({ state: 'invalid', invalidReason: 'credential_refused', method: 'token' })] });
  assert.match(byHand, /data-action="forge-replace"/);
  assert.doesNotMatch(byHand, /data-action="forge-approve"/);
});

test('a GitLab that refuses the approval falls back to a token and says why', () => {
  const markup = show('gitlab', approving, { approvalRefused: 'You cannot approve Unfold at this GitLab: the application lacks a scope Unfold needs.' });
  assert.match(markup, /You cannot approve Unfold here yet[\s\S]*lacks a scope[\s\S]*data-form="forge-token"/);
});

test('while everything is being connected the page names the groups, and says afterwards which one is not connected and why', () => {
  assert.match(show('gitlab', approving, { busy: 'connect', busySince: Date.now(), group: 'acme and beta' }), /GitLab gives Unfold an account in acme and beta/);
  const refused = [{ group: 'beta', code: 'gitlab_flow_refused', message: 'GitLab did not let Unfold make an account there. (Ploeg: probe_failed)' }];
  const markup = show('gitlab', { ...approving, ...connected }, { refused });
  assert.match(markup, /Unfold is not connected to beta[\s\S]*did not let Unfold make an account there\.<[\s\S]*data-action="forge-approve"/);
  assert.doesNotMatch(markup, /probe_failed/);
  assert.match(show('gitlab', { ...approving, ...connected }, { refused: [...refused, { ...refused[0], group: 'gamma' }] }), /not connected to beta and gamma[\s\S]*<strong>gamma<\/strong>/);
});

test('a whole group without a repository yet is no reason to warn, an account made by hand that reaches none is', () => {
  assert.doesNotMatch(show('gitlab', { ...approving, connections: [connection({ canMint: false })] }), /may need more access/);
  assert.match(show('gitlab', { ...approving, connections: [connection({ canMint: false, method: 'token' })] }), /may need more access/);
});

test('a connection for a whole group goes by the name of that group', () => {
  const whole = { ...approving, connections: [connection({ account: 'ploeg-unfold-service-account-for-acme' })], accounts: [account({ group: 'acme' })] };
  assert.match(show('gitlab', whole), /Connected to<[\s\S]*row-title">acme</);
  assert.match(show('gitlab', { ...approving, ...brokenOwn }), /Connect acme\/web again/);
});

test('an approval GitLab did not withdraw is on the page with the place to do it', () => {
  const markup = show('gitlab', { ...approving, ...connected }, { warnings: [{ code: 'approval_not_withdrawn', message: 'x' }] });
  assert.match(markup, /Withdraw your approval in GitLab[\s\S]*href="https:\/\/gitlab\.example\/-\/user_settings\/applications"/);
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
  assert.deepEqual(buttons(github), ['New project', 'Connect another organisation', 'Change access on GitHub', 'Disconnect']);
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
    assert.match(form, /must still be Maintainer of the repositories below[\s\S]*choose <strong>Connect more of GitLab<\/strong>/);
    assert.ok(buttons(form).includes('Connect more of GitLab'));
  }
  const made = show('gitlab', { ...broken, connections: [connection({ state: 'invalid', invalidReason: 'credential_refused' })] }, { replacing: 'c1' });
  assert.match(made, /makes a new token for <strong>acme<\/strong>/);
});

test('while the only connection is broken, another group or organisation can still be connected, and no form is open that would repair the wrong one', () => {
  const broken = { connections: [connection({ state: 'invalid', invalidReason: 'credential_refused' })], accounts: [account({ group: 'acme/web' })] };
  assert.doesNotMatch(show('gitlab', broken), /data-form/);
  assert.ok(buttons(show('gitlab', broken)).includes('Connect more of GitLab'));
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
  assert.match(left, /The account unfold-acme is still in GitLab/);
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
  assert(buttons(show('gitlab', connected)).includes('Connect more of GitLab'));
  assert(!buttons(show('gitlab', { ...connected, offered: false })).includes('Connect more of GitLab'));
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
