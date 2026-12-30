import { getCollection, type CollectionEntry } from 'astro:content';

import type { Locale } from '../i18n/config.ts';
import { articleKey, routePath } from '../i18n/routes.ts';
import type { FeedItem } from './feed.ts';
import { curly } from './typography.ts';

export type Article = CollectionEntry<'articles'>;

export function slugOf(article: Article): string {
  return article.id.slice(article.id.indexOf('/') + 1);
}

/** What a list, a feed or a link preview says about an article. */
export interface ArticleCard {
  title: string;
  description: string;
  path: string;
  published: Date;
  counted: Article['data']['counted'];
}

export function cardOf(article: Article, locale: Locale): ArticleCard {
  const { title, description, published, counted } = article.data;
  return {
    title: curly(title),
    description: curly(description),
    path: routePath(articleKey(slugOf(article)), locale),
    published,
    counted,
  };
}

export function feedItemOf(article: Article, locale: Locale): FeedItem {
  const html = article.rendered?.html;
  if (!html) throw new Error(`${article.id} has no text for the feed`);
  return { ...cardOf(article, locale), html };
}

export async function articlesIn(locale: Locale): Promise<Article[]> {
  const articles = await getCollection('articles', ({ id }) => id.startsWith(`${locale}/`));
  return articles.sort(
    (a, b) => b.data.published.getTime() - a.data.published.getTime() || a.id.localeCompare(b.id),
  );
}

/** The article to read after this one: the next older one, and after the oldest the newest. */
export function nextAfter(article: Article, articles: readonly Article[]): Article | undefined {
  const place = articles.findIndex(({ id }) => id === article.id);
  const next = articles[(place + 1) % articles.length];
  return next?.id === article.id ? undefined : next;
}

export async function articlePaths(locale: Locale) {
  const articles = await articlesIn(locale);
  return articles.map((article) => ({
    params: { slug: slugOf(article) },
    props: { article, next: nextAfter(article, articles) },
  }));
}
