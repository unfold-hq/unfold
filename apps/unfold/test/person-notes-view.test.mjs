import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addedLater } from '../public/screens/work/judge.js';
import { words } from './markup-support.mjs';

const now = Date.parse('2026-12-20T09:20:00Z');
const note = (fields = {}) => ({ at: '2026-12-20T09:12:00Z', by: 'ann', name: 'Ann', text: 'Leave the <line> out', ...fields });
const shown = (notes, options = {}) => addedLater(notes, { now, ...options });

test('what a person asked for later stands under the task with who said it and when', () => {
  const html = shown([note()]);
  assert.equal(words(html), 'Added later Agents get this with the task. Where the two differ, this counts. Ann 8 min ago Leave the <line> out');
  assert.match(html, /data-private>[^<]*Leave the &lt;line&gt; out</);
  assert.equal(shown([]), '');
});

test('the reader is "You", and a note from outside Unfold does not carry an account id', () => {
  assert.match(words(shown([note()], { viewer: { id: 'ann' } })), /counts\. You 8 min ago/);
  assert.match(words(shown([note({ by: null, name: null })], { viewer: {} })), /Someone outside Unfold 8 min ago/);
  assert.doesNotMatch(shown([note({ by: 'gone-user', name: null })]), /gone-user/);
});

test('a note no agent has read yet says so', () => {
  assert.match(shown([note({ waiting: true })]), /No agent has read it yet/);
  assert.doesNotMatch(shown([note()]), /No agent has read it yet/);
});

test('several notes all stand there, in the order given, and the newest words count', () => {
  assert.match(words(shown(['third', 'second', 'first'].map(text => note({ text })))), /the newest words count\. .*third .*second .*first/);
});
