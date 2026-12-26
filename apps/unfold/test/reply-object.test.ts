import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replyObject } from '../src/reply-object.ts';

test('a fenced or prefixed JSON object is read, and a reasoning block is skipped', () => {
  assert.deepEqual(replyObject('```json\n{"health":"watch"}\n```'), { health: 'watch' });
  assert.deepEqual(replyObject('<think>{"health":"off_track"}</think>Verdict: {"reason":"fine {really}"}'), { reason: 'fine {really}' });
});
