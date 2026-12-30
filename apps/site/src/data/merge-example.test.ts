import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { pathRules } from '../../../unfold/src/review/path-rules.ts';
import { wordingOf } from '../../../unfold/src/review/wording.ts';
import { en } from '../i18n/en.ts';
import { nl } from '../i18n/nl.ts';
import { EXAMPLE_AMOUNTS, EXAMPLE_CHANGE } from './merge-example.ts';

const signs = { same: ' ', out: '-', in: '+' };
const change = EXAMPLE_CHANGE.map(({ path, lines }) => ({
  path,
  diff: `@@ -1,9 +1,9 @@\n${lines.map(({ kind, text }) => `${signs[kind]}${text}`).join('\n')}\n`,
}));
const { surprise, asked } = EXAMPLE_AMOUNTS;

for (const [locale, { merge }] of Object.entries({ en, nl }))
  test(`Unfold puts the amount nobody asked for first (${locale})`, () => {
    const listed = wordingOf(change, merge.task, pathRules(undefined)).changes.map(
      ({ name, before, after, task }) => ({ name, before, after, inTask: task?.state === 'same' }),
    );
    assert.deepEqual(listed, [
      {
        name: surprise.name,
        before: String(surprise.before),
        after: String(surprise.after),
        inTask: false,
      },
      { name: asked.name, before: null, after: String(asked.after), inTask: true },
    ]);
  });
