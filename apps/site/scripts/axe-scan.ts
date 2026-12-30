import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { chromium, type BrowserContext, type Page } from 'playwright-core';

import { serveDist } from './serve-dist.ts';

const A11Y_ONLY_PAGES = [
  '/404.html',
  '/nl/404.html',
  '/thanks.html',
  '/nl/thanks.html',
  '/signup-problem.html',
  '/nl/signup-problem.html',
];

const WCAG22_AA_RULES_AXE_SHIPS_DISABLED = [
  'aria-roledescription',
  'audio-caption',
  'css-orientation-lock',
  'label-content-name-mismatch',
  'p-as-heading',
  'table-fake-caption',
  'target-size',
  'td-has-header',
];

const SCREENS = [
  { name: 'desktop, light', viewport: { width: 1280, height: 720 }, colorScheme: 'light' },
  { name: 'phone, dark', viewport: { width: 320, height: 640 }, colorScheme: 'dark' },
] as const;

const DRAWING_ON_A_FEATURE_PAGE = /^\/features\/./;
const ACTIONS_IN_IT = 'main :is([type=radio], [type=checkbox], [data-choice])';

/** Between the two screens, on both sides of the places where the layout changes. */
const WIDTHS_IN_BETWEEN = [390, 768, 1024];

const AT_ONCE = 4;

const BLOCKING_IMPACTS = new Set(['serious', 'critical']);

async function pageList(): Promise<string[]> {
  const rc = JSON.parse(await readFile('lighthouserc.json', 'utf8')) as {
    ci?: { collect?: { url?: string[] } };
  };
  const shared = (rc.ci?.collect?.url ?? []).map((url) => new URL(url).pathname);
  if (shared.length === 0) throw new Error('lighthouserc.json lists no URLs to scan');
  return [...new Set([...shared, ...A11Y_ONLY_PAGES])];
}

const pages = await pageList();
const server = serveDist(resolve('dist'));
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const { port } = server.address() as AddressInfo;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const rules = Object.fromEntries(
  WCAG22_AA_RULES_AXE_SHIPS_DISABLED.map((id) => [id, { enabled: true }]),
);

let blocking = 0;
let advisory = 0;

const scrollsSideways = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

async function problems(page: Page, part: string): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).options({ rules }).include(part).analyze();
  const lines: string[] = [];
  for (const { id, impact, help, helpUrl, nodes } of violations) {
    const stops = BLOCKING_IMPACTS.has(impact ?? '');
    if (stops) blocking += 1;
    else advisory += 1;
    lines.push(`    ${stops ? '✗' : '!'} [${impact}] ${id}: ${help}`);
    for (const node of nodes.slice(0, 3)) lines.push(`        ${node.target.join(' ')}`);
    lines.push(`        ${helpUrl}`);
  }
  if (await scrollsSideways(page)) {
    blocking += 1;
    lines.push('    ✗ [reflow] the page scrolls sideways');
  }
  return lines;
}

/** Makes the window wider and says at which widths something sticks out. */
async function sidewaysInBetween(page: Page): Promise<string[]> {
  const lines: string[] = [];
  for (const width of WIDTHS_IN_BETWEEN) {
    await page.setViewportSize({ width, height: 800 });
    if (!(await scrollsSideways(page))) continue;
    blocking += 1;
    lines.push(`    ✗ [reflow] the page scrolls sideways at ${width} pixels`);
  }
  return lines;
}

const settled = (page: Page): Promise<unknown> =>
  page.evaluate(() =>
    Promise.allSettled(document.getAnimations().map((animation) => animation.finished)),
  );

/** Does what a visitor can do with the drawing on a feature page, and scans what each action leaves behind. */
async function problemsAfterActions(page: Page): Promise<string[]> {
  const lines: string[] = [];
  for (const [index, action] of (await page.locator(ACTIONS_IN_IT).all()).entries()) {
    if (!(await action.isVisible())) continue;
    await action.click({ force: true });
    await settled(page);
    const found = await problems(page, 'main');
    if (found.length > 0) lines.push(`    after action ${index + 1} in the drawing:`, ...found);
  }
  return lines;
}

async function scan(context: BrowserContext, name: string, path: string): Promise<void> {
  const page = await context.newPage();
  const lines: string[] = [];
  try {
    const response = await page.goto(`http://127.0.0.1:${port}${path}`, {
      waitUntil: 'load',
      timeout: 20_000,
    });
    if (!response?.ok()) {
      process.stderr.write(`✗ ${path} (${name}): HTTP ${response?.status() ?? 'no response'}\n`);
      blocking += 1;
      return;
    }
    lines.push(...(await problems(page, 'html')));
    if (DRAWING_ON_A_FEATURE_PAGE.test(path)) lines.push(...(await problemsAfterActions(page)));
    if (name === SCREENS[1].name) lines.push(...(await sidewaysInBetween(page)));
    const sign = lines.length === 0 ? '✓' : lines.some((line) => line.includes('✗')) ? '✗' : '!';
    process.stdout.write([`${sign} ${path} (${name})`, ...lines].join('\n') + '\n');
  } finally {
    await page.close();
  }
}

const contexts = await Promise.all(
  SCREENS.map(async ({ name, ...options }) => ({
    name,
    context: await browser.newContext({ ...options, reducedMotion: 'reduce' }),
  })),
);
const queue = contexts.flatMap(({ context, name }) =>
  pages.map((path) => () => scan(context, name, path)),
);
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await job();
  }),
);

await browser.close();
await new Promise<void>((done) => server.close(() => done()));

process.stdout.write(
  `\naxe: ${pages.length} page(s) on ${SCREENS.length} screens · ${blocking} blocking (serious/critical) · ${advisory} advisory\n`,
);

if (blocking > 0) {
  process.stderr.write(
    '\nSerious or critical accessibility violations. Fix them in the component, not by editing page markup to silence the rule.\n',
  );
  process.exitCode = 1;
}
