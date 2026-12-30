import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('..', import.meta.url));

const mixesShorthandAndTimeline = (css: string): boolean =>
  [...css.matchAll(/\{([^{}]*)\}/g)].some(
    ([, rule = '']) => /\banimation:/.test(rule) && /\banimation-timeline:/.test(rule),
  );

test('a scroll-driven animation is written in separate properties, or the build breaks it', () => {
  assert.ok(mixesShorthandAndTimeline('a { animation: b both; animation-timeline: view(); }'));
  assert.ok(!mixesShorthandAndTimeline('a { animation-name: b; animation-timeline: view(); }'));
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((path) =>
    /\.(astro|css)$/.test(path),
  );
  for (const path of files)
    assert.ok(!mixesShorthandAndTimeline(readFileSync(join(src, path), 'utf8')), path);
});
