import { areaOf, entryFor, everyText, readDictionaries, sharedModules } from './dictionary.mjs';
import { pieces } from './texts.mjs';

const sentencesOfPloeg = 'core/ploeg-sentences.js';

/** The modules whose texts the server says: its own and those of the browser it runs too. The sentences of Ploeg stay English on their way: the browser reads from them why work stopped, and says them itself. */
const saidByServer = () => { const run = sharedModules(); return path => path.startsWith('server/') || run.has(path) && path !== sentencesOfPloeg; };

const isChoice = name => name.includes('|');

/** The words of the sentence between its values: a number for each value, and a list for a hole that chooses between words. */
function english(key) {
  const holes = [];
  const parts = pieces(key).map(piece => {
    if (piece.text !== undefined) return piece.text;
    holes.push(piece.hole);
    return isChoice(piece.hole) ? piece.hole.replace(/#\d+$/, '').split('|') : holes.length - 1;
  });
  return { holes, parts };
}

/** The same sentence in the other language: each value by its place in the English one, and each choice with its own words. */
function translated(said, holes) {
  const used = new Set();
  const placeOf = hole => {
    const fits = at => isChoice(hole) ? isChoice(holes[at]) && holes[at].split('|').length === hole.split('|').length : holes[at] === hole;
    const places = holes.keys().toArray().filter(fits);
    const place = places.find(at => !used.has(at)) ?? places.at(-1);
    used.add(place);
    return place;
  };
  return pieces(said).map(piece => {
    if (piece.text !== undefined) return piece.text;
    const place = placeOf(piece.hole);
    if (place === undefined) return `{${piece.hole}}`;
    return isChoice(piece.hole) ? [place, ...piece.hole.split('|')] : place;
  });
}

/**
 * What the server needs to say its own sentences in `language`: `sentences` are said as they stand, `patterns` hold values, and
 * `counted` are the nouns that stand behind a number. src/spoken.ts reads it.
 */
export function spokenCatalogue(language) {
  const dictionaries = readDictionaries(language), isSaidByServer = saidByServer();
  const sentences = {}, patterns = new Map(), counted = {};
  const mostSaid = (path, key) => dictionaries.get('shared')?.[key] ?? dictionaries.get(areaOf(path))?.[key];
  const texts = everyText().filter(({ path }) => isSaidByServer(path)), isOwn = ({ path }) => path.startsWith('server/');
  for (const { path, key, kind } of [...texts.filter(isOwn), ...texts.filter(text => !isOwn(text))]) {
    const said = (isOwn({ path }) ? undefined : mostSaid(path, key)) ?? entryFor(dictionaries, path, key);
    if (!said || said === key || /<\/?[a-z]+>/.test(key)) continue;
    if (kind === 'plural') { const [one, many] = key.split('|'), [een, meer] = said.split('|'); counted[one] ??= een; counted[many] ??= meer; continue; }
    const { holes, parts } = english(key);
    if (!holes.length) sentences[key] ??= said;
    else if (!patterns.has(key)) patterns.set(key, { names: holes.map(hole => isChoice(hole) ? '' : hole.replace(/#\d+$/, '')), parts, said: translated(said, holes) });
  }
  return { sentences, patterns: [...patterns.values()], counted };
}
