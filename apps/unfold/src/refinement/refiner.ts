import { createHash } from 'node:crypto';
import { alike, askedByAnswer, asideExactly, asideOf, asideTogether, corePoints, gaps, takesScreen, pointsToDeliver, putBack, quotePlace, shownByPrototype, unplaced, within } from '../../public/core/refine-scope.js';
import { daysNamed } from './days.ts';
import { foreignTo, proseIn, spotsIn, type Spot } from './letters.ts';
import { unsettled } from './sheet.ts';
import { inStepParts, partChars as stepChars, stepParts, type StepPart, type StepPiece } from './steps.ts';
import { isWrongAddress, pagePaths } from './pages.ts';
import { peopleByPart } from './people-by-part.ts';
import { pdfText } from './pdf.ts';
import { wrongWords } from './words.ts';
import { ModelError, type ModelPart, type ModelUse, type ModelWait, type StructuredModel } from './model.ts';
import { aboutText, addingPrompt, addingSchema, answerFollows, answeringPrompt, answeringSchema, answersText, checkingPrompt, checkingSchema, choosingPrompt, choosingSchema, combingPrompt, combingSchema, divisionText, heldText, heardPrompt, heardSchema, holdingPrompt, holdingSchema, keepingPrompt, keepingSchema, lackingPrompt, lackingSchema, splittingPrompt, splittingSchema, essencePrompt, essenceSchema, essenceText, factsPrompt, factsSchema, linesPrompt, linesSchema, clashKinds, comparingPrompt, comparingSchema, orderingPrompt, orderingSchema, sizingPrompt, sizingSchema, joiningPrompt, joiningSchema, leavesOut, mendingPrompt, mergingPrompt, mergingSchema, storiesText, spellingPrompt, spellingSchema, wishPrompt, wishSchema, wordsPrompt, wordsSchema, pagesPrompt, pagesSchema, partsOfSentence, placesIn, proofreadingPrompt, quotesPrompt, quotesSchema, factsText, numberedAnswers, outlinePrompt, outlineSchema, partsText, placingPrompt, placingSchema, prototypePrompt, prototypeSchema, questionsText, revisionPrompt, revisionSchema, storiesPrompt, storiesSchema, storySentence, storyText } from './prompts.ts';
import { heardKinds, storyClarities, storyKinds, storySizes, storyWorths, type Clash, type Epic, type Essence, type Evidence, type Fact, type FactKind, type Heard, type MissedStep, type MaterialKind, type MaterialOrigin, type Question, type Refinement, type SkippedMaterial, type Story, type StoryCheck, type Wish } from './types.ts';

/** What nobody would build: data a Story counts on, work an answer asks for, or a step of the prototype. `usedBy` is that Story, that question or that step, and `check` what puts it right: on an existing Story, or as a Story of its own. `covers` names what of the essence it is, also what was set aside. */
export type Unfilled = { what: string; usedBy: string; check: string; covers?: string[] } & ({ storyId: string } | { epicId: string; title: string; kind: Story['kind'] });
/** The steps of the prototype that no Story held, with where the work on them goes, and the files the model gave no usable answer about. */
export type Combed = { steps: MissedStep[]; unfilled: Unfilled[]; unseen: string[] };
/** What a wish takes, before its Stories and a new Epic have their ids: they are named `n-1`, `n-2` and so on until then. */
export type WorkedWish = Pick<Wish, 'title' | 'question' | 'options' | 'already' | 'changes' | 'asideId'> & { epic: { id: string } | { title: string; outcome: string }; stories: { id: string; body: StoryBody }[] };
/** A kept file with its content, as the reader works on it. */
export type SourceFile = { path: string; origin: MaterialOrigin; kind: MaterialKind; mediaType: string; content: Buffer };
const worthTelling = 5_000;
const spotsAtOnce = 60;
const spotsAlone = 10;
const mostNamed = 40;
const sectionsAtOnce = 12;
const readByPeople = new Set(['essence', 'outline', 'placing', 'merging', 'stories', 'checking', 'joining', 'lacking', 'sizing', 'comparing', 'revision', 'wish']);
const figuresIn = (text: string) => (text.match(/\d+/g) ?? []).sort().join(' ');

/** How far a piece of model work is. `latest` is the last thing the model wrote down. */
export type Progress = (state: { step?: string; done?: number; of?: number; latest?: string }) => void;
/** What reading the material gives. */
export type Reading = { facts: Fact[]; essence: Essence; questions: Question[]; heard: Heard[]; unread: SkippedMaterial[] };
/** What a Story says, without who decided what about it. */
export type StoryBody = Pick<Story, 'title' | 'role' | 'want' | 'soThat' | 'value' | 'kind' | 'worth' | 'clarity' | 'size' | 'acceptance' | 'outOfScope' | 'systems' | 'covers' | 'evidence' | 'assumes' | 'dependsOn' | 'check'>;
/** What the checker found for an answer that no Story names: the Stories that build what it asks, or whether nothing has to be built, with the reason. */
export type AnswerFound = { storyIds: string[]; nothing: boolean; because: string };
export type AskedModel = Pick<StructuredModel, 'ask' | 'model'>;
export type RefinerSettings = { name: string; readChars: number; parallel: number; checker?: AskedModel };

/** The questions that look over what was written, which a model that thinks answers better. */
const checks = new Set(['checking', 'keeping', 'joining', 'answering', 'adding', 'lacking', 'ordering', 'comparing']);

/** The most characters of a text the model gets in one question. */
export const pieceChars = 14_000;
const mostHeavy = 4;
const leastPdfText = 20;
const mostPictures = 20;
const epicChars = 120_000;
const partChars = 100_000;
const mostParts = 40;
const mostUnfilled = 12;
const mostWished = 4;
const pagesAtOnce = 8;
const fewestToAskAgain = 6;
const fewestForEpics = 8;
const givenUp = ['bad_reply', 'cut_off', 'filtered'];
const fewestToMerge = 8;
const fewestToSplit = 3;
const mostAcceptance = 10;
const mostClashes = 12;
const timesToWrite = 3;
const storiesToCheck = 20;
const checksAtOnce = 2;
const stepsAtOnce = 20;
const timesToPlace = 2;
const alwaysFirst = ['foundation', 'infrastructure'];
const outside: readonly string[] = ['connection', 'sync', 'external-write', 'research'];
const natureOf = ({ kind }: Pick<Story, 'kind'>) => outside.includes(kind) ? kind : 'inside';
const unreadable = ['file_refused', 'bad_reply', 'cut_off', 'filtered', 'too_long'];
type Json = Record<string, unknown>;
/** What the model answered about the pieces of a reading that stopped, by a digest of each question, so going on asks only the rest. */
export type PieceAnswers = { get(question: string): Json | undefined; keep(question: string, answer: Json): void };

const verbatim = (value: unknown, most: number): string => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, most) : '';
const words = (value: unknown, most = 600): string => {
  const whole = verbatim(value, most + 1);
  if (whole.length <= most) return whole;
  const cut = whole.slice(0, most);
  const end = cut.lastIndexOf(' ');
  return `${(end > most / 2 ? cut.slice(0, end) : cut.slice(0, -1)).replace(/[\s,.;:]+$/, '')}…`;
};
const entries = (value: unknown, most: number): Json[] => Array.isArray(value) ? value.filter((entry): entry is Json => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry)).slice(0, most) : [];
/** The answers to numbered texts, each with the place of its text. Small models write nonsense in place of the number; then as many answers as texts stand in the order of the texts. */
export function byNumber(answers: Json[], count: number): [number, Json][] {
  const numbered = answers.map((entry): [number, Json] => [Number(entry.number) - 1, entry]).filter(([place]) => Number.isInteger(place) && place >= 0 && place < count);
  const clear = numbered.length === answers.length && new Set(numbered.map(([place]) => place)).size === numbered.length;
  return !clear && answers.length === count ? answers.map((entry, place) => [place, entry]) : numbered;
}
const quoted = /^["“„'‘](.*)["”'’]$/s;
const unquoted = (text: string, was: string) => quoted.test(was) ? text : text.replace(quoted, '$1').trim();
const otherSentences = /(?<!\p{L})(?:zin(?:nen)?|sentences?|stor(?:y|ies))\s+(\d+(?:(?:\s*,\s*|\s+(?:en|and|tot(?: en met)?|to)\s+)\d+)*)(?![\p{L}\d])/giu;
/** A reason in which another numbered text goes by its first words, because the person who reads it never sees the numbers. */
const byItsWords = (reason: string, spots: readonly Spot[]): string => reason.replace(otherSentences, (whole, numbers: string) =>
  numbers.match(/\d+/g)!.every(number => spots[Number(number) - 1]) ? numbers.replace(/\d+/g, number => `“${words(spots[Number(number) - 1].text, 60)}”`) : whole);
/** A text without the number a model repeats in front of it. */
const withoutNumber = (text: string, number: number) => text.startsWith(`${number}. `) ? text.slice(`${number}. `.length).trim() : text;
const texts = (value: unknown, most: number, length = 600): string[] => Array.isArray(value) ? [...new Set(value.map(entry => words(entry, length)).filter(Boolean))].slice(0, most) : [];
const among = <T extends string>(value: unknown, choices: readonly T[], otherwise: T): T => choices.includes(value as T) ? value as T : otherwise;
const bare = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A text without its commas, points and quotation marks, which nobody has to put right. */
const unmarked = (value: string) => value.replace(/[.,;:!?"“”„'‘’]/g, '').replace(/\s+/g, ' ').trim();

/** Checks where the model says it found something: only files that exist, and only words that are really in them. */
export class Sources {
  private readonly files: Map<string, SourceFile>;
  private readonly plain = new Map<string, string>();
  constructor(files: SourceFile[]) { this.files = new Map(files.map(file => [file.path, file])); }

  /** Remembers the text of a PDF, so that words quoted from it can be checked. */
  heard(path: string, text: string): void { this.plain.set(path, bare(text)); }

  private find(path: string): SourceFile | undefined {
    const exact = this.files.get(path.replace(/^\.?\//, ''));
    if (exact) return exact;
    const ending = [...this.files.values()].filter(file => path.length > 3 && file.path.endsWith(`/${path.replace(/^\.?\//, '')}`));
    return ending.length === 1 ? ending[0] : undefined;
  }

  has(path: string, quote: string): boolean {
    const file = this.find(path);
    const said = bare(quote);
    if (!file || said.length < 4 || (file.kind !== 'text' && !this.plain.has(file.path))) return false;
    return this.bareOf(file).includes(said);
  }

  private bareOf(file: SourceFile): string {
    if (!this.plain.has(file.path)) this.plain.set(file.path, bare(file.content.toString('utf8')));
    return this.plain.get(file.path)!;
  }

  /** Whether any file writes this name. */
  names(person: string): boolean {
    const said = ` ${bare(person)} `;
    return said.trim().length > 1 && [...this.files.values()].some(file => (file.kind === 'text' || this.plain.has(file.path)) && ` ${this.bareOf(file)} `.includes(said));
  }

  checked(value: unknown, most = 4): Evidence[] {
    const found = entries(value, 20).flatMap(entry => {
      const file = this.find(verbatim(entry.path, 300));
      const quote = verbatim(entry.quote, 300);
      return file ? [{ path: file.path, quote: quote && this.has(file.path, quote) ? quote : '' }] : [];
    });
    return found.filter((entry, index) => found.findIndex(other => other.path === entry.path && other.quote === entry.quote) === index && (entry.quote || !found.some(other => other.path === entry.path && other.quote))).slice(0, most);
  }

  fromContext(evidence: Evidence[]): boolean { return evidence.some(({ path, quote }) => this.files.get(path)?.origin === 'context' && (quote || this.files.get(path)?.kind !== 'text')); }

  text(path: string): string | undefined { const file = this.find(path); return file?.kind === 'text' ? file.content.toString('utf8') : undefined; }
}

const ranks: [RegExp, number][] = [
  [/(?:^|\/)(readme|agents|claude)[^/]*\.md$/i, 1], [/(?:^|\/)index\.html$/i, 1], [/(?:^|\/)(app|main|router|routes?|navigation|sidebar)\.[a-z]+$/i, 0], [/(?:^|\/)(pages|screens|views|routes|app)\//i, 0],
  [/(?:^|\/)(types?|models?|schemas?|entities|domain)(?:\/|\.)/i, 1], [/(?:^|\/)(mocks?|data|fixtures|seeds?)(?:\/|\.)/i, 2], [/(?:^|\/)(components|features|modules|layouts?)\//i, 2], [/\.(css|scss)$/i, 6], [/(?:^|\/)[^/]*\.config\.[a-z]+$|(?:^|\/)tsconfig[^/]*\.json$|(?:^|\/)components\.json$/i, 7], [/\.(test|spec|stories)\.[a-z]+$/i, 5],
];
const rank = (path: string) => ranks.find(([pattern]) => pattern.test(path))?.[1] ?? 3;
const tagged = (path: string, text: string) => `<file path="${path.replace(/"/g, '')}">\n${text.replace(/<\/?file\b/gi, '[file')}\n</file>`;

const withoutSentences = /\.(csv|tsv|xlsx?|ods|json|ya?ml|toml|xml|sql|s?css|[cm]?[jt]sx?|vue|svelte|astro|php|py|rb|go|java|kt|cs)$/i;
const fewestWordsInSentence = 4;

const sentencesAtOnce = 40;
type Point = { says: string; kind: FactKind; quote: string };
const wordsIn = (part: string) => (part.match(/\p{L}{2,}/gu) ?? []).length;

/** Where the sentences of a text stand, and the text with their numbers in front. A stretch of fewer than four words joins the one next to it on its line. */
export function numberedSentences(text: string): { places: [number, number][]; shown: string } {
  const places: [number, number][] = [];
  for (const line of text.matchAll(/[^\n]+/g)) {
    const found: [number, number][] = [];
    for (const part of line[0].matchAll(/\S.*?(?:[.!?:]["”')]?(?=\s+["“'(]?[\p{Lu}\d])|$)/gu)) {
      const from = line.index + part.index, to = from + part[0].length, last = found.at(-1);
      if (last && (wordsIn(part[0]) < fewestWordsInSentence || wordsIn(text.slice(...last)) < fewestWordsInSentence)) last[1] = to;
      else found.push([from, to]);
    }
    places.push(...found.filter(place => wordsIn(text.slice(...place))));
  }
  let at = 0;
  const shown = places.map(([from, to], index) => {
    const between = text.slice(at, from);
    at = to;
    return `${between}${index && !between.includes('\n') ? '\n' : ''}${index + 1}. ${text.slice(from, to)}`;
  });
  return { places, shown: [...shown, text.slice(at)].join('') };
}

/** The pieces of a long text around the words that were found in it, together at most `size` characters. Without such words its beginning. */
export function excerpt(text: string, quotes: string[], size: number): string {
  if (text.length <= size) return text;
  const starts = [...new Set(quotes.flatMap(quote => quotePlace(text, quote)?.[0] ?? []))].sort((a, b) => a - b);
  if (!starts.length) return `${text.slice(0, size)}\n[the rest of this file is left out]`;
  const each = Math.floor(size / starts.length);
  const windows: [number, number][] = [];
  for (const start of starts) {
    const from = Math.max(0, start - Math.floor(each / 3));
    const last = windows.at(-1);
    if (last && from <= last[1]) last[1] = from + each; else windows.push([from, from + each]);
  }
  return `[pieces of this file, the rest is left out]\n${windows.map(([from, to]) => text.slice(from, to)).join('\n[…]\n')}`;
}

/**
 * Lays the text files out for one question to the model within `budget` characters: screens and routes first, styling
 * last. When not everything fits, small files stay whole and the largest are cut, around the `quotes` found in them,
 * and every cut is named. `large` holds the paths of the files that were cut.
 */
export function layOut(files: SourceFile[], budget: number, quotes = new Map<string, string[]>()): { text: string; cut: SkippedMaterial[]; large: string[] } {
  const large: string[] = [];
  const all = files.filter(file => file.kind === 'text').map(file => ({ path: file.path, rank: rank(file.path), text: file.content.toString('utf8') })).sort((a, b) => a.rank - b.rank || a.path.localeCompare(b.path));
  const cut: SkippedMaterial[] = [];
  const styling = all.filter(file => file.rank >= 6);
  const wanted = all.reduce((sum, file) => sum + file.text.length, 0) > budget ? all.filter(file => file.rank < 6) : all;
  if (wanted !== all) for (const file of styling) cut.push({ path: file.path, why: 'Styling or build settings, left out to make room.' });
  let left = budget;
  let share = 0;
  const bySize = [...wanted].sort((a, b) => a.text.length - b.text.length);
  bySize.forEach((file, index) => { share = Math.max(share, Math.floor(left / (bySize.length - index))); left -= Math.min(file.text.length, Math.floor(left / (bySize.length - index))); });
  const text = wanted.map(file => {
    if (file.text.length <= share) return tagged(file.path, file.text);
    large.push(file.path);
    return tagged(file.path, excerpt(file.text, quotes.get(file.path) ?? [], share));
  }).join('\n');
  return { text, cut, large };
}

/** Cuts a long text into pieces of at most {@link pieceChars}, between lines where it can. */
export function pieces(text: string, size = pieceChars): string[] {
  const found: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const line = rest.lastIndexOf('\n', size);
    const at = line > size / 2 ? line + 1 : size;
    found.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  return rest.trim() ? [...found, rest] : found;
}

const quotesIn = (evidence: Evidence[]) => new Map(evidence.map(({ path }) => [path, evidence.flatMap(place => place.path === path && place.quote ? [place.quote] : [])]));

/** Texts with a number in front of each, so that a model can name one, and the place each came from. */
function numbering<Of = undefined>(): { spots: (Spot & { of: Of })[]; line: (text: string, put: (text: string) => void, of: Of) => string } {
  const spots: (Spot & { of: Of })[] = [];
  return { spots, line: (text, put, of) => `${spots.push({ text, put, of })}. ${text}` };
}

/** A text the checker put right, as it was before, and why. */
type Correction<Of> = { spot: Spot & { of: Of }; was: string; because: string };

/** The sentence of which Story it is, to read it again after others changed it. */
type InStory = { id: string; read: () => string };

/** The sentences of Stories with a number in front of each, and `withRest` also of what they leave out. */
function laidOut(bodies: ReadonlyMap<string, Pick<StoryBody, 'title' | 'role' | 'want' | 'soThat' | 'value' | 'acceptance' | 'outOfScope'>>, language: string, { withRest = false } = {}) {
  const { spots, line } = numbering<InStory>();
  return { spots, shown: [...bodies].map(([id, body]) => {
    const inPlace = (list: string[]) => list.map((entry, index) => line(entry, text => { list[index] = text; }, { id, read: () => list[index] }));
    return [
      `## ${body.title}`,
      ...body.want && body.soThat ? [line(storySentence(body, language), text => { Object.assign(body, saying(text, language)); }, { id, read: () => storySentence(body, language) })] : [],
      ...body.value.outcome ? [line(body.value.outcome, text => { body.value.outcome = text; }, { id, read: () => body.value.outcome })] : [],
      ...inPlace(body.acceptance),
      ...withRest ? inPlace(body.outOfScope) : [],
    ].join('\n');
  }).join('\n\n') };
}

/** A Story with `now` in the place of the sentence `was`, or the same Story when that sentence is not in it any more. */
export function withSentence(story: Story, was: string, now: string, language: string): Story {
  if (storySentence(story, language) === was) return { ...story, ...saying(now, language) };
  if (story.value.outcome === was) return { ...story, value: { ...story.value, outcome: now } };
  return story.acceptance.includes(was) ? { ...story, acceptance: story.acceptance.map(entry => entry === was ? now : entry) } : story;
}

/** Cuts a list in at most `parts` stretches that are about as large. */
function stretches<T>(entries: T[], parts: number, sizeOf: (entry: T) => number): T[][] {
  const sizes = entries.map(sizeOf), whole = sizes.reduce((sum, size) => sum + size, 0), found: T[][] = Array.from({ length: parts }, () => []);
  let before = 0;
  entries.forEach((entry, index) => { found[Math.floor(parts * before / whole)].push(entry); before += sizes[index]; });
  return found.filter(stretch => stretch.length);
}

const allWords = (text: string): string[] => text.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];

/** How much of two texts is the same words, from 0 to 1. */
const overlap = (one: string, other: string): number => { const [mine, theirs] = [allWords(one), new Set(allWords(other))]; return 2 * mine.filter(word => theirs.has(word)).length / Math.max(1, mine.length + allWords(other).length); };

/** Whether a text names what another is about: a longer word of the one stands in the other, also as a part of a word there. */
const mentions = (text: string, subject: string): boolean => {
  const [there, about] = [text, subject].map(value => allWords(value).filter(word => word.length >= 4));
  return about.some(word => there.some(other => other.includes(word) || word.includes(other)));
};

/** Says that something is not there yet. A Story says how it works once it is built, so a correction that adds this only tells how things are today. */
const notThereYet = /\b(?:nog (?:niet|geen)|not yet|yet to be)\b/i;

/**
 * Whether `text` is `was` written again: its names are still in it, and of its other words, the wrong ones aside, at least half and all but a few.
 * A model sometimes answers under the number of another sentence, or puts another word in the place of a name.
 */
export function isRewrite(text: string, was: string, wrong: readonly string[] = [], names: readonly string[] = []): boolean {
  const gone = new Set(wrong.flatMap(allWords)), now = new Set(allWords(text));
  const others = allWords(was).filter(word => !gone.has(word));
  const lost = others.filter(word => !now.has(word)).length;
  return lost * 2 <= others.length && lost <= 2 + 2 * wrong.length && names.every(name => !was.includes(name) || text.includes(name));
}

/** How many words of one text the other does not have. */
const without = (one: string, other: string): number => { const there = new Set(allWords(other)); return allWords(one).filter(word => !there.has(word)).length; };

/** Whether `text` still says what `was` says when only its language was put right: with the same figures, names and questions, and in all but a few places the same words. */
export function saysTheSame(text: string, was: string, names: readonly string[] = []): boolean {
  const few = 2 + Math.floor(allWords(was).length / 15);
  return figuresIn(text) === figuresIn(was) && text.split('?').length === was.split('?').length && names.every(name => !was.includes(name) || text.includes(name)) && without(was, text) <= few && without(text, was) <= few;
}

const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+(?=\p{Lu})/u);

/** Whether a text has these words: letter for letter, or all but a few of them in one sentence with the same figures. */
const hasWords = (text: string, quote: string): boolean => allWords(quote).length > 0 && (Boolean(quotePlace(text, quote)) || (allWords(quote).length >= 4 && text.split('\n').flatMap(sentencesOf).some(sentence => figuresIn(quote).split(' ').every(figure => !figure || sentence.includes(figure)) && allWords(quote).filter(word => allWords(sentence).includes(word)).length >= allWords(quote).length * 0.8)));

/** The figures and quoted words in a text, which a tester looks for letter for letter. */
const valuesIn = (text: string): string[] => [...text.match(/\d+(?:[.,:]\d+)*/g) ?? [], ...[...text.matchAll(/["“„‘]([^"“”„‘’]{3,})["”’]/g)].map(([, words]) => words)];

/** Whether a text holds such a value: a figure as a whole number, and words wherever they stand. */
const hasValue = (text: string, value: string): boolean => /^\d/.test(value) ? new RegExp(`(?<![\\d.,:])${value.replace(/[.]/g, '\\.')}(?!\\d|[.,:]\\d)`).test(text) : Boolean(quotePlace(text, value));

/** Whether a correction swaps a word that the words it rests on have for one they do not have. Those words then say that the sentence was right. */
function goesAgainst(quote: string, was: string, right: string): boolean {
  const telling = (text: string) => [...new Set(allWords(text))].filter(word => word.length >= 4), [said, before, after] = [quote, was, right].map(telling);
  const cameIn = after.filter(word => !before.some(one => one.includes(word)));
  return said.some(word => before.includes(word) && !after.includes(word)) && cameIn.length > 0 && !cameIn.some(word => said.includes(word));
}

/** What a correction of a written Story may rest on: `said` holds the words of the client with the settled answers, `given` everything else that came along with the prototype, such as a table, and `prototype` the text of its files. */
type Grounds = { said: string; given: string; prototype: string };
/** Whether what the checker names really shows that a sentence is wrong. A value of the prototype goes only when the client said another one, and not because a table counts something else. That the checker, which does not see the code, finds it nowhere says nothing. */
export function isGrounded({ by, words: quote, was, right }: { by: string; words: string; was: string; right: string }, { said, given, prototype }: Grounds, others: readonly string[]): boolean {
  if (by === 'sum') return figuresIn(right) !== figuresIn(was) && valuesIn(right).length >= valuesIn(was).length;
  if (by === 'language') return saysTheSame(right, was) && valuesIn(was).every(value => right.includes(value));
  if (!hasWords([said, given, ...others].join('\n'), quote) || goesAgainst(quote, was, right)) return false;
  const now = valuesIn(right), gone = valuesIn(was).filter(value => !now.includes(value) && hasValue(prototype, value));
  return !gone.length || (valuesIn(quote).length > 0 && hasWords([said, ...others].join('\n'), quote));
}

/** `was` with `right` in it: in the place of all of it, or of the sentences of it that `right` writes again. Nothing when it is about something else. */
export function putRight(was: string, right: string): string | undefined {
  const parts = sentencesOf(was), again = sentencesOf(right);
  const starts = again.flatMap((sentence, index) => {
    const [best] = parts.map((part, at) => ({ at, same: overlap(part, sentence) })).sort((one, other) => other.same - one.same);
    return best.same < 0.5 ? [] : [best.at - index];
  });
  const first = Math.max(0, Math.min(...starts)), past = Math.max(...starts) + again.length;
  const inPart = overlap(parts.slice(first, past).join(' '), right), whole = overlap(was, right);
  if (Math.max(inPart, whole) < 0.5) return undefined;
  return whole >= inPart ? right : [...parts.slice(0, first), right, ...parts.slice(past)].join(' ');
}

/** How many letters have to change to make one word of the other, or more than `most`. */
function apart(one: string, other: string, most: number): number {
  if (Math.abs(one.length - other.length) > most) return most + 1;
  let above = Array.from({ length: other.length + 1 }, (_, index) => index);
  for (let row = 1; row <= one.length; row += 1) {
    const now = [row];
    for (let at = 1; at <= other.length; at += 1) now.push(Math.min(above[at] + 1, now[at - 1] + 1, above[at - 1] + (one[row - 1] === other[at - 1] ? 0 : 1)));
    above = now;
  }
  return above.at(-1)!;
}

/** The names in a client's own words: what stands with a capital in the middle of a sentence. */
export const namesIn = (material: readonly string[]): string[] => [...new Set(material.flatMap(text => [...text.matchAll(/(?<=[\p{Ll}\d,] )\p{Lu}[\p{L}'’]{4,}/gu)].map(([name]) => name)))];

/** Puts the client's name in the place of a wrong word that is that name written badly. */
export function named(spot: Spot & { wrong: string[] }, names: readonly string[]): Spot & { wrong: string[] } {
  let { text } = spot;
  const wrong = spot.wrong.flatMap(word => {
    const parts = word.split('-');
    const right = parts.map(part => {
      if (!/^\p{Lu}\p{Ll}/u.test(part) || names.includes(part)) return part;
      const most = Math.floor(part.length / 4);
      return names.filter(name => name[0] === part[0]).map(name => ({ name, far: apart(part.toLowerCase(), name.toLowerCase(), most) })).filter(({ far }) => far <= most).sort((a, b) => a.far - b.far)[0]?.name ?? part;
    }).join('-');
    if (right === word) return [word];
    text = text.replace(word, right);
    return [];
  });
  if (text !== spot.text) spot.put(text);
  return { text, put: spot.put, wrong };
}

/** Runs `work` on every item, at most `parallel` at a time, and gives every outcome. */
export async function together<T, R>(items: T[], parallel: number, work: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(parallel, items.length) }, async () => {
    while (next < items.length) {
      const index = next; next += 1;
      results[index] = await work(items[index]).then(value => ({ status: 'fulfilled' as const, value }), reason => ({ status: 'rejected' as const, reason }));
    }
  }));
  return results;
}

const lastWritten = (soFar: string) => { const found = [...soFar.slice(-1500).matchAll(/"(?:title|name|what|ask|point)"\s*:\s*"((?:[^"\\]|\\.)+)"/g)].at(-1)?.[1]; try { return found ? words(JSON.parse(`"${found}"`), 160) : ''; } catch { return ''; } };

const telling = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 5).map(word => word.slice(0, 5)));

/** What the first version does do about something set aside. Dropped when no word of it stands in what stays, because then nobody said it. */
function insteadOf(said: string, stays: ReadonlySet<string>): { instead?: string } {
  return said && [...telling(said)].some(word => stays.has(word)) ? { instead: said } : {};
}

type Proven = { what: string; evidence: Evidence[] };
const sentence = ({ path, quote }: Evidence) => `${path} ${quote.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`;
/** Whether two entries rest on the same words in the material and are about the same thing. One sentence can also say two different things. */
const sameWords = (one: Proven, other: Proven) => {
  const about = telling(one.what);
  return one.evidence.some(place => place.quote && other.evidence.some(also => sentence(also) === sentence(place))) && [...telling(other.what)].some(word => about.has(word));
};

/** A part in the work with the names of those who have it, also when the model wrote a name in front of the part or behind it. Only names the material holds count. */
function personOf(entry: Json, sources: Sources): Essence['people'][number] {
  const name = words(entry.part, 100), needs = words(entry.needs), who = texts(entry.who, 8, 60).filter(one => sources.names(one));
  const part = who.reduce((left, one) => left.replace(one, ''), name).replace(/\(\s*\)/g, '').replace(/^[\s,:;–-]+|[\s,:;–-]+$/g, '');
  return who.length && bare(part) ? { name: part, who, needs } : { name, needs };
}

function essenceOf(value: Json, sources: Sources): Essence {
  const stays = telling([...entries(value.screens, 80).flatMap(entry => [words(entry.name), words(entry.does)]), ...entries(value.hidden, 60).map(entry => words(entry.what)), ...texts(value.core, 20)].join(' '));
  const setAside = entries(value.setAside, 60).map(entry => ({ what: words(entry.what), ...(typeof entry.screen === 'string' ? { screen: words(entry.screen, 160) } : {}), why: words(entry.why), ...insteadOf(words(entry.instead, 200), stays), evidence: sources.checked(entry.evidence), keep: false })).filter(entry => entry.what);
  return {
    purpose: words(value.purpose, 1500), core: texts(value.core, 10),
    people: entries(value.people, 20).map(person => personOf(person, sources)).filter(person => person.name),
    screens: entries(value.screens, 120).map(screen => ({ name: words(screen.name, 160), does: words(screen.does), evidence: sources.checked(screen.evidence) })).filter(screen => screen.name && !isWrongAddress(screen.name, screen.evidence.map(({ path }) => path))).map((screen, index) => ({ id: `s-${index + 1}`, ...screen })),
    hidden: entries(value.hidden, 60).map(entry => ({ what: words(entry.what), why: words(entry.why), evidence: sources.checked(entry.evidence) })).filter(entry => entry.what && !setAside.some(aside => alike(aside.what, entry.what) >= 0.6 || sameWords(aside, entry))).map((entry, index) => ({ id: `h-${index + 1}`, ...entry })),
    setAside: setAside.map((entry, index) => ({ id: `x-${index + 1}`, ...entry })),
  };
}

/** The summary the offer opens with, which speaks of people by their part in the work, also where the model wrote a name. */
function withoutNames(essence: Essence, { client, language }: Pick<Refinement, 'client' | 'language'>): Essence {
  const { purpose, core, people } = essence, { mend } = peopleByPart({ people, client, language, said: [purpose, ...core, ...people.map(({ needs }) => needs)] });
  return { ...essence, purpose: mend(purpose), core: core.map(mend) };
}

/** Whether a question that came up later is already asked, also when one of the two says more. */
export const alreadyAsks = (known: Omit<Question, 'id'>, question: Omit<Question, 'id'>): boolean => within(known.ask, question.ask) >= 0.7 && within(known.proposal, question.proposal) >= 0.5;
const sameQuestion = (one: Omit<Question, 'id'>, other: Omit<Question, 'id'>) => alike(one.ask, other.ask) >= 0.7 && alike(one.proposal, other.proposal) >= 0.5;

/** A question without what the model told behind it, which belongs with why it is asked. */
function askedFor(entry: Json): Pick<Question, 'ask' | 'why'> {
  const [parts, why] = [sentencesOf(words(entry.ask)), words(entry.why)];
  const last = parts.findLastIndex(part => part.endsWith('?')) + 1 || parts.length;
  return { ask: parts.slice(0, last).join(' '), why: words([...parts.slice(last), why].join(' ')) };
}

function questionsOf(value: Json, sources: Sources): Question[] {
  const asked = entries(value.questions, 20).map(entry => ({ ...askedFor(entry), proposal: words(entry.proposal), options: texts(entry.options, 5, 300).filter(option => bare(option) !== bare(words(entry.proposal))), weight: among(entry.weight, ['high', 'normal'] as const, 'normal'), evidence: sources.checked(entry.evidence), state: 'open' as const, answer: '', answeredBy: '' }))
    .filter(entry => entry.ask).sort((a, b) => Number(b.weight === 'high') - Number(a.weight === 'high'));
  const apart: Omit<Question, 'id'>[] = [];
  for (const question of asked) {
    const same = apart.find(other => sameQuestion(other, question));
    if (!same) { apart.push(question); continue; }
    same.why = `${same.why} ${question.ask}`.trim();
    same.evidence = [...same.evidence, ...question.evidence.filter(place => !same.evidence.some(({ path, quote }) => path === place.path && quote === place.quote))].slice(0, 4);
  }
  return apart.map((question, index) => ({ id: `q-${index + 1}`, ...question, weight: index < mostHeavy ? question.weight : 'normal' }));
}

const centsOf = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1_000_000_000 ? Math.round(value * 100) : null;
const dayOf = (value: unknown) => { const day = verbatim(value, 10); return /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T00:00:00Z`).toJSON()?.startsWith(day) ? day : ''; };
/** The day a deadline is about. The model sometimes gives the day of the talk, so a day that the words name goes first; without a year it is the next one after the day it gave. When they name none, a day that has passed is no deadline. */
function deadlineIn(texts: string[], given: string, language: string): string {
  if (!given) return '';
  const named = texts.flatMap(text => daysNamed(text, language, given));
  if (named.length) return named.includes(given) ? given : named[0];
  return Date.parse(given) > Date.now() ? given : '';
}
/** The words that say an amount is for a year, in every language a Refinement is written in. */
const yearly = /\b(?:jaar\w*|jaren|years?|yearly|annual\w*|annum|jahr\w*|jährlich\w*|par an|année\w*|annuel\w*|años?|anual\w*)\b/iu;
/** What the client said about time and money. Only what stands in the context with its words is kept, and what something is worth only as an amount for a year. */
function heardOf(value: Json, sources: Sources, language: string): Heard[] {
  return entries(value.heard, 12).flatMap(entry => {
    const about = heardKinds.find(kind => kind === entry.about);
    const says = words(entry.says, 400);
    const evidence = sources.checked(entry.evidence).filter(place => place.quote && sources.fromContext([place]));
    if (!about || !says || !evidence.length) return [];
    const texts = [says, ...evidence.map(({ quote }) => quote)];
    const amounts = about === 'deadline' || about === 'worth' && !texts.some(text => yearly.test(text)) ? [] : [centsOf(entry.from), centsOf(entry.to)].filter(amount => amount !== null).sort((a, b) => a - b);
    return [{ about, says, firm: entry.firm === true, date: about === 'deadline' ? deadlineIn(texts, dayOf(entry.date), language) : '', fromCents: amounts[0] ?? null, toCents: amounts.at(-1) ?? null, evidence }];
  });
}

/** What a Refinement knows that a Story may point at. */
type Known = { covers: Set<string>; questions: Set<string>; stories: Set<string>; titles: Map<string, string> };
const titlesIn = ({ stories, epics }: Pick<Refinement, 'stories' | 'epics'>) => new Map([...stories, ...epics].map(({ id, title }) => [id, title]));
const known = (refinement: Refinement): Known => ({
  covers: new Set([...corePoints(refinement.essence), ...(refinement.essence?.screens ?? []), ...(refinement.essence?.hidden ?? []), ...(refinement.essence?.steps ?? []), ...putBack(refinement.essence)].map(entry => entry.id)),
  questions: new Set(refinement.questions.map(question => question.id)), stories: new Set(refinement.stories.map(story => story.id)), titles: titlesIn(refinement),
});

/** The points a model named by id or, where an endpoint does not hold it to the ids, by their name. */
function pointsNamed(value: unknown, essence: Essence): string[] {
  const points = [...corePoints(essence), ...pointsToDeliver(essence)];
  return [...new Set(texts(value, 40, 300).flatMap(named => (points.find(({ id }) => named === id || named.startsWith(`${id} `)) ?? points.find(({ what }) => alike(what, named) >= 0.6))?.id ?? []))];
}

/** The set aside point of a Story that names nothing but what was set aside. */
function onlyAside(value: unknown, essence: Essence) {
  const dropped = essence.setAside.filter(entry => !entry.keep);
  const found = texts(value, 40, 300).map(named => {
    const name = essence.screens.find(({ id }) => named === id || named.startsWith(`${id} `))?.name ?? named;
    return dropped.find(entry => name === entry.id || name.startsWith(`${entry.id} `) || takesScreen(entry, name) || alike(entry.what, name) >= 0.6);
  });
  return found.every(Boolean) ? found[0] : undefined;
}

/** What was set aside and nobody decided on yet, so an answer may still ask for it. What a person left out stays out, and a wish of the client has its own way back. */
const stillAside = ({ essence, wishes = [] }: Pick<Refinement, 'essence' | 'wishes'>) => (essence?.setAside ?? []).filter(({ id, keep, chosenBy }) => !keep && !chosenBy && !wishes.some(wish => wish.asideId === id));
/** The essence with what answers ask for in the first version after all. `askedBy` holds the question of each such thing, by the id of the thing. */
export function withPutBack(refinement: Pick<Refinement, 'essence' | 'wishes'>, askedBy: ReadonlyMap<string, string>): Essence {
  const open = new Set(stillAside(refinement).map(({ id }) => id));
  return { ...refinement.essence!, setAside: refinement.essence!.setAside.map(entry => open.has(entry.id) && askedBy.has(entry.id) ? { ...entry, keep: true, keptBy: askedBy.get(entry.id) } : entry) };
}

/** A question with the answer the work goes by. */
const goesBy = ({ ask, state, answer, proposal }: Question) => `${ask} We go by: ${state === 'answered' ? answer : proposal}`;

const pointsNamedIn = (story: Story, essence: Essence) => [...corePoints(essence), ...pointsToDeliver(essence)].filter(({ id }) => story.covers.includes(id)).map(({ id, what }) => `- ${id} ${what}`).join('\n');

const pointIs = (kind: 'c' | 's') => (id: string) => id.startsWith(`${kind}-`);
/** What a part of a Story delivers. One that names no screen or hidden work of its own works on the screens of the whole. One that names nothing where the whole has no screen shares every point: without any it reads as an idea of the model, and a client never hears that it was left out. */
export function pointsOfPart(own: string[], whole: string[]): string[] {
  if (!own.every(pointIs('c'))) return own;
  const screens = whole.filter(pointIs('s'));
  return screens.length ? [...own, ...screens] : own.length ? own : whole;
}

const nextEpic = (epics: Epic[]) => `e-${Math.max(0, ...epics.map(({ id }) => Number(id.slice(2)) || 0)) + 1}`;

/** A Story nobody wrote out yet. */
export const blankStory = (id: string, epicId: string): Story => ({ id, epicId, title: '', role: '', want: '', soThat: '', value: { outcome: '', basis: 'assumed' }, kind: 'crud', worth: 'should', clarity: 'partly', size: 'normal', acceptance: [], outOfScope: [], covers: [], systems: [], evidence: [], assumes: [], dependsOn: [], state: 'proposed', version: 1, outdated: false, written: false, changedBy: '', approvedBy: '', workItemId: '' });

/** A title without the id a model puts in front of it. Empty when there is nothing else. */
/** Why a Story was added once the others were written, for the model that writes it out. */
function whyAdded({ fills = [] }: Pick<Story, 'fills'>): string {
  const [asked, shown] = [fills.filter(askedByAnswer), fills.filter(shownByPrototype)], counted = fills.filter(fill => !asked.includes(fill) && !shown.includes(fill)), named = (some: typeof fills) => some.map(({ what }) => what).join('; ');
  return [
    counted.length ? `Another Story counts on it, and nobody could fill it in yet: ${named(counted)}` : '',
    asked.length ? `The answer to ${asked.map(({ usedBy }) => usedBy).join(' and ')} asks for it, and no Story did it yet: ${named(asked)}` : '',
    shown.length ? `The prototype shows it, and no Story did it yet: ${named(shown)}` : '',
  ].filter(Boolean).join('. ');
}
const copiedLabel = new RegExp(`^["“„'‘]*(?:- )?${leavesOut}\\s*`, 'i');
/** Words a model copied, without the quote marks it put around them. What is left still stands in the text they came from. */
const withoutMarks = (text: string) => text.replace(/^["“„'‘]+|["”'’]+$/g, '').trim();
/** The lines a model copied out of the Stories it read, without what stands in front of them there. */
const copiedLines = (value: unknown, most: number): string[] => verbatim(value, most).split(/\s*\n\s*|\s+\|\s+/).map(line => withoutMarks(line.replace(copiedLabel, ''))).filter(Boolean);
/** Whether a Story says these words about what it does, and not only about what it leaves out. */
const says = (story: Story, copied: string) => { const quote = withoutMarks(copied); return Boolean(quote) && [story.title, story.want, ...story.acceptance].some(line => quotePlace(line, quote)); };
/** The Story a model means with the title of new work: it gives that title, or puts it in front of what is new. Only a Story nobody approved can take new work that way. */
const titledAs = (stories: Story[], title: string) => stories.find(story => story.title === title) ?? stories.find(story => story.state === 'proposed' && story.title.includes(': ') && title.startsWith(`${story.title}: `));
const titleOf = (value: unknown, most = 200) => words(value, most).replace(/^[\s([]*(?:st|e)-\d+\b[\])]*[\s:.,–—-]*/i, '');

const aside = (essence: Essence): string => { const left = essence.setAside.filter(({ keep }) => !keep); return left.length ? `Not in the first version:\n${left.map(({ what }) => `- ${what}`).join('\n')}` : ''; };

/** What a Story wants, as it reads after "I want", also when the model wrote those words itself. */
const wantOf = (text: string) => text.replace(/^(?:(?:(?:ik|we|wij|ze|zij|hij) )?wil(?:len)?(?: (?:ik|we|wij|ze|zij|hij))?(?: graag)?|(?:(?:i|we|they|he|she) )?wants?)\s+/i, '').replace(/^ik\s+/i, 'dat ik ').replace(/^I\s+/, 'that I ');
/** The role, the want and the reason that a sentence about a Story gives it, or nothing when it is no such sentence. */
const saying = (text: string, language: string): Partial<Pick<Story, 'role' | 'want' | 'soThat'>> => { const parts = partsOfSentence(text, language); return parts ? { role: words(parts.role, 120), want: wantOf(parts.want), soThat: parts.soThat } : {}; };

const anId = '(?:st|[cefhpqs])-\\d+';
const idsInBrackets = new RegExp(`\\s*\\((?:\\p{L}+ )?${anId}(?:(?:,| en| and| of| or)+ (?:\\p{L}+ )?${anId})*(?:[,;:] ([^()]+))?\\)`, 'gu');
/** A sentence without the ids the model was given: one in brackets goes, and a Story or an Epic is called by its title. */
export const withoutIds = (text: string, titles: ReadonlyMap<string, string>): string => text.replace(idsInBrackets, (_, more?: string) => more ? ` (${more})` : '').replace(/\b((?:st|e)-\d+)\b( (\p{L}+))?/gu, (whole, id: string, after = '', next = '') => {
  const title = titles.get(id);
  return !title ? whole : next && title.toLowerCase().startsWith(next.toLowerCase()) ? next : `“${title}”${after}`;
});

/** Reads what the model wrote for one Story: lengths bounded, places checked, and only ids that exist. A value counts as the client's own only when the words were found in the context. */
export function storyBody(entry: Json, id: string, to: Known, sources: Sources): StoryBody {
  const evidence = sources.checked(entry.evidence);
  const value = entry.value && typeof entry.value === 'object' ? entry.value as Json : {};
  const { role, want, soThat } = placesIn(entry);
  const plain = (text: string) => withoutIds(text, to.titles);
  return {
    title: titleOf(entry.title), role: words(role, 120).replace(/^(?:als|as an?)\s+/i, ''), want: plain(wantOf(words(want))), soThat: plain(words(soThat)).replace(/^(?:zodat|so that)\s+/i, ''),
    value: { outcome: words(value.outcome), basis: value.basis === 'client' && sources.fromContext(evidence) ? 'client' : 'assumed' },
    kind: among(entry.kind, storyKinds, 'crud'), worth: among(entry.worth, storyWorths, 'should'), clarity: among(entry.clarity, storyClarities, 'partly'), size: among(entry.size, storySizes, 'normal'),
    acceptance: texts(entry.acceptance, 40).map(plain), outOfScope: texts(entry.outOfScope, 12).map(plain), systems: texts(entry.systems, 10, 80), covers: texts(entry.covers, 40, 20).filter(cover => to.covers.has(cover)),
    evidence, assumes: texts(entry.assumes, 12, 20).filter(question => to.questions.has(question)), dependsOn: texts(entry.dependsOn, 20, 20).filter(story => story !== id && to.stories.has(story)),
  };
}

/** The question a Story cannot do without, when the model had one with an answer to go by. */
function unsettledOf(value: unknown, evidence: Evidence[]): Omit<Question, 'id'> | undefined {
  const entry = value && typeof value === 'object' ? value as Json : {};
  const [{ ask, why }, proposal] = [askedFor(entry), words(entry.proposal)];
  if (!ask || !proposal) return undefined;
  return { ask, why, proposal, options: texts(entry.options, 3, 300).filter(option => bare(option) !== bare(proposal)), weight: 'normal', evidence, state: 'open', answer: '', answeredBy: '' };
}

/** The question that leaves a Story out of the first version. What the core needs stays, unless a person answered that question. */
function leaverOf(named: unknown, covers: string[], essence: Essence, questions: Question[]): string | undefined {
  const question = questions.find(({ id }) => id === verbatim(named, 20));
  return question?.state !== 'answered' && corePoints(essence).some(({ id }) => covers.includes(id)) ? undefined : question?.id;
}

/** The division a model proposed, with the ids Unfold gives and the files each Story is written from. */
function outlineOf(value: Json, essence: Essence, questions: Question[]): { epics: Epic[]; stories: Story[]; toRead: Map<string, string[]> } {
  const toRead = new Map<string, string[]>();
  const epics: Epic[] = [];
  const stories: Story[] = [];
  for (const entry of entries(value.epics, 40)) {
    const inside = entries(entry.stories, 60).filter(story => titleOf(story.title) && !(isWrongAddress(titleOf(story.title)) && !pointsNamed(story.covers, essence).length));
    if (!titleOf(entry.title, 160) || !inside.length) continue;
    const epic: Epic = { id: `e-${epics.length + 1}`, title: titleOf(entry.title, 160), outcome: words(entry.outcome) };
    epics.push(epic);
    for (const story of inside) {
      const id = `st-${stories.length + 1}`;
      toRead.set(id, texts(story.files, 8, 300));
      const title = titleOf(story.title);
      const covers = pointsNamed(story.covers, essence);
      const aside = covers.length ? asideExactly(essence, title) : asideOf(essence, { title }, epic) ?? onlyAside(story.covers, essence);
      const heldBy = aside || alwaysFirst.includes(verbatim(story.kind, 30)) ? undefined : leaverOf(story.leftOutBy, covers, essence, questions);
      stories.push({ ...blankStory(id, epic.id), title, kind: among(story.kind, storyKinds, 'crud'), worth: among(story.worth, storyWorths, 'should'), covers, state: aside || heldBy ? 'left_out' : 'proposed', ...(heldBy ? { heldBy } : {}) });
    }
  }
  return { epics, stories, toRead };
}

/** Does the reading, dividing, writing and rewriting of a Refinement with a model, and checks everything the model says against the material. */
export class Refiner {
  private readonly model: Pick<StructuredModel, 'ask' | 'model'>;
  private readonly settings: RefinerSettings;
  private readonly used: (use: ModelUse) => void;

  private readonly answers: PieceAnswers;
  private readonly waits: (waiting: ModelWait | undefined) => void;
  private readonly asked = new Map<symbol, ModelWait | null>();
  private told: string | undefined;
  private readonly language: string;
  private readonly clientWords?: () => string[];
  private foreign?: (text: string) => boolean;
  private readonly fine = new Set<string>();
  private names?: string[];

  constructor(model: Pick<StructuredModel, 'ask' | 'model'>, settings: RefinerSettings, used: (use: ModelUse) => void, answers: PieceAnswers = { get: () => undefined, keep: () => {} }, waits: (waiting: ModelWait | undefined) => void = () => {}, language = 'en', clientWords?: () => string[]) { this.clientWords = clientWords; this.model = model; this.settings = settings; this.used = used; this.answers = answers; this.waits = waits; this.language = language; }

  private async askOnce(question: Parameters<StructuredModel['ask']>[0]): Promise<Json> {
    const key = this.digest(question);
    const known = this.answers.get(key);
    if (known) return known;
    const answer = await this.ask(question);
    this.answers.keep(key, answer);
    return answer;
  }

  private digest({ name, system, schema, parts }: Parameters<StructuredModel['ask']>[0]): string {
    const hash = createHash('sha256').update(JSON.stringify([this.settings.name, this.modelFor(name).model, name, system, schema]));
    for (const part of parts) {
      const [kind, content] = 'text' in part ? ['text', Buffer.from(part.text)] as const : 'picture' in part ? [part.picture.mediaType, part.picture.content] as const : [part.pdf.name, part.pdf.content] as const;
      hash.update(`\n${kind} ${content.length}\n`).update(content);
    }
    return hash.digest('hex');
  }

  private async ask(question: Parameters<StructuredModel['ask']>[0]): Promise<Json> { return this.mended(question, await this.spelled(question, await this.askAs(question))); }

  /** Has the model write Dutch texts again that hold words that do not exist. A text is only replaced when none is left in it and its figures are the same. */
  private async mended({ name, signal }: Parameters<StructuredModel['ask']>[0], value: Json): Promise<Json> {
    if (this.language !== 'nl' || !this.clientWords || !readByPeople.has(name)) return value;
    const own = [...this.clientWords(), ...this.fine];
    const all = proseIn(value);
    const found = await wrongWords(own, all.map(({ text }) => text));
    const names = this.names ??= namesIn(this.clientWords());
    const spots = all.map((spot, index) => named({ ...spot, wrong: found[index] }, names)).filter(({ wrong }) => wrong.length).slice(0, spotsAtOnce);
    if (!spots.length) return value;
    console.error(JSON.stringify({ level: 'warn', event: 'refiner.unknown_words', model: this.model.model, texts: spots.length }));
    try {
      const answer = await this.askAs({ name: 'mending', system: mendingPrompt, schema: spellingSchema, signal, room: 200 + spots.reduce((sum, { text }) => sum + text.length + 30, 0), parts: [{ text: spots.map(({ text, wrong }, index) => `${index + 1}. (${wrong.join(', ')}) ${JSON.stringify(text)}`).join('\n') }] });
      const again = byNumber(entries(answer.texts, spots.length * 2), spots.length).map(([place, entry]) => ({ spot: spots[place], text: unquoted(words(entry.text, 1500), spots[place].text) }));
      const left = await wrongWords(own, again.map(({ text }) => text));
      const open = new Set(spots);
      again.forEach(({ spot, text }, index) => { if (text && !left[index].length && figuresIn(text) === figuresIn(spot.text) && isRewrite(text, spot.text, spot.wrong, names)) { spot.put(text); open.delete(spot); } });
      await this.reworded([...open], own, signal);
    } catch (error) { if (!(error instanceof ModelError) || error.code === 'stopped') throw error; }
    return value;
  }

  /** The words in each Dutch text that do not exist. */
  private async unknownIn(texts: string[]): Promise<string[][]> { return this.language === 'nl' && this.clientWords && texts.length ? wrongWords([...this.clientWords(), ...this.fine], texts) : texts.map(() => []); }

  /** Asks for only the word that belongs in the place of each one that is still wrong. A word the model stands by is right from then on. */
  private async reworded(spots: (Spot & { wrong: string[] })[], own: string[], signal?: AbortSignal): Promise<void> {
    const places = spots.filter(({ text, wrong }) => wrong.length <= 2 || wrong.length * 3 <= allWords(text).length).flatMap(spot => spot.wrong.map(word => ({ spot, word }))).slice(0, spotsAtOnce);
    if (!places.length) return;
    const answer = await this.askAs({ name: 'words', system: wordsPrompt, schema: wordsSchema, signal, room: 200 + 40 * places.length, parts: [{ text: places.map(({ spot, word }, index) => `${index + 1}. ${spot.text.replace(word, `**${word}**`)}`).join('\n') }] });
    const given = new Map(byNumber(entries(answer.words, places.length * 2), places.length).map(([place, entry]) => [place, words(entry.right, 60).replace(/^\*+|\*+$/g, '').trim()]));
    places.forEach(({ word }, index) => { if (given.get(index) === word) this.fine.add(word); });
    const texts = spots.map(spot => places.reduce((text, place, index) => place.spot === spot && given.get(index) ? text.replace(place.word, given.get(index)!) : text, spot.text));
    if (texts.every((text, index) => text === spots[index].text)) return;
    const left = await wrongWords([...own, ...this.fine], texts);
    spots.forEach((spot, index) => { if (texts[index] !== spot.text && !left[index].length && figuresIn(texts[index]) === figuresIn(spot.text)) spot.put(texts[index]); });
  }

  private async spelled({ parts, signal }: Parameters<StructuredModel['ask']>[0], value: Json): Promise<Json> {
    if (parts.some(part => !('text' in part))) return value;
    const foreign = this.foreign ??= this.clientWords && foreignTo(this.clientWords());
    const wrong = foreign ?? foreignTo(parts.map(part => 'text' in part ? part.text : ''));
    const spots = spotsIn(value, wrong).slice(0, spotsAtOnce);
    if (!spots.length) return value;
    console.error(JSON.stringify({ level: 'warn', event: 'refiner.foreign_letters', model: this.model.model, texts: spots.length }));
    const left = await this.respelled(spots, wrong, signal);
    for (const result of await together(left.slice(0, spotsAlone), this.settings.parallel, spot => this.respelled([spot], wrong, signal))) if (result.status === 'rejected') throw result.reason;
    return value;
  }

  /** Has the model write texts again and gives back the ones that are not right yet. */
  private async respelled(spots: Spot[], wrong: (text: string) => boolean, signal?: AbortSignal): Promise<Spot[]> {
    const left = new Set(spots);
    try {
      const answer = await this.askAs({ name: 'spelling', system: spellingPrompt(this.language), schema: spellingSchema, signal, room: 200 + spots.reduce((sum, { text }) => sum + text.length + 30, 0), parts: [{ text: spots.map(({ text }, index) => `${index + 1}. ${JSON.stringify(text)}`).join('\n') }] });
      for (const [place, entry] of byNumber(entries(answer.texts, spots.length * 2), spots.length)) {
        const spot = spots[place], text = unquoted(words(entry.text, 1500), spot.text);
        if (text && !wrong(text)) { spot.put(text); left.delete(spot); }
      }
    } catch (error) { if (!(error instanceof ModelError) || error.code === 'stopped') throw error; }
    return [...left];
  }

  private modelFor(name: string): AskedModel { return checks.has(name) && this.settings.checker || this.model; }

  private async askAs(question: Parameters<StructuredModel['ask']>[0]): Promise<Json> {
    const turn = Symbol(question.name);
    this.asked.set(turn, null);
    this.tellWait();
    try { const { value, use } = await this.modelFor(question.name).ask({ ...question, onWait: waiting => { this.asked.set(turn, waiting); this.tellWait(); } }); this.used(use); return value; }
    catch (error) { if (error instanceof ModelError) this.used(error.use); throw error; }
    finally { this.asked.delete(turn); this.tellWait(); }
  }

  private tellWait(): void {
    const waits = [...this.asked.values()];
    const first = waits.every(wait => wait) ? (waits as ModelWait[]).sort((a, b) => a.until.localeCompare(b.until))[0] : undefined;
    const waiting = first && Date.parse(first.until) - Date.now() >= worthTelling ? first : undefined;
    if (waiting?.until === this.told) return;
    this.told = waiting?.until;
    this.waits(waiting);
  }

  /** Reads the context piece by piece and then the prototype as a whole. A piece that could not be read is named; the rest goes on. */
  async read(refinement: Refinement, files: SourceFile[], project: string, progress: Progress, signal?: AbortSignal): Promise<Reading> {
    const sources = new Sources(files);
    const unread: SkippedMaterial[] = [];
    const context = files.filter(file => file.origin === 'context');
    const parts = context.flatMap((file): { file: SourceFile; label: string; part: ModelPart; said?: string }[] => {
      if (file.kind === 'pdf') return [{ file, label: '', part: { pdf: { name: file.path.split('/').at(-1)!, content: file.content } } }];
      if (file.kind === 'picture') return [{ file, label: '', part: { picture: { mediaType: file.mediaType, content: file.content } } }];
      const cut = pieces(file.content.toString('utf8'));
      return cut.map((text, index) => ({ file, label: cut.length > 1 ? `, piece ${index + 1} of ${cut.length}` : '', part: { text: tagged(file.path, text) }, said: withoutSentences.test(file.path) ? '' : text }));
    });
    const { whole, long, cut } = this.prototypeOf(files.filter(file => file.origin === 'prototype'));
    const of = parts.length + long.length + 1;
    let done = 0;
    progress({ step: parts.length ? 'context' : 'prototype', done, of });
    const about = aboutText(refinement, project);
    const textOf = async (file: SourceFile) => {
      const text = await pdfText(file.content);
      if (text.length < leastPdfText) throw new ModelError('file_refused', `This PDF holds no text to select, such as a scan, and ${this.settings.name} does not open PDF files. Drop its text instead.`);
      sources.heard(file.path, text);
      return text;
    };
    const askFacts = async (file: SourceFile, label: string, part: ModelPart) => entries((await this.askOnce({ name: 'facts', system: factsPrompt(refinement.language), schema: factsSchema, signal, ...('text' in part ? { room: 1500 + Math.ceil(part.text.length / 2) } : {}), parts: [{ text: `${about}\n\nThe piece: ${file.path}${label}` }, part], onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); } })).facts, 80);
    const factsIn = async ({ file, label, part }: typeof parts[number]) => {
      try { return await askFacts(file, label, part); }
      catch (error) {
        if (file.kind !== 'pdf' || !(error instanceof ModelError) || error.code !== 'file_refused') throw error;
        const found: Json[] = [];
        for (const piece of pieces(await textOf(file))) found.push(...await askFacts(file, '', { text: tagged(file.path, piece) }));
        return found;
      }
    };
    const baseless = new Map<string, string[]>();
    const wordsFor = async ({ file, label, part }: typeof parts[number], points: string[]): Promise<Map<number, string>> => {
      try {
        const answer = await this.askOnce({ name: 'quotes', system: quotesPrompt, schema: quotesSchema, signal, room: 200 + 150 * points.length, parts: [{ text: `The points:\n${points.map((says, index) => `${index + 1}. ${says}`).join('\n')}\n\nThe piece: ${file.path}${label}` }, part] });
        return new Map(byNumber(entries(answer.quotes, points.length * 2), points.length).map(([place, entry]): [number, string] => [place, verbatim(entry.quote, 300)]).filter(([, quote]) => sources.has(file.path, quote)));
      } catch (error) {
        if (!(error instanceof ModelError) || error.code === 'stopped') throw error;
        return new Map();
      }
    };
    const passedOver = new Map<string, string[]>();
    const sentencesOf = async ({ file, label, said = '' }: typeof parts[number]): Promise<Point[]> => {
      const { places, shown } = numberedSentences(said);
      const saidIn = async (numbers: number[], told: string) => {
        const answer = await this.askOnce({ name: 'lines', system: linesPrompt(refinement.language), schema: linesSchema, signal, room: 400 + 110 * numbers.length, parts: [{ text: `${about}\n\nThe piece: ${file.path}${label}` }, { text: tagged(file.path, shown) }, { text: told }], onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); } });
        return entries(answer.sentences, numbers.length * 2).flatMap(entry => {
          const number = Number(entry.number);
          if (numbers.includes(number)) answered.add(number);
          return numbers.includes(number) ? pointsOf(entries(entry.points, 12)).map(point => ({ ...point, number, quote: verbatim(said.slice(...places[number - 1]), 300) })) : [];
        });
      };
      const all = places.map((_, index) => index + 1);
      const answered = new Set<number>();
      const points: (Point & { number: number })[] = [];
      const failures: ModelError[] = [];
      const ask = async (wanted: number[], told: (numbers: number[]) => string) => {
        for (let at = 0; at < wanted.length; at += sentencesAtOnce) {
          const numbers = wanted.slice(at, at + sentencesAtOnce);
          try { points.push(...await saidIn(numbers, told(numbers))); }
          catch (error) { if (!(error instanceof ModelError) || !unreadable.includes(error.code)) throw error; failures.push(error); }
        }
      };
      const unanswered = () => all.filter(number => !answered.has(number));
      await ask(all, numbers => `The numbers: ${numbers[0]} to ${numbers.at(-1)}. Give all ${numbers.length} an entry.`);
      if (failures.length && !answered.size) throw failures[0];
      await ask(unanswered(), numbers => `These numbers have no entry yet: ${numbers.join(', ')}. Give every one of them an entry.\n\nThe points so far:\n${points.map(({ says }) => `- ${says}`).join('\n') || 'none'}`);
      const left = unanswered().map(number => verbatim(said.slice(...places[number - 1]), 300));
      if (left.length) passedOver.set(file.path, [...passedOver.get(file.path) ?? [], ...left]);
      return points.sort((a, b) => a.number - b.number).filter(({ says }, index) => points.findIndex(point => point.says === says) === index).map(({ says, kind, quote }) => ({ says, kind, quote }));
    };
    const pointsOf = (found: Json[]): Point[] => found.map(entry => ({ says: words(entry.point), kind: among<FactKind>(entry.kind, ['decided', 'wish', 'later', 'fact'], 'fact'), quote: verbatim(entry.quote, 300) })).filter(({ says }) => says);
    const read = await together(parts, this.settings.parallel, async piece => {
      const { file } = piece;
      const bySentence = Boolean(piece.said && numberedSentences(piece.said).places.length);
      const points = bySentence ? await sentencesOf(piece) : pointsOf(await factsIn(piece));
      const unproven = points.filter(({ quote }) => !sources.has(file.path, quote));
      if (file.kind === 'text' && unproven.length) {
        const quotes = await wordsFor(piece, unproven.map(({ says }) => says));
        unproven.forEach((point, index) => { point.quote = quotes.get(index) ?? ''; });
      }
      progress({ done: done += 1 });
      const wordless = file.kind === 'text' ? points.filter(({ quote }) => !sources.has(file.path, quote)).map(({ says }) => says) : [];
      if (wordless.length) baseless.set(file.path, [...baseless.get(file.path) ?? [], ...wordless]);
      return points.flatMap(({ says, kind, quote }) => {
        const proven = sources.has(file.path, quote);
        return proven || file.kind !== 'text' ? [{ says, kind, evidence: [{ path: file.path, quote: proven ? quote : '' }] }] : [];
      });
    });
    const failed = new Map<string, unknown>();
    read.forEach((result, index) => { if (result.status === 'rejected') failed.set(parts[index].file.path, result.reason); });
    for (const [path, reason] of failed) {
      if (!(reason instanceof ModelError) || !unreadable.includes(reason.code)) throw reason;
      unread.push({ path, why: reason.code === 'file_refused' ? path.toLowerCase().endsWith('.pdf') ? reason.message : `${this.settings.name} does not take this kind of file. Drop its text instead.` : `Not fully read. ${reason.message}` });
    }
    for (const [path, points] of baseless) unread.push({ path, why: `The model wrote this down but found no words for it here, so it is not used: ${points.join(' ')}` });
    for (const [path, left] of passedOver) unread.push({ path, why: `The model gave no answer about these sentences, so look at them yourself: ${left.slice(0, mostNamed).join(' ')}${left.length > mostNamed ? ` And ${left.length - mostNamed} more.` : ''}` });
    const facts = read.flatMap(result => result.status === 'fulfilled' ? result.value : []).map((fact, index) => ({ id: `f-${index + 1}`, ...fact }));
    const heard = await this.heardIn(parts.filter(({ said }) => said).map(({ file, said }) => tagged(file.path, said!)), facts.filter(fact => fact.evidence.some(({ path }) => parts.some(({ file }) => file.path === path && file.kind !== 'text'))), about, refinement.language, sources, signal);
    if (!heard) unread.push({ path: parts[0].file.path, why: 'The model could not say what was said here about dates and budget. Look at it yourself.' });
    progress({ step: long.length ? 'parts' : 'prototype', latest: '' });
    const inParts = await together(long, this.settings.parallel, async part => {
      const found = entries((await this.askOnce({ name: 'prototype', system: prototypePrompt(refinement.language), schema: prototypeSchema, signal, parts: [{ text: `${about}\n\nThe part: ${part.label}` }, { text: part.text }], onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); } })).found, 120);
      progress({ done: done += 1 });
      return found.map(entry => {
        const quote = verbatim(entry.quote, 300);
        const path = part.paths.find(candidate => sources.has(candidate, quote)) ?? part.paths[0];
        return { path, kind: verbatim(entry.kind, 20), what: words(entry.what, 400), quote: sources.has(path, quote) ? quote : '' };
      }).filter(entry => entry.what);
    });
    inParts.forEach((result, index) => {
      if (result.status === 'fulfilled') return;
      if (!(result.reason instanceof ModelError) || !unreadable.includes(result.reason.code)) throw result.reason;
      unread.push({ path: long[index].paths[0], why: `${long[index].label} was not read. ${result.reason.message}` });
    });
    const found = partsText(inParts.map(result => result.status === 'fulfilled' ? result.value : []), Math.max(Math.floor(this.settings.readChars / 2), this.settings.readChars - whole.length - factsText(facts).length));
    for (const path of new Set(found.left.map(finding => finding.path))) {
      const mine = found.left.filter(finding => finding.path === path).map(({ what }) => what);
      unread.push({ path, why: `Read, but not used, because it did not fit in one question. Look whether something here is missing: ${mine.slice(0, mostNamed).join(' ')}${mine.length > mostNamed ? ` And ${mine.length - mostNamed} more.` : ''}` });
    }
    const text = [whole, found.text].filter(Boolean).join('\n\n');
    progress({ step: 'prototype', latest: '' });
    const pictures = files.filter(file => file.origin === 'prototype' && file.kind === 'picture');
    const pages = files.filter(file => file.origin === 'prototype' && file.kind === 'pdf');
    for (const picture of pictures.slice(mostPictures)) unread.push({ path: picture.path, why: `Unfold looks at ${mostPictures} pictures at most.` });
    const seen: ModelPart[] = [...pictures.slice(0, mostPictures).flatMap((file): ModelPart[] => [{ text: `Picture ${file.path}:` }, { picture: { mediaType: file.mediaType, content: file.content } }]), ...pages.map((file): ModelPart => ({ pdf: { name: file.path, content: file.content } }))];
    const ofPages = pagePaths(files.filter(file => file.origin === 'prototype' && file.kind === 'text').map(file => file.path));
    const pageList = ofPages.length ? `Every page of the prototype. Each one belongs in screens or setAside, with its path in the evidence:\n${ofPages.slice(0, 200).join('\n')}` : '';
    const question = (withFiles: boolean, instead = '') => ({
      name: 'essence', system: essencePrompt(refinement.language), schema: essenceSchema, signal, parts: [{ text: [about, factsText(facts), [text, instead].filter(Boolean).join('\n\n') || 'The prototype has no text files.', pageList].filter(Boolean).join('\n\n') }, ...(withFiles ? seen : [])],
      onText: (soFar: string) => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    });
    let value: Json;
    try { value = await this.ask(question(true)); }
    catch (error) {
      if (!(error instanceof ModelError) || error.code !== 'file_refused') throw error;
      for (const file of pictures.slice(0, mostPictures)) unread.push({ path: file.path, why: `${this.settings.name} does not take this kind of file.` });
      const written = await together(pages, this.settings.parallel, async file => tagged(file.path, (await textOf(file)).slice(0, this.settings.readChars)));
      written.forEach((result, index) => { if (result.status === 'rejected') unread.push({ path: pages[index].path, why: result.reason instanceof Error ? result.reason.message : 'This PDF could not be read.' }); });
      const instead = written.flatMap(result => result.status === 'fulfilled' ? [result.value] : []).join('\n\n').slice(0, Math.max(0, this.settings.readChars - text.length));
      if (!text && !facts.length && !instead) throw error;
      value = await this.ask(question(false, instead));
    }
    const first = withoutNames(essenceOf(value, sources), refinement);
    if (!first.purpose || !(first.screens.length + first.hidden.length)) throw new ModelError('nothing_found', 'The model found nothing to build in this material. Check that the prototype itself is in it.');
    const { essence, unplaced } = await this.paged(first, files.filter(file => ofPages.includes(file.path)), [about, factsText(facts)].filter(Boolean).join('\n\n'), refinement.language, sources, progress, signal);
    for (const path of unplaced) unread.push({ path, why: 'The model gave this page no place. Look at it yourself, and add what is missing.' });
    if (this.settings.checker) progress({ step: 'checking', latest: '' });
    const inOrder = await this.readOver({ essence, questions: questionsOf(value, sources) }, refinement.language, signal);
    progress({ done: of, latest: '' });
    return { facts, ...inOrder, heard: heard ?? [], unread: [...unread, ...cut] };
  }

  /** Asks what the client said about time and money, over the words themselves, because a list of points loses a guess in passing. Undefined when the model could not answer. */
  private async heardIn(said: string[], points: Fact[], about: string, language: string, sources: Sources, signal?: AbortSignal): Promise<Heard[] | undefined> {
    const size = Math.min(partChars, this.settings.readChars);
    const texts = [...said, ...points.length ? [factsText(points)] : []];
    const groups: string[] = [];
    for (const text of texts) {
      if (groups.length && groups.at(-1)!.length + text.length <= size) groups[groups.length - 1] += `\n\n${text}`;
      else groups.push(text);
    }
    const answers = await together(groups, this.settings.parallel, async group => heardOf(await this.askOnce({ name: 'heard', system: heardPrompt(language), schema: heardSchema, signal, room: 2500, parts: [{ text: about }, { text: group }] }), sources, language));
    const found: Heard[] = [];
    for (const answer of answers) {
      if (answer.status === 'rejected') { if (answer.reason instanceof ModelError && unreadable.includes(answer.reason.code)) return undefined; throw answer.reason; }
      for (const entry of answer.value) if (!found.some(other => other.about === entry.about && other.date === entry.date && other.evidence[0].quote === entry.evidence[0].quote)) found.push(entry);
    }
    return found;
  }

  /** Asks about the pages that no screen and nothing set aside points to, until each has its place. What the model leaves out twice comes back by name. */
  private async paged(found: Essence, pages: SourceFile[], about: string, language: string, sources: Sources, progress: Progress, signal?: AbortSignal, rounds = 2): Promise<{ essence: Essence; unplaced: string[] }> {
    const placed = new Set([...found.screens, ...found.setAside].flatMap(entry => entry.evidence.map(place => place.path)));
    const left = pages.filter(page => !placed.has(page.path));
    if (!left.length || !rounds) return { essence: found, unplaced: left.map(page => page.path) };
    progress({ step: 'pages', latest: '' });
    const groups = Array.from({ length: Math.ceil(left.length / pagesAtOnce) }, (_, index) => left.slice(index * pagesAtOnce, (index + 1) * pagesAtOnce));
    const answers = await together(groups, this.settings.parallel, async group => entries((await this.askOnce({
      name: 'pages', system: pagesPrompt(language), schema: pagesSchema(group.map(page => page.path), found.screens.map(screen => screen.id)), signal, room: 500 + 250 * group.length,
      parts: [{ text: [about, essenceText(found), layOut(group, Math.min(partChars, this.settings.readChars)).text, `The pages without a place:\n${group.map(page => page.path).join('\n')}`].join('\n\n') }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    })).pages, pagesAtOnce * 2));
    for (const answer of answers) if (answer.status === 'rejected' && (!(answer.reason instanceof ModelError) || answer.reason.code === 'stopped')) throw answer.reason;
    const essence: Essence = { ...found, screens: [...found.screens], setAside: [...found.setAside] };
    const open = new Set(left.map(page => page.path));
    const nowhere = new Set<string>();
    for (const entry of answers.flatMap(answer => answer.status === 'fulfilled' ? answer.value : [])) {
      const path = verbatim(entry.path, 300), name = words(entry.name, 160);
      if (!open.has(path)) continue;
      const quote = verbatim(entry.quote, 300);
      const evidence = [{ path, quote: sources.has(path, quote) ? quote : '' }];
      const list = entry.is === 'aside' ? essence.setAside : essence.screens;
      const same = entry.is === 'part' ? essence.screens.findIndex(({ id }) => id === entry.screen) : name ? list.findIndex(known => 'what' in known ? takesScreen(known, name) : alike(known.name, name) >= 0.6) : -1;
      if (entry.is === 'none') nowhere.add(path);
      else if (same >= 0) list[same] = { ...list[same], evidence: [...list[same].evidence, ...evidence] } as typeof list[number];
      else if (!name || entry.is === 'part') continue;
      else if (entry.is === 'aside') essence.setAside.push({ id: `x-${essence.setAside.length + 1}`, what: name, screen: name, why: words(entry.why), evidence, keep: false });
      else essence.screens.push({ id: `s-${essence.screens.length + 1}`, name, does: words(entry.does), evidence });
      open.delete(path);
    }
    return this.paged(essence, pages.filter(page => !nowhere.has(page.path)), about, language, sources, progress, signal, rounds - 1);
  }

  /** The prototype as one question holds it. What does not fit goes in parts of its own, so that no screen is missed because its file is long. */
  private prototypeOf(files: SourceFile[]): { whole: string; long: { label: string; paths: string[]; text: string }[]; cut: SkippedMaterial[] } {
    const { text, cut, large } = layOut(files, this.settings.readChars);
    if (!large.length) return { whole: text, long: [], cut };
    const tooLong = layOut(files, Math.floor(this.settings.readChars / 2)).large;
    const size = Math.min(partChars, this.settings.readChars);
    const long: { label: string; paths: string[]; text: string }[] = [];
    let room = 0;
    for (const file of tooLong.flatMap(path => files.find(other => other.path === path) ?? [])) {
      const cuts = pieces(file.content.toString('utf8'), size);
      cuts.forEach((piece, index) => {
        const label = `${file.path}${cuts.length > 1 ? `, part ${index + 1} of ${cuts.length}` : ''}`;
        const last = long.at(-1);
        if (last && piece.length <= room) { last.label += `; ${label}`; last.paths.push(file.path); last.text += `\n${tagged(file.path, piece)}`; room -= piece.length; }
        else { long.push({ label, paths: [file.path], text: tagged(file.path, piece) }); room = size - piece.length; }
      });
    }
    const beyond = long.splice(mostParts).map(part => ({ path: part.paths[0], why: `${part.label} was not read. Unfold reads a prototype in ${mostParts} parts at most.` }));
    return { whole: layOut(files.filter(({ path }) => !tooLong.includes(path)), Math.floor(this.settings.readChars / 2)).text, long, cut: [...cut, ...beyond] };
  }

  /** What was set aside and an answer asks for all the same, with the question of each. Only a plain yes counts, about a thing the question or its answer names. */
  async askedAfterAll(refinement: Refinement, signal?: AbortSignal): Promise<ReadonlyMap<string, string>> {
    const [aside, questions] = [stillAside(refinement), new Map(refinement.questions.map(question => [question.id, question]))];
    if (!aside.length || !questions.size) return new Map();
    const value = await this.orNothing(this.ask({
      name: 'keeping', system: keepingPrompt(refinement.language), schema: keepingSchema(aside.map(({ id }) => id), [...questions.keys()]), signal, room: 300 + 120 * aside.length,
      parts: [{ text: `What was set aside:\n${aside.map(({ id, what, why }) => `${id} ${what} (${why})`).join('\n')}\n\nThe answers we go by:\n${[...questions.values()].map(question => `${question.id} ${goesBy(question)}`).join('\n')}` }],
    }));
    return new Map(entries(value.entries, aside.length * 2).flatMap((entry): [string, string][] => {
      const thing = aside.find(({ id }) => id === verbatim(entry.id, 20)), question = questions.get(verbatim(entry.question, 20));
      return entry.first === 'yes' && thing && question && mentions(goesBy(question), thing.what) ? [[thing.id, question.id]] : [];
    }));
  }

  /** Divides the work into Epics and Stories that are named but not written out yet. What an answer asks for after all is divided along and given back as `putBack`. */
  async divide(given: Refinement, files: SourceFile[], project: string, progress: Progress, signal?: AbortSignal): Promise<{ epics: Epic[]; stories: Story[]; files: Map<string, string[]>; putBack: ReadonlyMap<string, string> }> {
    const putBack = await this.askedAfterAll(given, signal);
    const essence = withPutBack(given, putBack);
    const refinement: Refinement = { ...given, essence };
    const paths = files.filter(file => file.kind === 'text' && file.origin === 'prototype').map(file => file.path);
    const points = [...corePoints(essence), ...pointsToDeliver(essence)];
    const outline = async (before = '') => outlineOf(await this.ask({
      name: 'outline', system: outlinePrompt(refinement.language), schema: outlineSchema(points.map(point => point.id), refinement.questions.map(question => question.id)), signal,
      parts: [{ text: [aboutText(refinement, project), essenceText(essence), questionsText(refinement.questions), factsText(refinement.facts), `Files of the prototype:\n${paths.slice(0, 600).join('\n')}`, before].filter(Boolean).join('\n\n') }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    }), essence, refinement.questions);
    let division = await outline();
    const missing = gaps({ essence, stories: division.stories.length ? division.stories : [blankStory('st-0', 'e-0')], traced: true });
    const tooEarly = (left: number) => points.length >= fewestToAskAgain && left * 2 > points.length;
    const [stopped, oneHeap] = [tooEarly(missing.length), division.epics.length === 1 && division.stories.length >= fewestForEpics];
    if (stopped || oneHeap) {
      const named = division.stories.map(story => `- ${story.title}`).join('\n') || '- none';
      const before = stopped
        ? `A first division stopped too early. It had only these Stories:\n${named}\nThese points were in no Story:\n${missing.map(({ id, what }) => `- ${id} ${what}`).join('\n')}\nDivide all of the work now, from the start, in as many Epics as it takes.`
        : `A first division put everything under one Epic, so nobody can see which results the client gets one after the other. It had these Stories:\n${named}\nDivide all of the work now, from the start, with an Epic for every result the client would recognise.`;
      const again = await outline(before).catch(error => { if (error instanceof ModelError && givenUp.includes(error.code)) return division; throw error; });
      const left = gaps({ essence, stories: again.stories, traced: true }).length;
      if (again.stories.length && (stopped ? left < missing.length : again.epics.length > 1 && !tooEarly(left))) division = again;
    }
    const { epics, stories, toRead } = division;
    if (!stories.length) throw new ModelError('nothing_found', 'The model did not divide this into any work. Try again, or set a stronger model.');
    const all = await this.placed(refinement, epics, await this.held(refinement, stories, progress, signal), progress, signal);
    const merged = await this.merged(refinement, epics, all, toRead, progress, signal);
    const joined = new Set(merged.filter(story => !all.includes(story)).map(({ id }) => id));
    const cut = await this.split(refinement, epics, merged, joined, toRead, progress, signal);
    return { epics: epics.filter(epic => cut.some(story => story.epicId === epic.id)), stories: cut, files: toRead, putBack };
  }

  /** Asks once more about the Stories that a question leaves out of the first version. Only a plain no keeps one out, when the question or its answer names what the Story is about, and never most of the work at once. */
  private async held(refinement: Refinement, stories: Story[], progress: Progress, signal?: AbortSignal, confirmed: ReadonlySet<string> = new Set()): Promise<Story[]> {
    const doubtful = stories.filter(story => story.heldBy && !confirmed.has(story.id));
    if (!doubtful.length) return stories;
    progress({ latest: '' });
    const questionOf = ({ heldBy }: Story) => goesBy(refinement.questions.find(({ id }) => id === heldBy)!);
    const value = await this.ask({
      name: 'holding', system: holdingPrompt(refinement.language), schema: holdingSchema(doubtful.map(story => story.id)), signal, room: 300 + 120 * doubtful.length,
      parts: [{ text: `The Stories:\n${doubtful.map(story => `${story.id} ${story.title}\n  ${questionOf(story)}`).join('\n')}` }],
    }).catch((error): Json => { if (error instanceof ModelError && givenUp.includes(error.code)) return {}; throw error; });
    const answers = new Map(entries(value.stories, doubtful.length * 2).map(entry => [verbatim(entry.id, 20), entry.first]));
    const out = new Set(doubtful.filter(story => answers.get(story.id) === 'no' && mentions(questionOf(story), story.title)).map(({ id }) => id));
    const all = stories.filter(story => story.heldBy || story.state !== 'left_out').length;
    if ((out.size + confirmed.size) * 2 > all) out.clear();
    return stories.map((story): Story => { const { heldBy, ...rest } = story; return !heldBy || confirmed.has(story.id) || out.has(story.id) ? story : { ...rest, state: 'proposed' }; });
  }

  /** Splits Stories that deliver so many points that their estimate would come out too low. A split that loses a point is not taken, and what was only just joined stays together. A part with only points that another Story delivers goes back into the first part, so that no work is written out twice. */
  private async split(refinement: Refinement, epics: Epic[], stories: Story[], joined: ReadonlySet<string>, toRead: Map<string, string[]>, progress: Progress, signal?: AbortSignal): Promise<Story[]> {
    const essence = refinement.essence!;
    const points = new Map(pointsToDeliver(essence).map(({ id, what }) => [id, what]));
    const pointsOf = (story: Story) => story.covers.filter(cover => points.has(cover));
    const large = stories.filter(story => story.state !== 'left_out' && !joined.has(story.id) && pointsOf(story).length >= fewestToSplit);
    if (!large.length) return stories;
    progress({ step: 'divide', latest: '' });
    const value = await this.orNothing(this.ask({
      name: 'splitting', system: splittingPrompt(refinement.language), schema: splittingSchema(large.map(story => story.id), [...new Set(large.flatMap(story => story.covers))]), signal, room: 500 + 200 * large.flatMap(pointsOf).length,
      parts: [{ text: [essenceText(essence), questionsText(refinement.questions), `The whole division:\n${divisionText(epics, stories)}`, `Split these Stories:\n${large.map(story => `${story.id} ${story.title}\n${pointsNamedIn(story, essence)}`).join('\n')}`].filter(Boolean).join('\n\n') }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    }));
    const answers = new Map(entries(value.stories, large.length * 2).map(entry => [verbatim(entry.id, 20), entry.parts]));
    let last = Math.max(...stories.map(({ id }) => Number(id.slice(3)) || 0));
    const elsewhere = new Set(stories.filter(story => story.state !== 'left_out' && !large.includes(story)).flatMap(pointsOf));
    return stories.flatMap(story => {
      const named = large.includes(story) ? entries(answers.get(story.id), 12).map(part => ({ title: titleOf(part.title), kind: among(part.kind, storyKinds, story.kind), worth: among(part.worth, storyWorths, story.worth), covers: pointsNamed(part.covers, essence).filter(cover => story.covers.includes(cover)) })).filter(part => part.title && part.covers.length) : [];
      const placed = new Set(named.flatMap(part => part.covers));
      const doubled = named.slice(1).filter(({ covers }) => covers.every(cover => elsewhere.has(cover)));
      const parts = named.filter(part => !doubled.includes(part));
      if (large.includes(story)) for (const cover of pointsOf(story)) elsewhere.add(cover);
      if (parts.length < 2 || pointsOf(story).some(cover => !placed.has(cover))) return [story];
      parts[0].covers = [...new Set([...parts[0].covers, ...doubled.flatMap(({ covers }) => covers)])];
      parts.at(-1)!.covers.push(...story.covers.filter(cover => !placed.has(cover)));
      return parts.map((part, index): Story => {
        const id = index ? `st-${last += 1}` : story.id;
        toRead.set(id, toRead.get(story.id) ?? []);
        return { ...story, ...part, id };
      });
    });
  }

  /** Joins Stories that the model cut too small, which only happens when there are clearly more of them than screens and hidden points. A Story takes over what the others in its group deliver and the files they need; work of another nature, such as writing to another system, stays apart. */
  private async merged(refinement: Refinement, epics: Epic[], stories: Story[], toRead: Map<string, string[]>, progress: Progress, signal?: AbortSignal): Promise<Story[]> {
    const active = stories.filter(story => story.state !== 'left_out');
    const later = new Set(stories.filter(story => story.heldBy).flatMap(story => story.covers));
    const points = pointsToDeliver(refinement.essence!).filter(({ id }) => !later.has(id)).length;
    if (active.length < fewestToMerge || active.length <= points * 1.1) return stories;
    progress({ step: 'merge', latest: '' });
    let value: Json;
    try {
      value = await this.ask({
        name: 'merging', system: mergingPrompt(refinement.language), schema: mergingSchema(active.map(story => story.id)), signal,
        parts: [{ text: [essenceText(refinement.essence!), `The whole division, ${active.length} Stories for ${points} screens and hidden points:\n${divisionText(epics, stories)}`].join('\n\n') }],
        onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
      });
    } catch (error) {
      if (error instanceof ModelError && givenUp.includes(error.code)) return stories;
      throw error;
    }
    const all = new Map(stories.map(story => [story.id, story]));
    const named = new Set<string>();
    for (const group of entries(value.groups, 100)) {
      const keep = all.get(verbatim(group.keep, 20));
      if (!keep || keep.state === 'left_out' || named.has(keep.id)) continue;
      const others = [...new Set(texts(group.join, 4, 20))].flatMap(id => all.get(id) ?? []).filter(story => story.id !== keep.id && story.state !== 'left_out' && !named.has(story.id) && natureOf(story) === natureOf(keep));
      if (!others.length) continue;
      const together = [keep, ...others];
      together.forEach(story => { named.add(story.id); all.delete(story.id); });
      all.set(keep.id, { ...keep, title: titleOf(group.title) || keep.title, worth: storyWorths.find(worth => together.some(story => story.worth === worth)) ?? keep.worth, covers: [...new Set(together.flatMap(story => story.covers))] });
      toRead.set(keep.id, [...new Set(together.flatMap(story => toRead.get(story.id) ?? []))].slice(0, 12));
    }
    return stories.flatMap(story => all.get(story.id) ?? []);
  }

  /** Has the model give every point that is in no Story a place, in a Story that is there or a new one, which stays out of the first version when an answer leaves its point out. An Epic it needs for that joins `epics`. What it leaves out stays a gap that people see. */
  private async placed(refinement: Refinement, epics: Epic[], stories: Story[], progress: Progress, signal?: AbortSignal, rounds = 2): Promise<Story[]> {
    const essence = refinement.essence!;
    const confirmed = new Set(stories.filter(story => story.heldBy).map(({ id }) => id));
    const missing = gaps({ essence, stories, traced: true });
    if (!missing.length || !rounds) return stories;
    const leftOut = stories.filter(story => story.state === 'left_out' && !story.heldBy);
    progress({ latest: '' });
    let value: Json;
    try {
      value = await this.ask({
        name: 'placing', system: placingPrompt(refinement.language), schema: placingSchema(missing.map(point => point.id), epics.map(epic => epic.id), refinement.questions.map(question => question.id)), signal, room: 500 + 250 * missing.length,
        parts: [{ text: [essenceText(essence), questionsText(refinement.questions), `The whole division:\n${divisionText(epics, stories)}`, leftOut.length ? `Left out, because they are about something that was set aside:\n${leftOut.map(story => `- ${story.title}`).join('\n')}` : '', heldText(stories), `Points without a Story:\n${missing.map(({ id, what }) => `- ${id} ${what}`).join('\n')}`].filter(Boolean).join('\n\n') }],
        onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
      });
    } catch (error) {
      if (error instanceof ModelError && givenUp.includes(error.code)) return stories;
      throw error;
    }
    const all = stories.map(story => ({ ...story, covers: [...story.covers] }));
    for (const entry of entries(value.points, 200)) {
      const [point] = pointsNamed([entry.point], essence);
      if (!missing.some(({ id }) => id === point) || all.some(story => (story.state !== 'left_out' || story.heldBy) && story.covers.includes(point))) continue;
      const home = all.find(story => story.id === verbatim(entry.story, 20) && story.state !== 'left_out');
      if (home) { home.covers.push(point); continue; }
      const epicTitle = words(entry.epicTitle, 160);
      let epic = epics.find(({ id }) => id === entry.epic) ?? epics.find(({ title }) => epicTitle && alike(title, epicTitle) >= 0.6);
      if (!epic && epicTitle && titleOf(entry.title)) { epic = { id: nextEpic(epics), title: epicTitle, outcome: words(entry.epicOutcome) }; epics.push(epic); }
      const title = titleOf(entry.title), heldBy = alwaysFirst.includes(verbatim(entry.kind, 30)) ? undefined : leaverOf(entry.leftOutBy, [point], essence, refinement.questions);
      if (!epic || !title) continue;
      const twin = all.find(story => !stories.some(({ id }) => id === story.id) && story.epicId === epic.id && story.heldBy === heldBy && bare(story.title) === bare(title));
      if (twin) { twin.covers.push(point); continue; }
      all.push({ ...blankStory(`st-${all.length + 1}`, epic.id), title, kind: among(entry.kind, storyKinds, 'crud'), worth: among(entry.worth, storyWorths, 'should'), covers: [point], ...(heldBy ? { state: 'left_out', heldBy } : {}) });
    }
    const placed = await this.held(refinement, all, progress, signal, confirmed);
    return gaps({ essence, stories: placed, traced: true }).length < missing.length ? this.placed(refinement, epics, placed, progress, signal, rounds - 1) : placed;
  }

  /** Writes the Stories of each Epic that are not written yet, several Epics at a time, and asks again for the ones the model skipped. `written` gets them as soon as an Epic is done; the errors of Epics that failed come back. */
  async write(refinement: Refinement, files: SourceFile[], project: string, toRead: Map<string, string[]>, written: (epic: Epic, bodies: Map<string, StoryBody>, asked: Map<string, Omit<Question, 'id'>>) => void, progress: Progress, signal?: AbortSignal): Promise<unknown[]> {
    const sources = new Sources(files);
    const to = known(refinement);
    const essence = refinement.essence!;
    const open = refinement.epics.filter(epic => refinement.stories.some(story => story.epicId === epic.id && !story.written && story.state !== 'left_out'));
    const about = [aboutText(refinement, project), essenceText(essence), questionsText(refinement.questions), factsText(refinement.facts), `The whole division:\n${divisionText(refinement.epics, refinement.stories)}`, heldText(refinement.stories)].filter(Boolean).join('\n\n');
    const points = new Map([...corePoints(essence), ...pointsToDeliver(essence)].map(({ id, what }) => [id, what]));
    const places = new Map([...essence.screens, ...essence.hidden, ...essence.steps ?? [], ...essence.setAside].map(entry => [entry.id, entry.evidence]));
    const writeSome = async (epic: Epic, mine: Story[]) => {
      const found = mine.flatMap(story => story.covers.flatMap(cover => places.get(cover) ?? []));
      const paths = new Set([...mine.flatMap(story => toRead.get(story.id) ?? []), ...found.map(place => place.path)]);
      const shown = files.filter(file => file.origin === 'prototype' && [...paths].some(path => file.path === path || file.path.endsWith(`/${path}`)));
      const value = await this.ask({
        name: 'stories', system: storiesPrompt(refinement.language), schema: storiesSchema(mine.map(story => story.id), refinement.questions.map(question => question.id), refinement.language), signal,
        parts: [{ text: about }, { text: `${layOut(shown, Math.min(epicChars, this.settings.readChars), quotesIn(found)).text}\n\n${answersText(refinement.questions)}\n\nWrite out these Stories of ${epic.id} ${epic.title}:\n${mine.map(story => `- ${story.id} ${story.title}${story.covers.length ? `. It delivers: ${story.covers.map(cover => points.get(cover) ?? cover).join('; ')}` : ''}${story.fills?.length ? `. ${whyAdded(story)}. It must hold that: ${story.acceptance.join(' ')}` : ''}`).join('\n')}` }],
        onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
      });
      const bodies = new Map(entries(value.stories, 80).flatMap(entry => {
        const story = mine.find(candidate => candidate.id === verbatim(entry.id, 20));
        if (!story) return [];
        const said = storyBody(entry, story.id, to, sources);
        const body = { ...said, title: said.title || story.title };
        return body.title && body.want && body.acceptance.length ? [[story.id, { ...body, covers: story.covers, evidence: body.evidence.length ? body.evidence : story.covers.flatMap(cover => places.get(cover) ?? []).slice(0, 4) }] as const] : [];
      }));
      const asked = new Map(entries(value.stories, 80).flatMap(entry => {
        const id = verbatim(entry.id, 20);
        const question = bodies.has(id) ? unsettledOf(entry.unsettled, bodies.get(id)!.evidence) : undefined;
        return question ? [[id, question] as const] : [];
      }));
      return { bodies, asked };
    };
    const results = await together(open, this.settings.parallel, async epic => {
      const mine = refinement.stories.filter(story => story.epicId === epic.id && !story.written && story.state !== 'left_out');
      const bodies = new Map<string, StoryBody>(), asked = new Map<string, Omit<Question, 'id'>>();
      let failed: unknown;
      const gaveUp = () => failed instanceof ModelError && givenUp.includes(failed.code);
      for (let time = 0; time < timesToWrite && bodies.size < mine.length && (!failed || gaveUp()); time += 1) {
        const left = mine.filter(({ id }) => !bodies.has(id));
        const turns = failed ? left.map(story => [story]) : [left];
        failed = undefined;
        for (const stories of turns) {
          try {
            const some = await writeSome(epic, stories);
            some.bodies.forEach((body, id) => bodies.set(id, body));
            if (!asked.size) for (const [id, question] of [...some.asked].slice(0, 1)) asked.set(id, question);
          } catch (error) { failed = error; if (!gaveUp()) break; }
        }
      }
      if (bodies.size) written(epic, await this.storiesReadOver(bodies, refinement.language, signal), asked);
      if (failed && (!bodies.size || !(failed instanceof ModelError) || !givenUp.includes(failed.code))) throw failed;
      if (!bodies.size) throw new ModelError('bad_reply', `The model did not write out ${epic.title}. Try again.`);
    });
    return results.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
  }

  /** The words of the client themselves, and only the points of what holds no words to quote. */
  private saidIn(files: SourceFile[], facts: Fact[]): string {
    const talks = files.filter(file => file.origin === 'context' && file.kind === 'text' && !withoutSentences.test(file.path));
    const unquotable = facts.filter(fact => fact.evidence.some(({ path }) => files.some(file => file.path === path && file.kind !== 'text')));
    return [layOut(talks, Math.min(epicChars, this.settings.readChars), quotesIn(facts.flatMap(fact => fact.evidence))).text, unquotable.length ? factsText(unquotable) : ''].filter(Boolean).join('\n\n');
  }

  /** Has the language of written Stories read over. What they say stays the same. */
  private async storiesReadOver(bodies: Map<string, StoryBody>, language: string, signal?: AbortSignal): Promise<Map<string, StoryBody>> {
    if (!this.settings.checker) return bodies;
    const again = new Map([...bodies].map(([id, body]) => [id, structuredClone(body)]));
    const { spots, shown } = laidOut(again, language, { withRest: true });
    await this.readsOver(spots, shown, language, signal);
    return again;
  }

  /**
   * Has the checker compare written Stories with the words of the client and puts right what it finds. A model that thinks takes about as long for a few Stories as for many, so one question holds the Stories of several Epics.
   * Gives for every Story it looked at which sentences changed. Without a checker or words of the client it gives none, and a Story a person changed is left alone.
   */
  async check(refinement: Refinement, files: SourceFile[], signal?: AbortSignal): Promise<Map<string, StoryCheck>> {
    const { language } = refinement, checks = new Map<string, StoryCheck>();
    const stories = refinement.stories.filter(story => story.written && story.state === 'proposed' && !story.check && !story.changedBy);
    const said = this.settings.checker && stories.length ? this.saidIn(files, refinement.facts) : '';
    if (!said) return checks;
    const textOf = (origin: MaterialOrigin) => files.filter(file => file.origin === origin && file.kind === 'text').map(file => file.content.toString('utf8')).join('\n');
    const settled = refinement.questions.filter(question => !unsettled(question)).map(({ state, answer, proposal }) => state === 'answered' ? answer : proposal).join('\n');
    const grounds = { said: `${said}\n${settled}`, given: `${textOf('context')}\n${factsText(refinement.facts)}`, prototype: textOf('prototype') };
    const answers = [answersText(refinement.questions), aside(refinement.essence!)].filter(Boolean).join('\n\n');
    const inEpics = refinement.epics.map(({ id }) => stories.filter(story => story.epicId === id)).filter(group => group.length);
    const parts = stretches(inEpics, Math.ceil(stories.length / storiesToCheck), group => storiesText(group).length).map(groups => groups.flat());
    const looks = await together(parts, Math.max(1, Math.min(checksAtOnce, this.settings.parallel - 1)), async part => {
      const { spots, shown } = laidOut(new Map(part.map(story => [story.id, structuredClone(story)])), language);
      const found = await this.putsRight(spots, `${said}\n\n${answers}`, `The Stories:\n${shown}`, grounds, language, signal);
      const { spots: again, line } = numbering(), shownAgain = (found ?? []).map(({ spot }) => line(spot.of.read(), spot.put, undefined)).join('\n');
      await this.readsOver(again, shownAgain, language, signal);
      for (const { id } of part) checks.set(id, { failed: !found, changed: [] });
      for (const { spot: { of: { id, read } }, was, because } of found ?? []) if (read() !== was) checks.get(id)!.changed.push({ was, now: read(), because: withoutIds(because, titlesIn(refinement)) });
    });
    for (const look of looks) if (look.status === 'rejected') throw look.reason;
    return checks;
  }

  /** Has the language of the essence and the questions read over, before anybody reads them. What they say is not checked: the checker does not see the prototype. */
  private async readOver(reading: Pick<Reading, 'essence' | 'questions'>, language: string, signal?: AbortSignal): Promise<Pick<Reading, 'essence' | 'questions'>> {
    if (!this.settings.checker) return reading;
    const { essence, questions } = structuredClone(reading);
    const sections: { title: string; at: object; keys: string[] }[] = [
      { title: 'What it is for', at: essence, keys: ['purpose'] }, { title: 'What has to work first', at: essence.core, keys: Object.keys(essence.core) },
      ...essence.people.map(person => ({ title: person.name, at: person, keys: ['needs'] })), ...essence.screens.map(screen => ({ title: `Screen: ${screen.name}`, at: screen, keys: ['does'] })),
      ...essence.hidden.map(entry => ({ title: 'No screen shows', at: entry, keys: ['what', 'why'] })), ...essence.setAside.map(entry => ({ title: `Not in the first version: ${entry.what}`, at: entry, keys: ['why', 'instead'] })),
      ...questions.map((question, index) => ({ title: `Question ${index + 1}`, at: question, keys: ['ask', 'why', 'proposal'] })),
    ];
    const parts = Array.from({ length: Math.ceil(sections.length / sectionsAtOnce) }, (_, index) => sections.slice(index * sectionsAtOnce, (index + 1) * sectionsAtOnce));
    const checks = await together(parts, this.settings.parallel, async part => {
      const { spots, line } = numbering();
      const shown = part.map(({ title, at, keys }) => [`## ${title}`, ...keys.flatMap(key => { const entry = at as Record<string, string | undefined>; return entry[key] ? [line(entry[key], text => { entry[key] = text; }, undefined)] : []; })].join('\n')).join('\n\n');
      await this.readsOver(spots, shown, language, signal);
    });
    for (const check of checks) if (check.status === 'rejected') throw check.reason;
    return { essence, questions };
  }

  /** Has the checker name what is wrong in numbered texts, and puts that right when what it names really shows it, also when it gives the number of another text. Gives what it changed and why. Without an answer they stay as they are and it gives nothing. */
  private async putsRight<Of>(spots: (Spot & { of: Of })[], said: string, shown: string, grounds: Grounds, language: string, signal?: AbortSignal): Promise<Correction<Of>[] | undefined> {
    let wrong: Json[];
    try { wrong = entries((await this.ask({ name: 'checking', system: checkingPrompt(language), schema: checkingSchema, signal, room: 6000, parts: [{ text: said }, { text: shown }] })).wrong, spots.length * 2); }
    catch (error) { if (!(error instanceof ModelError) || error.code === 'stopped') throw error; return undefined; }
    const corrected = new Map<Spot, Correction<Of>>(), before = spots.map(({ text }) => text);
    for (const entry of wrong) {
      const again = withoutNumber(words(entry.right, 1500), Number(entry.number)), at = spots[Number(entry.number) - 1];
      const spot = at && putRight(at.text, again) ? at : spots.find(({ text }) => overlap(text, again) >= 0.8);
      const right = spot && putRight(spot.text, unquoted(again, spot.text));
      if (!right || !isGrounded({ by: verbatim(entry.by, 20), words: verbatim(entry.words, 400), was: spot.text, right }, grounds, before.filter((_, index) => spots[index] !== spot))) continue;
      if (bare(right) !== bare(spot.text) && (notThereYet.test(spot.text) || !notThereYet.test(right))) {
        const { was, because } = corrected.get(spot) ?? { was: spot.text, because: '' };
        corrected.set(spot, { spot, was, because: words([because, byItsWords(words(entry.because, 400), spots)].filter(Boolean).join(/[.!?]$/.test(because) ? ' ' : '. '), 1200) });
        spot.put(spot.text = right);
      }
    }
    return [...corrected.values()];
  }

  /** Has the model write numbered texts again with only their language put right. A text is taken when it says the same, and when the model also picks it without knowing which of the two is new. */
  private async readsOver(spots: Spot[], shown: string, language: string, signal?: AbortSignal): Promise<void> {
    if (!spots.length) return;
    const names = this.names ??= namesIn(this.clientWords?.() ?? []);
    try {
      const { texts: given } = await this.ask({ name: 'proofreading', system: proofreadingPrompt(language), schema: spellingSchema, signal, room: 500 + shown.length, parts: [{ text: shown }] });
      const changed = byNumber(entries(given, spots.length * 2), spots.length).map(([place, entry]) => ({ spot: spots[place], text: unquoted(withoutNumber(words(entry.text, 1500), place + 1), spots[place].text) }))
        .filter(({ spot, text }) => text && unmarked(text) !== unmarked(spot.text) && saysTheSame(text, spot.text, names));
      const [before, after] = [await this.unknownIn(changed.map(({ spot }) => spot.text)), await this.unknownIn(changed.map(({ text }) => text))];
      const pairs = changed.filter((_, index) => after[index].length <= before[index].length).map(({ spot, text }) => ({ spot, text, isA: text.length % 2 === 0 }));
      if (!pairs.length) return;
      const { entries: picked } = await this.ask({ name: 'choosing', system: choosingPrompt(language), schema: choosingSchema, signal, room: 200 + 100 * pairs.length, parts: [{ text: pairs.map(({ spot, text, isA }, place) => `${place + 1}.\na: ${isA ? text : spot.text}\nb: ${isA ? spot.text : text}`).join('\n\n') }] });
      for (const [place, entry] of byNumber(entries(picked, pairs.length), pairs.length)) if (entry.right === (pairs[place].isA ? 'a' : 'b')) pairs[place].spot.put(pairs[place].text);
    } catch (error) { if (!(error instanceof ModelError) || error.code === 'stopped') throw error; }
  }

  /** Goes through all written Stories together for data that one counts on and none fills in. Only what the Story that counts on it really says is kept, and work that Story leaves to another one never lands on that Story itself. */
  async join(refinement: Refinement, progress: Progress, signal?: AbortSignal): Promise<Unfilled[]> {
    const stories = refinement.stories.filter(story => story.written && story.state !== 'left_out');
    const value = await this.ask({
      name: 'joining', system: joiningPrompt(refinement.language), schema: joiningSchema(stories.map(story => story.id), refinement.epics.map(epic => epic.id)), signal,
      parts: [{ text: [refinement.essence ? essenceText(refinement.essence) : '', questionsText(refinement.questions), `The Epics:\n${refinement.epics.map(epic => `- ${epic.id} ${epic.title}: ${epic.outcome}`).join('\n')}`, `The Stories:\n${storiesText(stories)}`].filter(Boolean).join('\n\n').slice(0, this.settings.readChars) }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    });
    const found: Unfilled[] = [], { titles } = known(refinement);
    for (const entry of entries(value.missing, 40)) {
      const user = stories.find(story => story.id === entry.usedBy);
      const quotes = copiedLines(entry.words, 300), stands = (quote: string, lines: string[]) => lines.some(line => quotePlace(line, quote));
      const small = entry.takes === 'field' || (entry.kind === 'external-write' && !quotes.some(quote => user && stands(quote, user.outOfScope)));
      const home = stories.find(story => story.id === verbatim(entry.story, 20) && story.state !== 'approved') ?? (small && user?.state !== 'approved' ? user : undefined);
      const epic = refinement.epics.find(({ id }) => id === entry.epic);
      const [what, check, title] = [withoutIds(words(entry.data, 200), titles), withoutIds(words(entry.check), titles), titleOf(entry.title)];
      const said = user && quotes.length && quotes.every(quote => stands(quote, [user.title, user.want, ...user.acceptance, ...user.outOfScope, ...refinement.epics.map(({ outcome }) => outcome)]));
      if (!what || !check || !said || found.some(other => alike(other.what, what) >= 0.6) || home?.acceptance.some(other => alike(other, check) >= 0.6)) continue;
      if (home) found.push({ what, usedBy: user.id, check, storyId: home.id });
      else if (epic && title && !asideExactly(refinement.essence, title)) found.push({ what, usedBy: user.id, check, epicId: epic.id, title, kind: among(entry.kind, storyKinds, 'crud') });
    }
    return found.slice(0, mostUnfilled);
  }

  /**
   * Goes through the code of the prototype for what a person can do and what happens then, and finds the steps no written Story holds. A Story holds a step only with words that stand in it. A model may stop before the end of a long part, so files that gave no step are asked about once more, on their own.
   * What seems to be missing is looked at once more next to all Stories, because it often stands there in other words. A step that gets no answer then counts as missing, so that a person sees it.
   */
  async combed(refinement: Refinement, files: SourceFile[], progress: Progress, signal?: AbortSignal): Promise<Combed> {
    const stories = refinement.stories.filter(story => story.written && story.state !== 'left_out'), { parts, beyond } = stepParts(files, tagged);
    if (!stories.length || !parts.length) return { steps: [], unfilled: [], unseen: beyond };
    const sources = new Sources(files), { essence } = refinement;
    const scope = [essence ? essenceText(essence) : '', heldText(refinement.stories), answersText(refinement.questions), `The Stories:\n${storiesText(stories)}`].filter(Boolean).join('\n\n').slice(0, Math.max(stepChars, this.settings.readChars - stepChars));
    const unseen = [...beyond], seemOpen: { what: string; evidence: Evidence[] }[] = [];
    let done = 0;
    const comb = async (asked: StepPart[]): Promise<StepPiece[]> => {
      progress({ done, of: done + asked.length, latest: '' });
      const found = await together(asked, this.settings.parallel, async ({ pieces, text }) => {
        const value = await this.ask({
          name: 'combing', system: combingPrompt(refinement.language), schema: combingSchema(stories.map(({ id }) => id)), signal, parts: [{ text: scope }, { text }],
          onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
        });
        progress({ done: done += 1 });
        const went = new Set<string>();
        const open = entries(value.steps, 120).flatMap(entry => {
          const what = words(entry.what, 300), quote = verbatim(entry.quote, 300), path = pieces.find(piece => sources.has(piece.path, quote))?.path, story = stories.find(({ id }) => id === verbatim(entry.story, 20));
          if (path) went.add(path);
          return !what || !path || entry.story === 'aside' || (story && says(story, verbatim(entry.words, 400))) ? [] : [{ what, evidence: [{ path, quote }] }];
        });
        return { open, skipped: pieces.filter(({ path }) => !went.has(path)) };
      });
      return found.flatMap((result, index) => {
        if (result.status === 'fulfilled') { seemOpen.push(...result.value.open); return result.value.skipped; }
        if (!(result.reason instanceof ModelError) || !givenUp.includes(result.reason.code)) throw result.reason;
        unseen.push(...asked[index].pieces.map(({ path }) => path));
        return [];
      });
    };
    const skipped = await comb(parts);
    if (skipped.length) await comb(inStepParts(skipped, tagged));
    const open = seemOpen.filter((step, index, all) => all.findIndex(other => alike(other.what, step.what) >= 0.7 || sentence(other.evidence[0]) === sentence(step.evidence[0])) === index);
    const steps: MissedStep[] = [], unfilled: Unfilled[] = [];
    const missed = (what: string, evidence: Evidence[]): string => { const id = `p-${steps.length + 1}`; steps.push({ id, what, evidence }); return id; };
    for (let at = 0; at < open.length; at += stepsAtOnce) {
      let left = open.slice(at, at + stepsAtOnce);
      for (let time = 0; time < timesToPlace && left.length; time += 1) {
        const answers = await this.placesFor(refinement, stories, left, scope, progress, signal);
        left.forEach((step, index) => { const answer = answers.get(index); if (answer?.work) { const usedBy = missed(answer.what, step.evidence); if (answer.place) unfilled.push({ what: answer.what, usedBy, covers: [usedBy], ...answer.place }); } });
        left = left.filter((_, index) => !answers.has(index));
      }
      left.forEach(({ what, evidence }) => missed(what, evidence));
    }
    return { steps, unfilled, unseen: [...new Set(unseen)] };
  }

  /** Decides for each step whether it is work that no Story holds, by its place in the list, and where that work goes. A step without a usable answer is not in what comes back. */
  private async placesFor(refinement: Refinement, stories: Story[], steps: { what: string; evidence: Evidence[] }[], scope: string, progress: Progress, signal?: AbortSignal) {
    const value = await this.orNothing(this.ask({
      name: 'lacking', system: lackingPrompt(refinement.language), schema: lackingSchema(stories.map(({ id }) => id), refinement.epics.map(({ id }) => id)), signal, room: 500 + 300 * steps.length,
      parts: [{ text: scope }, { text: `The Epics:\n${refinement.epics.map(epic => `- ${epic.id} ${epic.title}: ${epic.outcome}`).join('\n')}\n\nThe steps:\n${steps.map(({ what, evidence: [{ path, quote }] }, index) => `${index + 1}. ${what} (${path}: ${JSON.stringify(quote)})`).join('\n')}` }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    }));
    const { titles } = known(refinement), named = (id: unknown) => stories.find(story => story.id === verbatim(id, 20));
    type Place = { check: string } & ({ storyId: string } | { epicId: string; title: string; kind: Story['kind'] });
    return new Map(byNumber(entries(value.steps, steps.length * 2), steps.length).map(([index, entry]): [number, { work: boolean; what: string; place?: Place }] => {
      const what = withoutIds(words(entry.step, 300), titles) || steps[index].what, check = withoutIds(words(entry.check), titles), title = titleOf(entry.title);
      const holds = named(entry.story), home = named(entry.addTo) ?? holds ?? titledAs(stories, title), epic = refinement.epics.find(({ id }) => id === entry.epic);
      if (entry.is !== 'work' || (holds && says(holds, verbatim(entry.words, 400))) || home?.acceptance.some(other => alike(other, check) >= 0.6)) return [index, { work: false, what }];
      if (!check || (home && home.state !== 'proposed')) return [index, { work: true, what }];
      return [index, { work: true, what, ...(home ? { place: { check, storyId: home.id } } : epic && title ? { place: { check, epicId: epic.id, title, kind: among(entry.kind, storyKinds, 'crud') } } : {}) }];
    }));
  }

  /** Splits written Stories that hold too many checks for one change. Every check goes to exactly one part; those the model gave no part, or a part with nothing else, stay with the first. So does every point, but a part without one shares those of the whole. The first part takes the place of the Story and the others wait on it. */
  async sized(refinement: Refinement, progress: Progress, signal?: AbortSignal): Promise<{ story: Story; bodies: StoryBody[] }[]> {
    const large = refinement.stories.filter(story => story.written && story.state === 'proposed' && story.acceptance.length > mostAcceptance);
    if (!large.length) return [];
    const points = refinement.essence ? new Map([...corePoints(refinement.essence), ...pointsToDeliver(refinement.essence)].map(({ id, what }) => [id, what])) : new Map<string, string>();
    const value = await this.orNothing(this.ask({
      name: 'sizing', system: sizingPrompt(refinement.language), schema: sizingSchema(large.map(({ id }) => id), [...new Set(large.flatMap(({ covers }) => covers))], refinement.language), signal, room: 500 + 600 * large.length,
      parts: [{ text: [`The whole division:\n${divisionText(refinement.epics, refinement.stories)}`, `Split these Stories:\n${large.map(story => [`${story.id} ${story.title}`, storySentence(story, refinement.language), ...story.covers.map(cover => `It delivers ${cover} ${points.get(cover) ?? ''}`), ...story.acceptance.map((check, index) => `${index + 1}. ${check}`)].join('\n')).join('\n\n')}`].join('\n\n') }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    }));
    const { titles } = known(refinement);
    const answers = new Map(entries(value.stories, large.length * 2).map(entry => [verbatim(entry.id, 20), entry.parts]));
    return large.flatMap(story => {
      const placed = new Set<number>(), delivered = new Set<string>();
      const once = <Of>(values: Of[], taken: Set<Of>) => values.filter(value => !taken.has(value) && Boolean(taken.add(value)));
      const parts = entries(answers.get(story.id), 4).flatMap(entry => {
        const checks = once((Array.isArray(entry.checks) ? entry.checks : []).filter((number): number is number => Number.isInteger(number) && number >= 1 && number <= story.acceptance.length), placed);
        const { role, want, soThat } = placesIn(entry), title = titleOf(entry.title);
        if (!title || !words(want) || checks.length < 2) { checks.forEach(number => placed.delete(number)); return []; }
        return [{ title, role: words(role, 120) || story.role, want: withoutIds(wantOf(words(want)), titles), soThat: withoutIds(words(soThat), titles) || story.soThat, kind: among(entry.kind, storyKinds, story.kind), size: among(entry.size, storySizes, 'normal'), checks, covers: once(texts(entry.covers, 40, 20).filter(cover => story.covers.includes(cover)), delivered) }];
      });
      if (parts.length < 2) return [];
      parts[0].checks.push(...story.acceptance.map((_, index) => index + 1).filter(number => !placed.has(number)));
      parts[0].covers.push(...story.covers.filter(cover => !delivered.has(cover)));
      return [{ story, bodies: parts.map(({ checks, ...part }, index): StoryBody => {
        const acceptance = checks.sort((a, b) => a - b).map(number => story.acceptance[number - 1]);
        const said = [part.title, part.want, ...acceptance].join(' ').toLowerCase();
        const changed = story.check?.changed.filter(({ now }) => acceptance.includes(now) || (!index && !story.acceptance.includes(now)));
        return {
          ...part, covers: pointsOfPart(part.covers, story.covers), acceptance, value: story.value, worth: story.worth, clarity: story.clarity, evidence: story.evidence, assumes: story.assumes, outOfScope: index ? [] : story.outOfScope,
          systems: story.systems.filter(system => !index || said.includes(system.toLowerCase())), dependsOn: index ? [story.id, ...story.dependsOn] : story.dependsOn, ...(story.check ? { check: { ...story.check, changed: changed! } } : {}),
        };
      }) }];
    });
  }

  /** Asks for all written Stories together which one makes what another uses, and gives the ids each one waits on besides those it named itself. A model that gives no usable answer changes nothing. */
  async ordered(refinement: Refinement, progress: Progress, signal?: AbortSignal): Promise<Map<string, string[]>> {
    const stories = refinement.stories.filter(story => story.written && story.state !== 'left_out');
    if (stories.length < 2) return new Map();
    const ids = new Set(stories.map(({ id }) => id));
    const value = await this.orNothing(this.ask({
      name: 'ordering', system: orderingPrompt(refinement.language), schema: orderingSchema([...ids]), signal, room: 500 + 300 * stories.length,
      parts: [{ text: `The Stories:\n${storiesText(stories)}`.slice(0, this.settings.readChars) }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    }));
    return new Map(entries(value.stories, stories.length * 2).flatMap(entry => {
      const id = verbatim(entry.id, 20);
      const first = new Set(entries(entry.uses, 40).map(use => verbatim(use.madeBy, 20)).filter(other => other !== id && ids.has(other)));
      return ids.has(id) && first.size ? [[id, [...first]] as const] : [];
    }));
  }

  /** Has the checker find the Stories that build what an answer asks which no Story names, by the id of its question. A Story counts only with words that stand in it, and never with what it says it leaves out. An answer without a usable reply is not in what comes back. Without a checker nobody looks, because a model that does not think calls work done that is not. */
  async answering(refinement: Refinement, progress: Progress, signal?: AbortSignal): Promise<Map<string, AnswerFound>> {
    const asked: Question[] = unplaced(refinement), stories = refinement.stories.filter(story => story.written && story.state !== 'left_out');
    if (!this.settings.checker || !asked.length) return new Map();
    const value = await this.orNothing(this.ask({
      name: 'answering', system: answeringPrompt(refinement.language), schema: answeringSchema(stories.map(({ id }) => id)), signal, room: 500 + 300 * asked.length,
      parts: [{ text: `The answers:\n${numberedAnswers(asked)}\n\nThe Stories:\n${storiesText(stories)}`.slice(0, this.settings.readChars) }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    }));
    const { titles } = known(refinement);
    return new Map(byNumber(entries(value.answers, asked.length * 2), asked.length).flatMap(([place, entry]): [string, AnswerFound][] => {
      const storyIds = entries(entry.stories, 20).flatMap(one => { const story = stories.find(({ id }) => id === verbatim(one.id, 20)); return story && says(story, verbatim(one.words, 400)) ? [story.id] : []; });
      const { id } = asked[place], because = withoutIds(words(entry.because, 400), titles), follows = verbatim(entry.follows, 20);
      if (follows === 'story') return storyIds.length ? [[id, { storyIds: [...new Set(storyIds)], nothing: false, because: '' }]] : [];
      return because && (answerFollows as readonly string[]).includes(follows) ? [[id, { storyIds: [], nothing: follows === 'nothing', because }]] : [];
    }));
  }

  /** Has the checker say where the work goes that these answers ask and no Story builds, after one more look whether there really is none. A Story that builds it after all comes back in `found`, by the id of the question; one that holds only a part does not, and the rest gets its place. A check goes only on a Story nobody approved, and what a person left out of the first version is not added. */
  async adding(refinement: Refinement, lacking: Question[], progress: Progress, signal?: AbortSignal): Promise<{ found: Map<string, AnswerFound>; unfilled: Unfilled[] }> {
    const stories = refinement.stories.filter(story => story.written && story.state !== 'left_out'), aside = (refinement.essence?.setAside ?? []).filter(({ keep }) => !keep);
    const loose = [...gaps(refinement), ...aside], undecided = stillAside(refinement), decided = new Set(aside.filter(entry => !undecided.includes(entry)).map(({ id }) => id));
    const value = await this.orNothing(this.ask({
      name: 'adding', system: addingPrompt(refinement.language), schema: addingSchema(stories.map(({ id }) => id), refinement.epics.map(({ id }) => id), loose.map(({ id }) => id)), signal, room: 500 + 400 * lacking.length,
      parts: [{ text: `The answers:\n${numberedAnswers(lacking)}\n\nIn no Story:\n${loose.map(({ id, what }) => `- ${id} ${what}`).join('\n') || '- nothing'}\n\nThe Epics:\n${refinement.epics.map(epic => `- ${epic.id} ${epic.title}: ${epic.outcome}`).join('\n')}\n\nThe Stories:\n${storiesText(stories)}`.slice(0, this.settings.readChars) }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    }));
    const { titles } = known(refinement), found = new Map<string, AnswerFound>(), unfilled: Unfilled[] = [];
    for (const [place, entry] of byNumber(entries(value.answers, lacking.length * 2), lacking.length)) {
      const { id: usedBy } = lacking[place], named = (id: unknown) => stories.find(story => story.id === verbatim(id, 20));
      const [what, check, title] = [withoutIds(words(entry.missing, 200), titles), withoutIds(words(entry.check), titles), titleOf(entry.title)];
      const builds = named(entry.story), home = named(entry.addTo) ?? stories.find(story => story.title === title), epic = refinement.epics.find(({ id }) => id === entry.epic);
      const partly = Boolean(what && check) && (home ? home !== builds : Boolean(title && epic));
      const has = builds && !partly && says(builds, verbatim(entry.words, 400)) ? builds : home?.acceptance.some(other => alike(other, check) >= 0.6) ? home : undefined;
      const said = texts(entry.covers, 20, 20), covers = loose.filter(point => said.includes(point.id) && mentions(`${title} ${what} ${check}`, point.what)).map(({ id }) => id), work = { what, usedBy, check, covers };
      if (has) found.set(usedBy, { storyIds: [has.id], nothing: false, because: '' });
      else if (!what || !check || (home && home.state !== 'proposed') || covers.some(id => decided.has(id))) continue;
      else if (home) unfilled.push({ ...work, storyId: home.id });
      else if (title && epic) unfilled.push({ ...work, epicId: epic.id, title, kind: among(entry.kind, storyKinds, 'crud') });
    }
    return { found, unfilled };
  }

  /** Has the checker look for Stories that build the same or contradict each other. Only a pair whose words really stand in both Stories is kept. Without a checker nothing is compared, because a model that does not think names clashes that are none; null means that it gave no usable answer. */
  async clashing(refinement: Refinement, progress: Progress, signal?: AbortSignal): Promise<Clash[] | null | undefined> {
    const stories = refinement.stories.filter(story => story.written && story.state !== 'left_out');
    if (!this.settings.checker) return undefined;
    if (stories.length < 2) return [];
    const value = await this.orNothing(this.ask({
      name: 'comparing', system: comparingPrompt(refinement.language), schema: comparingSchema(stories.map(({ id }) => id)), signal,
      parts: [{ text: [questionsText(refinement.questions), `The Stories:\n${storiesText(stories)}`].filter(Boolean).join('\n\n').slice(0, this.settings.readChars) }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    }));
    if (!Array.isArray(value.clashes)) return null;
    const { titles } = known(refinement), found: Clash[] = [];
    const linesOf = (story: Story) => [story.title, story.want, ...story.acceptance, ...story.outOfScope];
    for (const entry of entries(value.clashes, 40)) {
      const pair = entries(entry.stories, 2).flatMap(one => {
        const story = stories.find(({ id }) => id === verbatim(one.id, 20)), [quote] = copiedLines(one.words, 400);
        const line = story && quote && linesOf(story).find(text => quotePlace(text, quote));
        return line ? [{ id: story.id, version: story.version, words: line }] : [];
      });
      const [because, proposal] = [entry.because, entry.proposal].map(text => withoutIds(words(text), titles)), change = verbatim(entry.change, 20);
      if (pair.length < 2 || pair[0].id === pair[1].id || !because || !proposal || !pair.some(({ id }) => id === change)) continue;
      if (found.some(other => other.stories.every(({ id }) => pair.some(one => one.id === id)) && alike(other.because, because) >= 0.6)) continue;
      found.push({ id: `x-${found.length + 1}`, kind: among(entry.kind, clashKinds, 'contradiction'), stories: pair, because, change, proposal });
    }
    return found.slice(0, mostClashes);
  }

  /** The answer, or an empty one when the model could not give a usable one. */
  private orNothing(answer: Promise<Json>): Promise<Json> { return answer.catch(error => { if (error instanceof ModelError && givenUp.includes(error.code)) return {}; throw error; }); }

  /** Rewrites one Story after a remark, or splits it unless it has to stay `one`. The first body belongs to the Story itself, the others are new. A change that settles a `pair` of Stories goes by no answer that neither of them went by. */
  async revise(refinement: Refinement, story: Story, remark: string, files: SourceFile[], project: string, progress: Progress, signal?: AbortSignal, { one = false, pair = '' } = {}): Promise<StoryBody[]> {
    const sources = new Sources(files), to = known(refinement), both = refinement.clashes?.find(({ id }) => id === pair)?.stories.map(({ id }) => id);
    const questions = both ? new Set(refinement.stories.filter(({ id }) => both.includes(id)).flatMap(({ assumes }) => assumes)) : to.questions;
    const shown = files.filter(file => file.kind === 'text' && story.evidence.some(place => place.path === file.path));
    const value = await this.ask({
      name: 'revision', system: revisionPrompt(refinement.language, one), schema: revisionSchema([...to.covers], refinement.questions.map(question => question.id), refinement.language, one), signal,
      parts: [{ text: [aboutText(refinement, project), refinement.essence ? essenceText(refinement.essence) : '', questionsText(refinement.questions), `The whole division:\n${divisionText(refinement.epics, refinement.stories)}`, heldText(refinement.stories), layOut(shown, 40_000, quotesIn(story.evidence)).text, `The Story ${story.id}:\n${storyText(story, refinement.language)}`, `<remark>\n${remark}\n</remark>`].filter(Boolean).join('\n\n') }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    });
    const bodies = entries(one ? [value.story] : value.stories, 4).map((entry, index) => { const body = storyBody(entry, story.id, { ...to, questions }, sources); return { ...body, title: body.title || (index ? '' : story.title) }; }).filter(body => body.title && body.want && body.acceptance.length);
    if (!bodies.length) throw new ModelError('bad_reply', 'The model did not come back with a usable Story. Say it differently, or change the Story yourself.');
    return bodies;
  }

  /** Works out what one wish takes on top of the Stories in the scope, or asks what has to be known first. */
  async workOut(refinement: Refinement, wish: Wish, files: SourceFile[], project: string, progress: Progress, signal?: AbortSignal): Promise<WorkedWish> {
    const essence = refinement.essence!;
    const active = refinement.stories.filter(story => story.state !== 'left_out');
    const aside = essence.setAside.find(entry => entry.id === wish.asideId);
    const asked = telling(`${wish.ask} ${wish.answer} ${aside?.why ?? ''}`);
    const near = [...aside?.evidence ?? [], ...[...essence.screens.map(screen => ({ said: `${screen.name} ${screen.does}`, evidence: screen.evidence })), ...refinement.facts.map(fact => ({ said: fact.says, evidence: fact.evidence }))].filter(({ said }) => [...telling(said)].some(word => asked.has(word))).flatMap(({ evidence }) => evidence)];
    const shown = files.filter(file => file.kind === 'text' && near.some(place => place.path === file.path));
    const others = new Set(refinement.wishes?.filter(({ id }) => id !== wish.id).map(({ asideId }) => asideId));
    const nameable = aside ? [aside] : essence.setAside.filter(entry => !entry.keep && !others.has(entry.id)), points = nameable.map(({ id }) => id);
    const about = aside ? `It was in the prototype and set aside: ${aside.what} (${aside.id}). ${aside.why}` : '';
    const setAside = !aside && nameable.length ? `The points that were set aside, by id:\n${nameable.map(entry => `${entry.id} ${entry.what}`).join('\n')}` : '';
    const answered = wish.answer ? `You asked: ${wish.question}\nThe answer: ${wish.answer}` : '';
    const value = await this.ask({
      name: 'wish', system: wishPrompt(refinement.language), schema: wishSchema(points, refinement.questions.map(question => question.id), refinement.epics.map(epic => epic.id), active.map(story => story.id), refinement.language), signal,
      parts: [{ text: [aboutText(refinement, project), essenceText(essence), questionsText(refinement.questions), factsText(refinement.facts, 20_000), layOut(shown, 40_000, quotesIn(near)).text, `The whole division:\n${divisionText(refinement.epics, active)}`, `What the Stories say:\n${storiesText(active)}`, setAside, `<wish>\n${[wish.ask, about, answered].filter(Boolean).join('\n')}\n</wish>`].filter(Boolean).join('\n\n') }],
      onText: soFar => { const latest = lastWritten(soFar); if (latest) progress({ latest }); },
    });
    const sources = new Sources(files);
    const named = entries(value.stories, mostWished).map((entry, index) => ({ entry, id: verbatim(entry.id, 20) || `n-${index + 1}` }));
    const title = words(value.title, 120), left = { setAside: nameable };
    const point = aside ?? nameable.find(({ id }) => id === value.aside) ?? asideExactly(left, title || wish.ask) ?? asideTogether(left, [wish.ask, title, words(value.epicTitle, 160), ...named.map(({ entry }) => words(entry.title, 200))]);
    const to: Known = { covers: new Set(point ? [point.id] : []), questions: new Set(refinement.questions.map(question => question.id)), stories: new Set([...active, ...named].map(({ id }) => id)), titles: titlesIn(refinement) };
    const stories = named.map(({ entry, id }) => ({ id, body: storyBody(entry, id, to, sources) })).filter(({ body }) => body.title && body.want && body.acceptance.length);
    if (point && stories.length && !stories.some(({ body }) => body.covers.length)) stories[0].body.covers = [point.id];
    const leftOut = point?.point;
    if (leftOut) for (const { body } of stories) body.covers = body.covers.map(() => leftOut);
    const inScope = (id: unknown): id is string => active.some(story => story.id === id);
    const already = stories.length ? [] : texts(value.already, 10, 20).filter(inScope);
    const question = stories.length || already.length ? '' : words(value.question);
    if (!stories.length && !already.length && !question) throw new ModelError('bad_reply', 'The model could not work this wish out. Say it differently and try again.');
    const epic = refinement.epics.find(entry => entry.id === value.epic);
    return {
      title: title || words(wish.ask, 120), question, options: question ? texts(value.options, 4, 300) : [], already, stories, asideId: already.length ? wish.asideId : point?.id ?? '',
      epic: epic ? { id: epic.id } : { title: words(value.epicTitle, 160) || words(value.title, 160) || words(wish.ask, 160), outcome: words(value.epicOutcome) },
      changes: stories.length ? entries(value.changes, 10).flatMap(entry => { const check = words(entry.check); return inScope(entry.story) && check ? [{ storyId: entry.story, check }] : []; }) : [],
    };
  }
}
