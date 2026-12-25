import type { Audience } from '../data/catalogue.ts';
import { DEFAULT_LOCALE, LOCALES, LOCALE_TAGS, type Locale } from './config.ts';

export const ROUTES = {
  home: '',
  features: '/features',
  integrations: '/integrations',
  articles: '/articles',
  forAgencies: '/for/agencies',
  forTeams: '/for/teams',
  forDevelopers: '/for/developers',
  forPlatform: '/for/platform',
  privacy: '/privacy',
  thanks: '/thanks',
  signupProblem: '/signup-problem',
  notFound: '/404',
} as const;

export type RouteKey = keyof typeof ROUTES;

export type ArticleKey = `article:${string}`;

export type PageKey = RouteKey | ArticleKey;

export function articleKey(slug: string): ArticleKey {
  return `article:${slug}`;
}

function isArticleKey(key: PageKey): key is ArticleKey {
  return key.startsWith('article:');
}

function pagePath(key: PageKey): string {
  return isArticleKey(key) ? `${ROUTES.articles}/${key.slice('article:'.length)}` : ROUTES[key];
}

export const AUDIENCE_ROUTES = {
  agencies: 'forAgencies',
  teams: 'forTeams',
  developers: 'forDevelopers',
  platform: 'forPlatform',
} as const satisfies Record<Audience, RouteKey>;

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
