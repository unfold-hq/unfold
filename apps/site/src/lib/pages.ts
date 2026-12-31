import { AUDIENCES } from '../data/audiences.ts';
import { FEATURES } from '../data/features.ts';
import type { Locale } from '../i18n/config.ts';
import { ROUTES, type RouteKey } from '../i18n/routes.ts';
import { articlesIn } from './articles.ts';

/** Pages that answer an action or a mistake, and that no link or search result leads to. */
const UNLISTED: readonly RouteKey[] = ['thanks', 'signupProblem', 'notFound'];

/** How many pages a visitor can find in one language. */
export async function pageCount(locale: Locale): Promise<number> {
  const listed = Object.keys(ROUTES).length - UNLISTED.length;
  return listed + FEATURES.length + AUDIENCES.length + (await articlesIn(locale)).length;
}
