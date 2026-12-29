import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linksCard, nextCard, nextStep, unfinishedCard } from '../public/core/project-links.js';

const project = extra => ({ id: 'cp-0123456789ab', name: 'Web shop', team: 'silver', isDefault: false, ...extra });
const repository = (state, extra) => ({ key: 'shop', name: 'acme/shop', state, reason: '', workItemId: '', pullRequestUrl: '', ...extra });
const list = (state, extra) => ({ id: '777', name: 'Sprint 12', member: 'Unfold Bot', state, reason: '', fix: '', ...extra });
const team = { id: 'silver', spendCap: { usd: 20, period: 'day' }, guideUsd: 2 };
const links = extra => ({ unread: false, manage: true, team, repositories: [repository('ready')], lists: [], ...extra });
const step = (linked, detail = {}, mayStart = true) => nextStep({ detail: { project: project(), mayEdit: true, started: 0, ...detail }, links: links(linked), mayStart });

test('a project asks for one thing at a time, from its code to its first task', () => {
  assert.equal(step({ repositories: [] }).title, 'Choose the code');
  assert.match(step({ repositories: [repository('needs_guide')] }).actions, /data-action="project-guide" data-repository="shop" data-usd="20" data-period="day" data-guide-usd="2"/);
  assert.match(step({ repositories: [repository('preparing', { workItemId: '41' })] }).actions, /#work\/41/);
  assert.match(step({ repositories: [repository('review', { pullRequestUrl: 'https://git.example.test/pulls/4' })] }).actions, /https:\/\/git\.example\.test\/pulls\/4/);
  assert.match(step({ lists: [list('waiting')] }).actions, /project-link-lists/);
  assert.match(step({ lists: [list('works')] }).text, /Assign a task in Sprint 12 to Unfold Bot/);
  assert.match(step({}).actions, /data-action="start-work"/);
  assert.equal(step({}, { started: 1 }), null, 'a project that runs has nothing to do');
});

test('the guide costs money, so its step names the most it can cost and is offered only to who may spend it', () => {
  const needs = extra => step({ repositories: [repository('needs_guide')], ...extra });
  assert.match(needs({}).text, /costs at most USD 2\.00/);
  assert.equal(needs({ manage: false }).actions, undefined);
  assert.match(needs({ manage: false, own: null }).text, /An administrator lets an agent write it\.$/);
  assert.match(needs({ manage: false, own: { provider: 'gitlab', oauth: false, state: 'linked', text: '' } }).text, /An administrator, or a Maintainer of the code in GitLab, lets/);
  const unlinked = needs({ manage: false, own: { provider: 'gitlab', oauth: false, state: 'unlinked', text: '' } });
  assert.match(`${unlinked.text} ${unlinked.actions}`, /Do you maintain this code\? Link your own GitLab account[\s\S]*data-action="project-own-account"/);
  assert.match(needs({ team: null }).actions, /project-edit/);
  assert.equal(needs({ team: { id: 'silver', spendCap: null } }).actions, undefined, 'without a cap nobody can say what it costs');
});

test('someone who may not change what a project is connected to sees no control that is refused, and how they could', () => {
  const at = state => ({ provider: 'gitlab', oauth: false, state, text: state === 'unread' ? 'GitLab did not answer.' : '' });
  const card = (own, linked = {}) => linksCard(project(), links({ manage: false, own, repositories: [repository('ready'), repository('ready', { key: 'api', name: 'acme/api' })], lists: [list('works')], ...linked }), true);
  assert.doesNotMatch(card(at('linked')), /project-repository-remove|project-list-remove|\/code"|project-own-account/);
  assert.match(card(at('linked')), /An administrator, or a Maintainer of the code in GitLab, changes this\./);
  assert.match(card(null), /An administrator changes this\./);
  assert.match(card(at('unlinked')), /project-own-account/);
  assert.doesNotMatch(card(at('unlinked'), { lists: [list('waiting')] }), /project-own-account/, 'the next step asks already');
  assert.match(card(at('unlinked'), { lists: [] }), /\/code"/, 'without a List an operator chooses from the repositories that are there');
  assert.match(step({ manage: false, own: at('unlinked'), lists: [list('waiting')] }).actions, /project-own-account/);
  assert.match(step({ manage: false, own: at('linked'), lists: [list('waiting')] }).actions, /start-work/, 'they can still start work themselves');
  const unread = step({ manage: false, own: at('unread'), repositories: [repository('needs_guide')] });
  assert.match(`${unread.text} ${unread.actions}`, /GitLab did not answer\.[\s\S]*project-check/);
});

test('what broke comes before work, and nothing is guessed when Ploeg does not answer', () => {
  assert.match(step({ lists: [list('stopped', { reason: 'ClickUp refused the token.' })] }, { started: 3 }).title, /Sprint 12/);
  assert.match(step({ unread: true }).title, /cannot see where this project stands/);
  assert.equal(nextCard({ detail: {}, links: null }, '', 0), '');
});

test('a forge that does not answer is named, says that nothing changed, and asks nobody to do anything on Now', () => {
  const silent = { repositories: [repository('unread', { forge: 'gitlab' })], lists: [list('waiting')] };
  assert.equal(step(silent).title, 'GitLab does not answer');
  assert.match(step(silent).text, /cannot see right now whether agents can work in acme\/shop\. Nothing changed/);
  assert.match(step(silent).actions, /project-check/);
  assert.match(linksCard(project(), links(silent), true), /Not checked/);
  assert.equal(unfinishedCard({ projects: [{ project: project(), mayEdit: true, started: 0, links: links(silent) }] }), '');
});

test('a repository whose account stopped working sends an administrator to Connections and asks anyone else to get one', () => {
  const lost = extra => step({ repositories: [repository('disconnected')], lists: [list('works')], ...extra }, { started: 3 });
  assert.match(lost({}).title, /no longer get into acme\/shop/);
  assert.match(lost({}).actions, /href="#settings\/connections"/);
  assert.match(lost({ manage: false }).text, /Ask an administrator/);
  assert.doesNotMatch(lost({ manage: false }).actions, /#settings/);
  assert.match(linksCard(project(), links({ repositories: [repository('disconnected')] }), false), /Disconnected/);
});

test('while a step runs its button makes way for what Unfold waits for', () => {
  const model = { detail: { project: project(), mayEdit: true, started: 0 }, links: links({ lists: [list('waiting')] }), mayStart: true };
  assert.match(nextCard(model, '', 0), /project-link-lists/);
  const busy = nextCard(model, 'lists', Date.now());
  assert.match(busy, /Unfold links the List to the Team\./);
  assert.doesNotMatch(busy, /<button/);
});

test('the card names the code, the Lists and the Team with how each fares, and only who may gets a way to change them', () => {
  const linked = links({ repositories: [repository('ready'), repository('needs_guide', { key: 'docs', name: 'acme/docs' })], lists: [list('works')] });
  const mine = linksCard(project(), linked, true);
  assert.match(mine, /acme\/shop[\s\S]*Ready[\s\S]*acme\/docs[\s\S]*Needs a guide[\s\S]*Sprint 12[\s\S]*Works[\s\S]*silver[\s\S]*At most /);
  assert.doesNotMatch(mine, /Take acme\/shop off/, 'the Lists send their tasks to the first repository');
  assert.match(mine, /Take acme\/docs off this project[\s\S]*Take Sprint 12 off this project/);
  assert.doesNotMatch(linksCard(project(), linked, false), /<button|href=/);
  const operator = linksCard(project(), { ...linked, manage: false }, true);
  assert.doesNotMatch(operator, /project-list-remove|\/tasks"/, 'only an administrator binds Lists');
  assert.match(linksCard(project(), null, true), /skeleton/);
});

test('with more repositories the card says where a task goes and which tag sends it elsewhere', () => {
  const both = [repository('ready'), repository('ready', { key: 'acme-till', name: 'acme/till' })];
  const card = linksCard(project(), links({ repositories: both, lists: [list('works')] }), false);
  assert.match(card, /A task goes to acme\/shop\.[\s\S]*<code>repo\/acme-till<\/code> for acme\/till/);
  assert.doesNotMatch(card, /repo\/shop/);
  assert.doesNotMatch(linksCard(project(), links({ lists: [list('works')] }), false), /repo\//, 'one repository leaves nothing to choose');
  assert.match(linksCard(project(), links({ lists: [list('works')] }), false), /Assign a task to [^<]+ to start an agent\./, 'who to assign to stays on the page after the first task');
  assert.doesNotMatch(linksCard(project(), links({ lists: [list('stopped')] }), false), /Assign a task to/, 'a List that stopped starts nothing');
  assert.doesNotMatch(linksCard(project(), links({ repositories: both }), false), /repo\//, 'without a List no task comes in');
});

test('names from a forge or tracker never become markup', () => {
  const bad = '<img src=x>';
  const linked = links({ repositories: [repository('needs_guide', { name: bad })], lists: [list('stopped', { name: bad, reason: bad, fix: bad })] });
  assert.doesNotMatch(linksCard(project({ team: bad }), linked, true) + nextCard({ detail: { project: project(), mayEdit: true, started: 0 }, links: linked }, '', 0), /<img/);
});

test('Now names the one thing left in a project the person set going, and nothing an agent or a reviewer does', () => {
  const unfinished = (linked, extra) => ({ project: project(extra), mayEdit: true, started: 0, links: links(linked) });
  const card = (...projects) => unfinishedCard({ projects }, { mayStart: true });
  const waiting = card(unfinished({ lists: [list('waiting')] }));
  assert.match(waiting, /Continue with your project[\s\S]*Start taking tasks from Sprint 12[\s\S]*Web shop[\s\S]*href="#projects\/cp-0123456789ab"/);
  assert.match(waiting, /aria-label="Continue with Web shop: Start taking tasks from Sprint 12"/);
  assert.match(card(unfinished({ repositories: [repository('needs_guide')] }), unfinished({}, { name: 'Docs' })), /Continue with your projects[\s\S]*Get acme\/shop ready for agents[\s\S]*Start the first work[\s\S]*Docs/);
  for (const state of ['preparing', 'review', 'stopped']) assert.equal(card(unfinished({ repositories: [repository(state, { workItemId: '41', pullRequestUrl: 'https://git.example.test/pulls/4' })] })), '', state);
  assert.equal(card(unfinished({ unread: true })), '');
  assert.equal(card(unfinished({ repositories: [repository('not_ready', { reason: 'No AGENTS.md' })] })), '', 'checking again is nothing to come back for');
  assert.equal(unfinishedCard(null), '');
  assert.match(card(unfinished({}, { name: '<b>' })), /&lt;b&gt;/);
});

test('the page says whose tasks the agent of the project does', () => {
  const card = lists => linksCard(project({ agent: 'acp/opencode' }), links({ lists }), true);
  assert.match(card([]), /Work here is done by OpenCode</);
  assert.match(card([list('works', { agent: 'acp/opencode' }), list('waiting')]), /Work here is done by OpenCode</);
  assert.match(card([list('works', { agent: '' })]), /Work you start here is done by OpenCode\. Tasks from a List go to the Team’s own agent\./);
  const several = lists => linksCard(project({ agent: '', versions: ['acp/opencode'] }), links({ lists }), true);
  assert.match(several([list('works', { agent: '', versions: ['acp/opencode'] })]), /Work here is built by the Team’s own agent and OpenCode, each in a pull request of its own</);
  assert.match(several([list('works', { agent: '', versions: [] })]), /Tasks from a List go to the Team’s own agent\./);
  assert.doesNotMatch(linksCard(project(), links({}), true), /is done by/);
});

test('whoever may change what a project is connected to chooses whether commits link to Unfold, for a repository added on screen', () => {
  const card = (extra, sessionLinks) => linksCard(project(), links({ repositories: [repository('ready', { sessionLinks })], ...extra }), true);
  assert.match(card({}, false), /name="session-links" value="shop"(?![^>]* checked)[^>]*>[\s\S]*Everyone who can read the repository sees that address/);
  assert.match(card({}, true), /name="session-links"[^>]* checked/);
  assert.doesNotMatch(card({}, null), /session-links/, 'the configuration decides');
  assert.doesNotMatch(card({ manage: false }, true), /session-links/);
});
