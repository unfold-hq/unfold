import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { buildBrowser } from '../scripts/build-browser.mjs';
import { spokenCatalogue } from '../scripts/languages/spoken.mjs';
import { application } from './api-support.ts';
import { testTimeout } from './timeframes.ts';

const firstPageScriptBudget = 170_000;
const dutchFirstPageScriptBudget = 175_000;
const firstPageStyleBudget = 29_000;
const root = fileURLToPath(new URL('../', import.meta.url));

function get(base: string, path: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(new URL(path, base), { headers }, response => {
      const chunks: Buffer[] = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    request.on('error', reject);
    request.end();
  });
}

test('the image serves the browser app as a few files that browsers keep', { timeout: testTimeout(60_000) }, async t => {
  const browserDir = await mkdtemp(join(tmpdir(), 'unfold-browser-build-'));
  await buildBrowser({ outDir: browserDir, logLevel: 'error' });
  const server = await application('demo', config => { config.browserDir = browserDir; });
  t.after(async () => { await server.close(); await rm(browserDir, { recursive: true, force: true }); });

  const page = await get(server.url, '/');
  const html = page.body.toString('utf8');
  const named = [...html.matchAll(/<(?:script|link)[^>]*?(?:src|href)="\.\/(assets\/[^"]+)"/g)].map(match => match[1]);
  const scripts = named.filter(name => name.endsWith('.js'));
  const styles = named.filter(name => name.endsWith('.css'));

  await t.test('the entry page is asked again on every visit and names files by their content', async () => {
    assert.equal(page.status, 200);
    assert.equal(page.headers['cache-control'], 'no-cache');
    assert.equal((await get(server.url, '/', { 'if-none-match': page.headers.etag! })).status, 304);
    assert.match(scripts[0], /^assets\/ask-early-/, 'the first answers are asked for while the app still arrives');
    assert.match(scripts[1], /^assets\/theme-/, 'the theme is set before the first paint');
    assert.equal(styles.length, 1);
    assert.match(html, /<link rel="manifest" href="site\.webmanifest"/, 'the manifest keeps its address, because its icons and start page are relative to it');
  });

  await t.test('every file it names is kept for good and arrives compressed', async () => {
    for (const name of named) {
      const plain = await get(server.url, `/${name}`);
      assert.equal(plain.status, 200, name);
      assert.equal(plain.headers['cache-control'], 'public, max-age=31536000, immutable', name);
      assert.equal(plain.headers['x-content-type-options'], 'nosniff', name);
      assert.deepEqual(plain.body, await readFile(join(browserDir, name)), name);
      if (!/\.(?:js|css)$/.test(name) || plain.body.length < 1000) continue;
      const brotli = await get(server.url, `/${name}`, { 'accept-encoding': 'gzip, deflate, br, zstd' });
      const gzip = await get(server.url, `/${name}`, { 'accept-encoding': 'gzip' });
      assert.deepEqual([brotli.headers['content-encoding'], gzip.headers['content-encoding'], brotli.headers.vary], ['br', 'gzip', 'Accept-Encoding'], name);
      assert.deepEqual(brotliDecompressSync(brotli.body), plain.body, name);
      assert.deepEqual(gunzipSync(gzip.body), plain.body, name);
    }
  });

  await t.test('the first page stays within its size', async () => {
    const weight = async (names: string[]) => (await Promise.all(names.map(async name => (await get(server.url, `/${name}`, { 'accept-encoding': 'br' })).body.length))).reduce((sum, size) => sum + size, 0);
    const script = await weight(scripts);
    const style = await weight(styles);
    assert.ok(script <= firstPageScriptBudget, `the first page loads ${script} bytes of script, more than ${firstPageScriptBudget}`);
    assert.ok(style <= firstPageStyleBudget, `the first page loads ${style} bytes of style, more than ${firstPageStyleBudget}`);
  });

  await t.test('a browser that chose Dutch gets the app in Dutch without the English texts, and any other gets it in English', async () => {
    const inDutch = await get(server.url, '/', { cookie: 'unfold_csrf=x; unfold_language=nl' });
    const dutch = inDutch.body.toString('utf8');
    assert.match(dutch, /<html lang="nl" data-languages="en nl">/);
    assert.match(html, /<html lang="en" data-languages="en nl">/);
    assert.match(String(inDutch.headers.vary), /Cookie/, 'nothing between browser and server hands one language to a person who chose the other');
    const own = [...dutch.matchAll(/<(?:script|link)[^>]*?(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map(match => match[1]);
    assert.notDeepEqual(own, scripts);
    const words = (await Promise.all(own.map(async name => (await get(server.url, `/${name}`)).body.toString('utf8')))).join('\n');
    assert.match(words, /Werk starten/);
    assert.doesNotMatch(words, /Start work\b/);
    const script = (await Promise.all(own.map(async name => (await get(server.url, `/${name}`, { 'accept-encoding': 'br' })).body.length))).reduce((sum, size) => sum + size, 0);
    assert.ok(script <= dutchFirstPageScriptBudget, `the first page in Dutch loads ${script} bytes of script, more than ${dutchFirstPageScriptBudget}`);
    for (const cookie of ['unfold_language=en', 'unfold_language=xx', 'unfold_language=../nl', 'other=nl']) assert.equal((await get(server.url, '/', { cookie })).body.toString('utf8'), html, cookie);
  });

  await t.test('the build holds what the server needs to answer in Dutch, and nobody can fetch it', async () => {
    assert.deepEqual(JSON.parse(await readFile(join(browserDir, 'nl.server.json'), 'utf8')), spokenCatalogue('nl'));
    assert.equal((await get(server.url, '/nl.server.json')).status, 404);
  });

  await t.test('a file of another release is missing and nobody keeps that answer', async () => {
    for (const path of ['/assets/index-00000000.js', '/assets/../index.html', '/assets/%2e%2e/index.html', '/assets/', `/${scripts[0]}.br`]) {
      const answer = await get(server.url, path);
      assert.equal(answer.status, 404, path);
      assert.doesNotMatch(String(answer.headers['cache-control'] ?? ''), /immutable|max-age=[1-9]/, path);
    }
  });

  await t.test('what the app fetches by its own address is still there', async () => {
    for (const path of ['/site.webmanifest', '/sw.js']) assert.equal((await get(server.url, path)).status, 200, path);
  });

  await t.test('the styles reach the browser as they were written, not rewritten for older browsers', async () => {
    const css = await readFile(join(browserDir, styles[0]), 'utf8');
    assert.match(css, /light-dark\(/);
    assert.doesNotMatch(css, /--lightningcss/);
  });

  await t.test('no built file asks for a source module', async () => {
    const built = (await readdir(join(browserDir, 'assets'))).filter(name => name.endsWith('.js'));
    for (const name of built) assert.doesNotMatch(await readFile(join(browserDir, 'assets', name), 'utf8'), /(?:from|import\()\s*["'`]\.\.?\/(?:core|views|components|screens|controls|live)\//, name);
  });
});

test('the release image builds the browser app and serves the build', async () => {
  const dockerfile = await readFile(join(root, 'Dockerfile'), 'utf8');
  const browserStage = dockerfile.slice(dockerfile.indexOf('AS browser'), dockerfile.indexOf('AS stage'));
  assert.match(browserStage, /^RUN npm run browser:build$/m);
  for (const folder of ['public', 'src', 'languages', 'scripts/languages']) assert.match(browserStage, new RegExp(`^COPY ${folder} \\./${folder}$`, 'm'), 'the build reads the texts of the server too');
  assert.match(dockerfile, /^COPY --from=browser \/app\/dist \.\/dist$/m);
  assert.match(dockerfile, /\bUNFOLD_BROWSER_DIR=\/app\/dist\b/);
});
