import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { MODEL_SHAPES, monthName, shapeOf } from './model-shapes.ts';

test('every month another model', () => {
  for (let month = 0; month < 2 * MODEL_SHAPES.length; month += 1)
    assert.notEqual(shapeOf(month), shapeOf(month + 1));
});

test('the months carry on past the end of a year and of a long month', () => {
  const lastDay = new Date('2026-12-31T23:00:00Z');
  assert.equal(monthName(lastDay, 0, 'en-GB'), 'December');
  assert.equal(monthName(lastDay, 1, 'nl-NL'), 'Januari');
  assert.equal(monthName(lastDay, 2, 'nl-NL'), 'Februari');
});
