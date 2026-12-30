import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { blockField, columnsFor } from './blocks.ts';

const drawn = (path: string) => path.split('M').length - 1;

test('a field has one block for each thing that was counted', () => {
  for (const [hit, of] of [
    [85, 618],
    [0, 63],
    [3, 3],
  ] as const) {
    const field = blockField(hit, of);
    assert.deepEqual([drawn(field.hit), drawn(field.rest)], [hit, of - hit]);
  }
});

test('a field fills its last row when it can', () => {
  assert.deepEqual([3, 7, 12, 21, 63].map(columnsFor), [3, 7, 6, 7, 9]);
  assert.equal(columnsFor(618), 39);
});
