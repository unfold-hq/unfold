import { DEFAULT_LOCALE, type Locale } from '../i18n/config.ts';
import { routePath, sectionOf, type PageKey } from '../i18n/routes.ts';

export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;

const WITH_A_CARD: readonly PageKey[] = ['features', 'desktop', 'try', 'articles', 'changes'];

/** What the picture beside a shared link says. */
export interface ShareCard {
  image: string;
  title: string;
  text: string;
  /** Only a post that counted something: its blocks, with what they stand for. */
  counted?: { hit: number; of: number; caption: string } | undefined;
}

/** The picture of a page; a page without a card of its own shows the one of the home page. */
export function shareImagePath(key: PageKey, locale: Locale): string {
  const hasCard = WITH_A_CARD.includes(key) || sectionOf(key) !== key;
  const page = hasCard ? routePath(key, DEFAULT_LOCALE) : '/home';
  return `/media/share/${locale}${page}.png`;
}
