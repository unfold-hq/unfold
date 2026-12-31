import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isUrgent, prioritySource, priorityWord, urgentChip, urgentFirst } from '../public/core/urgency.js';
import { setTrackers } from '../public/core/trackers.js';
import { trackerDisplay } from '../src/tracker-display.ts';

setTrackers(trackerDisplay());

test("a rank from Ploeg reads as the tracker's own word, whichever way the tracker counts", () => {
  assert.deepEqual([1, 2, 3, 4].map(priority => priorityWord({ provider: 'clickup', priority })), ['low', 'normal', 'high', 'urgent']);
  assert.deepEqual([1, 2, 3, 4, 5].map(priority => priorityWord({ provider: 'vikunja', priority })), ['low', 'medium', 'high', 'urgent', 'do now']);
  assert.equal(priorityWord({ provider: 'github-issues', priority: 3 }), 'level 3');
  for (const priority of [0, undefined, null, -1, 2.5]) assert.equal(priorityWord({ provider: 'clickup', priority }), '');
});

test('only urgent and above gets a chip, in the word of the tracker', () => {
  assert.equal(urgentChip({ provider: 'clickup', priority: 3 }), null);
  assert.deepEqual(urgentChip({ provider: 'clickup', priority: 4 }), { label: 'Urgent', tone: 'severe', title: 'Priority set in ClickUp' });
  assert.deepEqual(urgentChip({ provider: 'ploeg', priority: 4 }), { label: 'Urgent', tone: 'severe' }, 'nobody can look up a tracker task that is not there');
  assert.equal(urgentChip({ provider: 'vikunja', priority: 5 }).label, 'Do now');
  assert.equal(urgentChip({ provider: 'unknown', priority: 4 }).label, 'Urgent');
  assert.equal(isUrgent({}), false);
});

test('only work a tracker holds says where its priority was set', () => {
  assert.equal(prioritySource({ provider: 'clickup', priority: 4 }), 'set in ClickUp');
  for (const provider of ['ploeg', 'manual']) assert.equal(prioritySource({ provider, priority: 4 }), '');
});

test('urgent work sorts first and leaves the rest to the next rule', () => {
  const items = [{ id: 'a', priority: 1 }, { id: 'b', priority: 4 }, { id: 'c' }, { id: 'd', priority: 5 }];
  assert.deepEqual([...items].sort(urgentFirst).map(item => item.id), ['b', 'd', 'a', 'c']);
});
