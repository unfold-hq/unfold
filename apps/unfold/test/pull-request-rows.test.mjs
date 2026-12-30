import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onePerPullRequest } from '../public/core/pull-request-rows.js';
import { snoozeFingerprint, snoozeKey, sortOut } from '../public/core/snoozes.js';
import { countsFromNow } from '../public/core/counts.js';
import { shownIds, visibleNow } from '../public/screens/now/reading.js';
import { nowPage } from '../public/screens/now/page.js';
import { words } from './markup-support.mjs';

const at = Date.parse('2026-12-24T12:00:00Z');
const target = { forge: 'gitlab', owner: 'acme', repo: 'webshop', baseBranch: 'main' };
const waiting = (id, state, closedAt, extra = {}) => ({
  id, team: 'bronze', state, title: `Work ${id}`, url: '', provider: 'clickup', externalId: id, target,
  createdAt: '2026-12-24T08:00:00Z', updatedAt: closedAt, pullRequestUrl: '', closeReason: null, spentUsd: 0,
  latestShift: { round: 1, branch: 'agent/heavy-parcels', closeReason: null, closedAt }, ...extra,
});
const url = 'https://gitlab.example/acme/webshop/-/merge_requests/16';
const task = waiting('30', 'awaiting_review', '2026-12-24T09:00:00Z', { title: 'Charge extra for heavy parcels', pullRequestUrl: url, ci: { state: 'success', checks: [] } });
const repair = waiting('44', 'needs_human', '2026-12-24T10:00:00Z', { closeReason: 'budget_exhausted' });
const rebase = waiting('53', 'awaiting_review', '2026-12-24T11:00:00Z', { title: 'Rebase onto main: Charge extra for heavy parcels' });
const now = (rows, extra = {}) => ({ demo: false, teams: ['bronze'], errors: {}, running: [], active: [], recent: [], refused: [], waiting: rows, fetchedAt: '2026-12-24T12:00:00Z', ...extra });

test('a pull request that was repaired and rebased waits once, as its newest work', () => {
  const [row, ...rest] = onePerPullRequest([task, repair, rebase]);
  assert.deepEqual(rest, []);
  assert.equal(row.id, '53');
  assert.deepEqual(row.samePullRequest.map(other => other.id), ['44', '30']);
  assert.equal(row.pullRequestUrl, url, 'the link only the first task knows stays on the row');
  assert.deepEqual(row.ci, { state: 'success', checks: [] });
});

test('the row whose Shift ended last stands for the pull request, also when that is the first task again', () => {
  const reworked = { ...task, latestShift: { ...task.latestShift, closedAt: '2026-12-24T11:30:00Z' } };
  assert.deepEqual(onePerPullRequest([reworked, repair, rebase]).map(row => row.id), ['30']);
});

test('only waiting work on the same branch of the same repository and Team is put together', () => {
  const others = [
    waiting('60', 'awaiting_review', '2026-12-24T10:00:00Z', { latestShift: { round: 1, branch: 'agent/other', closedAt: null } }),
    waiting('61', 'awaiting_review', '2026-12-24T10:00:00Z', { target: { ...target, repo: 'api' } }),
    waiting('62', 'awaiting_review', '2026-12-24T10:00:00Z', { team: 'silver' }),
    waiting('63', 'needs_human', '2026-12-24T10:00:00Z', { target: null }),
    waiting('64', 'needs_human', '2026-12-24T10:00:00Z', { latestShift: null }),
    waiting('65', 'proposed', '2026-12-24T10:00:00Z'),
  ];
  const rows = [task, ...others];
  assert.equal(onePerPullRequest(rows), rows);
});

test('work that asks a question keeps its own row', () => {
  const asking = { ...repair, question: { text: 'Is the surcharge per parcel?', typed: true, runId: '7' } };
  assert.deepEqual(onePerPullRequest([task, asking, rebase]).map(row => row.id), ['44', '53']);
});

test('the Now badge, the list and a snooze all count the pull request once', () => {
  const data = now([task, repair, rebase]);
  assert.deepEqual({ waiting: countsFromNow(data, [], at).waiting, review: countsFromNow(data, [], at).review, needsYou: countsFromNow(data, [], at).needsYou }, { waiting: 1, review: 1, needsYou: 0 });
  const html = nowPage({ data, error: null, summary: null }, { openRow: 'w-53' }, at);
  assert.equal(html.match(/data-now-row/g).length, 1);
  assert.match(words(html), /Newest work on this pull request\. Earlier: Work Items #44 and #30\./);
  assert.match(html, /merge_requests\/16/);

  const stopped = { ...repair, latestShift: { ...repair.latestShift, closedAt: '2026-12-24T11:45:00Z' } };
  const snooze = { key: snoozeKey(stopped, 'work'), fingerprint: snoozeFingerprint(stopped, 'work'), kind: 'snooze', untilAt: null };
  const quiet = sortOut(now([task, stopped, rebase]), [snooze], at);
  assert.deepEqual(quiet.data.waiting, [], 'snoozing the row does not bring the older ones back');
  assert.equal(quiet.snoozed.length, 1);
});

test('a repair of a pull request on screen takes that row at once instead of waiting behind a button', () => {
  const shown = shownIds(now([task, waiting('70', 'awaiting_review', '2026-12-24T10:00:00Z', { latestShift: { round: 1, branch: 'agent/seventy', closedAt: null } })]));
  const { data, held } = visibleNow(now([task, rebase]), shown);
  assert.deepEqual(data.waiting.map(row => row.id), ['53']);
  assert.equal(held.waiting, 0);
});
