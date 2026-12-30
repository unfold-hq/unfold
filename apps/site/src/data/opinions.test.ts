import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { fewestTasks } from '../../../unfold/src/agent-results.ts';
import { demoResults } from '../../../unfold/src/demo-agents.ts';
import { FEWEST_TASKS, OPINIONS } from './opinions.ts';

test('the three agents have the results that the demo of Unfold shows', () => {
  const { pairs } = demoResults([]);
  for (const { harness, model, right, tasks } of OPINIONS) {
    const result = pairs.find(
      (pair) =>
        pair.role === 'implementer' && pair.harness === harness && pair.model === model,
    );
    assert.deepEqual({ right: result?.right, tasks: result?.tasks }, { right, tasks });
  }
});

test('one of them has done too few tasks for Unfold to show a result', () => {
  assert.equal(FEWEST_TASKS, fewestTasks);
  assert.deepEqual(
    OPINIONS.filter(({ tasks }) => tasks < FEWEST_TASKS).map(({ id }) => id),
    ['cheap'],
  );
});
