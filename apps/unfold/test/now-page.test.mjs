import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nowPage } from '../public/screens/now/page.js';
import { byId, words } from './markup-support.mjs';
import { snoozeFingerprint, snoozeKey } from '../public/core/snoozes.js';
import { loopCounts, shownIds } from '../public/screens/now/reading.js';
import { firstRows } from '../public/screens/now/rows.js';

const now = Date.parse('2026-12-20T10:00:00Z');
const ago = minutes => new Date(now - minutes * 60_000).toISOString();
const target = { forge: 'forgejo', owner: 'acme', repo: 'shop', baseBranch: 'main' };
const shift = closeReason => ({ round: 2, closeReason, budgetUsd: 3, spentUsd: 1.5, reservedUsd: 0, closedAt: ago(60) });
const item = (id, state, extra = {}) => ({ id: String(id), team: 'delivery', state, title: `Work ${id}`, url: `https://tracker.test/tasks/${id}`, provider: 'vikunja', externalId: `VIK-${id}`, createdAt: ago(500), updatedAt: ago(Number(id)), target, closeReason: null, latestShift: shift(null), spentUsd: 1.5, pullRequestUrl: '', ...extra });
const review = (id, extra) => item(id, 'awaiting_review', { pullRequestUrl: `https://forge.test/acme/shop/pulls/${id}`, ...extra });
const stopped = (id, closeReason, extra) => item(id, 'needs_human', { closeReason, latestShift: shift(closeReason), ...extra });
const run = (id, workItemId, extra = {}) => ({ id: String(id), workItemId: String(workItemId), workItemTitle: `Work ${workItemId}`, team: 'delivery', role: 'builder', round: 1, state: 'running', startedAt: ago(5), authorizedUsd: 3, observedUsd: 0, reservedModels: [], usage: null, outcome: '', verdict: '', failureReason: '', ...extra });
const finished = (id, workItemId, minutes, outcome = 'pr_opened') => run(id, workItemId, { state: 'finished', finishedAt: ago(minutes), outcome });
const refused = { provider: 'vikunja', externalId: 'VIK-900', title: 'Task 900', team: 'delivery', board: 'Shop', code: 'label_missing', labels: [], allowedLabels: ['repo/shop'], reason: '', refusedAt: ago(30), url: 'https://tracker.test/tasks/900', link: 'task' };
const data = (extra = {}) => ({ demo: false, teams: ['delivery'], fetchedAt: ago(0), errors: {}, waiting: [], refused: [], active: [], running: [], recent: [], offCourse: [], ...extra });
const view = (extra, more = {}) => ({ data: data(extra), error: null, summary: { data: null, error: null }, ...more });
const draw = (extra, options = {}, more = {}) => nowPage(view(extra, more), { snoozes: [], canCancel: true, retryTogether: true, ...options }, now);
const rowOf = (html, id) => byId(html, `${id}-row`);
const titles = html => [...html.matchAll(/data-now-row[^>]*>([^<]+)</g)].map(match => match[1]);

test('the page opens with how many things wait, the number the Now badge shows', () => {
  const waiting = [review(1), stopped(2, 'run_stuck'), item(3, 'proposed')];
  const html = draw({ waiting, refused: [refused] });
  assert.match(html, /id="now-head-title">4 things wait for you</);
  assert.equal(loopCounts(view({ waiting, refused: [refused] })).needYou, 4);
  assert.match(draw({ waiting: [review(1)] }), />1 thing waits for you</);
  assert.match(draw({}), />Nothing waits for you<[\s\S]*No agent is at work\./);
});

test('what waits stands in the order a person deals with it, and the rest is counted by kind', () => {
  const question = stopped(9, 'question_for_person', { question: { text: 'Keep the old logo?', role: 'builder', typed: true } });
  const waiting = [item(1, 'proposed'), stopped(2, 'run_stuck'), review(3), review(4), review(5), review(6), question];
  const html = draw({ waiting, refused: [refused] });
  assert.deepEqual(titles(html), ['Work 9', 'Work 3', 'Work 4', 'Work 5', 'Work 6']);
  assert.match(words(html), /Show 3 more 1 stopped, 1 to approve and 1 could not start/);
  const all = draw({ waiting, refused: [refused] }, { showAll: true });
  assert.deepEqual(titles(all), ['Work 9', 'Work 3', 'Work 4', 'Work 5', 'Work 6', 'Work 2', 'Work 1', 'Task 900']);
  assert.match(all, new RegExp(`Show only the first ${firstRows}`));
  assert.equal(titles(draw({ waiting: waiting.slice(0, 6) })).length, 6, 'one row is never hidden behind a button of its own');
});

test('what the person handed off comes first within its kind, before urgent work', () => {
  const waiting = [review(1), review(2, { priority: 4 }), review(3)];
  const handed = [{ id: 7, at: ago(90), channel: 'browser', prepared: null, team: 'delivery', origin: { kind: 'task', sourceId: 's', sourceName: 'Shop', taskId: '3' }, workItem: waiting[2], note: '' }];
  const html = draw({ waiting }, { handed, openRow: 'w-3' });
  assert.deepEqual(titles(html), ['Work 3', 'Work 2', 'Work 1']);
  assert.match(rowOf(html, 'now-row-w-3'), /You handed off this from the browser\./);
});

test('every Work Item stands on the page once, whatever Ploeg also lists it under', () => {
  const waiting = [review(1), stopped(2, 'run_stuck')];
  const html = draw({
    waiting, running: [run(40, 5), run(41, 5), run(42, 2), run(43, 1)], active: [item(5, 'leased'), item(6, 'queued')], recent: [finished(31, 1, 20), finished(32, 5, 30), finished(33, 7, 40), finished(34, 7, 50, 'failed')],
  }, { handed: [{ id: 1, at: ago(5), channel: 'browser', prepared: null, team: 'delivery', origin: { kind: 'task', sourceId: 's', taskId: '1' }, workItem: waiting[0], note: '' }] });
  const found = titles(html);
  assert.deepEqual(found, ['Work 1', 'Work 2', 'Work 5', 'Work 6', 'Work 7']);
  assert.match(html, /1 agent is at work and 1 task waits for an agent\. You do not have to do anything for that\./);
});

test('a row says in one sentence what is needed and keeps the rest behind its arrow', () => {
  const waiting = [
    review(1, { change: 'Adds the total.', notDone: 'The e-mail is not written.' }),
    review(2, { pullRequest: { number: 2, mergeState: 'conflicted', baseBranch: 'main' } }),
    review(3, { ci: { state: 'pending', checks: [] } }),
    review(4, { pullRequest: { number: 4, agentVerdict: 'approve' } }),
  ];
  const closed = draw({ waiting });
  assert.match(rowOf(closed, 'now-row-w-1'), /Ready to review, but the agent did not finish everything\./);
  assert.match(rowOf(closed, 'now-row-w-2'), /cannot be merged yet: it conflicts with main\./);
  assert.match(rowOf(closed, 'now-row-w-3'), /The checks still run\./);
  assert.match(rowOf(closed, 'now-row-w-4'), /Ready to review\. An agent reviewer approved it\./);
  assert.doesNotMatch(closed, /Adds the total|Open in Vikunja|Round 2/);
  assert.match(closed, /aria-expanded="false" aria-label="More about “Work 1”"/);
  const open = draw({ waiting }, { openRow: 'w-1' });
  assert.match(open, /aria-expanded="true" aria-controls="now-row-w-1-row-more"/);
  for (const text of ['Adds the total.', 'The e-mail is not written.', 'Open in Vikunja', 'Round 2']) assert(open.includes(text), text);
});

test('only the first row has the button of the page', () => {
  const html = draw({ waiting: [review(1), review(2), stopped(3, 'run_stuck')] });
  assert.equal(html.match(/class="button primary/g).length, 1);
  assert.match(rowOf(html, 'now-row-w-1'), /class="button primary/);
});

test('work that stopped on one shared cause is one row that starts all of it again', () => {
  const waiting = [1, 2, 3].map(id => stopped(id, 'shared_budget_spent'));
  const html = draw({ waiting }, { openRow: 's-shared_budget_spent' });
  assert.match(html, />3 things wait for you</);
  assert.deepEqual(titles(html), ['3 Work Items stopped for the same reason', 'Work 1', 'Work 2', 'Work 3']);
  assert.deepEqual(titles(draw({ waiting })), ['3 Work Items stopped for the same reason'], 'the three stand in the row once it is open');
  assert.match(html, /data-action="retry-together"[^>]*data-ids="1 2 3"/);
  assert.match(html, /href="#work\/2"[^>]*>Work 2</);
});

test('no amount of money is on the page', () => {
  const html = draw({ waiting: [review(1), stopped(2, 'run_stuck')], running: [run(40, 5)], recent: [finished(33, 7, 40)] }, { openRow: 'w-1' });
  assert.doesNotMatch(html, /US\$|\$|spent|Spend/);
});

test('an agent off course comes first, with the way to say that it is fine', () => {
  const offCourse = [{ runId: '51', workItemId: '8', workItemTitle: 'Work 8', team: 'delivery', role: 'builder', round: 1, share: 0, told: { now: 0, later: 0, missed: 0 }, problems: [{ problem: 'repeat', title: 'Runs the same command again and again', ask: 'Look at what the command says.', reason: '', since: ago(6), wrote: '' }] }];
  const html = draw({ waiting: [review(1)], offCourse, running: [run(51, 8)] }, { openRow: 'c-51' });
  assert.deepEqual(titles(html), ['Work 8', 'Work 1']);
  assert.match(rowOf(html, 'now-row-c-51'), /Runs the same command again and again\. Look at what the command says\./);
  assert.match(html, /data-action="now-course-fine"/);
  assert.match(html, /Tell me next time/);
});

test('new work waits behind a button during a live refresh, and the count includes it', () => {
  const waiting = [review(1), review(2)];
  const html = draw({ waiting }, {}, { shown: shownIds(data({ waiting: [waiting[0]] })) });
  assert.match(html, />2 things wait for you</);
  assert.match(html, /Show 1 new Work Item/);
  assert.deepEqual(titles(html), ['Work 1']);
});

test('what could start next and what ended are folded until the person opens them', () => {
  const task = { provider: 'vikunja', id: '70', title: 'Next task', status: 'open', description: 'Done when it works', labels: [{ name: 'ready' }], priority: 0 };
  const start = { queue: [{ task, sourceId: 's', position: 0, readiness: { state: 'ready', label: 'Marked ready', tone: 'success', facts: [] }, blocker: '' }], sources: [{ id: 's', name: 'List 901500000001', provider: 'vikunja' }, { id: 't', name: 'Shop', provider: 'vikunja' }], room: { used: 4, size: 4, full: true } };
  const input = { recent: [finished(33, 7, 40)] };
  const closed = draw(input, { start });
  assert.match(closed, /<details class="section section-fold" id="now-next"><summary data-action="fold" data-id="now-next">/);
  assert.match(closed, /1 task agents can take, once you have decided on what waits/);
  assert.match(closed, /<details class="section section-fold" id="now-ended">/);
  assert.doesNotMatch(closed, /List 901500000001/, 'a List known by its number only is not named');
  assert.match(draw(input, { start, sections: new Set(['now-next']) }), /id="now-next" open>/);
  assert.doesNotMatch(draw(input, { start: { ...start, sources: [] } }), /now-next/);
});

test('what waits outside Ploeg has rows of its own and does not change the count', () => {
  const html = draw({}, {
    linked: [{ id: 'abc', mine: true, state: 'waiting', waitingFor: 'idle_prompt', harness: 'claude-code', title: 'My session', lastSeenAt: ago(4) }],
    prepared: [{ id: 'p1', title: 'Prepared work', channel: 'mcp:claude-ai', preparedAt: ago(9), repository: 'shop', project: null }],
    reports: { waiting: 2, next: [{ id: 'r1', title: 'The button is gone', reporter: 'A tester', waitingSince: ago(100) }] },
  });
  assert.match(html, />No agent waits for you</);
  assert.deepEqual(titles(html), ['My session', 'Prepared work', '2 reports wait for an answer']);
});

test('a hand-off from this page can be taken back and does not stand twice', () => {
  const queued = item(6, 'queued');
  const pending = [{ key: 'vikunja:VIK-6', sourceId: 's', taskId: '6', title: 'Work 6', team: 'delivery', at: now - 60_000 }];
  const html = draw({ active: [queued] }, { pending });
  assert.deepEqual(titles(html), ['Work 6']);
  assert.match(html, /id="start-take-back-s-6"/);
});

test('a list Ploeg could not give says so instead of reading as clear', () => {
  const html = draw({ errors: { waiting: 'Ploeg did not answer.', running: 'Ploeg did not answer.' } });
  assert.match(html, /Unfold cannot tell what waits for you/);
  assert.match(html, /Unfold cannot tell which agents are at work\./);
  assert.match(html, /id="now-retry-waiting"/);
  assert.doesNotMatch(html, /Nothing waits/);
});

test('snoozed work leaves the page and its count and stays one click away', () => {
  const waiting = [stopped(2, 'run_stuck'), review(1)];
  assert.match(draw({ waiting }, { openRow: 'w-2' }), /<summary[^>]*>[\s\S]*?Snooze[\s\S]*?data-action="now-snooze"/);
  const snoozes = [{ key: snoozeKey(waiting[0], 'work'), fingerprint: snoozeFingerprint(waiting[0], 'work'), kind: 'snooze', untilAt: null }];
  const html = draw({ waiting, recent: [finished(31, 2, 20)] }, { snoozes });
  assert.match(html, />1 thing waits for you</);
  assert.deepEqual(titles(html.replace(byId(html, 'now-snoozed'), '')), ['Work 1'], 'snoozed work does not come back under Finished lately');
  assert.deepEqual(titles(byId(html, 'now-snoozed')), ['Work 2']);
  assert.match(words(html), /Put off 1/);
});

test('titles and agent text are escaped', () => {
  const html = draw({ waiting: [review(1, { title: '<img src=x>', change: '<b>bold</b>' })] }, { openRow: 'w-1' });
  assert.doesNotMatch(html, /<img src=x>|<b>bold/);
});

test('running work Ploeg could not give is told beside the work that waits for its turn, with a way to ask again', () => {
  const html = draw({ active: [item(6, 'queued')], errors: { running: 'Ploeg did not answer.' } });
  assert.match(html, /id="now-retry-running"/);
  assert.deepEqual(titles(html), ['Work 6']);
});

test('somebody who opens Now for the first time is offered the practice round, once', () => {
  assert.match(draw({}, { newcomer: true }), /id="now-practice"/);
  assert.doesNotMatch(draw({}), /id="now-practice"/);
});
