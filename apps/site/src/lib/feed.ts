import { SITE_NAME, SITE_URL } from '../config/site.ts';
import { LOCALE_TAGS, type Locale } from '../i18n/config.ts';
import { dictionary } from '../i18n/index.ts';
import { absoluteUrl, routePath } from '../i18n/routes.ts';

export interface FeedItem {
  title: string;
  description: string;
  path: string;
  published: Date;
}

const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

const escape = (text: string) => text.replace(/[&<>"]/g, (character) => ENTITIES[character] ?? '');

export function feedPath(locale: Locale): string {
  return `${routePath('articles', locale)}/feed.xml`;
}

/** The blog as an RSS 2.0 feed, one per language. */
export function feedOf(items: readonly FeedItem[], locale: Locale): string {
  const { articlesTitle, articlesDescription } = dictionary(locale).meta;
  const entries = items.map(({ title, description, path, published }) => {
    const url = absoluteUrl(path, SITE_URL);
    return `    <item>
      <title>${escape(title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${published.toUTCString()}</pubDate>
      <description>${escape(description)}</description>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escape(`${SITE_NAME}: ${articlesTitle}`)}</title>
    <link>${absoluteUrl(routePath('articles', locale), SITE_URL)}</link>
    <atom:link href="${absoluteUrl(feedPath(locale), SITE_URL)}" rel="self" type="application/rss+xml"/>
    <description>${escape(articlesDescription)}</description>
    <language>${LOCALE_TAGS[locale]}</language>
${entries.join('\n')}
  </channel>
</rss>
`;
}
