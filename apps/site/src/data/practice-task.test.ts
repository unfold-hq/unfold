import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { en } from '../i18n/en.ts';

test('the first task somebody gets after signing up is the one Unfold lets them give away', async () => {
  const source = new URL('../../../unfold/public/practice.js', import.meta.url);
  const practice = await readFile(source, 'utf8');
  assert.ok(
    practice.includes(`title: '${en.signup.practice.task}'`),
    `Practice has no task called “${en.signup.practice.task}”`,
  );
});
