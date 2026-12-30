import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { LOCALES, type Locale } from '../src/i18n/config.ts';
import { brandFontUrls } from '../src/lib/brand.ts';
import {
  SHARE_IMAGE_SIZE,
  shareImageDigest,
  shareImagePath,
  type ShareImageSource,
} from '../src/lib/share-image.ts';
import { shareImageSource } from './share-image-source.ts';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const manifestPath = fileURLToPath(new URL('../src/data/share-images.json', import.meta.url));

interface Geometry {
  master: { bounds: string; ink: string; accent: string };
  wordmark: { viewBox: string; d: string };
  lockup: {
    viewBox: string;
    mark: Record<'x' | 'y' | 'width' | 'height', number>;
    wordmark: Record<'x' | 'y' | 'width' | 'height', number>;
  };
}

const box = ({ x, y, width, height }: Geometry['lockup']['mark']) =>
  `x="${x}" y="${y}" width="${width}" height="${height}"`;

async function withEmbeddedFonts(css: string): Promise<string> {
  let embedded = css;
  for (const url of brandFontUrls(css)) {
    const font = await readFile(`${publicDir}${url}`);
    embedded = embedded.replace(url, `data:font/woff2;base64,${font.toString('base64')}`);
  }
  return embedded;
}

async function shareCard(source: ShareImageSource, locale: Locale): Promise<string> {
  const { master, wordmark, lockup } = JSON.parse(source.geometry) as Geometry;
  const mark = `<path class="ink" d="${master.ink}"/><path class="accent" d="${master.accent}"/>`;
  return `<!doctype html>
<html lang="${locale}">
<style>
${await withEmbeddedFonts(source.brandCss)}
* { margin: 0; box-sizing: border-box; }
body {
  width: ${SHARE_IMAGE_SIZE.width}px;
  height: ${SHARE_IMAGE_SIZE.height}px;
  padding: 72px;
  display: grid;
  grid-template-columns: 1fr 340px;
  column-gap: 56px;
  background: var(--brand-paper);
  color: var(--brand-ink);
  font-family: var(--brand-font);
  font-stretch: var(--brand-font-stretch);
}
.words { display: flex; flex-direction: column; justify-content: space-between; }
.lockup { height: 64px; align-self: flex-start; }
.plane { width: 340px; align-self: center; }
.ink { fill: var(--brand-ink); }
.accent { fill: var(--brand-accent); }
h1 { font-size: 78px; font-weight: 800; line-height: 1.02; letter-spacing: -0.02em; text-wrap: balance; }
p { font-size: 32px; font-weight: 400; line-height: 1.35; color: var(--brand-muted); text-wrap: balance; }
</style>
<div class="words">
  <svg class="lockup" viewBox="${lockup.viewBox}">
    <svg viewBox="${master.bounds}" ${box(lockup.mark)}>${mark}</svg>
    <svg class="ink" viewBox="${wordmark.viewBox}" ${box(lockup.wordmark)}><path d="${wordmark.d}"/></svg>
  </svg>
  <h1>${source.title}</h1>
  <p>${source.text}</p>
</div>
<svg class="plane" viewBox="${master.bounds}">${mark}</svg>
</html>`;
}

const browser = await chromium.launch({
  executablePath: process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage({ viewport: SHARE_IMAGE_SIZE, colorScheme: 'light' });
  const digests: Partial<Record<Locale, string>> = {};
  for (const locale of LOCALES) {
    const source = await shareImageSource(locale);
    await page.setContent(await shareCard(source, locale));
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${publicDir}${shareImagePath(locale)}` });
    digests[locale] = await shareImageDigest(source);
  }
  await writeFile(manifestPath, `${JSON.stringify(digests, null, 2)}\n`);
} finally {
  await browser.close();
}
