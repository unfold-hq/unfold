import type { APIRoute } from 'astro';

import { CHAPTERS } from '../../data/film.ts';
import { LOCALES, type Locale } from '../../i18n/config.ts';
import { dictionary } from '../../i18n/index.ts';
import { webVtt } from '../../lib/captions.ts';

export const getStaticPaths = () => LOCALES.map((locale) => ({ params: { locale } }));

export const GET: APIRoute = ({ params }) => {
  const { chapters } = dictionary(params['locale'] as Locale).film;
  return new Response(
    webVtt(CHAPTERS.map(({ id, start, end }) => ({ start, end, text: chapters[id].text }))),
    { headers: { 'content-type': 'text/vtt; charset=utf-8' } },
  );
};
