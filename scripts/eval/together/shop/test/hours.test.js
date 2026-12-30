import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

test('says when the shop is open', () => {
  const run = spawnSync(process.execPath, ['shop.js', 'hours'], { encoding: 'utf8' });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, 'Open from 9 to 17.\n');
});
