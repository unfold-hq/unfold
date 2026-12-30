import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

/**
 * The programs that ship on their own, each with the modules of Unfold it uses; what those import goes along. Orca
 * compiles a plugin's TypeScript itself. Node.js reads none from an installed package, so `compiled` ships JavaScript.
 */
export const programs = {
  orca: { compiled: false, entries: ['src/work-plans.ts', 'src/start-plan.ts', 'src/start-place.ts', 'src/mcp-start-work.ts', 'src/cards/file-rules.ts', 'public/core/states.js', 'public/core/project-work.js', 'public/core/reasons.js', 'public/core/start-request.js', 'public/core/ticket-ready.js', 'public/core/take-over-rules.js', 'public/core/checkout.js', 'public/core/agent-text.js', 'public/core/action-lines.js', 'public/core/latest-output.js', 'public/core/brief-conditions.js', 'public/core/unified-diff.js', 'extensions/acp-agent/lib/unfold.mjs', 'extensions/vscode/src/git-remotes.ts', 'extensions/claude-code/scripts/computer-sandbox.mjs'] },
  'acp-agent': { compiled: true, entries: ['src/work-plans.ts', 'src/start-plan.ts', 'src/start-place.ts', 'src/mcp-start-work.ts', 'extensions/vscode/src/git-remotes.ts', 'public/core/start-request.js', 'public/core/checkout.js'] },
};

const valueImport = /^(?:import|export)\s(?!type\b)[^;]*?from\s+'(\.[^']+)'/gm;
const lazyImport = /new URL\('(\.[^']+)', import\.meta\.url\)/g;
const shippedTo = program => resolve(root, 'extensions', program, 'shared');

function modulesOf(entries) {
  const files = new Map();
  const visit = path => {
    if (files.has(path)) return;
    const source = readFileSync(resolve(root, path), 'utf8');
    files.set(path, source);
    for (const pattern of [valueImport, lazyImport]) for (const [, specifier] of source.matchAll(pattern)) visit(relative(root, resolve(root, dirname(path), specifier)));
  };
  entries.forEach(visit);
  return files;
}

function javaScriptOf(paths) {
  const output = mkdtempSync(join(tmpdir(), 'unfold-shared-'));
  const compiler = resolve(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc');
  const options = ['--ignoreConfig', '--noCheck', '--noResolve', '--rewriteRelativeImportExtensions', '--verbatimModuleSyntax', '--module', 'esnext', '--moduleResolution', 'bundler', '--target', 'es2023', '--rootDir', root, '--outDir', output];
  try {
    execFileSync(process.execPath, [compiler, ...options, ...paths], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    return new Map(paths.map(path => { const compiled = path.replace(/\.ts$/, '.js'); return [compiled, readFileSync(join(output, compiled), 'utf8')]; }));
  } finally { rmSync(output, { recursive: true, force: true }); }
}

/** Every file a program ships of Unfold's own, by its path there, with the text it ships as. */
export function sharedModules(program) {
  const { compiled, entries } = programs[program];
  const files = [...modulesOf(entries)];
  const typed = files.filter(([path]) => path.endsWith('.ts'));
  const rest = files.filter(([path]) => !path.endsWith('.ts'));
  return new Map([...rest, ...(compiled ? javaScriptOf(typed.map(([path]) => path)) : typed.map(([path, source]) => [path, `// @ts-nocheck\n${source}`]))]);
}

function shipped(target) {
  if (!existsSync(target)) return [];
  return readdirSync(target, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => relative(target, resolve(entry.parentPath, entry.name)));
}

/** What differs between Unfold and the copy a program ships, one line per file. */
export function sharedDrift(program) {
  const files = sharedModules(program), target = shippedTo(program);
  return [
    ...[...files].flatMap(([path, text]) => { const copy = resolve(target, path); return !existsSync(copy) ? [`${path} is missing`] : readFileSync(copy, 'utf8') === text ? [] : [`${path} differs`]; }),
    ...shipped(target).filter(path => !files.has(path)).map(path => `${path} is no longer used`),
  ];
}

function write(program) {
  const files = sharedModules(program), target = shippedTo(program);
  rmSync(target, { recursive: true, force: true });
  for (const [path, text] of files) { const copy = resolve(target, path); mkdirSync(dirname(copy), { recursive: true }); writeFileSync(copy, text); }
  console.log(`Wrote ${files.size} modules to extensions/${program}/shared.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) Object.keys(programs).forEach(write);
