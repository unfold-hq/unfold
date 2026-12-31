import { mkdir, readFile, writeFile } from 'node:fs/promises';

import { readDesktopRelease } from '../src/lib/desktop-release.ts';

const source = new URL('../src/data/desktop-alpha.json', import.meta.url);
const output = new URL('../src/data/generated/desktop-release.json', import.meta.url);
const release = readDesktopRelease(JSON.parse(await readFile(source, 'utf8')));

await mkdir(new URL('.', output), { recursive: true });
await writeFile(output, JSON.stringify(release, null, 2) + '\n');
