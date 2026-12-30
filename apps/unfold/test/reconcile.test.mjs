import assert from 'node:assert/strict';
import { test } from 'node:test';
import { elapsedClock } from '../public/core/format.js';
import { reconcileDetail } from '../public/core/reconcile.js';

const stopped = {
  item: { id: '184', state: 'needs_human', latestShift: { id: '9', round: 0 } },
  shifts: [{ id: '9', round: 0 }, { id: '8', round: 2 }],
  runs: [{ id: '31', shiftId: '9', round: 1, state: 'running' }, { id: '30', shiftId: '8', round: 1, state: 'finished' }],
};

test('a Run Ploeg still lists as running on stopped work reads as stopped, and says what it was listed as', () => {
  const { runs } = reconcileDetail(stopped);
  assert.deepEqual([runs[0].state, runs[0].listedAs], ['stopped', 'running']);
  assert.deepEqual(runs[1], stopped.runs[1]);
  assert.equal(reconcileDetail({ ...stopped, item: { ...stopped.item, state: 'leased' } }).runs[0].state, 'running', 'work that is running keeps its running Run');
  assert.equal(stopped.runs[0].state, 'running', 'the answer of the server is left as it is');
});

test('a Shift never reads a lower Round than its own Runs report', () => {
  const { item, shifts } = reconcileDetail(stopped);
  assert.deepEqual([item.latestShift.round, ...shifts.map(shift => shift.round)], [1, 1, 2]);
});

test('an answer without a Work Item stays what it is', () => {
  assert.equal(reconcileDetail(null), null);
  assert.deepEqual(reconcileDetail({ error: 'gone' }), { error: 'gone' });
});

test('the clock of a running agent counts minutes, then hours, and stays empty without a start', () => {
  assert.deepEqual([elapsedClock(7), elapsedClock(725), elapsedClock(3723), elapsedClock(undefined)], ['0:07', '12:05', '1:02:03', '']);
});
