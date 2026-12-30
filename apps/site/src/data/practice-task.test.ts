import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { en } from '../i18n/en.ts';

test('the first task somebody gets after signing up is the one Unfold lets them give away', async () => {
  const source = new URL('../../../unfold/public/practice.js', import.meta.url);
  const task = /practice-card-title">([^<]+)<\/h3>/.exec(await readFile(source, 'utf8'))?.[1];
  assert.equal(en.signup.practice.task, task);
});
