import assert from 'node:assert/strict';
import { test } from 'node:test';
import { elapsedTag, mayTick, tickElapsed } from '../public/core/elapsed.js';
import { duration, elapsed } from '../public/core/format.js';

const started = Date.parse('2026-12-24T21:00:00Z');

test('a running time keeps its seconds in place for the first hour', () => {
  assert.deepEqual([0, 9, 59, 60, 63, 720, 3599, 3600, 3900].map(elapsed), ['0 s', '9 s', '59 s', '1 min 00 s', '1 min 03 s', '12 min 00 s', '59 min 59 s', '1 h 00 min', '1 h 05 min']);
  assert.deepEqual([63, 720].map(duration), ['1 min 03 s', '12 min'], 'a time that ended leaves out a zero');
});

test('an elapsed time names its start, its length for machines and what it reads now', () => {
  const tag = elapsedTag('2026-12-24T21:00:00Z', started + 63_400);
  assert.match(tag, /datetime="PT1M3S"/);
  assert.match(tag, new RegExp(`data-elapsed-since="${started}"`));
  assert.match(tag, /title="Started /);
  assert.match(tag, />1 min 03 s<\/time>$/);
  assert.match(elapsedTag(started, started - 5000), />0 s</, 'a server clock slightly ahead of the browser reads as zero');
  assert.equal(elapsedTag(null), '');
  assert.equal(elapsedTag('soon'), '');
});

function element(since, textContent) {
  const attributes = {};
  return { dataset: { elapsedSince: String(since) }, textContent, setAttribute: (name, value) => { attributes[name] = value; }, attributes };
}

test('a tick moves every elapsed time on the page and leaves an unchanged one alone', () => {
  const moved = element(started, '4 s');
  const still = element(started, '7 s');
  tickElapsed({ querySelectorAll: () => [moved, still] }, started + 7000);
  assert.equal(moved.textContent, '7 s');
  assert.equal(moved.attributes.datetime, 'PT7S');
  assert.deepEqual(still.attributes, {});
  assert.doesNotThrow(() => tickElapsed(null));
});

test('times stand still when the page is hidden, paused or no longer hears from the server', () => {
  const now = started;
  assert.equal(mayTick({ visible: true, paused: false, lastUpdated: now - 30_000 }, now), true);
  assert.equal(mayTick({ visible: false, paused: false, lastUpdated: now }, now), false);
  assert.equal(mayTick({ visible: true, paused: true, lastUpdated: now }, now), false);
  assert.equal(mayTick({ visible: true, paused: false, lastUpdated: null }, now), false);
  assert.equal(mayTick({ visible: true, paused: false, lastUpdated: now - 61_000 }, now), false);
});
