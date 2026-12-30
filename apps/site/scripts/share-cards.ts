import { existsSync } from 'node:fs';
import { glob, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium, type Page } from 'playwright-core';

import { blockField } from '../src/lib/blocks.ts';
import { brandFontUrls } from '../src/lib/brand.ts';
import { SHARE_IMAGE_SIZE, type ShareCard } from '../src/lib/share-image.ts';
import { findChromium } from './chromium.ts';

const MAX_BYTES_MESSENGERS_PREVIEW = 300 * 1024;
const MAX_FIELD = { width: 480, height: 148 };

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const cardsPath = `${dist}/media/share/cards.json`;
const source = (path: string) => readFile(new URL(`../src/${path}`, import.meta.url), 'utf8');

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Geometry {
  master: { bounds: string; ink: string; accent: string };
  wordmark: { viewBox: string; d: string };
  lockup: { viewBox: string; mark: Box; wordmark: Box };
}

const { master, wordmark, lockup } = JSON.parse(await source('brand/geometry.json')) as Geometry;
const mark = `<path class="ink" d="${master.ink}"/><path class="accent" d="${master.accent}"/>`;

const words = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\S+-\S+/g, '<span>$&</span>');

const box = ({ x, y, width, height }: Box) =>
  `x="${x}" y="${y}" width="${width}" height="${height}"`;

async function brandCssWithFonts(): Promise<string> {
  let css = await source('styles/brand.css');
  for (const url of brandFontUrls(css)) {
    const font = await readFile(`${dist}${url}`);
    css = css.replace(url, `data:font/woff2;base64,${font.toString('base64')}`);
  }
  return css;
}

function counts({ hit, of, caption }: NonNullable<ShareCard['counted']>): string {
  const field = blockField(hit, of);
  const scale = Math.min(MAX_FIELD.width / field.width, MAX_FIELD.height / field.height);
  const size = `width="${field.width * scale}" height="${field.height * scale}"`;
  return `<div class="counts">
  <svg ${size} viewBox="0 0 ${field.width} ${field.height}"><path class="rest" d="${field.rest}"/><path class="ink" d="${field.hit}"/></svg>
  <p>${words(caption)}</p>
</div>`;
}

const cardMarkup = ({ title, text, counted }: ShareCard): string => `<header>
  <svg viewBox="${lockup.viewBox}">
    <svg viewBox="${master.bounds}" ${box(lockup.mark)}>${mark}</svg>
    <svg class="ink" viewBox="${wordmark.viewBox}" ${box(lockup.wordmark)}><path d="${wordmark.d}"/></svg>
  </svg>
</header>
<h1>${words(title)}</h1>
${counted ? counts(counted) : `<p>${words(text)}</p>`}`;

const cardCss = `
* { margin: 0; box-sizing: border-box; }
span { white-space: nowrap; }
body {
  width: ${SHARE_IMAGE_SIZE.width}px;
  height: ${SHARE_IMAGE_SIZE.height}px;
  padding: 64px 72px;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  background: var(--brand-paper);
  color: var(--brand-ink);
  font-family: var(--brand-font);
  font-stretch: var(--brand-font-stretch);
}
header svg { display: block; height: 60px; }
header svg svg { height: revert-layer; }
.ink { fill: var(--brand-ink); }
.accent { fill: var(--brand-accent); }
.rest { fill: color-mix(in oklab, var(--brand-ink) 20%, var(--brand-paper)); }
h1 { align-self: center; font-weight: 800; line-height: 1; letter-spacing: -0.045em; text-wrap: balance; }
p { max-width: 960px; font-size: 32px; line-height: 1.35; color: var(--brand-muted); text-wrap: balance; }
.counts { display: grid; grid-template-columns: auto 1fr; gap: 40px; align-items: end; }
.counts svg { display: block; }
.counts p { font-size: 30px; }
`;

/** Sets the title as large as the room between the wordmark and the last line allows. */
async function fitTitle(page: Page): Promise<void> {
  const fits = await page.evaluate(() => {
    const title = document.querySelector('h1');
    const above = title?.previousElementSibling?.getBoundingClientRect();
    const below = title?.nextElementSibling?.getBoundingClientRect();
    if (!title || !above || !below) return false;
    const room = below.top - above.bottom - 64;
    for (let size = 116; size >= 48; size -= 2) {
      title.style.fontSize = `${size}px`;
      if (title.scrollHeight <= room && title.scrollWidth <= title.clientWidth) return true;
    }
    return false;
  });
  if (!fits) throw new Error(`"${await page.locator('h1').innerText()}" does not fit on its card.`);
}

function chromiumOrNothing(): string | undefined {
  try {
    return findChromium();
  } catch (error) {
    if (process.argv.includes('--required')) throw error;
    return undefined;
  }
}

const executablePath = chromiumOrNothing();
if (!executablePath) {
  console.log('No Chromium found, so shared links of this build show no picture.');
  process.exit(0);
}

const cards = JSON.parse(await readFile(cardsPath, 'utf8')) as ShareCard[];
const css = `${await brandCssWithFonts()}${cardCss}`;
const browser = await chromium.launch({
  executablePath,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage({ viewport: SHARE_IMAGE_SIZE, colorScheme: 'light' });
  await page.setContent(`<!doctype html><style>${css}</style><body></body>`);
  for (const card of cards) {
    await page.evaluate((markup) => {
      document.body.innerHTML = markup;
    }, cardMarkup(card));
    await page.evaluate(() => document.fonts.ready);
    await fitTitle(page);
    const image = await page.screenshot();
    if (image.length > MAX_BYTES_MESSENGERS_PREVIEW)
      throw new Error(`${card.image} has ${image.length} bytes; messengers show no such picture.`);
    await mkdir(dirname(`${dist}${card.image}`), { recursive: true });
    await writeFile(`${dist}${card.image}`, image);
  }
} finally {
  await browser.close();
}
await rm(cardsPath);

for await (const file of glob('**/*.html', { cwd: dist, exclude: ['demo/**'] })) {
  const html = await readFile(`${dist}/${file}`, 'utf8');
  const image = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
  if (!image || !existsSync(`${dist}${new URL(image).pathname}`))
    throw new Error(`${file} promises a picture that nobody drew: ${image ?? 'none'}`);
}
console.log(`Drew ${cards.length} link previews.`);
