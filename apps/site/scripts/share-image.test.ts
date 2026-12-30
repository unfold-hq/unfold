import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';

import { LOCALES } from '../src/i18n/config.ts';
import { SHARE_IMAGE_SIZE, shareImageDigest, shareImagePath } from '../src/lib/share-image.ts';
import { shareImageSource } from './share-image-source.ts';

const MAX_BYTES_MESSENGERS_PREVIEW = 300 * 1024;

const site = (path: string) => new URL(`../${path}`, import.meta.url);

describe('share images', () => {
  for (const locale of LOCALES) {
    test(`${locale} is a PNG of the declared size that messengers will preview`, async () => {
      const png = await readFile(site(`public${shareImagePath(locale)}`));
      assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
      assert.equal(png.readUInt32BE(16), SHARE_IMAGE_SIZE.width);
      assert.equal(png.readUInt32BE(20), SHARE_IMAGE_SIZE.height);
      assert.ok(png.length < MAX_BYTES_MESSENGERS_PREVIEW, `${png.length} bytes`);
    });

    test(`${locale} was rendered from the current words, brand and script`, async () => {
      const manifest = JSON.parse(
        await readFile(site('src/data/share-images.json'), 'utf8'),
      ) as Record<string, string>;
      assert.equal(
        manifest[locale],
        await shareImageDigest(await shareImageSource(locale)),
        'run mise run site-share-images',
      );
    });
  }
});
