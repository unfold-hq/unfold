import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { chromium, type Page } from 'playwright-core';

import { candidateTags } from '../../unfold/scripts/changelog.ts';
import { FILM_CHAPTERS } from '../src/data/film-chapters.ts';
import { startDemo } from './demo.ts';
import { FILM_ROUTE } from './film-route.ts';
import { Stage } from './film-stage.ts';

const site = fileURLToPath(new URL('..', import.meta.url));
const media = join(site, 'public/media');
const WINDOW = { width: 1024, height: 576 };
const PIXEL_RATIO = 2;
const FILM = { width: 1600, height: 900 };
const FRAMES_PER_SECOND = 25;
const MAX_FILE_BYTES = 6 * 1024 * 1024;
const SYSTEM_CHROME = '/usr/bin/google-chrome';

interface Frame {
  file: string;
  at: number;
}

interface Recording {
  frames: Frame[];
  starts: number[];
  posterAt: number;
  end: number;
}

function findChromium(): string {
  const configured = process.env['CHROME_PATH'];
  if (configured) return configured;
  const cache = join(homedir(), '.cache/ms-playwright');
  const builds = existsSync(cache)
    ? readdirSync(cache)
        .filter((name) => /^chromium-\d+$/.test(name))
        .sort()
        .reverse()
    : [];
  for (const build of builds)
    for (const folder of ['chrome-linux64', 'chrome-linux']) {
      const binary = join(cache, build, folder, 'chrome');
      if (existsSync(binary)) return binary;
    }
  if (existsSync(SYSTEM_CHROME)) return SYSTEM_CHROME;
  throw new Error('No Chromium found. Set CHROME_PATH or install one with playwright.');
}

const run = promisify(execFile);
const ffmpeg = (...args: string[]) =>
  run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

/** Saves every frame the browser paints, with the moment it was painted. */
async function capture(
  page: Page,
  folder: string,
): Promise<{ frames: Frame[]; stop(): Promise<void> }> {
  const session = await page.context().newCDPSession(page);
  const frames: Frame[] = [];
  const writes: Promise<void>[] = [];
  session.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = join(folder, `${String(frames.length).padStart(5, '0')}.jpg`);
    frames.push({ file, at: metadata.timestamp ?? Date.now() / 1000 });
    writes.push(writeFile(file, Buffer.from(data, 'base64')));
    session.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
  });
  await session.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
  return {
    frames,
    stop: async () => {
      await session.send('Page.stopScreencast');
      await Promise.all(writes);
    },
  };
}

/** Walks the whole film in the deterministic demo and, given a folder, records it there. */
async function walk(folder?: string): Promise<Recording> {
  const data = await mkdtemp(join(tmpdir(), 'unfold-film-data-'));
  const { app, base } = await startDemo(data);
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      `--force-device-scale-factor=${PIXEL_RATIO}`,
      `--window-size=${WINDOW.width},${WINDOW.height}`,
    ],
  });
  try {
    const context = await browser.newContext({
      viewport: null,
      colorScheme: 'light',
      locale: 'en-GB',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    await Stage.prepare(page);
    const [first] = FILM_CHAPTERS;
    await page.goto(`${base}/#${first.demo}`);
    await page.getByRole('main').waitFor();
    const stage = new Stage(page, folder !== undefined);
    await stage.hold(1200);
    const recorder = folder === undefined ? undefined : await capture(page, folder);
    const starts: number[] = [];
    for (const { id } of FILM_CHAPTERS) {
      starts.push(Date.now() / 1000);
      try {
        await FILM_ROUTE[id](stage);
      } catch (error) {
        throw new Error(
          `The film's chapter "${id}" no longer matches Unfold. Change apps/site/scripts/film-route.ts, and the copy under film.chapters.${id} when the feature changed.`,
          { cause: error },
        );
      }
    }
    const end = Date.now() / 1000;
    await recorder?.stop();
    return { frames: recorder?.frames ?? [], starts, posterAt: stage.posterAt ?? end, end };
  } finally {
    await browser.close();
    await app.close();
    await rm(data, { recursive: true, force: true });
  }
}

/** The list ffmpeg reads: each frame, for as long as it stood on screen. */
export function frameList(frames: Frame[], from: number, end: number): string {
  const shown = frames.filter((frame) => frame.at < end);
  const firstShown = Math.max(
    0,
    shown.findLastIndex((frame) => frame.at <= from),
  );
  const visible = shown.slice(firstShown);
  const lines = visible.map((frame, index) => {
    const start = Math.max(frame.at, from);
    const until = visible[index + 1]?.at ?? end;
    return `file '${frame.file}'\nduration ${Math.max(0, until - start).toFixed(4)}`;
  });
  const last = visible.at(-1);
  return ['ffconcat version 1.0', ...lines, last ? `file '${last.file}'` : ''].join('\n');
}

const round = (seconds: number) => Math.round(seconds * 10) / 10;

async function record(): Promise<void> {
  const version = candidateTags().at(-1)?.version;
  if (!version)
    throw new Error(
      'No Unfold release tag is reachable from this commit, so the film cannot say which version it shows. Fetch the tags (git fetch --tags --unshallow) and record again.',
    );
  const work = await mkdtemp(join(tmpdir(), 'unfold-film-'));
  try {
    const { frames, starts, posterAt, end } = await walk(work);
    const from = starts[0] ?? 0;
    const list = join(work, 'frames.txt');
    await writeFile(list, frameList(frames, from, end));
    await mkdir(media, { recursive: true });
    const input = ['-f', 'concat', '-safe', '0', '-i', list];
    const picture = [
      '-vf',
      `fps=${FRAMES_PER_SECOND},scale=${FILM.width}:${FILM.height}:flags=lanczos,format=yuv420p`,
      '-an',
    ];
    const webm = join(media, 'unfold-film.webm');
    const mp4 = join(media, 'unfold-film.mp4');
    const smallest = ffmpeg(
      ...input,
      ...picture,
      '-c:v',
      'libvpx-vp9',
      '-b:v',
      '0',
      '-crf',
      '37',
      '-row-mt',
      '1',
      '-tile-columns',
      '2',
      '-deadline',
      'good',
      '-cpu-used',
      '3',
      '-g',
      '125',
      webm,
    );
    const widest = ffmpeg(
      ...input,
      ...picture,
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '27',
      '-tune',
      'animation',
      '-g',
      '125',
      '-movflags',
      '+faststart',
      mp4,
    );
    await Promise.all([smallest, widest]);
    await ffmpeg(
      '-ss',
      (posterAt - from).toFixed(2),
      '-i',
      mp4,
      '-frames:v',
      '1',
      '-c:v',
      'libwebp',
      '-quality',
      '82',
      join(media, 'unfold-film-poster.webp'),
    );
    const bytes = await Promise.all([webm, mp4].map(async (file) => (await stat(file)).size));
    const manifest = {
      unfoldVersion: version,
      recordedAt: new Date().toISOString().slice(0, 10),
      seconds: round(end - from),
      ...FILM,
      chapters: FILM_CHAPTERS.map(({ id }, index) => ({
        id,
        start: round((starts[index] ?? from) - from),
      })),
    };
    await writeFile(join(site, 'src/data/film.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    process.stdout.write(
      `Recorded ${manifest.seconds} s with Unfold ${version} from ${frames.length} frames; ${bytes.map((size) => `${Math.round(size / 1024)} KiB`).join(' and ')}.\n`,
    );
    const largest = Math.max(...bytes);
    if (largest > MAX_FILE_BYTES)
      throw new Error(`The film is ${largest} bytes; keep each file under ${MAX_FILE_BYTES}.`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (process.argv.includes('--check')) {
  await walk();
  process.stdout.write(`The film's ${FILM_CHAPTERS.length} chapters still match Unfold.\n`);
} else await record();
