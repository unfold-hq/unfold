import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { feedOf, feedPath } from './feed.ts';

test('the feed lives under the blog of its language', () => {
  assert.equal(feedPath('en'), '/articles/feed.xml');
  assert.equal(feedPath('nl'), '/nl/articles/feed.xml');
});

test('an item keeps its words, and characters that mean something in XML are escaped', () => {
  const feed = feedOf(
    [
      {
        title: 'Runs & <Shifts>',
        description: 'What "we" counted',
        path: '/nl/articles/some-article',
        published: new Date('2026-12-30T00:00:00Z'),
      },
    ],
    'nl',
  );
  assert.match(feed, /<title>Runs &amp; &lt;Shifts&gt;<\/title>/);
  assert.match(feed, /<description>What &quot;we&quot; counted<\/description>/);
  assert.match(feed, /<pubDate>Wed, 30 Dec 2026 00:00:00 GMT<\/pubDate>/);
  assert.match(feed, /<link>[^<]+\/nl\/articles\/some-article<\/link>/);
  assert.match(feed, /<language>nl-NL<\/language>/);
});
