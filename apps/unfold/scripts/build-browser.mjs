import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { languages } from './languages/dictionary.mjs';

const configFile = fileURLToPath(new URL('../vite.config.mjs', import.meta.url));

/**
 * Builds the browser app into `outDir`, `dist/` without one: first in English, which empties the folder, then in every other language.
 * @param {{ outDir?: string, logLevel?: import('vite').LogLevel }} [options]
 */
export async function buildBrowser({ outDir, logLevel = 'info' } = {}) {
  for (const mode of ['production', ...languages]) await build({ configFile, mode, logLevel, ...(outDir ? { build: { outDir } } : {}) });
}

if (import.meta.main) await buildBrowser();
