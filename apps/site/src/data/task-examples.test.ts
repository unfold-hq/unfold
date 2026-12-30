import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { ploegDemo } from '../../../unfold/src/ploeg-demo.ts';
import { en } from '../i18n/en.ts';
import { nl } from '../i18n/nl.ts';
import { TASK_EXAMPLES } from './task-examples.ts';

/** What each example says beyond the demo's record: the agent that goes on after an answer. */
const AFTER_THE_RECORD: Record<string, number> = { sources: 1 };

for (const { id, workItem, actors } of TASK_EXAMPLES) {
  test(`"${id}" takes the agents' turns the demo records`, () => {
    const runs = ploegDemo.runs
      .filter((run) => run.workItemId === workItem && !run.shadow)
      .sort((a, b) => a.round - b.round);
    const first = runs[0]?.role;
    const recorded = runs.map(({ role }) => (role === first ? 'agent' : 'second'));
    const told = actors.filter((actor) => actor === 'agent' || actor === 'second');
    assert.ok(recorded.length > 0);
    assert.deepEqual(told.slice(0, told.length - (AFTER_THE_RECORD[id] ?? 0)), recorded);
  });

  test(`"${id}" has one line for each step in both languages, and starts and ends with you`, () => {
    for (const { examples } of [en, nl])
      assert.equal(examples.tasks[id].steps.length, actors.length);
    assert.equal(actors[0], 'you');
    assert.equal(actors.at(-1), 'you');
  });
}
