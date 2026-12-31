import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const DOWNLOADS = 'https://unfoldhq.dev/desktop/download';
const [ending, target] = process.argv.slice(2);
if (!ending || !target) {
  console.error('usage: fetch-desktop-file.mjs <ending, such as .deb> <file to write>');
  process.exit(2);
}

async function download(url) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answers ${answer.status}`);
  return answer;
}

const { version } = JSON.parse(readFileSync(new URL('../bucket/unfold-desktop.json', import.meta.url), 'utf8'));
const release = await (await download(`${DOWNLOADS}/release-${version}.json`)).json();
const file = [...release.files, ...release.channels].find(({ url }) => url?.endsWith(ending));
if (!file) throw new Error(`Version ${version} has no file that ends in ${ending}`);

await pipeline(Readable.fromWeb((await download(file.url)).body), createWriteStream(target));
const hash = createHash('sha256');
await pipeline(createReadStream(target), hash);
if (hash.digest('hex') !== file.sha256) throw new Error(`${file.url} does not have the checksum of its release`);
console.log(`${file.url} has the checksum of its release`);
