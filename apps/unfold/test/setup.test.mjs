import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installMessage, setupHeadline, setupMarkup } from '../public/core/setup.js';

const link = (label, href, extra = {}) => ({ label, href, kind: 'link', ...extra });
const line = (id, status, extra = {}) => ({ id, stage: 0, title: id, status, text: `${id} text.`, ...extra });
const tool = (name, role, extra = {}) => ({ kind: name.toLowerCase(), name, role, state: 'absent', configured: false, reaches: [], href: `#settings/${name.toLowerCase()}`, ...extra });
const fresh = {
  installation: line('installation', 'unknown', { checks: [line('install-team', 'ok')] }),
  'connect-github': line('connect-github', 'pending', { action: link('Connect GitHub', '#settings/github') }),
  'register-repositories': line('register-repositories', 'pending', { action: link('Pick repositories', '#settings/github') }),
  'connect-clickup': line('connect-clickup', 'pending', { action: link('Connect ClickUp', '#settings/clickup') }),
  'pick-lists': line('pick-lists', 'pending'),
  'prepare-repository': line('prepare-repository', 'pending'),
  'review-and-merge': line('review-and-merge', 'pending'),
  'bind-lists': line('bind-lists', 'pending', { action: link('Add a List', '#settings/clickup') }),
  'first-task': line('first-task', 'pending'),
  'first-pull-request': line('first-pull-request', 'pending'),
};
const page = (lines = {}, extra = {}) => ({
  demo: false, manage: true, installValues: [], budget: [], reads: { connections: null, teams: null },
  connections: { supported: true, repositories: [], boards: [], unrouted: [], checkedAt: null },
  tools: [tool('GitHub', 'code'), tool('GitLab', 'code'), tool('ClickUp', 'tasks')],
  stages: Object.values({ ...fresh, ...lines }), ...extra,
});
const ok = (...ids) => Object.fromEntries(ids.map(id => [id, line(id, 'ok')]));
const codeDone = ok('connect-github', 'register-repositories');
const tasksDone = { ...codeDone, ...ok('review-and-merge', 'connect-clickup', 'bind-lists') };
const finished = { ...tasksDone, ...ok('first-task', 'first-pull-request') };
const github = tool('GitHub', 'code', { state: 'works', reaches: ['acme/shop'] });
const clickup = tool('ClickUp', 'tasks', { state: 'works', reaches: ['Sprint 12'] });
const front = html => html.slice(0, html.indexOf('id="connections-checks"'));

test('an administrator of an empty installation is sent to a first project, and may still connect one tool first', () => {
  const html = front(setupMarkup(page()));
  assert.match(html, /Nothing is connected yet[\s\S]*href="#projects\/new" id="setup-now"[\s\S]*Or connect one first[\s\S]*Connect GitHub[\s\S]*Connect GitLab[\s\S]*Connect ClickUp[\s\S]*Another tracker/);
  assert.equal(html.match(/btn-primary|button primary/g)?.length, 1);
  assert.equal(setupHeadline(page()), 'Nothing is connected yet.');
});

test('with one tool connected the page is the list of accounts, and what is left to connect sits below it', () => {
  const data = page(codeDone, { tools: [github, tool('GitLab', 'code'), tool('ClickUp', 'tasks')] });
  const html = front(setupMarkup(data));
  assert.match(html, /For agents<\/h2>[\s\S]*You connect these once, for everybody[\s\S]*GitHub[\s\S]*acme\/shop[\s\S]*Works[\s\S]*Connect more[\s\S]*Connect GitLab[\s\S]*Connect ClickUp/);
  assert.doesNotMatch(html, /setup-now|Connect GitHub/);
  assert.equal(setupHeadline(data), 'Nothing to fix.');
});

test('a List that waits for its first event is not a problem to fix', () => {
  const waiting = page({ ...tasksDone, 'bind-lists': line('bind-lists', 'warning', { action: link('Check the Lists', '#settings/clickup') }), 'first-task': line('first-task', 'pending', { reason: 'lists_not_active' }) }, { tools: [github, clickup] });
  assert.doesNotMatch(front(setupMarkup(waiting)), /To fix/);
});

test('once set up, the page says what is connected and leads with what needs a repair', () => {
  const repositories = ['shop', 'docs', 'site', 'api', 'app'].map(name => `acme/${name}`);
  const html = front(setupMarkup(page(finished, { tools: [clickup, tool('GitHub', 'code'), tool('GitLab', 'code', { state: 'broken', reaches: repositories }), tool('Forgejo', 'code', { state: 'unknown', configured: true, href: null, reaches: ['acme/infra'] })] })));
  assert.match(html, /To fix[\s\S]*Unfold can no longer reach GitLab, so its repositories wait[\s\S]*aria-label="Repair GitLab"[\s\S]*For agents[\s\S]*Needs repair[\s\S]*ClickUp[\s\S]*Works/);
  assert.match(html, /acme\/shop, acme\/docs, acme\/site and 2 more/);
  assert.match(html, /Forgejo[\s\S]*Set by the installation/);
  assert.match(html, /Connect more[\s\S]*aria-label="Connect GitHub"[\s\S]*Another tracker/);
  assert.doesNotMatch(html, /…/);
});

test('a connection that breaks during setup comes first, and a colleague reads no state Unfold may not check', () => {
  const broken = page(tasksDone, { tools: [tool('GitLab', 'code', { state: 'broken', reaches: ['acme/shop'] }), clickup] });
  assert.match(front(setupMarkup(broken)), /To fix[\s\S]*Repair GitLab[\s\S]*For agents/);
  assert.equal(setupHeadline(broken), '1 thing to fix.');
  const unread = { ...page(tasksDone, { tools: [tool('GitLab', 'code', { state: 'unknown', reaches: ['acme/shop'] })] }), connections: null, reads: { connections: 'ploeg_scope', teams: 'ploeg_scope' } };
  assert.match(front(setupMarkup(unread)), /Not checked/);
  assert.match(front(setupMarkup({ ...unread, manage: false })), /You are not in a Team yet[\s\S]*Ask an administrator to add you to one[\s\S]*acme\/shop/);
  assert.doesNotMatch(front(setupMarkup({ ...unread, manage: false })), /Not checked/);
});

test('a forge that does not answer says so instead of that it works', () => {
  const html = front(setupMarkup(page(finished, { tools: [tool('GitLab', 'code', { state: 'silent', reaches: ['acme/shop'] }), clickup] })));
  assert.match(html, /GitLab[\s\S]*Does not answer[\s\S]*ClickUp[\s\S]*Works/);
});

test('one broken account of two is named, and the page says that the rest goes on', () => {
  const html = front(setupMarkup(page(finished, { tools: [tool('GitLab', 'code', { state: 'broken', lost: ['unfold-old'], reaches: ['acme/shop', 'acme/docs'] }), clickup] })));
  assert.match(html, /To fix[\s\S]*Unfold can no longer reach GitLab as unfold-old\. The repositories of that account wait until you repair the connection\. Your other repositories go on\.[\s\S]*Repair GitLab[\s\S]*Partly works/);
  assert.doesNotMatch(html, /Needs repair|so its repositories wait/);
});

test('a broken board is listed with its fix, three at most, and the consequence of a broken repository is not a second problem', () => {
  const board = name => ({ tracker: 'vikunja', name, projectId: '1', team: null, repository: 'docs', default: null, allow: [], webhook: 'missing', teams: [], sources: [] });
  const connections = { supported: true, checkedAt: null, unrouted: [], boards: ['A', 'B', 'C'].map(board), repositories: [{ key: 'docs', owner: 'acme', repo: 'docs', forge: 'github', baseBranch: 'main', readiness: 'not_ready', reason: 'no AGENTS.md', lastForgeEventAt: null, boards: [] }] };
  const data = page(finished, { connections, tools: [github, clickup] });
  const html = front(setupMarkup(data));
  assert.match(html, /To fix[\s\S]*>4</);
  assert.match(html, /1 more under All checks\./);
  assert.equal(setupHeadline(data), '4 things to fix.');
  assert.equal(setupHeadline(page(finished, { tools: [github, clickup] })), 'Nothing to fix.');
});

test('a colleague reads who makes the first project and gets nothing to press', () => {
  const empty = front(setupMarkup(page({}, { manage: false })));
  assert.match(empty, /Unfold is not set up yet[\s\S]*An administrator makes the first project/);
  const connected = front(setupMarkup(page(codeDone, { manage: false, tools: [github, tool('GitLab', 'code')] })));
  assert.match(connected, /An administrator connects these once, for everybody[\s\S]*acme\/shop/);
  for (const html of [empty, connected]) assert.doesNotMatch(html, /<button|href=|Connect more/);
});

test('missing install values become one message to send, without the way on hidden behind them', () => {
  const gap = line('install-connections', 'problem', { install: 'connections.enabled: true' });
  const data = page({ installation: line('installation', 'problem', { checks: [gap, line('install-webhook', 'problem', { install: 'x' })] }) });
  const html = front(setupMarkup(data));
  assert.match(html, /The person who installed Unfold has to finish something first[\s\S]*data-action="connections-copy-install"[\s\S]*New project/);
  assert.equal(installMessage(data), 'Unfold needs these settings before we can go on:\n- Tools cannot be connected from the screen yet: connections.enabled: true');
  assert.doesNotMatch(front(setupMarkup({ ...data, manage: false })), /finish something first/);
});

test('nothing is guessed when Ploeg does not answer, and the demo offers nothing to connect', () => {
  const down = front(setupMarkup(page({}, { connections: null, reads: { connections: 'ploeg_unavailable', teams: 'ploeg_unavailable' } })));
  assert.match(down, /Unfold could not read every connection/);
  assert.doesNotMatch(down, /Nothing is connected yet/);
  const scope = front(setupMarkup(page(finished, { connections: null, reads: { connections: 'ploeg_scope', teams: null } })));
  assert.match(scope, /You are not in a Team yet/);
  assert.doesNotMatch(front(setupMarkup(page({}, { demo: true, tools: [github, tool('GitLab', 'code')] }))), /setup-now|Connect more/);
});

test('names from a forge or tracker are escaped', () => {
  assert.doesNotMatch(setupMarkup(page(finished, { tools: [tool('GitHub', 'code', { state: 'works', reaches: ['<img src=x>'] })] })), /<img/);
});
