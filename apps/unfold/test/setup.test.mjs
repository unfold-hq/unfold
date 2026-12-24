import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installMessage, setupHeadline, setupMarkup, setupSteps } from '../public/core/setup.js';

const link = (label, href, extra = {}) => ({ label, href, kind: 'link', ...extra });
const line = (id, status, extra = {}) => ({ id, stage: 0, title: id, status, text: `${id} text.`, ...extra });
const tool = (name, role, extra = {}) => ({ kind: name.toLowerCase(), name, role, state: 'absent', configured: false, reaches: [], href: `#settings/${name.toLowerCase()}`, ...extra });
const cap = { usd: 20, period: 'day' };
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
const repositoryReady = { ...codeDone, ...ok('review-and-merge') };
const tasksDone = { ...repositoryReady, ...ok('connect-clickup', 'bind-lists') };
const finished = { ...tasksDone, ...ok('first-task', 'first-pull-request') };
const github = tool('GitHub', 'code', { state: 'works', reaches: ['acme/shop'] });
const clickup = tool('ClickUp', 'tasks', { state: 'works', reaches: ['Sprint 12'] });
const done = data => setupSteps(data).map(step => step.done);
const front = html => html.slice(0, html.indexOf('id="connections-checks"'));

test('an administrator of an empty installation sees one step open, with one choice', () => {
  const html = front(setupMarkup(page()));
  assert.equal(html.match(/aria-current="step"/g).length, 1);
  assert.match(html, /0 of 4 done/);
  assert.match(html, /aria-current="step"[\s\S]*Connect your code[\s\S]*Connect GitHub[\s\S]*Connect GitLab/);
  assert.equal(html.match(/<(?:a|button) /g).length, 2);
  assert.doesNotMatch(html, /ClickUp|Connected|To fix/);
  assert.equal(setupHeadline(page()), 'Step 1 of 4: Connect your code.');
});

test('each step makes way for the next one as it is done', () => {
  assert.deepEqual(done(page()), [false, false, false, false]);
  assert.deepEqual(done(page(codeDone)), [true, false, false, false]);
  assert.deepEqual(done(page(repositoryReady)), [true, true, false, false]);
  assert.deepEqual(done(page(tasksDone)), [true, true, true, false]);
  assert.deepEqual(done(page(finished)), [true, true, true, true]);
  assert.doesNotMatch(setupMarkup(page(finished)), /Set up Unfold/);
});

test('one ready repository is enough, and a task that arrived proves the steps before it', () => {
  const connections = { supported: true, boards: [], unrouted: [], checkedAt: null, repositories: [{ key: 'shop', owner: 'acme', repo: 'shop', forge: 'github', baseBranch: 'main', readiness: 'ready', reason: '', lastForgeEventAt: null, boards: [] }] };
  assert.deepEqual(done(page(codeDone, { connections })), [true, true, false, false]);
  assert.deepEqual(done(page(ok('first-task'))), [true, true, true, false]);
});

test('a connected forge asks for its repositories, and one that waits for approval says who has to act', () => {
  const connected = { ...fresh, ...ok('connect-github') };
  const works = front(setupMarkup(page(connected, { tools: [tool('GitHub', 'code', { state: 'works' }), tool('GitLab', 'code'), tool('ClickUp', 'tasks')] })));
  assert.match(works, /GitHub is connected\. Choose the repositories agents may work in\.[\s\S]*Choose repositories/);
  const waits = front(setupMarkup(page(connected, { tools: [tool('GitHub', 'code', { state: 'waiting' })] })));
  assert.match(waits, /An owner of your GitHub organisation still has to approve Unfold/);
  assert.doesNotMatch(waits, /Choose repositories/);
});

test('the guide of a repository is offered only after a person confirmed the limit, with the most it can cost', () => {
  const check = line('prepare:docs', 'pending', { title: 'acme/docs' });
  const open = page({ ...codeDone, 'prepare-repository': line('prepare-repository', 'pending', { checks: [check] }) }, { budget: [{ team: 'delivery', spendCap: cap, confirmed: null }] });
  const asks = front(setupMarkup(open));
  assert.match(asks, /First confirm how much the Team may spend[\s\S]*data-action="connections-confirm-cap"[^>]*data-team="delivery"[^>]*data-usd="20"[^>]*data-period="day"[^>]*>[\s\S]*Confirm USD 20 a day for delivery/);
  assert.doesNotMatch(asks, /connections-prepare/);
  const offer = { label: 'Prepare', kind: 'prepare', data: { target: 'docs', team: 'delivery', usd: '20' } };
  const confirmed = page({ ...codeDone, 'prepare-repository': line('prepare-repository', 'pending', { checks: [{ ...check, actions: [offer] }] }) }, { budget: [{ team: 'delivery', spendCap: cap, confirmed: { at: 'x' } }] });
  const offers = front(setupMarkup(confirmed));
  assert.match(offers, /at most USD 20\.00, from the budget of Team delivery[\s\S]*data-action="connections-prepare"[^>]*data-target="docs"[^>]*data-team="delivery"[^>]*data-usd="20"/);
  assert.doesNotMatch(offers, /connections-confirm-cap/);
  const two = page({ ...codeDone, 'prepare-repository': line('prepare-repository', 'pending', { checks: [{ ...check, actions: [offer, { ...offer, data: { ...offer.data, team: 'research', usd: '5' } }] }] }) });
  assert.match(front(setupMarkup(two)), /Let Team delivery write it, for at most USD 20\.00[\s\S]*Let Team research write it, for at most USD 5\.00/);
});

test('the tasks step connects ClickUp or another tracker first and asks for a List after that', () => {
  const start = front(setupMarkup(page(repositoryReady, { tools: [github, tool('GitLab', 'code'), tool('ClickUp', 'tasks')] })));
  assert.match(start, /Connect your tasks<\/h3>[\s\S]*Connect ClickUp[\s\S]*Use another tracker/);
  assert.equal(start.match(/ClickUp/g).length, 1, 'the step offers it, so Connect more does not');
  const connected = front(setupMarkup(page({ ...repositoryReady, ...ok('connect-clickup') }, { tools: [github, tool('ClickUp', 'tasks', { state: 'works' })] })));
  assert.match(connected, /ClickUp is connected\. Choose the List agents take their tasks from\.[\s\S]*Choose a List/);
});

test('a List that is not heard yet is told once, on the step it holds up', () => {
  const waiting = page({ ...tasksDone, 'bind-lists': line('bind-lists', 'warning', { action: link('Check the Lists', '#settings/clickup') }), 'first-task': line('first-task', 'pending', { reason: 'lists_not_active', text: 'Unfold does not hear about tasks in Sprint 12 yet.', action: { label: 'Check again', kind: 'refresh' } }) }, { tools: [github, clickup] });
  const html = front(setupMarkup(waiting));
  assert.match(html, /Unfold does not hear about tasks in Sprint 12 yet\.[\s\S]*Check the Lists/);
  assert.doesNotMatch(html, /To fix/);
});

test('once set up, the page says what is connected and leads with what needs a repair', () => {
  const repositories = ['shop', 'docs', 'site', 'api', 'app'].map(name => `acme/${name}`);
  const html = front(setupMarkup(page(finished, { tools: [clickup, tool('GitHub', 'code'), tool('GitLab', 'code', { state: 'broken', reaches: repositories }), tool('Forgejo', 'code', { state: 'unknown', configured: true, href: null, reaches: ['acme/infra'] })] })));
  assert.match(html, /To fix[\s\S]*Unfold can no longer reach GitLab, so its repositories wait[\s\S]*aria-label="Repair GitLab"[\s\S]*Connected[\s\S]*Needs repair[\s\S]*ClickUp[\s\S]*Works/);
  assert.match(html, /acme\/shop, acme\/docs, acme\/site and 2 more/);
  assert.match(html, /Forgejo[\s\S]*Set by the installation/);
  assert.match(html, /Connect more[\s\S]*aria-label="Connect GitHub"[\s\S]*Another tracker/);
  assert.doesNotMatch(html, /…/);
});

test('a connection that breaks during setup comes before the next step, and a colleague reads no state Unfold may not check', () => {
  const broken = page(tasksDone, { tools: [tool('GitLab', 'code', { state: 'broken', reaches: ['acme/shop'] }), clickup] });
  assert.match(front(setupMarkup(broken)), /To fix[\s\S]*Repair GitLab[\s\S]*Set up Unfold/);
  assert.equal(setupHeadline(broken), '1 thing to fix.');
  const unread = { ...page(tasksDone, { tools: [tool('GitLab', 'code', { state: 'unknown', reaches: ['acme/shop'] })] }), connections: null, reads: { connections: 'ploeg_scope', teams: 'ploeg_scope' } };
  assert.match(front(setupMarkup(unread)), /Not checked/);
  assert.match(front(setupMarkup({ ...unread, manage: false })), /You are not in a Team yet[\s\S]*Ask an administrator to add you to one[\s\S]*acme\/shop/);
  assert.doesNotMatch(front(setupMarkup({ ...unread, manage: false })), /Not checked/);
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

test('a colleague is not shown steps they cannot take, but is shown how to hand over the first task', () => {
  const early = front(setupMarkup({ ...page(codeDone, { tools: [github, tool('GitLab', 'code')] }), manage: false }));
  assert.match(early, /Unfold is not set up yet[\s\S]*An administrator connects your code and your tasks first/);
  assert.doesNotMatch(early, /<button|href=|Connect more/);
  const later = front(setupMarkup({ ...page({ ...tasksDone, 'first-task': line('first-task', 'pending', { text: 'In ClickUp, assign a small task in Sprint 12 to unfold.' }) }), manage: false }));
  assert.match(later, /Hand over the first task[\s\S]*assign a small task in Sprint 12 to unfold/);
});

test('missing install values become one message to send, without a step hidden behind them', () => {
  const gap = line('install-connections', 'problem', { install: 'connections.enabled: true' });
  const data = page({ installation: line('installation', 'problem', { checks: [gap, line('install-webhook', 'problem', { install: 'x' })] }) });
  const html = front(setupMarkup(data));
  assert.match(html, /The person who installed Unfold has to finish something first[\s\S]*data-action="connections-copy-install"[\s\S]*Connect GitHub/);
  assert.equal(installMessage(data), 'Unfold needs these settings before we can go on:\n- Tools cannot be connected from the screen yet: connections.enabled: true');
  assert.doesNotMatch(front(setupMarkup({ ...data, manage: false })), /finish something first/);
});

test('a step this installation cannot do from the screen says what to configure instead', () => {
  const html = front(setupMarkup(page({ 'connect-github': line('connect-github', 'unavailable', { text: 'This Ploeg does not connect GitHub yet.', configEntry: 'Ploeg: a GitHub forge', action: { label: 'Show the configuration entry', kind: 'config-entry' } }) })));
  assert.match(html, /This Ploeg does not connect GitHub yet\.[\s\S]*Show the configuration entry[\s\S]*Ploeg: a GitHub forge/);
});

test('nothing is guessed when Ploeg does not answer, and the demo offers nothing to connect', () => {
  const down = front(setupMarkup(page({}, { connections: null, reads: { connections: 'ploeg_unavailable', teams: 'ploeg_unavailable' } })));
  assert.match(down, /Unfold could not read every connection/);
  assert.doesNotMatch(down, /Set up Unfold/);
  const scope = front(setupMarkup(page(finished, { connections: null, reads: { connections: 'ploeg_scope', teams: null } })));
  assert.match(scope, /You are not in a Team yet/);
  assert.doesNotMatch(front(setupMarkup(page({}, { demo: true, tools: [github, tool('GitLab', 'code')] }))), /Set up Unfold|Connect more/);
});

test('names from a forge or tracker are escaped', () => {
  assert.doesNotMatch(setupMarkup(page(finished, { tools: [tool('GitHub', 'code', { state: 'works', reaches: ['<img src=x>'] })] })), /<img/);
});
