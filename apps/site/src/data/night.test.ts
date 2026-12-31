import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { FIRST_BUDGET, NIGHT, WHOLE_NIGHT, nightWith } from './night.ts';

test('the night costs more every hour', () => {
  for (const [index, { dollars }] of NIGHT.slice(1).entries())
    assert.ok(dollars > (NIGHT[index]?.dollars ?? 0));
});

test('a budget stops the work at the moment the cost reaches it', () => {
  assert.deepEqual(nightWith(12), { morning: 'stops', at: '02:00' });
  assert.deepEqual(nightWith(15), { morning: 'stops', at: '02:30' });
  assert.equal(nightWith(FIRST_BUDGET).morning, 'stops');
});

test('without a budget nothing starts, and a budget for the whole night never stops it', () => {
  assert.equal(nightWith(0).morning, 'nothing');
  assert.equal(nightWith(WHOLE_NIGHT - 1).morning, 'stops');
  assert.equal(nightWith(WHOLE_NIGHT).morning, 'whole');
});
