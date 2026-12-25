import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answeredGuides, guidesMarkup, helpAnswer, helpBody, helpFacts, searchGuides, suggestGuides } from '../public/help.js';
import { guideGroups, findGuide } from '../public/core/guides.js';
import { setTrackers } from '../public/core/tracker-registry.js';

const context = (extra = {}) => ({ demo: false, admin: true, acts: true, starts: true, hasTasks: true, readsReports: true, tracker: 'Linear', handOver: 'button', ...extra });
const entry = (id, state, extra = {}) => ({ id: String(id), title: `Task ${id}`, state, updatedAt: '2026-12-25T00:00:00Z', ...extra });
const nowData = (extra = {}) => ({
  demo: false,
  waiting: [
    entry(1, 'needs_human', { question: { text: 'Which price list is right?' } }),
    entry(2, 'needs_human', { needsHumanReason: 'stuck' }),
    entry(3, 'awaiting_review', { pullRequestUrl: 'https://forge.test/acme/shop/pulls/3', ci: { state: 'success' } }),
    entry(4, 'proposed', { sourceTitle: 'Task 3' }),
  ],
  active: [entry(5, 'leased', { spentUsd: 1.5 }), entry(6, 'queued')],
  running: [{ id: '50', workItemId: '5', role: 'builder' }],
  refused: [], recent: [], errors: {},
  ...extra,
});
const facts = (input = {}) => helpFacts({ now: nowData(), ...input });
const ids = guides => guides.map(guide => guide.id);

test('Help puts every Work Item in one list and knows the one on screen', () => {
  const seen = facts({ path: 'work/1' });
  assert.deepEqual([seen.questions, seen.stopped, seen.reviews, seen.proposed, seen.working, seen.queued].map(ids), [['1'], ['2'], ['3'], ['4'], ['5'], ['6']]);
  assert.equal(seen.item.situation, 'question');
  assert.equal(facts({ path: 'work/5' }).item.situation, 'working');
  assert.equal(facts({ path: 'work/9', detail: entry(9, 'done') }).item.situation, 'closed');
  assert.equal(facts({ path: 'now' }).item, null);
  assert.equal(helpFacts({ now: null }).known, false);
});

test('the first question is the one this moment raises', () => {
  const first = (path, input) => suggestGuides(path, facts({ path, ...input }), context())[0].id;
  assert.equal(first('work/1'), 'answer');
  assert.equal(first('work/2'), 'stopped');
  assert.equal(first('work/3'), 'review');
  assert.equal(first('work/4'), 'proposals');
  assert.equal(first('work/5'), 'follow');
  assert.equal(first('tasks'), 'give-task');
  assert.equal(first('settings/accounts'), 'notify');
  assert.equal(first('now'), 'answer');
  assert.equal(first('now', { now: nowData({ waiting: [], active: [], running: [] }) }), 'start-work', 'with nothing waiting, the next step is new work');
  const moving = facts({ now: nowData({ waiting: [], active: [entry(6, 'queued')], running: [] }) });
  assert.deepEqual(ids(suggestGuides('now', moving, context())), ['follow', 'notify', 'start-work'], 'somebody whose tasks are on their way wants to know how they go, and need not watch');
  assert.deepEqual(helpAnswer('follow', moving).rows.map(row => row.detail), ['It waits for an agent.']);
});

test('Help never offers a question the person cannot act on, and never more than three at a time', () => {
  const viewer = context({ acts: false, admin: false, starts: false });
  for (const path of ['now', 'tasks', 'work/1', 'work/2', 'work/3', 'proposed', 'projects', 'nowhere']) {
    const offered = suggestGuides(path, facts({ path }), viewer);
    assert(offered.length > 0 && offered.length <= 3, path);
    assert(offered.every(guide => findGuide(guide.id, viewer)), path);
  }
});

test('a question somebody chose goes first', () => {
  assert.deepEqual(ids(suggestGuides('tasks', facts(), context(), 'costs'))[0], 'costs');
});

test('search understands how people ask, in English and in Dutch', () => {
  const best = typed => searchGuides(typed, context())[0]?.id;
  const asked = {
    'how do i stop': 'stop', 'hoe stop ik het': 'stop', 'approve pull request': 'review', beoordelen: 'review', stuck: 'stopped', vastgelopen: 'stopped',
    'taak geven': 'give-task', kosten: 'costs', 'what does it cost': 'costs', melding: 'notify', slack: 'notify', 'vs code': 'editor',
    veilig: 'live-code', 'antwoord geven op een vraag': 'answer', bug: 'report', 'gitlab koppelen': 'connect', 'get started': 'connect',
  };
  for (const [typed, id] of Object.entries(asked)) assert.equal(best(typed), id, typed);
  assert.deepEqual(searchGuides('chocolate cake', context()), []);
  assert.deepEqual(searchGuides('   ', context()), []);
  assert.equal(searchGuides('connect', context({ acts: false })).some(guide => guide.id === 'connect'), false);
});

test('every guide answers from the person’s own work or offers the thing to press', () => {
  const all = guideGroups.flatMap(group => group.guides);
  assert.deepEqual([...answeredGuides].sort(), ids(all).sort());
  for (const { id } of all) for (const known of [facts(), helpFacts({ now: null }), facts({ now: nowData({ waiting: [], active: [], running: [] }) })]) assert.doesNotThrow(() => helpAnswer(id, known), id);
});

test('an answer holds the person’s own work, with what can be done about it now', () => {
  const question = helpAnswer('answer', facts());
  assert.equal(question.count, 1);
  assert.equal(question.rows[0].detail, 'Which price list is right?');
  assert.equal(question.rows[0].actions[0].href, '#work/1?answer=open');
  assert.equal(helpAnswer('answer', facts({ now: nowData({ waiting: [] }) })).note, 'No agent has a question for you now.');
  assert.deepEqual([helpAnswer('answer', helpFacts({ now: null })).note, helpAnswer('answer', helpFacts({ now: null })).rows], [undefined, undefined], 'before the first read Help claims nothing');
  assert.equal(helpAnswer('review', facts()).rows[0].actions[0].href, 'https://forge.test/acme/shop/pulls/3');
  assert.equal(helpAnswer('follow', facts()).rows[0].detail, 'The builder is working on it.');
  assert.equal(helpAnswer('stop', facts()).count, 2);
});

const source = { id: 'shop', name: 'Shop', provider: 'linear', repositoryId: 'acme/shop' };
const task = (id, extra = {}) => ({ id: String(id), provider: 'linear', title: `Task ${id}`, status: 'open', labels: [], description: 'Change the price. Acceptance: the total is right.', ...extra });
const withTasks = (tasks, extra = {}) => facts({ startTasks: { sources: [source], connections: null, lists: new Map([['shop', { tasks, ...extra }]]) } });

test('giving a task away starts with the person’s own tasks that say when they are done', () => {
  const answer = helpAnswer('give-task', withTasks([task(10, { description: 'Make it nicer.' }), task(11), task(12, { labels: [{ name: 'ready' }] }), task(13, { description: '' }), task(14, { status: 'done' })]));
  assert.deepEqual(answer.rows.map(row => [row.title, row.detail]), [['Task 12', 'Marked ready, and it says when it is done.'], ['Task 11', 'It says when it is done.']]);
  assert.equal(answer.rows[0].actions[0].href, '#tasks?source=shop&task=12');
});

test('a task that starts by assigning it opens where that happens', t => {
  setTrackers([{ name: 'clickup', label: 'ClickUp' }]);
  t.after(() => setTrackers([]));
  const held = { ...source, provider: 'clickup', executionOwner: 'ploeg', held: { member: 'Ploeg', binding: { team: 'web', state: 'active' } }, ploeg: { target: { forge: 'gitlab', owner: 'acme', repo: 'shop' } } };
  const startTasks = { sources: [held], connections: null, lists: new Map([['shop', { tasks: [task(11, { provider: 'clickup', url: 'https://tracker.test/t/11' })] }]]) };
  const [action] = helpAnswer('give-task', facts({ startTasks })).rows[0].actions;
  assert.deepEqual([action.label, action.href, action.external], ['Assign in ClickUp', 'https://tracker.test/t/11', true]);
});

test('when no task is clear enough, Help says what one needs, and says nothing about tasks it could not read', () => {
  const vague = task(10, { description: 'Make it nicer.' });
  assert.match(helpAnswer('give-task', withTasks([vague, { ...vague, id: '11' }])).note, /^None of the 2 tasks agents can take says when it is done\. Add that to a small one first/);
  assert.match(helpAnswer('give-task', withTasks([vague])).note, /^The task agents can take does not say when it is done\./);
  const titles = Array.from({ length: 3 }, (_, index) => task(20 + index, { titleOnly: true, description: '' }));
  assert.match(helpAnswer('give-task', withTasks([vague, { ...vague, id: '11' }, ...titles])).note, /^None of the first 2 tasks says when it is done\./);
  for (const unread of [facts(), withTasks([], { error: 'The tracker did not answer.' }), withTasks([task(10, { titleOnly: true, description: '' })])]) {
    assert.equal(helpAnswer('give-task', unread).note, '');
    assert.deepEqual(helpAnswer('give-task', unread).actions.map(action => action.href), ['#tasks']);
  }
});

const untouched = { waiting: [], active: [], running: [] };
const beforeWork = firstStep => facts({ now: nowData(untouched), firstStep });

test('before any work Help starts with the one step that is left, on every page', () => {
  const nothing = beforeWork({ stage: 'connect', offered: false, manage: true });
  for (const path of ['now', 'tasks', 'work', 'runs', 'insights', 'settings/connections/gitlab']) assert.deepEqual(ids(suggestGuides(path, nothing, context())), ['connect', 'live-code', 'costs'], path);
  assert.equal(suggestGuides('settings/notifications', nothing, context())[0].id, 'notify', 'a page about somebody’s own settings keeps its questions');
  assert.match(helpBody({ typed: '', path: 'tasks', open: null, context: context(), facts: nothing, on: () => false }).html, />For you now</);
  const project = { id: 'cp-1', name: 'Bakery', title: 'Get shop ready for agents', text: 'It has no guide yet.' };
  const [row] = helpAnswer('connect', beforeWork({ stage: 'project', ...project })).rows;
  assert.deepEqual([row.title, row.detail, row.actions[0].href], [project.title, project.text, '#projects/cp-1']);
  assert.equal(suggestGuides('now', beforeWork({ stage: 'task', ...project }), context())[0].id, 'give-task', 'a List that takes tasks waits for the first one');
});

test('somebody who cannot connect anything gets a message to send instead of a button that leads nowhere', () => {
  const offers = step => helpAnswer('connect', beforeWork(step)).actions.map(action => action.action ?? action.href);
  assert.deepEqual(offers({ stage: 'connect', offered: false, manage: false }), ['help-copy-request']);
  assert.deepEqual(offers({ stage: 'connect', offered: true, manage: false }), ['#projects/new']);
  assert.deepEqual(offers({ stage: 'connect', offered: false, manage: true }), ['#projects/new']);
  assert.deepEqual(offers(null), ['#projects/new']);
});

test('once an agent did something, the first step no longer counts', () => {
  assert.equal(facts({ firstStep: { stage: 'connect', offered: false, manage: true } }).firstStep, null);
  assert.equal(helpFacts({ now: nowData({ ...untouched, errors: { recent: 'Ploeg did not answer.' } }), firstStep: { stage: 'connect', offered: false, manage: true } }).firstStep, null, 'a list Unfold could not read is not an empty one');
});

test('Help names the account to assign a task to', () => {
  const note = accounts => helpAnswer('give-task', facts({ accounts })).note;
  assert.equal(note([{ list: 'Bakery', member: 'Ploeg' }]), 'In **Bakery** that account is **Ploeg**.');
  assert.equal(note([{ list: 'Bakery', member: 'Ploeg' }, { list: 'Till', member: 'Ploeg' }, { list: 'App', member: 'Bot' }]), 'In **Bakery** and **Till** that account is **Ploeg**. In **App** that account is **Bot**.');
  assert.deepEqual(helpAnswer('give-task', facts({ accounts: [{ list: 'Bakery', member: 'Ploeg' }] })).actions, [], 'the Tasks page shows nothing to somebody who cannot read the List');
});

test('an administrator hears in Help who waits for an answer to a report', () => {
  const next = [{ id: 'r1', title: 'Approve does nothing', reporter: 'Sam', mine: false }, { id: 'r2', title: 'A button for this', reporter: 'Alex', mine: true }];
  const quiet = nowData({ waiting: [], active: [], running: [] });
  const waits = facts({ now: quiet, reports: { waiting: 5, next } });
  assert.equal(suggestGuides('now', waits, context())[0].id, 'reports');
  assert.equal(suggestGuides('reports', facts({ now: quiet }), context())[0].id, 'reports');
  assert(!ids(suggestGuides('reports', waits, context({ readsReports: false }))).includes('reports'), 'where a tracker takes reports nobody is sent to an empty page');
  const answer = helpAnswer('reports', waits);
  assert.deepEqual([answer.count, answer.more.label, answer.rows.map(row => row.detail)], [5, '3 more', ['Sam waits for an answer.', 'You reported this.']]);
  assert.equal(answer.rows[0].actions[0].href, '#reports/r1');
  assert.equal(helpAnswer('reports', facts()).note, 'Nobody waits for an answer now.');
});

test('on the page of a Work Item the answer is about that Work Item, and presses only what is there', () => {
  const there = facts({ path: 'work/1' });
  assert.equal(helpAnswer('answer', there, () => false).actions.length, 0);
  const answer = helpAnswer('answer', there, selector => selector === '[data-action="work-answer-open"]');
  assert.equal(answer.note, 'The agent asks: “Which price list is right?”');
  assert.deepEqual(answer.actions.map(action => action.label), ['Answer']);
  assert.match(helpAnswer('costs', facts({ path: 'work/5' })).note, /^This Work Item cost US\$\s1,50 so far\./);
});

test('a link that is not safe to open is left out', () => {
  const unsafe = facts({ now: nowData({ waiting: [entry(3, 'awaiting_review', { pullRequestUrl: 'javascript:alert(1)' })] }), path: 'work/3' });
  assert.deepEqual(helpAnswer('review', unsafe, () => false).actions, []);
  assert.doesNotMatch(helpBody({ typed: '', path: 'work/3', open: null, context: context(), facts: unsafe, on: () => false }).html, /javascript:/);
});

test('the week’s spend is said only when it is known, and a demo says that it costs nothing', () => {
  const week = (usd, runs = 4) => ({ totals: { spend: { settledUsd: usd }, runs: { finished: runs, failed: 0 } } });
  assert.match(helpAnswer('costs', facts({ summary: week(12.5) })).note, /The last 7 days cost US\$\s12,50 for 4 Runs\./);
  assert.equal(helpAnswer('costs', facts({ summary: week(undefined) })).note, 'The cost of the last 7 days is not reported for 4 Runs.');
  assert.equal(helpAnswer('costs', facts()).note, '');
  assert.equal(helpAnswer('costs', facts({ now: nowData({ demo: true }) })).note, 'The demo calls no models, so it costs nothing.');
});

test('when no work can start, that is the answer to why a task did not start', () => {
  assert.match(helpAnswer('not-started', facts({ signal: 'down' })).note, /^New work cannot start right now\./);
});

test('the panel unfolds the likeliest answer, respects a fold and escapes what comes from outside', () => {
  const body = (extra = {}) => helpBody({ typed: '', path: 'now', open: null, context: context(), facts: facts(), on: () => false, ...extra });
  assert.equal(body().html.match(/ open>/g).length, 1);
  assert.match(body().html, /id="help-answer"[^>]* open>/);
  assert.doesNotMatch(body({ open: '' }).html, / open>/);
  const hostile = facts({ now: nowData({ waiting: [entry(1, 'needs_human', { title: '<img src=x>', question: { text: '<script>x</script>' } })] }) });
  assert.doesNotMatch(body({ facts: hostile }).html, /<img|<script/);
  const missed = body({ typed: '<b>cake</b>' });
  assert.deepEqual(missed.guides, []);
  assert.match(missed.html, /There is no answer for “&lt;b&gt;cake&lt;\/b&gt;” yet\./);
  assert.match(missed.html, /data-action="help-ask"/);
});

test('the Help page lists each question once and unfolds the one its address names', () => {
  const html = guidesMarkup({ open: 'review', context: context(), facts: facts() });
  const all = guideGroups.flatMap(group => group.guides);
  assert.equal(html.match(/<details /g).length, all.length);
  assert.match(html, /id="how-review"[^>]* open>/);
  assert.equal(html.match(/ open>/g).length, 1);
  assert.equal(html.match(/data-action="guide-start"/g).length, all.length);
  assert.doesNotMatch(guidesMarkup({ typed: 'cost', context: context(), facts: facts() }), /guide-group/);
});
