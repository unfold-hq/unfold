import type { Essence } from './types.ts';

/** Somebody whom the material calls by name: the names a text can use, the whole one first, and the surname that only counts behind a title. */
type Person = { who: string; names: string[]; surname: string };
/** How a language speaks of somebody by their part in the work. `owns` refuses a name in the possessive where that cannot follow a part. */
type Grammar = { the: (part: string) => string; one: (part: string) => string; as: string; before: string; owns: string };

const titles = '(?i:de heer|dhr|mevr|mw|mr|mrs|ms|dr|meneer|mevrouw|herr|frau)\\.?\\s+';
const beforeAName = new Set(['de', 'het', 't', 'van', 'der', 'den', 'ten', 'ter', 'te', 'von', 'zu', 'la', 'le', 'el', 'al', 'da', 'di', 'du']);
const alsoWords = new Set(['bill', 'chase', 'drew', 'grant', 'hope', 'mark', 'may', 'pat', 'rob', 'sue', 'wil', 'will']);
const takesHet = /^(?:hoofd|team|bestuur|management)\b|(?:hoofd|lid|team|personeel|kantoor|management|bestuur|secretariaat|magazijn)$/iu;
const grammars: Record<string, Grammar> = {
  nl: { the: part => takesHet.test(part.split(/ (?:van|voor|bij|op|in|met|aan) /u)[0]!) ? 'het' : 'de', one: () => 'een', as: 'als', before: 'de|het|een|één|onze|ons|jullie|hun', owns: '(?![\'’]s(?!\\p{L}))' },
  en: { the: () => 'the', one: part => /^(?!uni|use|eu)[aeiou]/iu.test(part) ? 'an' : 'a', as: 'as', before: 'the|a|an|one|our|your|their', owns: '' },
};
const quotation = /(?<![\p{L}\p{N}])['‘"“„][^'‘’"“”„]+['’"”](?![\p{L}\p{N}])/gu;

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&').replace(/\s+/gu, '\\s+');
const wordsIn = (text: string) => text.match(/\p{L}+/gu) ?? [];

/** The sentences of a text. What stands between quotation marks stays in one sentence, however many it holds. */
function sentencesIn(text: string): string[] {
  const quoted = [...text.matchAll(quotation)].map(({ index, 0: words }) => [index, index + words.length] as const);
  const ends = [...text.matchAll(/[.!?]['’"”)]*\s+/gu)].filter(({ index }) => !quoted.some(([from, to]) => from < index && index < to - 2)).map(({ index, 0: end }) => index + end.length);
  return [0, ...ends].map((from, at) => text.slice(from, ends[at]).trim()).filter(Boolean);
}

function personOf(who: string): Person {
  const bare = who.trim().replace(new RegExp(`^(?:${titles}|\\p{Lu}\\.\\s*)+`, 'u'), ''), words = bare.split(/\s+/u), [first = ''] = words;
  const alone = /^\p{L}{2,}$/u.test(first) && !beforeAName.has(first.toLowerCase());
  return { who, names: bare ? [...new Set([bare, ...(alone ? [first] : [])])] : [], surname: words.length > 1 ? words.at(-1)! : '' };
}

/** A name as texts write it: the little words in front of a surname with or without a capital. */
const spelled = (name: string) => name.split(/\s+/u).map(word => beforeAName.has(word.toLowerCase()) ? `(?i:${literal(word)})` : literal(word)).join('\\s+');
/** The pattern of what a text calls somebody by. A name that runs on into another one is somebody else. */
const calling = ({ names, surname }: Person, owns = '') =>
  `(?<![\\p{L}\\p{N}-])(?:(?:${titles})?(?:${names.map(spelled).join('|')})${surname ? `|${titles}(?:\\p{L}{1,3}\\s+){0,3}${literal(surname)}` : ''})(?!\\p{L}|\\p{N}|-\\p{L}|\\s+\\p{Lu})${owns}`;

const opensSentence = (before: string) => /(?:^|[.!?]['’"”)]*\s+)['‘"“„(]*$/u.test(before);

/** Writes `part` for a person in a text, and once where the text already has both: a name and a part beside each other are one person. */
function writer(person: Person, part: string, several: boolean, { the, one, as, before, owns }: Grammar) {
  const name = calling(person, owns), role = `(?i:${literal(part)})`, article = `(?i:${before})`, closed = '(?:,|(?=[.;:!?)]|$))', own = `${several ? one(part) : the(part)} ${part}`;
  const called = new RegExp(name, 'u'), behind = new RegExp(`(?<![\\p{L}\\p{N}-])(?:(${article})\\s+)?${role}(?:\\s+${name}|\\s*\\(${name}\\)|,\\s+${name}${closed})`, 'gu');
  const alone = new RegExp(`${name}(?:\\s+${as}\\s+(?:${article}\\s+)?${role}|\\s*\\((?:${article}\\s+)?${role}\\)|,\\s+(?:${article}\\s+)?${role}${closed})?(?!\\p{L})`, 'gu');
  const written = (at: number, whole: string) => opensSentence(whole.slice(0, at)) ? own[0]!.toUpperCase() + own.slice(1) : own;
  return {
    isIn: (text: string) => called.test(text),
    write: (text: string) => text.replace(behind, (_, kept: string | undefined, at: number, whole: string) => kept ? `${kept} ${part}` : written(at, whole)).replace(alone, (_, at: number, whole: string) => written(at, whole)),
  };
}

/**
 * How the texts a client reads speak of people. `mend` writes the part somebody has in the work where a text has their name,
 * in Dutch and English. It leaves a text alone where that would not read or would be a guess: two people with the same
 * part, a name that is also a word or the client's own, and somebody whose part is not known. `reason` also leaves out the
 * sentence that gives somebody's own words, when another one says why. `named` lists who is still called by name.
 */
export function peopleByPart({ people, client, language, said }: { people: Essence['people']; client: string; language: string; said: readonly string[] }) {
  const grammar = grammars[language], plain = new Set(said.flatMap(text => wordsIn(text).filter(word => word === word.toLowerCase()))), ofClient = new Set(wordsIn(client));
  const parts = new Map<string, Person[]>();
  for (const { name, who = [] } of people) {
    const bare = name.trim().replace(/^(?:de|het|een|the|an?)\s+/iu, ''), part = /^\p{Lu}\p{Ll}/u.test(bare) ? bare[0]!.toLowerCase() + bare.slice(1) : bare;
    parts.set(part, [...parts.get(part) ?? [], ...who.map(personOf).filter(({ names }) => names.length)]);
  }
  const everybody = people.flatMap(({ name, who = [] }) => who.map(personOf).filter(({ names }) => names.length).map(person => ({ who: person.who, part: name, names: person.names, called: new RegExp(calling(person), 'u') })));
  const unclear = (name: string) => ofClient.has(name) || plain.has(name.toLowerCase()) || alsoWords.has(name.toLowerCase()) || everybody.filter(({ names }) => names.includes(name)).length > 1;
  const writers = !grammar ? [] : [...parts].filter(([part]) => /^\p{L}[\p{L}\p{N}&/ -]*$/u.test(part) && part.split(' ').length <= 5)
    .map(([part, persons]) => persons.map(person => ({ ...person, names: person.names.filter(name => !unclear(name)) })).filter(({ names }) => names.length).map(person => writer(person, part, persons.length > 1, grammar)));

  const mend = (text: string) => writers.reduce((mended, ofPart) => { const here = ofPart.filter(({ isIn }) => isIn(mended)); return here.length === 1 ? here[0]!.write(mended) : mended; }, text);
  const inTheirWords = (sentence: string) => sentence.search(quotation) >= 0 && everybody.some(({ called }) => called.test(sentence));
  const reason = (text: string) => { const own = sentencesIn(text).filter(sentence => !inTheirWords(sentence)); return mend(own.length ? own.join(' ') : text); };
  const named = (texts: readonly string[]) => everybody.filter(({ called }) => texts.some(text => called.test(text))).map(({ who, part }) => ({ who, part }));
  return { mend, reason, named };
}
