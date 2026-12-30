import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { allowanceFile, lookOf, lowered, measureLook, screenStyles } from '../scripts/screen-look.mjs';

const allowed = JSON.parse(readFileSync(allowanceFile, 'utf8'));

test('a screen sets no more of its own look than it already did, and a new screen sets none', () => {
  const over = Object.entries(measureLook()).filter(([file, amount]) => amount > (allowed[file] ?? 0)).map(([file, amount]) => {
    return `public/${file} sets ${amount} colours, lines, corners, shadows, sizes or breakpoints of its own; ${allowed[file] ?? 0} are allowed. Use a component from docs/design-system.md, give one an argument, or make a new one.`;
  });
  assert.deepEqual(over, []);
});

test('the allowance names only screens there are', () => {
  assert.deepEqual(Object.keys(allowed).filter(file => !screenStyles().includes(file)), []);
});

test('what counts as look is colour, line, corner, shadow, type and breakpoint, not where things stand', () => {
  assert.deepEqual(lookOf('.a { display: grid; gap: var(--space-2); color: var(--text); }'), ['color: var(--text)']);
  assert.deepEqual(lookOf('.a{border-radius:var(--radius-md);border-bottom:1px solid var(--border)}'), ['border-radius: var(--radius-md)', 'border-bottom: 1px solid var(--border)']);
  assert.deepEqual(lookOf('@media (max-width: 40rem) { .a { font-size: 1rem } }'), ['font-size: 1rem', '@media (max-width: 40rem)']);
  assert.deepEqual(lookOf('@container (width < 40rem) { .a { grid-template-columns: 1fr; } }'), []);
  assert.deepEqual(lookOf('@media (prefers-reduced-motion: reduce) { .a { transition: none; } }'), []);
  assert.deepEqual(lookOf('.a { border: 0; background: none; color: inherit; box-shadow: none; }'), []);
  assert.deepEqual(lookOf('.a:hover { min-width: 0; }'), []);
});

test('the allowance follows a screen down and never up', () => {
  assert.deepEqual(lowered({ 'a.css': 5, 'b.css': 5, 'gone.css': 5 }, { 'a.css': 3, 'b.css': 9, 'new.css': 2 }), { 'a.css': 3, 'b.css': 5 });
});
