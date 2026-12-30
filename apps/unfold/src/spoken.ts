import type { IncomingMessage } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tellsWhyItStopped as causeOf } from '../public/core/progress.js';
import { chosenLanguage } from './static.ts';

const tellsWhyItStopped = causeOf as (blocker: string) => boolean;

/** The words of one language, as scripts/languages/spoken.mjs writes them into the browser build. In `parts` a number is the place of a value and a list is a choice between words; in `said` a number is that value again and a list is that choice: its place and then its words. */
export type SpokenCatalogue = {
  sentences: Record<string, string>;
  patterns: { names: string[]; parts: (string | number | string[])[]; said: (string | number | [number, ...string[]])[] }[];
  counted: Record<string, string>;
};

type Choice = { place: number; words: string[] };
type Stretch = { found: RegExp; choices: Choice[] };
type Pattern = { names: string[]; said: SpokenCatalogue['patterns'][number]['said']; stretches: Stretch[]; gaps: number[][]; start: string | undefined; longest: string; letters: number; parts: string[] };
type Strictness = 'text' | 'value';

const identifiers = /^(?:id|ids|key|keys|code|url|href|kind|type|status|state|name|names|slug|sha|ref|branch|path|paths|email|user|role|phase|provider|harness|model|level|flag|scope|command|cursor|version|outcome|event|action|configEntry)$|(?:Id|Ids|Key|Code|Url|Kind|Type|Status|State|Name|Path|Ref|Sha|Branch|At)$/;
const theirOwn = /^(?:brief|objective|goal|want|soThat|acceptance|outOfScope|assumes|expected|happened|remark|solution|guidance|instructions|impact|lesson|excludes|markdown|comment|comments|quote|prompt|output|input|patch|diff|log|logs|transcript|stdout|stderr|yaml)$/;
const mostlyTheirs = /^(?:body|content|description|data|value|note|notes|finding|findings|details|purpose|question|answer)$/;
const said = /^(?:text|summary)$/;
const whoSaidIt = /^(?:role|roleId|author|by|reporter|mine|from|verdict)$/;
const ofTheirWork = /^(?:brief|objective|goal|want|acceptance|happened|instructions)$/;
const headings = /^(?:label|title|heading|headline)$/;
const ownNames = /^(?:name|title|team|teams|assignedTeams|repository|task|person|reviewer|author|member|account|login|id|key|slug|host|branch|baseBranch|tenant|client|clientName|project|tracker|trackerName|source|held|url|path|file|headline|byName|updatedBy|createdBy|userName|email|assignee|fromTitle)$/;
const slug = /^[a-z][a-z._-]+$/;
const figure = /^[\d.,:%$€+–-]+(?: ?(?:%|USD|[KMG]iB|s|min|h|ms))?$/;
const introduces = /[:“"'‘(`\n]\s*$/;
const boundary = /((?<=[.!?…:;])\s+|\n+)/;
const sentenceBefore = /\p{L}{3}[.!?…]\s/u;
const endOfASentence = /((?<=[.!?…])\s+|\n+)/;
const bullet = /^(?:[-•*] |\d+\. )/;

const longestText = 4000;
const mostRemembered = 8192;
const longestRemembered = 1000;
const mostSentencesTogether = 5;
const separators = ['; ', ': ', ' · ', ', '];
const lettersOfASentence = 12;
const lettersOfALink = 3;
const wordsOfAName = 5;
const mostTries = 20_000;
const mostTriesInAnAnswer = 400_000;

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const lettersIn = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;
const isSaidBySomeone = (holder: { kind?: unknown }) => holder.kind === 'said' || Object.keys(holder).some(name => whoSaidIt.test(name));
const wordsIn = (text: string) => text.split(/\s+/).length;
const firstWord = (text: string) => /^\S*/.exec(text)![0];

function compiled({ names, parts, said }: SpokenCatalogue['patterns'][number]): Pattern {
  const stretches: { written: string; choices: Choice[] }[] = [], gaps: number[][] = [[]], literals: string[] = [];
  const places = names.flatMap((name, place) => name ? [] : [place]);
  let open = false;
  for (const part of parts) {
    if (typeof part === 'number') { if (open) gaps.push([]); open = false; gaps.at(-1)!.push(part); continue; }
    if (!open) stretches.push({ written: '', choices: [] });
    open = true;
    const stretch = stretches.at(-1)!;
    if (typeof part === 'string') { stretch.written += escaped(part); literals.push(part); continue; }
    stretch.written += `(${part.toSorted((a, b) => b.length - a.length).map(escaped).join('|')})`;
    stretch.choices.push({ place: places.shift()!, words: part });
  }
  if (open) gaps.push([]);
  return {
    names, said, gaps, parts: literals, start: typeof parts[0] === 'string' && /\s/.test(parts[0]) ? firstWord(parts[0]) : undefined, letters: lettersIn(literals.join('')), longest: literals.toSorted((a, b) => b.length - a.length)[0] ?? '',
    stretches: stretches.map(({ written, choices }, at) => ({ choices, found: new RegExp(written + (at === stretches.length - 1 && !gaps.at(-1)!.length ? '$' : ''), at === 0 && !gaps[0].length ? 'y' : 'g') })),
  };
}

/** The values `text` puts in the sentence of `pattern`, by their place, or undefined when it is another sentence. A choice gives the number of the word it took. */
function valuesIn({ stretches, gaps }: Pattern, text: string): (string | number)[] | undefined {
  const values: (string | number)[] = [];
  const fill = (places: number[], value: string) => places.forEach((place, at) => { values[place] = at ? '' : value; });
  let from = 0;
  for (const [at, { found, choices }] of stretches.entries()) {
    found.lastIndex = from;
    const hit = found.exec(text);
    if (!hit) return undefined;
    fill(gaps[at], text.slice(from, hit.index));
    choices.forEach(({ place, words }, each) => { values[place] = words.indexOf(hit[each + 1]); });
    from = hit.index + hit[0].length;
  }
  if (gaps.at(-1)!.length) fill(gaps.at(-1)!, text.slice(from));
  else if (from !== text.length) return undefined;
  return values;
}

/**
 * Says what the server wrote in the language of one reader. The server writes English everywhere; this reads its sentences
 * back in what goes to a browser that chose another language, values and all, and leaves what it does not know as it is:
 * names, what people and agents wrote, and codes.
 */
export class Spoken {
  private readonly language: string;
  private readonly sentences: Map<string, string>;
  private readonly counted: Map<string, string>;
  private readonly byStart = new Map<string, Pattern[]>();
  private readonly others: Pattern[];
  private readonly remembered = new Map<string, string | undefined>();
  private tries = mostTries;

  constructor(catalogue: SpokenCatalogue, language: string) {
    this.language = language;
    this.sentences = new Map(Object.entries(catalogue.sentences));
    this.counted = new Map(Object.entries(catalogue.counted));
    const patterns = catalogue.patterns.map(compiled).filter(pattern => pattern.letters > 1).sort((a, b) => b.letters - a.letters);
    this.others = patterns.filter(({ start }) => start === undefined);
    for (const pattern of patterns) if (pattern.start !== undefined) this.byStart.set(pattern.start, [...this.byStart.get(pattern.start) ?? [], pattern]);
  }

  /** The JSON of an answer, with every sentence of the server in this language. An answer that puzzles too long goes on in English, so nobody can keep the server busy with one. */
  json(answer: unknown): string | undefined {
    const spoken = this, fields = new WeakMap<object, string>();
    let left = mostTriesInAnAnswer;
    return JSON.stringify(answer, function (this: any, key: string, value: unknown) {
      const field = Array.isArray(this) ? fields.get(this) ?? '' : key;
      if (Array.isArray(value)) fields.set(value, field);
      if (typeof value !== 'string') return value;
      const tries = Math.min(mostTries, left), said = spoken.field(field, value, this, tries);
      left -= tries - spoken.tries;
      return said;
    });
  }

  /** One text of an answer in this language, read by the name of its field and the object it stands in. */
  field(field: string, text: string, holder: { id?: unknown; key?: unknown; kind?: unknown; source?: unknown } = {}, tries = mostTries): string {
    this.tries = tries;
    if (text.length < 2 || text.length > longestText || identifiers.test(field) || theirOwn.test(field)) return text;
    if (field === 'blocker' && tellsWhyItStopped(text)) return text;
    const words = wordsIn(text);
    if (field === 'answer' && holder.source === 'record') return this.recorded(text);
    if (mostlyTheirs.test(field) || said.test(field) && isSaidBySomeone(holder)) return words > 3 ? this.sentences.get(text) ?? text : text;
    if (headings.test(field)) {
      if (/^\p{Ll}/u.test(text) || Object.keys(holder).some(name => ofTheirWork.test(name))) return text;
      if (words < 3 && field === 'title' && ![holder.id, holder.key].some(name => typeof name === 'string' && slug.test(name))) return text;
      return this.whole(text, 'text') ?? text;
    }
    return words < 2 ? text : this.oneOrMore(text);
  }

  /** A page the server writes itself, in this language. */
  page(html: string): string {
    return html.replace('<html lang="en">', `<html lang="${this.language}">`).replace(/>([^<>]+)</g, (_, text: string) => `>${this.text(text)}<`);
  }

  /** A text of the server in this language: one sentence, or several behind each other. */
  text(text: string): string { this.tries = mostTries; return this.oneOrMore(text); }

  private oneOrMore(text: string): string { return this.whole(text, 'text') ?? this.joined(text) ?? text; }

  /** The answer Unfold gives from the record: its sentences, and between them short lines of states and Roles, such as `Working: Builder is working · Round 2.` */
  private recorded(text: string): string {
    const line = (piece: string) => {
      const said = piece.endsWith('.') ? `${this.listed(piece.slice(0, -1), separators)}.` : piece;
      return said === piece ? this.whole(piece, 'value') ?? piece : said;
    };
    return this.whole(text, 'text') ?? this.joined(text, endOfASentence, line) ?? line(text);
  }

  private listed(text: string, [separator, ...smaller]: string[]): string {
    const exact = this.sentences.get(text) ?? this.sentences.get(capital(text))?.toLowerCase();
    if (exact !== undefined) return exact;
    if (!separator) return this.whole(text, 'value') ?? text;
    const parts = text.split(separator);
    if (parts.length < 2) return this.listed(text, smaller);
    const said = parts.map(part => this.listed(part, separators));
    return said.some((part, at) => part !== parts[at]) ? said.join(separator) : this.whole(text, 'value') ?? said.join(separator);
  }

  private whole(text: string, strictness: Strictness): string | undefined {
    const exact = this.sentences.get(text);
    if (exact !== undefined) return exact;
    const memory = `${strictness} ${text}`;
    if (this.remembered.has(memory)) return this.remembered.get(memory);
    const said = this.number(text) ?? this.patterned(text, strictness);
    if (this.remembered.size >= mostRemembered) this.remembered.delete(this.remembered.keys().next().value!);
    if (text.length <= longestRemembered && this.tries > 0) this.remembered.set(memory, said);
    return said;
  }

  private number(text: string): string | undefined {
    const [, count, noun] = /^(\S+) (.+)$/s.exec(text) ?? [];
    const said = noun === undefined || !figure.test(count) ? undefined : this.counted.get(noun);
    return said === undefined ? undefined : `${count} ${said}`;
  }

  private patterned(text: string, strictness: Strictness): string | undefined {
    for (const pattern of [...this.byStart.get(firstWord(text)) ?? [], ...this.others]) {
      if (this.tries <= 0) return undefined;
      this.tries -= 1 + (text.length >> 8);
      if (!text.includes(pattern.longest)) continue;
      const values = valuesIn(pattern, text);
      if (!values || this.startsEarlier(pattern, values) || !this.isSure(pattern, values, strictness) && !this.isShort(pattern, values)) continue;
      const said = values.map((value, place) => typeof value === 'string' ? this.value(pattern.names[place], value) : '');
      if (values.some((value, place) => typeof value === 'string' && said[place] === value && !this.fits(pattern, value))) continue;
      return pattern.said.map(part => typeof part === 'string' ? part : typeof part === 'number' ? said[part] : part[1 + Number(values[part[0]])]).join('');
    }
    return undefined;
  }

  /** A value in front that holds the end of a sentence has taken the sentence before this one with it. */
  private startsEarlier({ gaps }: Pattern, values: (string | number)[]): boolean { return gaps[0].length > 0 && sentenceBefore.test(String(values[gaps[0][0]])); }

  /** A sentence with enough words of its own is sure. Few words around values, such as `3 of 4` or `by Ann`, also fit a sentence of somebody else. */
  private isSure({ letters }: Pattern, values: (string | number)[], strictness: Strictness): boolean {
    if (letters >= lettersOfASentence) return true;
    const texts = values.filter(value => typeof value === 'string');
    if (texts.every(value => figure.test(value))) return true;
    return strictness === 'value' && texts.every(Boolean) && (letters >= lettersOfALink || texts.every(value => wordsIn(value) < 3));
  }

  /** Few words are sure too when each value is a figure or a few words this language knows, such as `1 task source shows in Tasks.` */
  private isShort({ letters }: Pattern, values: (string | number)[]): boolean {
    return letters >= lettersOfALink && values.every(value => typeof value === 'number' || !value || figure.test(value) || this.sentences.has(value) || this.number(value) !== undefined);
  }

  /** A long value nobody has words for shows that the text is another sentence, unless it is quoted or the sentence around it is longer still. */
  private fits({ letters, parts }: Pattern, value: string): boolean { return wordsIn(value) <= wordsOfAName || letters >= lettersIn(value) || parts.some(part => introduces.test(part)); }

  private value(name: string, text: string): string {
    const inside = text.trim();
    if (!inside) return text;
    const said = ownNames.test(name) ? wordsIn(inside) > 2 ? this.sentences.get(inside) : undefined : this.whole(inside, 'value') ?? this.joined(inside);
    return said === undefined ? text : text.replace(inside, () => said);
  }

  private joined(text: string, ends = boundary, unknown?: (piece: string) => string): string | undefined {
    const pieces = text.split(ends);
    if (pieces.length < 2 && !bullet.test(text)) return undefined;
    const said: string[] = [];
    let isChanged = false;
    for (let at = 0; at < pieces.length; at += 2) {
      const mark = bullet.exec(pieces[at])?.[0] ?? '';
      let last = Math.min(at + 2 * (mostSentencesTogether - 1), pieces.length - 1), found: string | undefined;
      for (; last >= at; last -= 2) if ((found = this.whole(pieces.slice(at, last + 1).join('').slice(mark.length), 'text')) !== undefined) break;
      if (found === undefined) { last = at; found = unknown?.(pieces[at]); }
      isChanged ||= found !== undefined;
      said.push(found === undefined ? pieces[at] : `${mark}${found}`, pieces[last + 1] ?? '');
      at = last;
    }
    return isChanged ? said.join('') : undefined;
  }
}

/** Reads the words of each language from the browser build in `root` the first time a browser asks for them. A checkout without a build answers in English. */
export class SpokenLanguages {
  private readonly root: string | undefined;
  private readonly languages = new Map<string, Spoken | undefined>();
  constructor(root: string | undefined) { this.root = root; }

  /** The language of the browser behind `req`, or undefined when it reads English. An editor, a script or an AI client sends no such choice. */
  of(req: IncomingMessage): Spoken | undefined {
    const language = this.root ? chosenLanguage(req) : undefined;
    if (!language) return undefined;
    if (!this.languages.has(language)) this.languages.set(language, this.read(language));
    return this.languages.get(language);
  }

  private read(language: string): Spoken | undefined {
    try { return new Spoken(JSON.parse(readFileSync(join(this.root!, `${language}.server.json`), 'utf8')), language); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  }
}
