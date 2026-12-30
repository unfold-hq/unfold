import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { defineConfig, minify } from 'vite';

const publicDir = fileURLToPath(new URL('public', import.meta.url));
const textual = /\.(?:js|css|svg)$/;
const packGzip = promisify(gzip);
const packBrotli = promisify(brotliCompress);

const earlyPaths = ['core/ask-early.js', 'core/theme.js'];

/** Names the plain scripts that must run before the first paint after their content, as the bundler does for modules. A module would run too late. */
function earlyScripts(root, early) {
  let scripts;
  return {
    name: 'unfold:early-scripts',
    async buildStart() {
      scripts = await Promise.all(early.map(async path => {
        const { code } = await minify(path, await readFile(join(root, path), 'utf8'));
        const hash = createHash('sha256').update(code).digest('base64url').slice(0, 8);
        return { written: `<script src="${path}"></script>`, source: code, fileName: `assets/${basename(path, '.js')}-${hash}.js` };
      }));
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return scripts.reduce((page, { written, fileName }) => {
          if (!page.includes(written)) throw new Error(`public/index.html no longer holds ${written}; update vite.config.mjs`);
          return page.replace(written, `<script src="./${fileName}" vite-ignore></script>`);
        }, html);
      },
    },
    generateBundle() { for (const { fileName, source } of scripts) this.emitFile({ type: 'asset', fileName, source }); },
  };
}

/** Writes a Brotli and a gzip copy beside every text asset, so the server compresses nothing while people wait. */
function compressedCopies() {
  let directory;
  return {
    name: 'unfold:compressed-copies',
    configResolved(config) { directory = join(config.build.outDir, 'assets'); },
    async closeBundle() {
      const names = (await readdir(directory)).filter(name => textual.test(name));
      await Promise.all(names.map(async name => {
        const path = join(directory, name);
        const content = await readFile(path);
        const copies = [['br', await packBrotli(content, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: content.length } })], ['gz', await packGzip(content, { level: constants.Z_BEST_COMPRESSION })]];
        for (const [suffix, packed] of copies) if (packed.length < content.length) await writeFile(`${path}.${suffix}`, packed);
      }));
    },
  };
}

/** How a page made from `public/` is built: Unfold's own, and the hosted demo, which adds a recording and asks nothing early. */
export const pageBuild = ({ root = publicDir, outDir = fileURLToPath(new URL('dist', import.meta.url)), early = earlyPaths, copies = [compressedCopies()] } = {}) => defineConfig({
  root,
  base: './',
  publicDir: false,
  build: { outDir, emptyOutDir: true, assetsInlineLimit: 0, target: 'esnext', cssTarget: 'esnext', modulePreload: { polyfill: false }, reportCompressedSize: false, chunkSizeWarningLimit: 700, rolldownOptions: { output: { comments: { legal: true } } } },
  plugins: [earlyScripts(root, early), ...copies],
});

export default pageBuild();
