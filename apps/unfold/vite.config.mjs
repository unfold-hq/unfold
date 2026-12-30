import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { defineConfig } from 'vite';

const publicDir = fileURLToPath(new URL('public', import.meta.url));
const textual = /\.(?:js|css|svg)$/;
const packGzip = promisify(gzip);
const packBrotli = promisify(brotliCompress);

/** Names the script that sets the theme before the first paint after its content, as the bundler does for modules. A module would run too late. */
function themeBeforePaint() {
  const written = '<script src="core/theme.js"></script>';
  let theme;
  return {
    name: 'unfold:theme-before-paint',
    async buildStart() {
      const source = await readFile(join(publicDir, 'core/theme.js'), 'utf8');
      const hash = createHash('sha256').update(source).digest('base64url').slice(0, 8);
      theme = { source, fileName: `assets/theme-${hash}.js` };
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (!html.includes(written)) throw new Error(`public/index.html no longer holds ${written}; update vite.config.mjs`);
        return html.replace(written, `<script src="./${theme.fileName}" vite-ignore></script>`);
      },
    },
    generateBundle() { this.emitFile({ type: 'asset', ...theme }); },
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

export default defineConfig({
  root: publicDir,
  base: './',
  publicDir: false,
  build: { outDir: fileURLToPath(new URL('dist', import.meta.url)), emptyOutDir: true, assetsInlineLimit: 0, target: 'esnext', cssTarget: 'esnext', modulePreload: { polyfill: false }, reportCompressedSize: false, chunkSizeWarningLimit: 700, rolldownOptions: { output: { comments: { legal: true } } } },
  plugins: [themeBeforePaint(), compressedCopies()],
});
