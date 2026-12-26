import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retryTogetherButton, retryTogetherMarkup, retryTogetherNotice, startTogether, startsAgain } from '../public/core/retry-together.js';
import { listReason } from '../public/core/reasons.js';
import { clearNowMarkup } from '../public/live/clear-now.js';
import { nowMarkup } from '../public/now.js';
import { workMarkup } from '../public/ploeg.js';

const stopped = (id, closeReason = 'shared_budget_spent', extra = {}) => ({ id: String(id), provider: 'vikunja', externalId: `T-${id}`, team: 'delivery', state: 'needs_human', title: `Ticket ${id}`, url: '', createdAt: '2026-12-25T09:00:00Z', updatedAt: '2026-12-25T09:30:00Z', attempts: 1, infraFailures: 0, latestShift: { id: String(id), round: 1, branch: `agent/${id}`, budgetUsd: 3, spentUsd: 0, reservedUsd: 0, closedAt: '2026-12-25T09:30:00Z', closeReason }, ...extra });
const four = [1, 2, 3, 4].map(id => stopped(id));
const buttonFor = items => retryTogetherButton(listReason(items[0]), items, { id: 'again' });
const idsIn = html => /data-ids="([^"]*)"/.exec(html)?.[1].split(' ');
const refusal = (status, message, retryAfter = 0) => Object.assign(new Error(message), { status, retryAfter });

test('a group that one cause outside the work stopped gets one button for all of it, also for the rows a page folds away', () => {
  assert.deepEqual(idsIn(buttonFor(four)), ['1', '2', '3', '4']);
  assert.match(buttonFor(four), /Try all 4 Work Items again: Shared model budget spent/);
  assert.notEqual(buttonFor([1, 2].map(id => stopped(id, 'writing_run_killed_repeatedly'))), '');
  assert.notEqual(buttonFor([1, 2].map(id => stopped(id, '', { state: 'stale', infraFailures: 10 }))), '');
  for (const reason of ['plan_exhausted', 'fix_round_cap_reached', 'credential_leak', 'writing_run_failed_repeatedly']) assert.equal(buttonFor([stopped(1, reason), stopped(2, reason)]), '', `${reason} is about the work itself`);
  assert.equal(buttonFor([stopped(1)]), '', 'one Work Item has its own Try again');
});

test('work that a session drives or that waits for an answer is left out', () => {
  const items = [stopped(1), stopped(2, 'shared_budget_spent', { latestShift: { ...stopped(2).latestShift, branch: 'operator/s-2' } }), stopped(3, 'shared_budget_spent', { question: { text: 'Which one?' } }), stopped(4)];
  assert.deepEqual(startsAgain(items).map(item => item.id), ['1', '4']);
});

test('Now and Work show the button to whoever may restart work, and never to a viewer', () => {
  const data = { demo: false, teams: ['delivery'], waiting: four, active: [], refused: [], running: [], recent: [], errors: {}, fetchedAt: '2026-12-25T09:31:00Z' };
  const at = Date.parse('2026-12-25T09:31:00Z');
  for (const markup of [nowMarkup, clearNowMarkup]) {
    assert.deepEqual(idsIn(markup({ data, error: null }, { retryTogether: true }, at)), ['1', '2', '3', '4']);
    assert.equal(idsIn(markup({ data, error: null }, { retryTogether: false }, at)), undefined);
  }
  const outage = [1, 2].map(id => stopped(id, '', { state: 'stale', infraFailures: 10 }));
  const page = { available: true, demo: false, teams: [{ id: 'delivery' }], allTeams: true, lanes: { needs_human: { items: four, partial: false }, stale: { items: outage, partial: false } } };
  const work = (lane, canWrite) => workMarkup({ data: page, lane, team: '', canWrite, detailId: null });
  assert.deepEqual(idsIn(work('needs_human', true)), ['1', '2', '3', '4']);
  assert.deepEqual(idsIn(work('stale', true)), ['1', '2']);
  assert.equal(idsIn(work('needs_human', false)), undefined);
});

test('the dialog says that the cause must be gone first, what it costs and which work starts over', () => {
  const html = retryTogetherMarkup(Array.from({ length: 7 }, (_, index) => stopped(index + 1)));
  assert.match(html, /Try 7 Work Items again\?/);
  assert.match(html, /Raise or reset the spent budget in LiteLLM\. Until that is done, they stop again for the same reason\./);
  assert.match(html, /<li>Ticket 5<\/li><li>and 2 more<\/li>/);
  assert.match(html, /Each attempt spends from its Team’s budget/);
  assert.match(retryTogetherMarkup(four, { busy: true, done: 2 }), /disabled[^>]*>[\s\S]*Started 2 of 4/);
  assert.match(retryTogetherMarkup(four, { demo: true }), /nothing restarts and nothing is spent/);
  assert.deepEqual([retryTogetherNotice(four), retryTogetherNotice([], true)], ['Started 4 Work Items again.', 'This is the demo: nothing restarted and nothing was spent.']);
});

test('one refusal leaves the others alone and is told with its reason', async () => {
  const done = [];
  const result = await startTogether(four, async entry => { if (entry.id === '2') throw refusal(409, 'A colleague started it already.'); }, { report: count => done.push(count) });
  assert.deepEqual([result.started.map(entry => entry.id), done, result.untried], [['1', '3', '4'], [1, 2, 3], []]);
  const html = retryTogetherMarkup(result.refused.map(({ entry }) => entry), { result });
  assert.match(html, /Started 3 of 4/);
  assert.match(html, /Ticket 2: A colleague started it already\./);
  assert.doesNotMatch(html, /did not try the other/);
});

test('it stops where nobody answers, and says how many it did not try', async () => {
  for (const status of [0, 401, 502]) {
    const asked = [];
    const result = await startTogether(four, async entry => { asked.push(entry.id); if (entry.id === '2') throw refusal(status, 'Ploeg does not answer.'); });
    assert.deepEqual([asked, result.untried.map(entry => entry.id)], [['1', '2'], ['3', '4']], String(status));
    assert.match(retryTogetherMarkup(four.slice(1), { result }), /Started 1 of 4[\s\S]*did not try the other 2\./);
  }
});

test('more work than the rate limit allows at once waits as long as Unfold asks for', async () => {
  const waits = [];
  let left = 2;
  const start = async () => { if (left === 0) { left = 2; throw refusal(429, 'Too many requests.', waits.length ? 500 : 3); } left -= 1; };
  const result = await startTogether([...four, stopped(5)], start, { wait: async seconds => { waits.push(seconds); } });
  assert.deepEqual([result.started.length, result.refused.length, waits], [5, 0, [3, 60]]);
});
