import { AUDIENCES } from '../data/audiences.ts';
import { FEATURES } from '../data/features.ts';
import type { Locale } from '../i18n/config.ts';
import { dictionary } from '../i18n/index.ts';
import { articleKey, audienceKey, featureKey, type PageKey } from '../i18n/routes.ts';
import { articlesIn, cardOf, slugOf } from './articles.ts';
import { shareImagePath, type ShareCard } from './share-image.ts';

/** Every link preview of one language, from the words of the page it belongs to. */
export async function shareCards(locale: Locale): Promise<ShareCard[]> {
  const { meta, features, audiences, desktop, film, articles, changes } = dictionary(locale);
  const card = (key: PageKey, title: string, text: string): ShareCard => ({
    image: shareImagePath(key, locale),
    title,
    text,
  });
  return [
    card('home', meta.shareTitle, meta.shareText),
    card('features', features.title, features.lede),
    card('desktop', desktop.title, meta.desktopDescription),
    card('try', film.title, film.lede),
    card('articles', articles.title, meta.articlesDescription),
    card('changes', changes.title, meta.changesDescription),
    ...FEATURES.map(({ id }) =>
      card(featureKey(id), features.pages[id].title, features.pages[id].name),
    ),
    ...AUDIENCES.map(({ id }) =>
      card(audienceKey(id), audiences.pages[id].title, audiences.pages[id].name),
    ),
    ...(await articlesIn(locale)).map((article) => {
      const { title, description, counted } = cardOf(article, locale);
      return { ...card(articleKey(slugOf(article)), title, description), counted };
    }),
  ];
}
