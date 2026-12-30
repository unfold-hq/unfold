import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rewritePage, rewriteTexts } from './texts.mjs';

export const publicRoot = fileURLToPath(new URL('../../public', import.meta.url));
export const serverRoot = fileURLToPath(new URL('../../src', import.meta.url));
export const languagesRoot = fileURLToPath(new URL('../../languages', import.meta.url));

/** The languages Unfold is built in besides English. */
export const languages = Object.freeze(['nl']);

const shared = 'shared';
const inEnglish = [/(?:^|\/)(?:vendor|stories|cards|replay|mcp-apps)\//, /^live\/(?:work-)?fixtures\.js$/, /^core\/(?:project-update|refine-text|refine-proposal|start-permission)\.js$/];

/** Whether the module at `path`, relative to `public/`, holds words that are translated: not made-up examples, not code of others, and not what holds its own words in every language. */
export const isTranslated = path => path.endsWith('.js') && !inEnglish.some(place => place.test(path));

const server = 'server/';
const wordsInData = {
  'flag-registry.json': ({ flags }) => Object.values(flags).flatMap(({ metadata: { title, description } }) => [title, description]),
  'ploeg-features.json': ({ features }) => features.map(({ name }) => name),
};
const toOthers = [
  /^(?:ahp|audit|chat|decider|jobs|runtime|tripwire)\//,
  /^(?:mcp|config|preflight|installation|tenant-export|cost-export|billing-export|focus-export|demo-|ploeg-demo)/,
  /^(?:main|changelog|known-models|broker|execution-authority|agent-trace|linked-telemetry|attestations|error-catalogue|computer-relay|trusted-candidate|candidates|store-upkeep|ai-marking|linked-handoff|linked-inbox|project-delivery|security-headers|start-plan|work-plans)\.ts$/,
  /^(?:cards\/(?:calendar|facts|file-rules|statuses)|coordination\/(?:answerer|words)|identity\/scim|notify\/(?:slack|platform|web-push)|outbound\/(?:address|contracts)|refinement\/prompts|run-health\/(?:judge|demo-course)|task-order\/order|task-providers\/demo)\.ts$/,
  /(?:config|instructions|prompts|settings|store)\.ts$/,
];

/** Whether the server module at `path`, relative to `src/`, writes sentences that a person reads in the browser: not for agents and models, not for other programs, not for a log or a file, and not made-up examples. */
export const isToldInBrowser = path => path.endsWith('.ts') && !path.endsWith('.d.ts') && !toOthers.some(place => place.test(path));

/** The dictionary a module reads: one for each folder of `public/`, and `app` for the modules that stand in none. A module of the server is named `server/…` here. */
export const areaOf = path => dirname(path) === '.' ? 'app' : dirname(path);

const filesUnder = (folder, ending) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith(ending))
  .map(entry => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/')).sort();

/** Every module of the app that holds words, by its path under `public/`. */
export const translatedModules = () => filesUnder(publicRoot, '.js').filter(isTranslated);

/** Every module of the server that writes what a person reads in the browser, by its path under `src/` with `server/` before it. */
export const serverModules = () => filesUnder(serverRoot, '.ts').filter(isToldInBrowser).map(path => `${server}${path}`);

/** The modules of the browser that the server runs too, by their path under `public/`: what they write reaches a reader through an answer of the server. */
export function sharedModules() {
  const found = new Set(), named = /['"](\.[^'"\s]+\.js)['"]/g;
  const follow = file => {
    for (const [, module] of readFileSync(file, 'utf8').matchAll(named)) {
      const next = join(dirname(file), module), path = relative(publicRoot, next).replaceAll('\\', '/');
      if (path.startsWith('.') || found.has(path) || !existsSync(next)) continue;
      found.add(path);
      follow(next);
    }
  };
  for (const path of filesUnder(serverRoot, '.ts')) follow(join(serverRoot, path));
  return found;
}

/** Where the module at `path` stands in the repository, for a message to whoever writes the words. */
export const fileOf = path => path.startsWith(server) ? `src/${path.slice(server.length)}` : `public/${path}`;

const read = (root, path) => readFileSync(join(root, path), 'utf8');
const patterns = /^(?:ALTER|BEGIN|CREATE|DELETE|DROP|INSERT|PRAGMA|SELECT|UPDATE|VACUUM|WITH|id:|data:) |\(\?:/;

/** The texts of the module at `path`, asked for in the words `say` has. */
const textsIn = (path, say) => path.startsWith(server)
  ? rewriteTexts(read(serverRoot, path.slice(server.length)), say, 'ts').texts.filter(({ key }) => !patterns.test(key))
  : rewriteTexts(read(publicRoot, path), say).texts;

/** Reads the dictionaries of a language, by area. */
export function readDictionaries(language, root = languagesRoot) {
  const folder = join(root, language);
  return new Map(filesUnder(folder, '.json').map(file => [file.slice(0, -'.json'.length), JSON.parse(readFileSync(join(folder, file), 'utf8'))]));
}

const ownDictionary = path => path.replace(/\.(?:js|ts|html)$/, '');
const held = (dictionaries, name, key) => { const entries = dictionaries.get(name); return entries && Object.hasOwn(entries, key) ? entries[key] : undefined; };

/** What the dictionaries hold for `key` in the module at `path`: the words, null for a text that stays as it is, undefined when nobody wrote it yet. A word that means something else in one module has a dictionary named after that module, which goes first. */
export function entryFor(dictionaries, path, key) {
  for (const name of [ownDictionary(path), areaOf(path), shared]) {
    const words = held(dictionaries, name, key);
    if (words !== undefined) return words;
  }
  return undefined;
}

/** Answers with the words of the dictionaries for the module at `path`, as `rewriteTexts` asks for them. */
export const sayFor = (dictionaries, path) => key => entryFor(dictionaries, path, key) || undefined;

/** What the server's data files say to a person: each flag in Settings, and what an older Ploeg cannot do yet. */
const dataTexts = () => Object.entries(wordsInData)
  .flatMap(([file, wordsOf]) => wordsOf(JSON.parse(read(serverRoot, file))).map(key => ({ key, line: 1, path: `${server}${file}`, area: 'server' })));

/** Every text of Unfold that a person reads in the browser: its key, its area and where it stands. The entry page counts as a module of `app`. */
export function everyText() {
  const page = rewriteTexts(JSON.stringify(read(publicRoot, 'index.html'))).texts.map(text => ({ ...text, line: 1, path: 'index.html', area: 'app' }));
  return [...page, ...dataTexts(), ...[...translatedModules(), ...serverModules()].flatMap(path => textsIn(path).map(text => ({ ...text, path, area: areaOf(path) })))];
}

/** The words any other folder has for `key`, for a folder that starts to say it too. */
const borrowed = (dictionaries, key) => { for (const name of dictionaries.keys()) { const words = held(dictionaries, name, key); if (words) return words; } return undefined; };

/**
 * Puts every translation where it belongs: in its folder, in `shared` when several folders say it the same way, and in the
 * module's own dictionary only when its folder says it otherwise. What the app no longer says is left out, and a text that
 * nobody translated gets the empty words that `missing` reports.
 */
export function arranged(texts, dictionaries) {
  const placed = new Map();
  const put = (name, key, words) => { if (!placed.has(name)) placed.set(name, {}); placed.get(name)[key] = words; };
  for (const [key, uses] of Map.groupBy(texts, ({ key }) => key)) {
    const said = area => held(dictionaries, area, key) ?? held(dictionaries, shared, key) ?? (held(dictionaries, area, key) === null || held(dictionaries, shared, key) === null ? null : borrowed(dictionaries, key) ?? '');
    const areas = [...new Set(uses.map(({ area }) => area))].map(area => [area, said(area)]);
    const counts = Map.groupBy(areas, ([, words]) => words);
    const common = areas.length > 1 ? [...counts].sort((a, b) => b[1].length - a[1].length)[0][0] : undefined;
    if (common !== undefined) put(shared, key, common);
    for (const [area, words] of areas) if (words !== common) put(area, key, words);
    for (const { path, area } of uses) {
      const own = held(dictionaries, ownDictionary(path), key);
      if (own !== undefined && own !== said(area)) put(ownDictionary(path), key, own);
    }
  }
  const byName = ([a], [b]) => a < b ? -1 : a > b ? 1 : 0;
  return new Map([...placed].sort(byName).map(([name, entries]) => [name, Object.fromEntries(Object.entries(entries).sort(byName))]));
}

/** The texts nobody translated yet, each once for each module that says it. */
export function missing(texts, dictionaries) {
  const seen = new Set();
  return texts.filter(({ path, key }) => !entryFor(dictionaries, path, key) && entryFor(dictionaries, path, key) !== null && !seen.has(`${path} ${key}`) && seen.add(`${path} ${key}`));
}

/** Every translation that does not fit its sentence, as the message of the rewriter: a value left out, a tag too many, one word where a counted noun needs two. */
export function misfits(dictionaries) {
  const found = [];
  for (const path of ['index.html', ...translatedModules(), ...serverModules()]) {
    const say = sayFor(dictionaries, path);
    try { if (path === 'index.html') rewritePage(read(publicRoot, path), say); else textsIn(path, say); }
    catch (error) { found.push(`${fileOf(path)}: ${error.message}`); }
  }
  return found;
}

/** How a dictionary stands on disk. */
export const written = entries => `${JSON.stringify(entries, null, 2)}\n`;
