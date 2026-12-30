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
        html: '<p>One</p>',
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

test('an item carries the whole post, with links that work outside the site', () => {
  const feed = feedOf(
    [
      {
        title: 'A post',
        description: 'What it says',
        path: '/articles/a-post',
        published: new Date('2026-12-30T00:00:00Z'),
        html: '<p>See <a href="/articles/other">this</a> and <a href="https://example.com/x">that</a>.</p>',
      },
    ],
    'en',
  );
  const content = /<content:encoded>([^<]+)<\/content:encoded>/.exec(feed)?.[1] ?? '';
  assert.match(content, /^&lt;p&gt;See /);
  assert.match(content, /href=&quot;https?:\/\/[^/&]+\/articles\/other&quot;/);
  assert.match(content, /href=&quot;https:\/\/example\.com\/x&quot;/);
});

test('a post in the feed says that an AI agent wrote it and where it first appeared', () => {
  const post = {
    title: 'A post',
    description: 'What it says',
    path: '/articles/a-post',
    published: new Date('2026-12-30T00:00:00Z'),
    html: '<p>One</p>',
  };
  assert.match(feedOf([post], 'en'), /An AI agent wrote this post.+\/articles\/a-post&quot;/);
  assert.match(feedOf([post], 'nl'), /Een AI-agent schreef dit bericht.+\/articles\/a-post&quot;/);
});
