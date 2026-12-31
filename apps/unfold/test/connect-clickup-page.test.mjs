import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clickupMarkup, freshView } from '../public/core/clickup.js';

const guide = { why: 'ClickUp has no bot accounts.', steps: ['Invite a member.', 'Sign up as that member.', 'Copy its token.'], docs: 'https://help.example/tokens', tokenLabel: 'API token', tokenShape: 'a ClickUp token' };
const page = extra => ({ manage: true, demo: false, method: 'token', guide, steps: { connect: true, lists: true, bind: true }, refused: null, connections: [], unrecorded: [], ...extra });
const line = extra => ({ id: 'bind-s1', stage: 9, title: 'Sprint 12', status: 'ok', text: 'Assign a task in this List.', ...extra });
const list = (id, name, extra = {}) => ({ id, name, connection: 'c1', project: '777', repositoryId: 'shop', line: line({ title: name }), binding: { id: `b-${id}`, team: 'silver', state: 'active', reason: null, default: 'shop', allow: [], target: { forge: 'github', owner: 'acme', repo: 'shop', baseBranch: 'main' } }, ...extra });
const cutOff = (id, name) => list(id, name, { line: line({ status: 'problem', reason: 'target_unavailable', text: 'Unfold cannot reach acme/shop.', fix: 'Repair the connection.', action: { label: 'Open the GitHub connection', href: '#settings/connections/github', kind: 'link' } }) });
const connection = extra => ({ id: 'c1', account: 'Unfold Bot', method: 'token', setAt: null, ploeg: { id: 'clickup-1', state: 'active', invalidReason: null }, sources: [], ...extra });
const show = (data, view = {}) => clickupMarkup({ ...freshView(), data: page(data), ...view });
const buttons = markup => [...markup.matchAll(/<span class="button-label">([^<]+)</g)].map(([, label]) => label);

test('before ClickUp is connected the page asks for one thing: the member’s token, or signing in where the installation does that', () => {
  const token = show({});
  assert.equal(token.match(/<li class="guided-step"/g).length, 3);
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

test('a broken connection shows its own repair and pauses its Lists, without sending anyone to a new project', () => {
  const markup = show({ connections: [connection({ ploeg: { id: 'clickup-1', state: 'invalid', invalidReason: 'credential_refused' }, sources: [list('s1', 'Sprint 12')] })] });
  assert.match(markup, /ClickUp no longer accepts Unfold’s token/);
  assert.match(markup, /tasks assigned in the meantime start by themselves within ten minutes/);
  assert.match(markup, />Paused</);
  assert.ok(buttons(markup).includes('Reconnect'));
  assert.ok(!buttons(markup).includes('New project'));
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

test('once ClickUp is connected the way on is a project, until a List hangs on one', () => {
  const connected = show({ connections: [connection()] });
  assert.match(connected, /ClickUp is connected[\s\S]*href="#projects\/new" id="clickup-project"/);
  assert.doesNotMatch(connected, /Add a List|Choose/);
  const linked = show({ connections: [connection({ sources: [list('s1', 'Sprint 12', { clientProject: 'cp-0123456789ab' })] })] });
  assert.doesNotMatch(linked, /clickup-project/);
  assert.match(linked, /href="#projects\/cp-0123456789ab"[^>]*aria-label="Open the project of Sprint 12"|aria-label="Open the project of Sprint 12"[^>]*href="#projects\/cp-0123456789ab"/);
  const steps = bind => ({ connections: [connection()], steps: { connect: true, lists: bind, bind } });
  assert.match(show(steps(false)), /Lists cannot be added from this screen yet/);
  assert.match(show(steps(null)), /could not check whether Lists can be added/);
});

test('an installation that cannot connect ClickUp from the screen says who can, and the demo connects nothing', () => {
  assert.match(show({ steps: { connect: false, lists: false, bind: false } }), /cannot be connected from this screen yet/);
  assert.match(show({ steps: { connect: null, lists: null, bind: null } }), /could not check whether ClickUp can be connected/);
  assert.match(show({ refused: { code: 'permission_required', message: 'Refused.', install: 'operator.manageConnections: true' } }), /ClickUp cannot be connected from this screen yet/);
  assert.match(show({ demo: true }), /The demo connects nothing/);
  assert.match(show({ offered: false }), /This installation does not connect ClickUp/);
});

test('while ClickUp answers, the page says what it waits for and for how long', () => {
  const plain = markup => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const busySince = Date.now() - 4000;
  assert.match(plain(show({}, { busy: 'token', busySince })), /ClickUp checks the token\. +4 s/);
  assert.doesNotMatch(show({}), /wait-note/);
});
