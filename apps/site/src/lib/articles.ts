import { getCollection, type CollectionEntry } from 'astro:content';

import { LOCALE_TAGS, type Locale } from '../i18n/config.ts';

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

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function longDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(LOCALE_TAGS[locale], {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(date);
}
