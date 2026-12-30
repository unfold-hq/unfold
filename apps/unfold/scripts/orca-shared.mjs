import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = resolve(root, 'extensions/orca/shared');

/** The modules of Unfold the Orca plugin uses. What they import goes along. */
export const orcaEntries = ['src/work-plans.ts', 'src/start-plan.ts', 'src/mcp-start-work.ts', 'public/core/states.js', 'public/core/reasons.js', 'public/core/start-request.js', 'public/core/take-over-rules.js', 'public/core/checkout.js', 'extensions/acp-agent/lib/unfold.mjs', 'extensions/vscode/src/git-remotes.ts'];

const valueImport = /^(?:import|export)\s(?!type\b)[^;]*?from\s+'(\.[^']+)'/gm;
const lazyImport = /new URL\('(\.[^']+)', import\.meta\.url\)/g;

/** Every file the plugin ships, by its path in Unfold, with the text it ships as. */
export function orcaShared() {
  const files = new Map();
  const visit = path => {
    if (files.has(path)) return;
    const source = readFileSync(resolve(root, path), 'utf8');
    files.set(path, path.endsWith('.ts') ? `// @ts-nocheck\n${source}` : source);
    for (const pattern of [valueImport, lazyImport]) for (const [, specifier] of source.matchAll(pattern)) visit(relative(root, resolve(root, dirname(path), specifier)));
  };
  orcaEntries.forEach(visit);
  return files;
}

function shipped(directory = target) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => relative(target, resolve(entry.parentPath, entry.name)));
}

/** What differs between Unfold and the copy the plugin ships, one line per file. */
export function orcaDrift() {
  const files = orcaShared();
  return [
    ...[...files].flatMap(([path, text]) => { const copy = resolve(target, path); return !existsSync(copy) ? [`${path} is missing`] : readFileSync(copy, 'utf8') === text ? [] : [`${path} differs`]; }),
    ...shipped().filter(path => !files.has(path)).map(path => `${path} is no longer used`),
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--check')) {
    const drift = orcaDrift();
    if (drift.length) { console.error(`extensions/orca/shared is out of date; run npm run orca:sync\n${drift.join('\n')}`); process.exit(1); }
    console.log('extensions/orca/shared matches Unfold.');
  } else {
    rmSync(target, { recursive: true, force: true });
    for (const [path, text] of orcaShared()) { const copy = resolve(target, path); mkdirSync(dirname(copy), { recursive: true }); writeFileSync(copy, text); }
    console.log(`Wrote ${orcaShared().size} modules to extensions/orca/shared.`);
  }
}
