import { mkdir, writeFile } from 'node:fs/promises';

import { DESKTOP_RELEASE_URL } from '../src/config/site.ts';
import { readDesktopRelease, type DesktopRelease } from '../src/lib/desktop-release.ts';

const PATIENCE_MS = 10_000;

const required = process.argv.includes('--required');
const output = new URL('../src/data/generated/desktop-release.json', import.meta.url);

/** The newest public version, or nothing when none is out yet. */
async function newestRelease(): Promise<DesktopRelease | null> {
  const answer = await fetch(DESKTOP_RELEASE_URL, { signal: AbortSignal.timeout(PATIENCE_MS) });
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`${DESKTOP_RELEASE_URL} answered ${answer.status}.`);
  return readDesktopRelease(await answer.json());
}

const release = await newestRelease().catch((error: unknown) => {
  const reason = error instanceof Error ? error.message : String(error);
  process.stderr.write(`desktop: cannot read the release of Unfold Desktop. ${reason}\n`);
  if (required) process.exit(1);
  return null;
});

await mkdir(new URL('.', output), { recursive: true });
await writeFile(output, `${JSON.stringify(release, null, 2)}\n`);
process.stdout.write(
  release
    ? `desktop: Unfold Desktop ${release.version} for ${release.files.map(({ system }) => system).join(', ')}.\n`
    : 'desktop: no public version; the page asks for an email address and offers no download.\n',
);
