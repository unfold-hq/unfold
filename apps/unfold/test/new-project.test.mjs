import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addToProjectMarkup, canCreate, nameFrom, newProjectMarkup, openStep, repositoryChoices, setupBody, tenantsFor, withOnlyChoices } from '../public/core/new-project.js';
import { freshPicker } from '../public/core/list-picker.js';
import { freshDraft } from '../public/core/project-draft.js';

const cap = { usd: 20, period: 'day' };
const forge = (kind, name, extra) => ({ kind, name, href: `#settings/connections/${kind}`, state: 'absent', accounts: [], ...extra });
const gitlab = forge('gitlab', 'GitLab', { state: 'works', accounts: [{ id: 'g1', account: 'unfold-acme' }] });
const clickup = forge('clickup', 'ClickUp', { state: 'works', accounts: [{ id: 'c1', account: 'Unfold Bot' }] });
const empty = { demo: false, manage: true, tenants: ['default'], home: 'default', teams: [{ id: 'silver', spendCap: cap }], repositories: [], lists: [], forges: [forge('github', 'GitHub'), forge('gitlab', 'GitLab')], trackers: [forge('clickup', 'ClickUp')] };
const connected = { ...empty, forges: [forge('github', 'GitHub'), gitlab], trackers: [clickup] };
const reached = { g1: { repositories: [{ repository: 'acme/web-shop', canWrite: true }, { repository: 'acme/archive', canWrite: false }] } };
const code = { name: 'acme/web-shop', choice: { forge: 'gitlab', connection: 'g1', repository: 'acme/web-shop' } };
const list = { tracker: 'clickup', connection: 'c1', id: '777', name: 'Sprint 12' };
const draft = extra => ({ ...freshDraft(), ...extra });
const show = (options, chosen = {}, rest = {}) => newProjectMarkup({ options, error: '', draft: draft(chosen), reached: {}, query: '', picker: freshPicker('c1'), busy: '', busySince: 0, problem: '', ...rest });
const open = html => /aria-current="step"[\s\S]*?<\/li>(?=<li class="setup-step"|<\/ol>)/.exec(html)[0];

test('one question is open at a time, and an answer stays in sight with a way to change it', () => {
  assert.equal(openStep(draft(), connected), 'code');
  assert.equal(openStep(draft({ repository: code }), connected), 'tasks');
  assert.equal(openStep(draft({ repository: code, tasks: 'here' }), connected), 'finish');
  assert.equal(openStep(draft({ repository: code, tasks: 'here', open: 'code' }), connected), 'code');
  const html = show(connected, { repository: code });
  assert.equal(html.match(/aria-current="step"/g).length, 1);
  assert.match(html, /<strong>acme\/web-shop<\/strong>[\s\S]*aria-label="Change: Where is the code\?"/);
});

test('with nothing connected the first question offers the forges, and nothing else', () => {
  const html = open(show(empty));
  assert.match(html, /Connect GitHub[\s\S]*Connect GitLab/);
  assert.equal(html.match(/data-action="project-leave"/g).length, 2);
  assert.doesNotMatch(html, /ClickUp/);
});

test('repositories Ploeg knows and those the accounts reach are one list, each named once', () => {
  const options = { ...connected, repositories: [{ key: 'shop', name: 'Acme/Web-Shop', forge: 'gitlab', projects: ['Payments'] }] };
  const choices = repositoryChoices(options, reached);
  assert.deepEqual(choices.map(({ name, usable, note }) => [name, usable, note]), [['Acme/Web-Shop', true, 'Also in Payments'], ['acme/archive', false, 'Unfold may only read it']]);
  assert.deepEqual(choices[0].choice, { key: 'shop' });
  assert.equal(repositoryChoices(options, reached, ['shop'])[0].usable, false, 'a project cannot name a repository twice');
});

test('a repository two accounts reach is there once, through the one that may write to it', () => {
  const narrow = { id: 'g0', account: 'unfold-web' };
  const both = { ...connected, forges: [{ ...gitlab, accounts: [narrow, ...gitlab.accounts] }] };
  const shop = canWrite => ({ repositories: [{ repository: 'acme/extra', canWrite }] });
  const choices = repositoryChoices(both, { g0: shop(false), g1: shop(true) });
  assert.deepEqual(choices.filter(({ name }) => name === 'acme/extra').map(({ usable, choice }) => [usable, choice.connection]), [[true, 'g1']]);
});

test('a repository with an account of its own is reached through that one, and one that is missing is connected first', () => {
  const alone = { id: 'g0', account: 'unfold-shop', repository: 'acme/web-shop' };
  const options = { ...connected, forges: [{ ...gitlab, accounts: [...gitlab.accounts, alone] }] };
  const choices = repositoryChoices(options, { ...reached, g0: { repositories: [{ repository: 'acme/web-shop', canWrite: true }] } });
  assert.deepEqual(choices[0].choice.connection, 'g0');
  const only = { ...connected, forges: [{ ...gitlab, accounts: [alone] }] };
  assert.match(open(show(only)), /Not in the list\? Connect more of GitLab, and choose it there\./);
});

test('a repository that is missing says what gives Unfold access, and looks again without leaving', () => {
  const html = open(show(connected, {}, { reached }));
  assert.match(html, /Not in the list\? Connect more of GitLab, or make unfold-acme a Maintainer of it there\.[\s\S]*data-action="project-look"[\s\S]*href="#settings\/connections\/gitlab"[^>]*data-action="project-leave"[^>]*>(?:<[^>]*>)*Connect more of GitLab/);
  assert.match(html, /Unfold may only read it/);
  assert.equal(html.match(/data-action="project-pick-repository"/g).length, 1);
});

test('the repositories read so far can be chosen while the rest is still coming', () => {
  const half = open(show(connected, {}, { reached: { g1: { ...reached.g1, more: true } } }));
  assert.match(half, /aria-busy="true"[\s\S]*data-action="project-pick-repository"/);
  assert.doesNotMatch(open(show(connected, {}, { reached })), /aria-busy/);
});

test('a forge that cannot be read says so with a way to try again, and a broken one with its repair', () => {
  assert.match(show(connected, {}, { reached: { g1: { error: 'GitLab did not answer.' } } }), /could not read the repositories of unfold-acme[\s\S]*GitLab did not answer\.[\s\S]*project-look/);
  assert.match(show({ ...empty, forges: [forge('gitlab', 'GitLab', { state: 'broken' })] }), /Unfold can no longer reach GitLab[\s\S]*Repair GitLab/);
});

test('one broken account of two keeps no repository from being chosen', () => {
  const html = show({ ...connected, forges: [{ ...gitlab, state: 'broken', lost: ['unfold-old'] }] }, {}, { reached });
  assert.match(html, /Unfold can no longer reach GitLab as unfold-old[\s\S]*You can choose repositories of your other account here\.[\s\S]*Repair GitLab[\s\S]*project-pick-repository/);
  assert.doesNotMatch(html, /Repair the connection to choose/);
});

test('the tasks come from a List or from the person', () => {
  const html = open(show(connected, { repository: code }));
  assert.match(html, /tasks you assign to <strong>Unfold Bot<\/strong>[\s\S]*Without a List: I start work in Unfold/);
  assert.match(open(show({ ...connected, trackers: empty.trackers }, { repository: code })), /Connect ClickUp/);
});

const operator = extra => ({ ...connected, manage: false, forges: [forge('github', 'GitHub', { href: null }), { ...gitlab, href: null, accounts: [] }], trackers: [{ ...clickup, href: null, accounts: [] }], repositories: [{ key: 'shop', name: 'acme/web-shop', forge: 'gitlab', projects: [], yours: false }], ...extra });
const at = (state, extra) => ({ provider: 'gitlab', oauth: false, state, text: '', ...extra });
const maintainer = extra => operator({ forges: [{ ...gitlab, href: null, you: at('linked') }], trackers: [{ ...clickup, href: null }], repositories: [{ key: 'shop', name: 'acme/web-shop', forge: 'gitlab', projects: [], yours: true }, { key: 'pay', name: 'acme/payroll', forge: 'gitlab', projects: [], yours: false }], ...extra });
const known = (key, name) => ({ name, choice: { key } });

test('someone who only gives tasks chooses from what is there and is asked for no List', () => {
  const html = open(show(operator()));
  assert.match(html, /data-choice="key:shop"[\s\S]*Not in the list\? An administrator adds it\./);
  assert.doesNotMatch(html, /project-leave|project-own-account/);
  assert.equal(openStep(draft({ repository: known('shop', 'acme/web-shop') }), operator()), 'finish');
});

test('a developer is asked for their own GitLab account before they can add what they maintain', () => {
  const unlinked = operator({ forges: [{ ...gitlab, href: null, accounts: [], you: at('unlinked', { oauth: true }) }] });
  assert.match(open(show(unlinked)), /data-choice="key:shop"[\s\S]*Link your own GitLab account, and the repositories you maintain there show up too\.[\s\S]*data-action="project-own-account"[^>]*data-oauth="1"/);
  assert.match(open(show({ ...unlinked, repositories: [] })), /Link your own GitLab account, and choose from the repositories you maintain there\.[\s\S]*project-own-account/);
  const again = open(show(operator({ forges: [{ ...gitlab, href: null, accounts: [], you: at('relink', { text: 'The token may not read projects.' }) }] })));
  assert.match(again, /Unfold cannot see what you maintain in GitLab[\s\S]*The token may not read projects\.[\s\S]*Link GitLab again/);
  assert.match(open(show(operator({ forges: [{ ...gitlab, href: null, accounts: [], you: at('unread', { text: 'GitLab did not answer.' }) }] }))), /GitLab did not answer[\s\S]*project-look/);
});

test('a linked developer who maintains nothing reads that, with no failure and nothing to repair', () => {
  const nothing = operator({ forges: [{ ...gitlab, href: null, accounts: [], you: at('nothing') }] });
  for (const options of [nothing, { ...nothing, repositories: [] }]) {
    const html = open(show(options));
    assert.match(html, /You maintain no repository in GitLab\. A Maintainer of the code or an administrator adds it\.[\s\S]*project-look/);
    assert.doesNotMatch(html, /callout|project-own-account/);
  }
});

test('a Maintainer chooses a List for the repositories they maintain, and for no other', () => {
  assert.match(open(show(maintainer(), {}, { reached })), /Not in the list\? You and unfold-acme both need to be Maintainer of it in GitLab\.[\s\S]*project-look/);
  assert.equal(openStep(draft({ repository: code }), maintainer()), 'tasks');
  assert.equal(openStep(draft({ repository: known('shop', 'acme/web-shop') }), maintainer()), 'tasks');
  assert.equal(openStep(draft({ repository: known('pay', 'acme/payroll') }), maintainer()), 'finish');
  assert.equal(openStep(draft({ repository: code }), maintainer({ trackers: [{ ...clickup, href: null, accounts: [] }] })), 'finish', 'no tracker is connected');
  const moved = withOnlyChoices(draft({ repository: known('pay', 'acme/payroll'), tasks: 'list', list }), maintainer());
  assert.deepEqual([moved.tasks, moved.list], ['', null], 'a List chosen for another repository does not come along');
  assert.match(addToProjectMarkup({ options: maintainer({ trackers: [{ ...clickup, href: null, accounts: [] }] }), picker: freshPicker(''), reached: {}, query: '' }, 'tasks'), /An administrator connects it once/);
});

test('someone who cannot repair a connection is told who can', () => {
  const html = open(show(operator({ forges: [{ ...gitlab, href: null, accounts: [], state: 'broken' }] })));
  assert.match(html, /Unfold can no longer reach GitLab[\s\S]*An administrator repairs it/);
  assert.doesNotMatch(html, /Repair GitLab/);
});

test('what has one answer is filled in, and with a List only a Team with a spend cap is offered', () => {
  assert.equal(withOnlyChoices(draft(), connected).team, 'silver');
  const two = { ...connected, teams: [...connected.teams, { id: 'gold', spendCap: null }] };
  assert.equal(withOnlyChoices(draft(), two).team, '');
  assert.equal(withOnlyChoices(draft({ list }), two).team, 'silver');
  assert.equal(withOnlyChoices(draft({ team: 'gone' }), two).team, '');
  assert.match(open(show({ ...connected, teams: [{ id: 'gold', spendCap: null }] }, { repository: code, tasks: 'list', list })), /No Team has a spending limit yet/);
});

test('a new project shares the Team that takes the most Lists, and says with which projects', () => {
  const several = { ...connected, teams: [{ id: 'docs', spendCap: cap, lists: 0, projects: [] }, { id: 'gold', spendCap: cap, lists: 1, projects: ['Shop'] }, { id: 'silver', spendCap: cap, lists: 2, projects: ['Website', 'Portal'] }] };
  const filled = { repository: code, tasks: 'list', list };
  assert.equal(withOnlyChoices(draft(filled), several).team, 'silver');
  assert.equal(withOnlyChoices(draft({ ...filled, team: 'gold' }), several).team, 'gold');
  const html = open(show(several, withOnlyChoices(draft(filled), several)));
  assert.match(html, /<option value="silver" selected>/);
  assert.match(html, /It also works on Website and Portal, within the same limit\./);
  assert.doesNotMatch(html, /Choose a Team/);
  const unproven = { ...several, teams: several.teams.map(team => ({ ...team, lists: 0 })) };
  assert.equal(withOnlyChoices(draft(filled), unproven).team, '');
});

test('a repository or List added from the screen goes to the installation’s own Tenant', () => {
  const tenants = { ...connected, tenants: ['default', 'north'] };
  assert.deepEqual(tenantsFor(draft({ repository: code }), tenants), ['default']);
  assert.deepEqual(tenantsFor(draft({ repository: { name: 'acme/shop', choice: { key: 'shop' } } }), tenants), ['default', 'north']);
});

test('the project is named after its repository and sent as one request', () => {
  assert.equal(nameFrom('acme/tools/web-shop_v2'), 'Web shop v2');
  const ready = draft({ repository: code, tasks: 'list', list, name: ' Web shop ', team: 'silver', tenant: 'default' });
  assert.equal(canCreate(ready, connected), true);
  assert.equal(canCreate({ ...ready, name: ' ' }, connected), false);
  assert.equal(canCreate({ ...ready, team: '' }, connected), false);
  assert.deepEqual(setupBody(ready), { name: 'Web shop', team: 'silver', tenant: 'default', repository: code.choice, list });
  assert.equal('list' in setupBody(draft({ repository: code, name: 'Web shop' })), false);
});

test('whoever may not make a project reads who can, and gets nothing to press', () => {
  for (const html of [show({ ...empty, tenants: [] }), show(null, {}, { denied: 'You are not in a Team yet.' })]) {
    assert.match(html, /You cannot make a project/);
    assert.doesNotMatch(html, /<button|<a /);
  }
  assert.match(show(null, {}, { error: 'Unfold did not answer.' }), /Unfold did not answer\.[\s\S]*project-reload/);
});

test('names from a forge, a tracker or a person never become markup', () => {
  const bad = '<img src=x>';
  const options = { ...connected, repositories: [{ key: bad, name: bad, forge: 'gitlab', projects: [bad] }] };
  const pages = [
    show(options, {}, { reached: { g1: { repositories: [{ repository: `${bad}/x`, canWrite: true }] } }, query: bad }),
    show(options, { repository: { name: bad, choice: { key: bad } }, tasks: 'list', list: { ...list, name: bad }, name: bad }, { problem: bad }),
    addToProjectMarkup({ options, error: '', problem: bad, reached, query: '', picker: freshPicker('c1'), busy: '', busySince: 0 }, 'code'),
  ];
  for (const html of pages) assert.doesNotMatch(html, /<img/);
});
