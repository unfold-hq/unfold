import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { en } from '../i18n/en.ts';
import { nl } from '../i18n/nl.ts';
import { LIMIT_CHOICES, limitResult } from './limit-question.ts';

describe('what somebody can give away', () => {
  test('nothing tapped shows the general sentence', () => {
    assert.deepEqual(limitResult([]), { key: 'start', routine: 0, total: 0 });
  });

  test('a mix counts only the routine work', () => {
    assert.deepEqual(limitResult(['routine', 'thinking', 'routine']), {
      key: 'some',
      routine: 2,
      total: 3,
    });
  });

  test('only routine work, once and more than once', () => {
    assert.equal(limitResult(['routine']).key, 'one');
    assert.equal(limitResult(['routine', 'routine']).key, 'every');
  });

  test('only thinking stays with the person', () => {
    assert.equal(limitResult(['thinking', 'thinking']).key, 'thinking');
  });

  test('the bars start with one block for each choice', () => {
    const component = new URL('../components/LimitQuestion.astro', import.meta.url);
    assert.match(readFileSync(component, 'utf8'), new RegExp(`--total: ${LIMIT_CHOICES.length};`));
  });

  test('every choice has a name in both languages, under its own kind', () => {
    for (const { home } of [en, nl])
      for (const kind of ['routine', 'thinking'] as const)
        assert.deepEqual(
          Object.keys(home[kind]).sort(),
          LIMIT_CHOICES.filter((choice) => choice.kind === kind)
            .map(({ id }) => id)
            .sort(),
        );
  });
});
