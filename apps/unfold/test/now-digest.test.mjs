import assert from 'node:assert/strict';
import test from 'node:test';
import { digestCounts } from '../public/core/now-digest.js';

const at = minute => `2026-09-20T09:${String(minute).padStart(2, '0')}:00Z`;
const runs = count => Array.from({ length: count }, (_, index) => ({ id: String(index + 1), finishedAt: at(59) }));
const now = {
  waiting: [
    { id: '1', state: 'awaiting_review', updatedAt: at(5) },
    { id: '2', state: 'awaiting_review', updatedAt: at(20), ci: { state: 'failure', checks: [] } },
    { id: '3', state: 'needs_human', updatedAt: at(30) },
    { id: '4', state: 'proposed', createdAt: at(40), updatedAt: at(1) },
    { id: '5', state: 'running', updatedAt: at(50) },
  ],
  recent: [{ id: '70', finishedAt: at(45) }, { id: '69', finishedAt: at(2) }],
};

test('counts what became ready, started to need a person, was proposed and finished since a moment', () => {
  assert.deepEqual(digestCounts(now, at(0)), { review: 1, needsYou: 2, proposed: 1, finished: 2, finishedCapped: false });
  assert.deepEqual(digestCounts(now, at(10)), { review: 0, needsYou: 2, proposed: 1, finished: 1, finishedCapped: false });
  assert.deepEqual(digestCounts(now, null), { review: 0, needsYou: 0, proposed: 0, finished: 0, finishedCapped: false });
});

test('a group that could not be read is not counted as zero', () => {
  assert.deepEqual(digestCounts({ ...now, errors: { waiting: 'x', recent: 'y' } }, at(0)), { review: null, needsYou: null, proposed: null, finished: null, finishedCapped: false });
});

test('a full page of newer Runs may hide more, unless the server says it is complete', () => {
  assert.equal(digestCounts({ ...now, recent: runs(25) }, at(0)).finishedCapped, true);
  assert.equal(digestCounts({ ...now, recent: runs(24) }, at(0)).finishedCapped, false);
  assert.equal(digestCounts({ ...now, demo: true, recent: runs(10) }, at(0)).finishedCapped, true);
  assert.equal(digestCounts({ ...now, recent: runs(25), recentTruncated: false }, at(0)).finishedCapped, false);
});
