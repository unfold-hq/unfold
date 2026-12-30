import { readFile } from 'node:fs/promises';

import type { Locale } from '../src/i18n/config.ts';
import { dictionary } from '../src/i18n/index.ts';
import type { ShareImageSource } from '../src/lib/share-image.ts';

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');

export async function shareImageSource(locale: Locale): Promise<ShareImageSource> {
  const { shareTitle, shareText } = dictionary(locale).meta;
  return {
    title: shareTitle,
    text: shareText,
    brandCss: await read('../src/styles/brand.css'),
    geometry: await read('../src/brand/geometry.json'),
    script: await read('./render-share-images.ts'),
  };
}
