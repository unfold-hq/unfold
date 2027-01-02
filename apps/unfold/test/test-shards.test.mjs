import assert from 'node:assert/strict';
import test from 'node:test';
import { divideTests } from '../scripts/test-suite.mjs';

test('the longest tests go first and new tests still run exactly once', () => {
  const files = ['small', 'new', 'medium', 'large', 'another'];
  const times = { small: 2, medium: 6, large: 9, removed: 99 };
  const groups = divideTests(files, times);
  assert.deepEqual(groups.flat().sort(), [...files].sort());
  assert.deepEqual(groups, divideTests([...files].reverse(), times));
  assert.deepEqual(groups.map(group => group.reduce((sum, file) => sum + (times[file] ?? 1), 0)).sort((a, b) => a - b), [9, 10]);
});
