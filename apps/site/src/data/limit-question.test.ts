import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { en } from '../i18n/en.ts';
import { nl } from '../i18n/nl.ts';
import { limitLine, ROUTINE, THINKING } from './limit-question.ts';
import { TASK_EXAMPLES } from './task-examples.ts';

const component = readFileSync(
  new URL('../components/LimitQuestion.astro', import.meta.url),
  'utf8',
);

describe('what somebody gives away', () => {
  test('nothing, one thing, some of it and all of it each have their own line', () => {
    assert.equal(limitLine(0), 'full');
    assert.equal(limitLine(1), 'one');
    assert.equal(limitLine(2), 'some');
    assert.equal(limitLine(ROUTINE.length - 1), 'some');
    assert.equal(limitLine(ROUTINE.length), 'all');
  });

  test('every piece of work has a name in both languages, under its own kind', () => {
    for (const { home } of [en, nl]) {
      assert.deepEqual(Object.keys(home.routine), [...ROUTINE]);
      assert.deepEqual(Object.keys(home.thinking), [...THINKING]);
    }
  });

  test('the stack has a row for each piece of work', () => {
    assert.match(component, new RegExp(`--rows: ${ROUTINE.length + THINKING.length};`));
  });

  test('each sheet of routine work can leave the stack, and there is no rule for one more', () => {
    for (const [index] of ROUTINE.entries())
      assert.ok(component.includes(`.sheets li:nth-child(${index + 1}) :checked`));
    assert.ok(!component.includes(`.sheets li:nth-child(${ROUTINE.length + 1})`));
  });
});

test('the task that comes back has one line for each step of the demo', () => {
  assert.equal(TASK_EXAMPLES[0].id, 'window');
  for (const { home } of [en, nl])
    assert.equal(home.story.steps.length, TASK_EXAMPLES[0].actors.length);
});
