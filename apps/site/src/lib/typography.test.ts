import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { curly } from './typography.ts';

test('straight quotes open and close, and an apostrophe stays one', () => {
  assert.equal(curly(`"Repeating itself" isn't it`), '“Repeating itself” isn’t it');
  assert.equal(curly(`("shipped") and 'that'`), '(“shipped”) and ‘that’');
});

test('quotes that are curly already do not change', () => {
  assert.equal(
    curly('cosign says “unavailable”, doesn’t it'),
    'cosign says “unavailable”, doesn’t it',
  );
});
