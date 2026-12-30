import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { chromium, type Browser, type Page } from 'playwright-core';

import type { Size, Still } from '../src/data/stills.ts';
import { findChromium } from './chromium.ts';
import { startDemo } from './demo.ts';
import { STILLS_ROUTE } from './stills-route.ts';

const site = fileURLToPath(new URL('..', import.meta.url));
const folder = join(site, 'public/media/stills');
const editor = fileURLToPath(
  new URL('../../unfold/docs/images/vscode-session.png', import.meta.url),
);
const SCREENS = {
  wide: { width: 1000, height: 900 },
  narrow: { width: 390, height: 844 },
} as const;
const EDITOR = {
  wide: { x: 0, y: 40, width: 1110, height: 650 },
  narrow: { x: 52, y: 40, width: 336, height: 264 },
} as const;
const PIXEL_RATIO = 2;
const AIR = 14;
const WIDEST_PICTURE = 1200;
const run = promisify(execFile);

interface Box extends Size {
  x: number;
  y: number;
}

async function toWebp(from: string, to: string, part?: Box): Promise<void> {
  const crop = part ? `crop=${part.width}:${part.height}:${part.x}:${part.y},` : '';
  await run('ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-y', '-i', from],
    ...['-vf', `${crop}scale='min(iw,${WIDEST_PICTURE})':-2:flags=lanczos`],
    ...['-c:v', 'libwebp', '-compression_level', '6', '-quality', '50', to],
  ]);
}

/** Runs in the page: goes back to its top and takes away what floats over it, such as the menu at the bottom of a phone. */
function hideFloating(): void {
  for (const element of document.querySelectorAll<HTMLElement>('body *')) {
    const { position } = getComputedStyle(element);
    if (position === 'fixed') element.style.display = 'none';
    if (position === 'sticky') element.style.position = 'static';
  }
  (document.activeElement as HTMLElement | null)?.blur();
  scrollTo(0, 0);
}

/** The part of the page from the top of one element to the bottom of another, with a little air around it. */
function around(start: Box | null, end: Box | null, below: number): Box {
  if (!start || !end) throw new Error('A part of the demo that a picture shows is not visible.');
  return {
    x: Math.round(start.x - AIR),
    y: Math.round(start.y - AIR),
    width: Math.round(start.width + 2 * AIR),
    height: Math.round(end.y + end.height - start.y + AIR + below),
  };
}

async function openDemo(browser: Browser, viewport: Size): Promise<Page> {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: PIXEL_RATIO,
    colorScheme: 'light',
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

/** Finds every feature page's part in the deterministic demo and, given a folder, photographs it there. */
export async function walkStills(to?: string): Promise<Record<string, Still>> {
  const data = await mkdtemp(join(tmpdir(), 'unfold-stills-'));
  const { app, base } = await startDemo(data);
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
  });
  const stills: Record<string, Partial<Still>> = {};
  try {
    for (const [size, viewport] of Object.entries(SCREENS)) {
      const page = await openDemo(browser, viewport);
      for (const [id, { screen, narrow, arrange, ...wide }] of Object.entries(STILLS_ROUTE)) {
        await page.goto(`${base}/?still=${id}#${screen}`);
        const { part, until, closed } = (size === 'narrow' && narrow) || wide;
        const start = page.locator(part).first();
        const end = until ? page.locator(until).first() : start;
        const ready = async () => {
          await arrange?.(page);
          await Promise.all([start.waitFor(), end.waitFor()]);
        };
        await ready().catch((error: unknown) => {
          throw new Error(
            `The picture for "${id}" no longer matches Unfold. Change apps/site/scripts/stills-route.ts, and the copy under features.pages.${id} when the feature changed.`,
            { cause: error },
          );
        });
        await page.waitForLoadState('networkidle');
        await page.evaluate(hideFloating);
        const clip = around(
          await start.boundingBox(),
          await end.boundingBox(),
          until && !closed ? 0 : AIR,
        );
        (stills[id] ??= {})[size as keyof typeof SCREENS] = {
          width: clip.width,
          height: clip.height,
        };
        if (!to) continue;
        const png = join(data, `${id}-${size}.png`);
        await page.screenshot({ path: png, fullPage: true, clip });
        await toWebp(png, join(to, size === 'wide' ? `${id}.webp` : `${id}-narrow.webp`));
      }
      await page.context().close();
    }
  } finally {
    await browser.close();
    await app.close();
    await rm(data, { recursive: true, force: true });
  }
  return stills as Record<string, Still>;
}

/** Takes the pictures on the feature pages again, so that they show Unfold as it is now. */
export async function takeStills(version: string): Promise<number> {
  await mkdir(folder, { recursive: true });
  const stills = await walkStills(folder);
  await toWebp(editor, join(folder, 'in-your-editor.webp'), EDITOR.wide);
  await toWebp(editor, join(folder, 'in-your-editor-narrow.webp'), EDITOR.narrow);
  stills['in-your-editor'] = {
    wide: { width: EDITOR.wide.width, height: EDITOR.wide.height },
    narrow: { width: EDITOR.narrow.width, height: EDITOR.narrow.height },
  };
  await writeFile(
    join(site, 'src/data/stills.json'),
    `${JSON.stringify({ unfoldVersion: version, stills }, null, 2)}\n`,
  );
  return Object.keys(stills).length;
}
