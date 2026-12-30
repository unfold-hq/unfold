import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rewriteTexts } from './texts.mjs';

export const publicRoot = fileURLToPath(new URL('../../public', import.meta.url));
export const languagesRoot = fileURLToPath(new URL('../../languages', import.meta.url));

/** The languages Unfold is built in besides English. */
export const languages = Object.freeze(['nl']);

const shared = 'shared';
const inEnglish = [/(?:^|\/)(?:vendor|stories|cards|replay|mcp-apps)\//, /^live\/(?:work-)?fixtures\.js$/, /^core\/(?:project-update|refine-text|refine-proposal|start-permission)\.js$/];

/** Whether the module at `path`, relative to `public/`, holds words that are translated: not made-up examples, not code of others, and not what holds its own words in every language. */
export const isTranslated = path => path.endsWith('.js') && !inEnglish.some(place => place.test(path));

/** The dictionary a module reads: one for each folder of `public/`, and `app` for the modules that stand in none. */
export const areaOf = path => dirname(path) === '.' ? 'app' : dirname(path);

const filesUnder = (folder, ending) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith(ending))
  .map(entry => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/')).sort();

/** Every module of the app that holds words, by its path under `public/`. */
export const translatedModules = (root = publicRoot) => filesUnder(root, '.js').filter(isTranslated);

/** Reads the dictionaries of a language, by area. */
export function readDictionaries(language, root = languagesRoot) {
  const folder = join(root, language);
  return new Map(filesUnder(folder, '.json').map(file => [file.slice(0, -'.json'.length), JSON.parse(readFileSync(join(folder, file), 'utf8'))]));
}

const ownDictionary = path => path.replace(/\.(?:js|html)$/, '');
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
export const sayFor = (dictionaries, path) => key => entryFor(dictionaries, path, key) ?? undefined;

/** Every text of the app: its key, its area and where it stands. The entry page counts as a module of `app`. */
export function appTexts(root = publicRoot) {
  const page = rewriteTexts(JSON.stringify(readFileSync(join(root, 'index.html'), 'utf8'))).texts.map(text => ({ ...text, line: 1, path: 'index.html', area: 'app' }));
  return [...page, ...translatedModules(root).flatMap(path => rewriteTexts(readFileSync(join(root, path), 'utf8')).texts.map(text => ({ ...text, path, area: areaOf(path) })))];
}

/** Puts every translation where it belongs: in its folder, in `shared` when several folders say it the same way, and in the module's own dictionary only when its folder says it otherwise. */
export function arranged(texts, dictionaries) {
  const placed = new Map();
  const put = (name, key, words) => { if (!placed.has(name)) placed.set(name, {}); placed.get(name)[key] = words; };
  const users = Map.groupBy(texts, ({ key }) => key);
  for (const [key, uses] of users) {
    const said = area => dictionaries.get(area) && Object.hasOwn(dictionaries.get(area), key) ? dictionaries.get(area)[key] : held(dictionaries, shared, key);
    const areas = [...new Set(uses.map(({ area }) => area))].map(area => [area, said(area)]).filter(([, words]) => words !== undefined);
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
