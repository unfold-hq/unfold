import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SYSTEM_CHROME = '/usr/bin/google-chrome';

/** The browser that films and photographs the demo: CHROME_PATH, Playwright's newest build or the system's Chrome. */
export function findChromium(): string {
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
