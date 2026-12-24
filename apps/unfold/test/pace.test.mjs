import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemPace, moves, movingPace, nowMovingPace, nowPace, nowRestingPace, restingPace, settlesAfter } from '../public/core/pace.js';

const now = Date.parse('2026-12-24T21:00:00Z');
const ago = ms => new Date(now - ms).toISOString();

test('the page follows work closely while an agent has it, however long that takes', () => {
  assert.equal(itemPace({ state: 'leased', updatedAt: ago(3 * settlesAfter) }, now), movingPace);
});

test('queued and handed-over work is followed closely until it has been quiet for a while', () => {
  for (const state of ['queued', 'awaiting_review', 'needs_human', 'done']) {
    assert.equal(itemPace({ state, updatedAt: ago(1000) }, now), movingPace, state);
    assert.equal(itemPace({ state, updatedAt: ago(settlesAfter) }, now), restingPace, state);
  }
});

test('a page without its Work Item, or one without a time, rests', () => {
  assert.equal(itemPace(undefined, now), restingPace);
  assert.equal(moves({ state: 'queued' }, now), false);
});

test('Now follows running and just queued work, and still looks for new work when nothing is in flight', () => {
  assert.equal(nowPace({ running: [{ id: '1' }], active: [] }, now), nowMovingPace);
  assert.equal(nowPace({ running: [], active: [{ state: 'queued', updatedAt: ago(1000) }] }, now), nowMovingPace);
  assert.equal(nowPace({ running: [], active: [{ state: 'queued', updatedAt: ago(settlesAfter) }] }, now), nowRestingPace);
  assert.equal(nowPace(null, now), nowRestingPace);
});
