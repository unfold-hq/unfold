import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { chromium, type Browser, type Page } from 'playwright-core';

import {
  stillFile,
  type Size,
  type Still,
  type StillSize,
  type Theme,
} from '../src/data/stills.ts';
import { findChromium } from './chromium.ts';
import { startDemo } from './demo.ts';
import { STILLS_ROUTE } from './stills-route.ts';

const site = fileURLToPath(new URL('..', import.meta.url));
const folder = join(site, 'public/media/stills');
const editor = fileURLToPath(
  new URL('../../unfold/docs/images/vscode-session.png', import.meta.url),
);
const SCREENS: Readonly<Record<StillSize, Size>> = {
  wide: { width: 1000, height: 900 },
  narrow: { width: 390, height: 844 },
};
const THEMES: readonly Theme[] = ['light', 'dark'];
const EDITOR = {
  wide: { x: 0, y: 40, width: 1110, height: 650 },
  narrow: { x: 52, y: 40, width: 336, height: 264 },
} as const;
const PIXEL_RATIO = 2;
const AIR = 14;
const run = promisify(execFile);

interface Box extends Size {
  x: number;
  y: number;
}

interface Photo {
  png: string;
  file: string;
  part?: Box;
}

/** Keeps every pixel and its full colour, so that small letters stay sharp on a high-density screen. */
async function toAvif({ png, file, part }: Photo, to: string): Promise<void> {
  const crop = part ? `crop=${part.width}:${part.height}:${part.x}:${part.y},` : '';
  await run('ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-y', '-i', png],
    ...['-vf', `${crop}scale=out_color_matrix=bt709:out_range=full,format=yuv444p`],
    ...['-colorspace', 'bt709', '-color_primaries', 'bt709'],
    ...['-color_trc', 'iec61966-2-1', '-color_range', 'pc'],
    ...['-c:v', 'libaom-av1', '-still-picture', '1', '-crf', '32', '-cpu-used', '4'],
    join(to, file),
  ]);
}

/** Runs in the page: goes back to the top, takes away what floats over the page and leaves nothing in focus. */
function settle(): void {
  (document.activeElement as HTMLElement | null)?.blur();
  for (const element of document.querySelectorAll<HTMLElement>('body *')) {
    const { position } = getComputedStyle(element);
    if (position === 'fixed') element.style.display = 'none';
    if (position === 'sticky') element.style.position = 'static';
  }
  window.scrollTo(0, 0);
}

/** Runs in the page: hides what stands wholly outside the part, so that no edge of a neighbour shows in the air around it. */
function hideNeighbours({ x, y, width, height }: Box): void {
  for (const element of document.querySelectorAll<HTMLElement>('body *')) {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const beside = box.right <= x || box.left >= x + width;
    const aboveOrBelow = box.bottom <= y || box.top >= y + height;
    if (beside || aboveOrBelow) element.style.visibility = 'hidden';
  }
}

/** The part of the page from the top of one element to the bottom of another, from its left to its right. */
function between(start: Box | null, end: Box | null): Box {
  if (!start || !end) throw new Error('A part of the demo that a picture shows is not visible.');
  return { ...start, height: end.y + end.height - start.y };
}

/** The part with a little air around it. */
function withAir(part: Box, below: number): Box {
  return {
    x: Math.round(part.x - AIR),
    y: Math.round(part.y - AIR),
    width: Math.round(part.width + 2 * AIR),
    height: Math.round(part.height + AIR + below),
  };
}

async function openDemo(browser: Browser, viewport: Size): Promise<Page> {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: PIXEL_RATIO,
    locale: 'en-GB',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  await page.addInitScript(() =>
    localStorage.setItem('unfold.help', JSON.stringify({ off: true })),
  );
  return page;
}

/** Finds every feature page's part on one screen, in a demo of its own, and photographs it when told where to. */
async function walkScreen(
  browser: Browser,
  base: string,
  size: StillSize,
  data: string,
  to?: string,
) {
  const page = await openDemo(browser, SCREENS[size]);
  const sizes: Record<string, Size> = {};
  for (const [id, { screen, arrange, narrow, ...wide }] of Object.entries(STILLS_ROUTE)) {
    await page.goto(`${base}/?still=${id}#${screen}`);
    const { part, until, closed } = (size === 'narrow' && narrow) || wide;
    const start = page.locator(part).first();
    const end = until ? page.locator(until).first() : start;
    try {
      await arrange?.(page);
      await Promise.all([start.waitFor(), end.waitFor()]);
    } catch (error) {
      throw new Error(
        `The picture for "${id}" no longer matches Unfold. Change apps/site/scripts/stills-route.ts, and the copy under features.pages.${id} when the feature changed.`,
        { cause: error },
      );
    }
    await page.waitForLoadState('networkidle');
    await page.evaluate(settle);
    const below = until && !closed ? 0 : AIR;
    const shown = between(await start.boundingBox(), await end.boundingBox());
    await page.evaluate(hideNeighbours, shown);
    const clip = withAir(shown, below);
    sizes[id] = { width: clip.width, height: clip.height };
    if (!to) continue;
    const photos: Photo[] = [];
    for (const theme of THEMES) {
      const file = stillFile(id, theme, size);
      const png = join(data, `${file}.png`);
      await page.emulateMedia({ colorScheme: theme });
      await page.screenshot({ path: png, fullPage: true, clip });
      photos.push({ png, file });
    }
    await Promise.all(photos.map((photo) => toAvif(photo, to)));
  }
  return sizes;
}

/** Finds every feature page's part in the deterministic demo and, given a folder, photographs it there in light and in dark. */
export async function walkStills(to?: string): Promise<Record<string, Still>> {
  const data = await mkdtemp(join(tmpdir(), 'unfold-stills-'));
  const demos = {
    wide: await startDemo(join(data, 'wide')),
    narrow: await startDemo(join(data, 'narrow')),
  };
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
  });
  const walk = (size: StillSize) => walkScreen(browser, demos[size].base, size, data, to);
  try {
    const [wide, narrow] = await Promise.all([walk('wide'), walk('narrow')]);
    return Object.fromEntries(
      Object.entries(wide).map(([id, size]) => [id, { wide: size, narrow: narrow[id]! }]),
    );
  } finally {
    await browser.close();
    await Promise.all([demos.wide.app.close(), demos.narrow.app.close()]);
    await rm(data, { recursive: true, force: true });
  }
}

/** Takes the pictures on the feature pages again, so that they show Unfold as it is now. */
export async function takeStills(version: string): Promise<number> {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const stills = await walkStills(folder);
  for (const size of ['wide', 'narrow'] as const) {
    const part = EDITOR[size];
    await toAvif({ png: editor, file: stillFile('in-your-editor', 'dark', size), part }, folder);
    (stills['in-your-editor'] ??= {} as Still)[size] = { width: part.width, height: part.height };
  }
  await writeFile(
    join(site, 'src/data/stills.json'),
    `${JSON.stringify({ unfoldVersion: version, stills }, null, 2)}\n`,
  );
  return Object.keys(stills).length;
}
