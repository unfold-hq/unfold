import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FactsPage, WorkItemFacts } from '../src/cards/facts.ts';
import { CorrectionStore } from '../src/corrections/store.ts';
import { CourseAlertStore } from '../src/run-health/alert-store.ts';
import { readCourseAlertSummary } from '../src/run-health/alert-summary.ts';
import { Store } from '../src/store.ts';
import { application, request } from './api-support.ts';

const now = Date.parse('2026-12-25T12:00:00Z');
const hour = 3_600_000;
const iso = (hoursAgo: number) => new Date(now - hoursAgo * hour).toISOString();
const work = (id: string, team = 'bronze') => ({ workItem: { id, title: `Task ${id}`, team } }) as WorkItemFacts;

function fixture(facts: WorkItemFacts[], nextBefore?: string) {
  const kept = new Store(':memory:');
  const store = new CourseAlertStore(kept);
  const corrections = new CorrectionStore(kept);
  const told = new Map<string, { now: number; later: number; missed: number }>();
  const toldSince: string[] = [];
  let reads = 0;
  const source = { factsPage: async () => { reads++; return { facts, ...(nextBefore ? { nextBefore } : {}) } as FactsPage; } };
  const raise = (run: string, workItemId: string, problem: string, hoursAgo: number, team = 'bronze') => store.raise({ id: run, workItemId, team, role: 'builder', round: 1 }, { problem, reason: 'a reason', since: iso(hoursAgo) }, iso(hoursAgo));
  const correct = (runId: string, workItemId: string, hoursAgo: number, team = 'bronze') => corrections.sent(corrections.add({ workItemId, team, shiftId: '1', runId, userId: 'robin', note: 'Leave the login alone.', requestedAt: iso(hoursAgo) }).id, 2, iso(hoursAgo));
  const read = (extra: Partial<Parameters<typeof readCourseAlertSummary>[2]> = {}) => readCourseAlertSummary({ alerts: store, corrections, told: since => { toldSince.push(since); return told; } }, source, { window: '7d', teams: ['bronze'], now, maxPages: 1, ...extra });
  return { store, raise, correct, read, told, toldSince, reads: () => reads };
}

test('what went wrong most comes first, with what people said, what prevents it and the latest Work Item', async () => {
  const f = fixture([work('1'), work('2')]);
  f.raise('run-1', '1', 'repeat', 30);
  f.raise('run-2', '2', 'repeat', 3);
  f.raise('run-2', '2', 'off_brief', 2);
  f.store.answer('run-1-repeat', 'right', 'robin', iso(29));
  f.store.answer('run-2-off_brief', 'fine', 'robin', iso(1));
  const summary = await f.read();
  assert.deepEqual([summary.alerts, summary.runs, summary.right, summary.fine, summary.unanswered, summary.truncated], [3, 2, 1, 1, 1, false]);
  assert.deepEqual(summary.problems.map(({ problem, alerts, right, fine, latest }) => ({ problem, alerts, right, fine, latest })), [
    { problem: 'repeat', alerts: 2, right: 1, fine: 0, latest: { workItemId: '2', title: 'Task 2', at: iso(3) } },
    { problem: 'off_brief', alerts: 1, right: 0, fine: 1, latest: { workItemId: '2', title: 'Task 2', at: iso(2) } },
  ]);
  assert.match(summary.problems[0]!.prevent, /AGENTS\.md/);
});

test('a notice outside the window, of another Team or on a Work Item out of reach is not counted', async () => {
  const f = fixture([work('1'), work('2', 'silver'), work('3')]);
  f.raise('run-1', '1', 'repeat', 24 * 8);
  f.raise('run-2', '2', 'repeat', 3, 'silver');
  f.raise('run-3', '3', 'repeat', 3);
  assert.equal((await f.read()).alerts, 1);
  assert.equal((await f.read({ reaches: facts => facts.workItem.id !== '3' })).alerts, 0);
  assert.equal((await f.read({ window: '30d' })).alerts, 2);
});

test('an agent a person corrected without a notice is counted apart, once per Run', async () => {
  const f = fixture([work('1'), work('2'), work('3', 'silver')]);
  f.raise('run-1', '1', 'repeat', 5);
  f.correct('run-1', '1', 4);
  f.correct('run-2', '2', 3);
  f.correct('run-2', '2', 2);
  f.correct('run-3', '3', 2, 'silver');
  f.correct('run-4', '2', 24 * 8);
  const summary = await f.read();
  assert.deepEqual([summary.alerts, summary.unnoticed], [1, 1]);
});

test('the agents nobody was told about are counted, except the newest, whose notice may still arrive', async () => {
  const f = fixture([work('1'), work('2')]);
  f.raise('run-1', '1', 'repeat', 24 * 20);
  f.raise('run-2', '1', 'repeat', 30);
  f.raise('run-2', '1', 'churn', 29);
  f.raise('run-3', '1', 'repeat', 5);
  f.raise('run-4', '2', 'repeat', 4);
  f.raise('run-5', '2', 'repeat', 0);
  f.raise('run-6', '9', 'repeat', 3);
  f.told.set('run-3', { now: 1, later: 0, missed: 0 });
  f.told.set('run-4', { now: 0, later: 2, missed: 0 });
  const week = await f.read();
  assert.deepEqual([week.untold, week.untoldSince], [1, week.since]);
  const month = await f.read({ window: '30d' });
  assert.deepEqual([month.untold, month.untoldSince], [1, iso(24 * 14)], 'notices are kept 14 days');
  assert.deepEqual(f.toldSince, [week.since, iso(24 * 14)]);
});

test('without a notice or a correction Ploeg is asked nothing, and a reading that stopped early says so', async () => {
  const f = fixture([work('1')], 'more');
  assert.equal((await f.read()).alerts, 0);
  assert.equal(f.reads(), 0);
  f.raise('run-1', '1', 'churn', 1);
  assert.equal((await f.read()).truncated, true);
});

test('GET /api/ploeg/course-alerts says in the demo that it counted nothing, and refuses another window', async t => {
  const demo = await application('demo');
  t.after(() => demo.close());
  assert.deepEqual((await request(demo.url, '/api/ploeg/course-alerts?window=24h')).body, { demo: true, window: '24h' });
  assert.equal((await request(demo.url, '/api/ploeg/course-alerts?window=1y')).body.error.code, 'ploeg_filter');
});
