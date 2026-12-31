import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { defineConfig, minify } from 'vite';
import { isTranslated, languages, readDictionaries, sayFor } from './scripts/languages/dictionary.mjs';
import { spokenCatalogue } from './scripts/languages/spoken.mjs';
import { rewritePage, rewriteTexts } from './scripts/languages/texts.mjs';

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

/** Tells the page which languages this build has, and writes the app in `language`: its entry page is `<language>.html`, beside the English `index.html`, and `<language>.server.json` holds what the server needs to answer in it. */
function spokenIn(language) {
  const dictionaries = language ? readDictionaries(language) : new Map();
  const offered = ['en', ...languages].join(' ');
  return {
    name: 'unfold:language',
    enforce: 'pre',
    transform(code, id) {
      const path = relative(publicDir, id.split('?')[0]).split(sep).join('/');
      return language && !path.startsWith('..') && isTranslated(path) ? { code: rewriteTexts(code, sayFor(dictionaries, path)).code, map: null } : null;
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const said = language ? rewritePage(html, sayFor(dictionaries, 'index.html')).html : html;
        return said.replace('<html lang="en">', `<html lang="${language ?? 'en'}" data-languages="${offered}">`);
      },
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        if (!language) return;
        bundle['index.html'].fileName = `${language}.html`;
        this.emitFile({ type: 'asset', fileName: `${language}.server.json`, source: JSON.stringify(spokenCatalogue(language)) });
      },
    },
  };
}

/** Writes a Brotli and a gzip copy beside every text asset, so the server compresses nothing while people wait. */
function compressedCopies() {
  let directory;
  return {
    name: 'unfold:compressed-copies',
    configResolved(config) { directory = join(config.build.outDir, 'assets'); },
    async closeBundle() {
      const all = await readdir(directory);
      const names = all.filter(name => textual.test(name) && !all.includes(`${name}.br`));
      await Promise.all(names.map(async name => {
        const path = join(directory, name);
        const content = await readFile(path);
        const copies = [['br', await packBrotli(content, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: content.length } })], ['gz', await packGzip(content, { level: constants.Z_BEST_COMPRESSION })]];
        for (const [suffix, packed] of copies) if (packed.length < content.length) await writeFile(`${path}.${suffix}`, packed);
      }));
    },
  };
}

/** How a page made from `public/` is built: Unfold's own in every language, and the hosted demo, which adds a recording and asks nothing early. */
export const pageBuild = ({ root = publicDir, outDir = fileURLToPath(new URL('dist', import.meta.url)), early = earlyPaths, copies = [compressedCopies()], spoken = [], emptyOutDir = true } = {}) => defineConfig({
  root,
  base: './',
  publicDir: false,
  build: { outDir, emptyOutDir, assetsInlineLimit: 0, target: 'esnext', cssTarget: 'esnext', modulePreload: { polyfill: false }, reportCompressedSize: false, chunkSizeWarningLimit: 700, rolldownOptions: { output: { comments: { legal: true } } } },
  plugins: [...spoken, earlyScripts(root, early), ...copies],
});

/** `vite build` writes the English app and `vite build --mode nl` adds the Dutch one to the same folder; scripts/build-browser.mjs runs them all. */
export default defineConfig(({ mode }) => {
  const language = languages.includes(mode) ? mode : undefined;
  return pageBuild({ spoken: [spokenIn(language)], emptyOutDir: !language });
});
