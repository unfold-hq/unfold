import assert from 'node:assert/strict';
import { test } from 'node:test';
import { personNotesFold, personNotesFolded, personNotesMarkup } from '../public/core/person-notes.js';

const now = Date.parse('2026-12-20T09:20:00Z');
const note = (fields = {}) => ({ at: '2026-12-20T09:12:00Z', by: 'ann', name: 'Ann', text: 'Leave the <line> out', ...fields });
const shown = (notes, options = {}) => personNotesMarkup(notes, { id: 'asked', now, ...options });

test('what a person asked for later stands under the task with who said it and when', () => {
  const html = shown([note()]);
  assert.match(html, /Asked for later/);
  assert.match(html, /data-private>Leave the &lt;line&gt; out</);
  assert.match(html, /Ann · <time[^>]*>8 min ago/);
  assert.match(html, /Where the two differ, this counts\./);
  assert.equal(shown([]), '');
});

test('the reader is "You", and a note from outside Unfold does not carry an account id', () => {
  assert.match(shown([note()], { viewer: { id: 'ann' } }), /<p class="meta">You · /);
  assert.match(shown([note({ by: null, name: null })], { viewer: {} }), /Someone outside Unfold · /);
  assert.doesNotMatch(shown([note({ by: 'gone-user', name: null })]), /gone-user/);
});

test('a note no agent has read yet says so', () => {
  assert.match(shown([note({ waiting: true })]), /No agent has read it yet/);
  assert.doesNotMatch(shown([note()]), /No agent has read it yet/);
});

test('a folded card shows the newest words, and opened it shows them all', () => {
  const notes = ['third', 'second', 'first'].map(text => note({ text }));
  assert.equal(personNotesFolded(notes), true);
  assert.equal(personNotesFolded(notes.slice(1)), false);
  assert.match(shown(notes), /third[\s\S]*second/);
  assert.doesNotMatch(shown(notes), /first/);
  assert.match(shown(notes, { open: true }), /third[\s\S]*second[\s\S]*first/);
  assert.match(shown(notes), /the newest words count\./);
  const long = [note({ text: 'x'.repeat(personNotesFold.characters + 1) })];
  assert.equal(personNotesFolded(long), true);
  assert.match(shown(long), /data-clamped/);
  assert.doesNotMatch(shown(long, { open: true }), /data-clamped/);
});
