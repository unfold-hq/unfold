import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import { SOURCES, sourceOf } from './counts.ts';

const OWN = 'unfoldhq.dev';

describe('where an arrival comes from', () => {
  test('is the name of a site on the list, never its address', () => {
    for (const [referrer, source] of [
      ['https://www.linkedin.com/', 'linkedin'],
      ['https://lnkd.in/abc', 'linkedin'],
      ['android-app://com.linkedin.android/', 'linkedin'],
      ['https://www.google.com/', 'google'],
      ['https://www.google.co.uk/search?q=unfold', 'google'],
      ['https://gemini.google.com/app', 'gemini'],
      ['https://news.ycombinator.com/item?id=1', 'hackernews'],
      ['https://t.co/x', 'x'],
      ['https://docs.unfoldhq.dev/', 'docs'],
    ] as const)
      assert.equal(sourceOf(referrer, OWN), source, referrer);
  });

  test('is only "other" for a site that is not on the list, so no address of it is kept', () => {
    for (const referrer of [
      'https://wiki.example.nl/people/jan',
      'https://notlinkedin.com/',
      'https://google.example.com/',
    ])
      assert.equal(sourceOf(referrer, OWN), 'other', referrer);
  });

  test('is "direct" without a referrer', () => {
    assert.equal(sourceOf('', OWN), 'direct');
  });

  test('is nothing for a step from one page of the site to the next', () => {
    assert.equal(sourceOf('https://unfoldhq.dev/nl/try', OWN), undefined);
  });

  test('only ever is a name the Worker accepts', () => {
    for (const referrer of ['', 'https://x.com/', 'https://example.org/'])
      assert.ok(SOURCES.includes(sourceOf(referrer, OWN) ?? 'other'));
  });
});
