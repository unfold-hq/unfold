import type { FeatureId } from '../data/features.ts';
import { DEFAULT_LOCALE, LOCALES, LOCALE_TAGS, type Locale } from './config.ts';

export const ROUTES = {
  home: '',
  features: '/features',
  try: '/try',
  articles: '/articles',
  changes: '/changes',
  privacy: '/privacy',
  thanks: '/thanks',
  signupProblem: '/signup-problem',
  notFound: '/404',
} as const;

export type RouteKey = keyof typeof ROUTES;

export type ArticleKey = `article:${string}`;

export type FeatureKey = `feature:${FeatureId}`;

export type PageKey = RouteKey | ArticleKey | FeatureKey;

export function articleKey(slug: string): ArticleKey {
  return `article:${slug}`;
}

export function featureKey(id: FeatureId): FeatureKey {
  return `feature:${id}`;
}

function isRouteKey(key: PageKey): key is RouteKey {
  return Object.hasOwn(ROUTES, key);
}

/** The page in the menu that a page belongs to. */
export function sectionOf(key: PageKey): RouteKey {
  if (isRouteKey(key)) return key;
  return key.startsWith('article:') ? 'articles' : 'features';
}

function pagePath(key: PageKey): string {
  if (isRouteKey(key)) return ROUTES[key];
  const [kind, slug] = key.split(':');
  return `${kind === 'article' ? ROUTES.articles : ROUTES.features}/${slug}`;
}

export function routePath(key: PageKey, locale: Locale): string {
  const prefix = locale === DEFAULT_LOCALE ? '' : `/${locale}`;
  return `${prefix}${pagePath(key)}` || '/';
}

export function absoluteUrl(path: string, site: string): string {
  return new URL(path, site).href;
}

export interface Alternate {
  hreflang: string;
  href: string;
}

export function alternatesFor(key: PageKey, site: string): Alternate[] {
  return [
    ...LOCALES.map((locale) => ({
      hreflang: LOCALE_TAGS[locale],
      href: absoluteUrl(routePath(key, locale), site),
    })),
    { hreflang: 'x-default', href: absoluteUrl(routePath(key, DEFAULT_LOCALE), site) },
  ];
}
