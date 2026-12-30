import { getCollection, type CollectionEntry } from 'astro:content';

import type { Locale } from '../i18n/config.ts';

export type Article = CollectionEntry<'articles'>;

export function slugOf(article: Article): string {
  return article.id.slice(article.id.indexOf('/') + 1);
}

export async function articlesIn(locale: Locale): Promise<Article[]> {
  const articles = await getCollection('articles', ({ id }) => id.startsWith(`${locale}/`));
  return articles.sort((a, b) => b.data.published.getTime() - a.data.published.getTime());
}

export async function articlePaths(locale: Locale) {
  return (await articlesIn(locale)).map((article) => ({
    params: { slug: slugOf(article) },
    props: { article },
  }));
}
