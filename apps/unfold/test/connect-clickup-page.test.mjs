import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clickupMarkup, formReady, freshForm, freshView, leadsNowhere, listIdFrom, onlyWayDown, withOnlyChoices } from '../public/core/clickup.js';

const guide = { why: 'ClickUp has no bot accounts.', steps: ['Invite a member.', 'Sign up as that member.', 'Copy its token.'], docs: 'https://help.example/tokens', tokenLabel: 'API token', tokenShape: 'a ClickUp token' };
const page = extra => ({ manage: true, demo: false, method: 'token', guide, steps: { connect: true, lists: true, bind: true }, refused: null, connections: [], unrecorded: [], ...extra });
const line = extra => ({ id: 'bind-s1', stage: 9, title: 'Sprint 12', status: 'ok', text: 'Assign a task in this List.', ...extra });
const list = (id, name, extra = {}) => ({ id, name, connection: 'c1', project: '777', repositoryId: 'shop', line: line({ title: name }), binding: { id: `b-${id}`, team: 'silver', state: 'active', reason: null, default: 'shop', allow: [], target: { forge: 'github', owner: 'acme', repo: 'shop', baseBranch: 'main' } }, ...extra });
const cutOff = (id, name) => list(id, name, { line: line({ status: 'problem', reason: 'target_unavailable', text: 'Unfold cannot reach acme/shop.', fix: 'Repair the connection.', action: { label: 'Open the GitHub connection', href: '#settings/connections/github', kind: 'link' } }) });
const connection = extra => ({ id: 'c1', account: 'Unfold Bot', method: 'token', setAt: null, ploeg: { id: 'clickup-1', state: 'active', invalidReason: null }, sources: [], ...extra });
const show = (data, view = {}) => clickupMarkup({ ...freshView(), data: page(data), ...view });
const buttons = markup => [...markup.matchAll(/<span class="button-label">([^<]+)</g)].map(([, label]) => label);
const map = extra => ({ teams: [{ id: 'silver', bindable: true }], repositories: [{ key: 'shop', repositoryId: 'shop', name: 'Shop' }], waiting: [], ...extra });
const level = scopes => ({ scopes, nextCursor: null });
const scope = (kind, id, name) => ({ kind, id, ref: `${kind}:${id}`, bindable: kind === 'list', browsable: kind !== 'list', untrusted: { name } });

test('before ClickUp is connected the page asks for one thing: the member’s token, or signing in where the installation does that', () => {
  const token = show({});
  assert.equal(token.match(/<li>/g).length, 3);
  assert.deepEqual(buttons(token), ['Connect']);
  assert.match(token, /type="password"/);
  const signIn = show({ method: 'oauth' });
  assert.deepEqual(buttons(signIn), ['Sign in to ClickUp']);
  assert.doesNotMatch(signIn, /type="password"/);
});

test('a colleague who is not an administrator sees who to ask and nothing to press', () => {
  const nothing = show({ manage: false });
  assert.match(nothing, /Ask an administrator to connect it/);
  assert.deepEqual(buttons(nothing), []);
  const lists = show({ manage: false, connections: [connection({ sources: [list('s1', 'Sprint 12')] })] });
  assert.match(lists, /assign a task in one of these Lists to <strong>Unfold Bot</);
  assert.doesNotMatch(lists, /<button|Connected as/);
});

test('a colleague is not asked to check a connection Unfold may not read for them', () => {
  const unread = [connection({ ploeg: null, sources: [list('s1', 'Sprint 12')] })];
  assert.doesNotMatch(show({ manage: false, connections: unread }), /could not check|<button/);
  assert.match(show({ connections: unread }), /could not check the ClickUp connection/);
});

test('a refused token is named beside its field, and the field points at the reason', () => {
  const markup = show({}, { tokenError: 'That is not a <ClickUp> token.' });
  assert.match(markup, /aria-invalid="true"/);
  assert.match(markup, /aria-describedby="clickup-token-hint clickup-token-error"/);
  assert.match(markup, /id="clickup-token-error" role="alert">That is not a &lt;ClickUp&gt; token\./);
});

test('Lists that stopped for one reason are one message with one repair, and the working List stays quiet', () => {
  const markup = show({ connections: [connection({ sources: [cutOff('s1', 'Sprint 12'), cutOff('s2', 'Bugs'), list('s3', 'Design')] })] });
  assert.match(markup, /2 Lists stopped, because Unfold cannot reach their repositories/);
  assert.equal(markup.match(/Open the GitHub connection/g).length, 1);
  assert.match(markup, /href="#settings\/connections\/github"/);
  assert.equal(markup.match(/>Stopped</g).length, 2);
  assert.equal(markup.match(/>Works</g).length, 1);
  assert.doesNotMatch(markup, /connect-list-note/);
});

test('a broken connection shows its own repair and pauses its Lists, with no way to add another', () => {
  const markup = show({ connections: [connection({ ploeg: { id: 'clickup-1', state: 'invalid', invalidReason: 'credential_refused' }, sources: [list('s1', 'Sprint 12')] })] });
  assert.match(markup, /ClickUp no longer accepts Unfold’s token/);
  assert.match(markup, />Paused</);
  assert.ok(buttons(markup).includes('Reconnect'));
  assert.ok(!buttons(markup).includes('Add a List'));
  const gone = show({ connections: [connection({ ploeg: { id: 'clickup-1', state: 'removed', invalidReason: null } })] });
  assert.match(gone, /no longer exists/);
  assert.deepEqual(buttons(gone), ['Remove it']);
});

test('a List that waits for ClickUp says why and offers Check again', () => {
  const waiting = list('s1', 'Sprint 12', { line: line({ status: 'warning', reason: 'awaiting_webhook', text: 'ClickUp does not tell Unfold about tasks yet.', fix: 'Check again in a few minutes.', action: { label: 'Check again', kind: 'refresh' } }) });
  const markup = show({ connections: [connection({ sources: [waiting] })] });
  assert.match(markup, />Waiting for ClickUp</);
  assert.match(markup, /ClickUp does not tell Unfold about tasks yet\. Check again in a few minutes\./);
  assert.ok(buttons(markup).includes('Check again'));
});

test('adding a List asks only what has more than one answer, and stays off until everything is chosen', () => {
  const data = { connections: [connection()] };
  const form = withOnlyChoices({ ...freshForm(), open: true, map: map(), level: level([scope('list', '777', 'Sprint 12'), scope('list', '778', '<b>Bugs</b>')]) }, page(data));
  assert.deepEqual([form.connection, form.repository, form.team], ['c1', 'shop', 'silver']);
  assert.equal(formReady(form), false);
  assert.equal(formReady({ ...form, list: '777' }), true);
  const one = show(data, { form });
  assert.match(one, /Choose your first List/);
  assert.match(one, /&lt;b&gt;Bugs&lt;\/b&gt;/);
  assert.doesNotMatch(one, /id="clickup-team"|other repositories/);
  assert.match(one, /id="clickup-bind"[^>]*disabled|disabled[^>]*id="clickup-bind"/);
  const several = show(data, { form: { ...form, map: map({ teams: [{ id: 'silver', bindable: true }, { id: 'gold', bindable: true }, { id: 'uncapped', bindable: false }], repositories: [{ key: 'shop', name: 'Shop' }, { key: 'docs', name: 'Docs' }] }) } });
  assert.match(several, /id="clickup-team"/);
  assert.doesNotMatch(several, /uncapped/, 'a Team that cannot take work yet is not offered');
  assert.match(several, /Tasks in this List also touch other repositories/);
});

test('when no List can be added yet the form says the one thing that is missing', () => {
  const blocked = missing => show({ connections: [connection()] }, { form: { ...freshForm(), open: true, map: map(missing) } });
  assert.match(blocked({ repositories: [] }), /Connect a repository first/);
  assert.match(blocked({ repositories: [], waiting: ['acme/docs'] }), /Merge the readiness pull request of acme\/docs/);
  assert.match(blocked({ teams: [] }), /no Team of agents yet/);
  assert.match(blocked({ teams: [{ id: 'silver', bindable: false }] }), /No Team has a spending limit yet/);
});

test('a List already added cannot be chosen again', () => {
  const markup = show({ connections: [connection({ sources: [list('s1', 'Sprint 12')] })] }, { form: { ...freshForm(), open: true, map: map(), level: level([scope('list', '777', 'Sprint 12')]) } });
  assert.match(markup, /Added already/);
  assert.doesNotMatch(markup, /data-action="clickup-pick"/);
});

test('an installation that cannot connect ClickUp from the screen says who can, and the demo connects nothing', () => {
  assert.match(show({ steps: { connect: false, lists: false, bind: false } }), /cannot be connected from this screen yet/);
  assert.match(show({ steps: { connect: null, lists: null, bind: null } }), /could not check whether ClickUp can be connected/);
  assert.match(show({ refused: { code: 'permission_required', message: 'Refused.', install: 'operator.manageConnections: true' } }), /ClickUp cannot be connected from this screen yet/);
  assert.match(show({ demo: true }), /The demo connects nothing/);
});

test('a List link from ClickUp gives its id, and anything else is called out only once typed', () => {
  assert.equal(listIdFrom('901234567890'), '901234567890');
  assert.equal(listIdFrom(' https://app.clickup.com/9001/v/li/901234567890 '), '901234567890');
  assert.equal(listIdFrom('https://app.clickup.com/9001/v/li/901234567890?pr=1'), '901234567890');
  assert.equal(listIdFrom('https://app.clickup.com/9001/v/l/6-901234567890-1'), '901234567890');
  assert.equal(listIdFrom('https://app.clickup.com/t/86c0a1'), '');
  assert.equal(leadsNowhere(''), false);
  assert.equal(leadsNowhere('https://app.clickup.com/t/86c0a1'), true);
});

test('the picker opens the only container itself and stops where there is something to choose', () => {
  const space = scope('space', '1', 'Delivery');
  assert.equal(onlyWayDown(level([space])), space);
  assert.equal(onlyWayDown(level([space, scope('space', '2', 'Design')])), null);
  assert.equal(onlyWayDown(level([scope('list', '777', 'Sprint 12')])), null);
  assert.equal(onlyWayDown({ scopes: [space], nextCursor: 'more' }), null);
  assert.equal(onlyWayDown(null), null);
});

test('while ClickUp answers, the page says what it waits for and for how long', () => {
  const plain = markup => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const busySince = Date.now() - 4000;
  assert.match(plain(show({}, { busy: 'token', busySince })), /ClickUp checks the token\. +4 s/);
  const form = { ...freshForm(), open: true, map: map(), level: level([scope('list', '777', 'Website')]), connection: 'c1', list: '777', listName: 'Website', repository: 'shop', team: 'silver' };
  assert.match(plain(show({ connections: [connection()] }, { form, busy: 'bind', busySince })), /Unfold reads the List and asks ClickUp to report its changes\. +4 s/);
  assert.doesNotMatch(show({ connections: [connection()] }, { form }), /wait-note/);
});
