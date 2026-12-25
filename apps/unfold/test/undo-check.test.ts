import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChangedDiff } from '../src/link-providers/index.ts';
import { compareUndo } from '../src/review/undo-check.ts';

const diff = (path: string, lines: string[], rest: Partial<ChangedDiff> = {}): ChangedDiff => ({ path, diff: lines.length ? `@@ -1,9 +1,9 @@\n const kept = 1;\n${lines.join('\n')}\n` : '', ...rest });
const codes = 'src/discounts.js';
const tests = 'test/discounts.test.mjs';
const added = [
  diff(codes, ['-const codes = { WELKOM10: 10 };', '+const codes = { WELKOM10: 10, VAST15: 15 };']),
  diff(tests, ["+test('VAST15 gives 15 percent', () => assert.equal(discount('VAST15'), 15));"]),
];
const only = (path: string, kind: string, lists: object = {}) => ({ path, kind, keeps: [], takes: [], misses: [], adds: [], ...lists });

test('the opposite of a change is recognised, also when later work changed the same line', () => {
  const plain = [diff(codes, ['-const codes = { WELKOM10: 10, VAST15: 15 };', '+const codes = { WELKOM10: 10 };']), diff(tests, ["-test('VAST15 gives 15 percent', () => assert.equal(discount('VAST15'), 15));"])];
  assert.deepEqual(compareUndo(added, plain), { files: [], unread: 0 });
  const later = [diff(codes, ['-const codes = { WELKOM10: 10, VAST15: 15, LENTE20: 20 };', '+const codes = { WELKOM10: 10, LENTE20: 20 };']), plain[1]];
  assert.deepEqual(compareUndo(added, later), { files: [], unread: 0 });
});

test('an undo that brings back the older line names the later work it takes along', () => {
  const older = [diff(codes, ['-const codes = { WELKOM10: 10, VAST15: 15, LENTE20: 20 };', '+const codes = { WELKOM10: 10 };']), diff(tests, ["-test('VAST15 gives 15 percent', () => assert.equal(discount('VAST15'), 15));"])];
  assert.deepEqual(compareUndo(added, older).files, [only(codes, 'words', { takes: ['LENTE20', '20'] })]);
});

test('an undo of the wrong change names what stays, what goes along and what it forgets', () => {
  const wrong = [diff(codes, ['-const codes = { WELKOM10: 10, VAST15: 15, LENTE20: 20 };', '+const codes = { WELKOM10: 10, VAST15: 15 };'])];
  assert.deepEqual(compareUndo(added, wrong).files, [only(codes, 'words', { keeps: ['VAST15', '15'], takes: ['LENTE20', '20'] }), only(tests, 'untouched')]);
});

test('a value that is not put back, and one that is new, are told apart', () => {
  const raised = [diff('src/prices.js', ['-  appleCents: 1495,', '+  appleCents: 1595,'])];
  assert.deepEqual(compareUndo(raised, [diff('src/prices.js', ['-  appleCents: 1595,', '+  appleCents: 1459,'])]).files, [only('src/prices.js', 'words', { misses: ['1495'], adds: ['1459'] })]);
  assert.deepEqual(compareUndo(raised, [diff('src/prices.js', ['-  appleCents: 1595,', '+  appleCents: 1495,']), diff('CHANGELOG.md', ['+Undone'])]).files, [only('CHANGELOG.md', 'extra')]);
});

test('the same words with another sign or in another order are no undo', () => {
  const sum = [diff('src/total.js', ['-  return price - discount;', '+  return price + discount;'])];
  assert.deepEqual(compareUndo(sum, [diff('src/total.js', ['-  return price + discount;', '+  return price * discount;'])]).files, [only('src/total.js', 'signs')]);
  const swapped = [diff('src/total.js', ['-  charge(from, to);', '+  charge(to, from);'])];
  assert.deepEqual(compareUndo(swapped, [diff('src/total.js', ['-  charge(to, from);', '+  charge(from, to);'])]).files, []);
  assert.deepEqual(compareUndo(swapped, [diff('src/total.js', ['-  refund(to);', '+  refund( to );'])]).files, [only('src/total.js', 'signs')]);
});

test('a file that moved and moves back is the opposite, and one the forge left out is counted', () => {
  const moved = [diff('src/new.js', [], { from: 'src/old.js' })];
  assert.deepEqual(compareUndo(moved, [diff('src/old.js', [], { from: 'src/new.js' })]), { files: [], unread: 0 });
  assert.deepEqual(compareUndo(moved, []).files, [only('src/new.js', 'untouched')]);
  assert.deepEqual(compareUndo([{ path: 'big.json', diff: null }, diff('logo.png', [])], [diff('big.json', ['-1']), diff('logo.png', [])]), { files: [], unread: 2 });
});
