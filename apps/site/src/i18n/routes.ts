import type { AudienceId } from '../data/audiences.ts';
import type { FeatureId } from '../data/features.ts';
import { DEFAULT_LOCALE, LOCALES, LOCALE_TAGS, type Locale } from './config.ts';

export const ROUTES = {
  home: '',
  features: '/features',
  desktop: '/desktop',
  desktopPrivacy: '/desktop/privacy',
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

export type AudienceKey = `audience:${AudienceId}`;

export type PageKey = RouteKey | ArticleKey | FeatureKey | AudienceKey;

export function articleKey(slug: string): ArticleKey {
  return `article:${slug}`;
}

export function featureKey(id: FeatureId): FeatureKey {
  return `feature:${id}`;
}

export function audienceKey(id: AudienceId): AudienceKey {
  return `audience:${id}`;
}

/** Pages under a page of the menu that is not a family. */
const PARENTS: Partial<Record<RouteKey, RouteKey>> = { desktopPrivacy: 'desktop' };

export function isRouteKey(key: PageKey): key is RouteKey {
  return Object.hasOwn(ROUTES, key);
}

const FAMILIES = {
  article: { section: 'articles', folder: ROUTES.articles },
  feature: { section: 'features', folder: ROUTES.features },
  audience: { section: 'home', folder: '/for' },
} as const satisfies Record<string, { section: RouteKey; folder: string }>;

function familyOf(key: Exclude<PageKey, RouteKey>) {
  const [family, slug] = key.split(':') as [keyof typeof FAMILIES, string];
  return { ...FAMILIES[family], slug };
}

/** The page that a page belongs to: one in the menu, or the home page. */
export function sectionOf(key: PageKey): RouteKey {
  return isRouteKey(key) ? (PARENTS[key] ?? key) : familyOf(key).section;
}

function pagePath(key: PageKey): string {
  if (isRouteKey(key)) return ROUTES[key];
  const { folder, slug } = familyOf(key);
  return `${folder}/${slug}`;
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
