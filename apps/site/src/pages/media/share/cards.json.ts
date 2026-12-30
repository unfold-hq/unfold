import type { APIRoute } from 'astro';

import { LOCALES } from '../../../i18n/config.ts';
import { shareCards } from '../../../lib/share-cards.ts';

/** The words for `scripts/share-cards.ts`, which draws the pictures and then removes this file from the build. */
export const GET: APIRoute = async () =>
  Response.json((await Promise.all(LOCALES.map(shareCards))).flat());
