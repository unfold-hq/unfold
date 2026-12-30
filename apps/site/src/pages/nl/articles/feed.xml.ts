import type { APIRoute } from 'astro';

import { articlesIn, feedItemOf } from '../../../lib/articles.ts';
import { feedOf } from '../../../lib/feed.ts';

export const GET: APIRoute = async () => {
  const articles = await articlesIn('nl');
  return new Response(
    feedOf(
      articles.map((article) => feedItemOf(article, 'nl')),
      'nl',
    ),
    { headers: { 'content-type': 'application/rss+xml; charset=utf-8' } },
  );
};
