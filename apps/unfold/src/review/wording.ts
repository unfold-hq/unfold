import type { ChangedDiff } from '../link-providers/index.ts';
import { aboutMoney, type PathRules } from './look-first.ts';
import { diffHeading } from './undo-check.ts';
import { ownerIn, readLine, textSource, type Piece, type ReadLine, type TextSource } from './readable-text.ts';

/** What the task says about a change of words: the same, something that is nearly the same (`says`), or nothing (null). */
export type TaskWord = { state: 'same' } | { state: 'other'; says: string } | null;
/** One text, amount or day a change replaces (`before` and `after`), brings (`before` null) or takes away (`after` null). `name` is what the code calls it, `of` the thing it belongs to, `places` in how many places of the change it happens. */
export type WordChange = { kind: Piece['kind']; name: string; of: string; before: string | null; after: string | null; path: string; places: number; task: TaskWord };
/** The words and amounts of a change, the ones that differ from the task first. `files` were read, `unread` could not be, and `otherLines` changed without any word or amount in them. */
export type Wording = { changes: WordChange[]; files: number; unread: string[]; otherLines: number };

type Side = { line: ReadLine; pieces: (Piece & { path: string; used: boolean })[] };
type Run = { path: string; before: Side[]; after: Side[] };
type Found = Omit<WordChange, 'places' | 'task'>;

const alike = 0.5;
const nearlyAsked = 0.6;
const longestText = 400;

const indent = (line: string) => /^\s*/.exec(line)![0].length;

/** The lines that go away and come in together, each with the thing the lines around it say it belongs to. */
function runsOf({ path, diff }: ChangedDiff, source: TextSource): Run[] {
  const runs: Run[] = [];
  const money = aboutMoney(path);
  let open: Run | null = null;
  let owner = { name: '', indent: -1 };
  for (const line of (diff ?? '').split('\n')) {
    const sign = line[0];
    const body = line.slice(1);
    if (sign === '\\') continue;
    if (sign === '@') owner = { name: '', indent: -1 };
    else if (body.trim() && indent(body) < owner.indent) owner = { name: '', indent: -1 };
    if (sign !== '@' && ownerIn(body)) owner = { name: ownerIn(body), indent: indent(body) };
    if ((sign !== '-' && sign !== '+') || diffHeading.test(line)) { open = null; continue; }
    if (!open || (sign === '-' && open.after.length)) runs.push(open = { path, before: [], after: [] });
    const read = readLine(body, source, money);
    const nearby = indent(body) === owner.indent ? owner.name : '';
    open[sign === '-' ? 'before' : 'after'].push({ line: read, pieces: read.pieces.map(piece => ({ ...piece, of: piece.kind === 'text' ? '' : piece.of || nearby, path, used: false })) });
  }
  return runs;
}

const keyOf = (piece: Piece) => JSON.stringify([piece.kind, ...(piece.kind === 'text' ? [] : [piece.name, piece.of]), piece.value]);

/** Leaves out what is as much taken away as brought in: it only moved. */
function dropMoved(runs: Run[]): void {
  const all = (side: 'before' | 'after') => runs.flatMap(run => run[side].flatMap(entry => entry.pieces));
  const gone = new Map<string, Side['pieces']>();
  for (const piece of all('before')) gone.set(keyOf(piece), [...gone.get(keyOf(piece)) ?? [], piece]);
  for (const piece of all('after')) {
    const left = gone.get(keyOf(piece)) ?? [];
    const match = left.find(other => !other.used && other.path === piece.path) ?? left.find(other => !other.used);
    if (match) { match.used = true; piece.used = true; }
  }
}

const plain = (value: string) => value.toLowerCase().replace(/[“”„«»"]/g, '"').replace(/[‘’`]/g, "'").replace(/\s+/g, ' ').trim();
function pairsOfLetters(value: string): Map<string, number> {
  const found = new Map<string, number>();
  const letters = plain(value);
  for (let at = 0; at < letters.length - 1; at += 1) { const pair = letters.slice(at, at + 2); found.set(pair, (found.get(pair) ?? 0) + 1); }
  return found;
}

/** How much two texts have in common, from 0 to 1, by the pairs of letters they share. */
export function likeness(one: string, other: string): number {
  const [a, b] = [pairsOfLetters(one), pairsOfLetters(other)];
  const size = (pairs: Map<string, number>) => [...pairs.values()].reduce((sum, count) => sum + count, 0);
  const shared = [...a].reduce((sum, [pair, count]) => sum + Math.min(count, b.get(pair) ?? 0), 0);
  return size(a) + size(b) === 0 ? 0 : 2 * shared / (size(a) + size(b));
}

function pairUp({ path, before, after }: Run): Found[] {
  const found: Found[] = [];
  const free = (side: Side[]) => side.flatMap(entry => entry.pieces).filter(piece => !piece.used);
  const join = (old: Side['pieces'][number], now: Side['pieces'][number]) => {
    old.used = true; now.used = true;
    found.push({ kind: now.kind, name: now.name, of: now.of, before: old.value, after: now.value, path });
  };
  for (const now of after) {
    const old = before.find(entry => entry.line.frame === now.line.frame && entry.pieces.length === now.pieces.length && entry.pieces.some(piece => !piece.used));
    now.pieces.forEach((piece, at) => { const other = old?.pieces[at]; if (other && !other.used && !piece.used && other.kind === piece.kind) join(other, piece); });
  }
  for (const piece of free(after)) {
    const alikeName = (other: Piece) => other.kind === piece.kind && other.name === piece.name && other.of === piece.of;
    const same = piece.name ? free(before).filter(alikeName) : [];
    if (same.length === 1 && free(after).filter(alikeName).length === 1) join(same[0], piece);
  }
  for (const piece of free(after).filter(entry => entry.kind === 'text')) {
    const [best] = free(before).filter(other => other.kind === 'text').map(other => ({ other, score: likeness(other.value, piece.value) })).filter(({ score }) => score >= alike).sort((a, b) => b.score - a.score);
    if (best) join(best.other, piece);
  }
  for (const piece of free(before)) if (piece.kind === 'text') found.push({ kind: 'text', name: piece.name, of: piece.of, before: piece.value, after: null, path });
  for (const piece of free(after)) if (piece.agreed) found.push({ kind: piece.kind, name: piece.name, of: piece.of, before: null, after: piece.value, path });
  return found;
}

/** The texts a task gives between quotes, which is how people write what a screen has to say. */
export function quotedIn(task: string): string[] {
  return [...task.matchAll(/“([^“”\n]{2,300})”|„([^„“”\n]{2,300})[“”]|«([^«»\n]{2,300})»|"([^"\n]{2,300})"|`([^`\n]{2,300})`|(?<![\p{L}\d])['‘]([^'‘’\n]{2,300})['’](?![\p{L}\d])/gu)]
    .map(match => match.slice(1).find(part => part !== undefined)!.trim()).filter(value => /\p{L}{2}/u.test(value));
}

type AskedAmount = { written: string; value: number; unit: 'percent' | 'money' };

const clock = /\b(uur|hours?|o'clock|am|pm)\b/i;

/** The amounts a task names, as written and as a number: the ones with a currency, a percent sign or cents. A time such as 17.00 uur is none. */
export function amountsIn(task: string): AskedAmount[] {
  const pattern = /(?:€|\$|£|\bEUR\b|\bUSD\b|\bGBP\b)\s?\d+(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{3})*(?:[.,]\d{1,2})?\s?(?:%|€|euros?\b|dollars?\b|procent\b|percent\b|EUR\b)|(?<![\d][.,:-])\b\d+[.,]\d{2}\b(?![.,:-]\d)/gi;
  const amounts = task.split('\n').flatMap(line => [...line.matchAll(pattern)].map(([written]) => written).filter(written => /[^\d.,\s]/.test(written) || !clock.test(line)));
  return amounts.map(written => {
    const digits = written.replace(/[^\d.,]/g, '').replace(/[.,]$/, '');
    const cents = /[.,](\d{1,2})$/.exec(digits);
    const whole = Number((cents ? digits.slice(0, cents.index) : digits).replace(/[.,]/g, ''));
    return { written: written.trim(), value: whole + (cents ? Number(cents[1]) / 10 ** cents[1].length : 0), unit: /%|pro?cent/i.test(written) ? 'percent' : 'money' };
  });
}

const percentName = /(percent\w*|pct|vat\w*|btw\w*|tax|rate|discount|korting)$/i;
const moneyName = /(price\w*|prijs\w*|amount|bedrag|total|cost|fee|shipping|budget|\w*(?<!per)cents?|euros?|discount|korting)$/i;

/** Whether an amount in code is the one a task names: 1595 cents is € 15,95, and 0.21 is 21%. */
function isAmount(value: number, name: string, asked: AskedAmount): boolean {
  const forms = asked.unit === 'percent' ? [value, value * 100] : /(?<!per)cents?$/i.test(name) ? [value / 100] : [value, value / 100];
  return forms.some(form => Math.abs(form - asked.value) < 1e-9);
}

/** The amounts a task names that a change has nowhere, neither as a number nor in a text. */
function amountsNowhere(found: readonly Found[], asked: readonly AskedAmount[]): AskedAmount[] {
  const said = amountsIn(found.flatMap(({ kind, before, after }) => kind === 'text' ? [before ?? '', after ?? ''] : []).join('\n'));
  return asked.filter(entry => !said.some(({ value, unit }) => value === entry.value && unit === entry.unit) && !found.some(({ kind, name, before, after }) => kind === 'amount' && [before, after].some(value => value !== null && isAmount(Number(value), name, entry))));
}

function amountInTask({ name, after }: Found, asked: AskedAmount[], nowhere: AskedAmount[]): TaskWord {
  if (after === null) return null;
  if (asked.some(entry => isAmount(Number(after), name, entry))) return { state: 'same' };
  const meant = nowhere.filter(({ unit }) => (unit === 'percent' ? percentName : moneyName).test(name)).map(({ written }) => written);
  return meant.length ? { state: 'other', says: [...new Set(meant)].slice(0, 3).join(' and ') } : null;
}

const months = ['jan', 'feb', 'mar|mrt|maart', 'apr', 'may|mei', 'jun', 'jul', 'aug', 'sep', 'oct|okt', 'nov', 'dec'];
const monthName = `(${months.join('|')})[a-z]*\\.?`;
const dayMs = 86_400_000;
type AskedDay = { written: string; month: number; day: number };

/** The days a task names, in English or Dutch, without the year: "1 februari", "Feb 1", "2027-02-01" or "1-2-2027", and both ends of "1 tot en met 7 januari". */
export function daysIn(task: string): AskedDay[] {
  const monthOf = (name: string) => months.findIndex(form => new RegExp(`^(?:${form})`, 'i').test(name)) + 1;
  const found = (pattern: RegExp, read: (match: RegExpMatchArray) => AskedDay) => [...task.matchAll(pattern)].map(read);
  return [
    ...found(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|e)?\\s*(?:t/m|tot en met|tot|en|and|to|until|–|-)\\s*\\d{1,2}(?:st|nd|rd|th|e)?\\s+(?:of\\s+)?${monthName}\\b`, 'gi'), match => ({ written: `${match[1]} ${match[2]}`, month: monthOf(match[2]), day: Number(match[1]) })),
    ...found(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|e)?\\s+(?:of\\s+)?${monthName}(?:\\s+\\d{4})?(?![\\p{L}\\d])`, 'giu'), match => ({ written: match[0], month: monthOf(match[2]), day: Number(match[1]) })),
    ...found(new RegExp(`\\b${monthName}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)`, 'gi'), match => ({ written: match[0], month: monthOf(match[1]), day: Number(match[2]) })),
    ...found(/\b\d{4}-(\d{2})-(\d{2})\b/g, match => ({ written: match[0], month: Number(match[1]), day: Number(match[2]) })),
    ...found(/\b(\d{1,2})[-/](\d{1,2})[-/](?:\d{4}|\d{2})\b/g, match => ({ written: match[0], month: Number(match[2]), day: Number(match[1]) })),
  ].filter(({ month, day }) => month >= 1 && month <= 12 && day >= 1 && day <= 31);
}

const isDay = (value: string, { month, day }: AskedDay) => { const [, m, d] = value.split('-').map(Number); return m === month && d === day; };
const dayBefore = (value: string) => new Date(Date.parse(`${value}T00:00:00Z`) - dayMs).toISOString().slice(0, 10);

/** Compares a day with the ones the task names. A day right after one of those is how code often writes "up to and including", so it says nothing. */
function dayInTask({ after }: Found, asked: AskedDay[], found: readonly Found[]): TaskWord {
  if (after === null || Number.isNaN(Date.parse(after))) return null;
  if (asked.some(entry => isDay(after, entry))) return { state: 'same' };
  if (asked.some(entry => isDay(dayBefore(after), entry))) return null;
  const known = found.filter(({ kind }) => kind === 'day').flatMap(({ before, after: now }) => [before, now].filter(value => value !== null));
  const nowhere = asked.filter(entry => !known.some(value => isDay(value, entry) || isDay(dayBefore(value), entry)));
  return nowhere.length ? { state: 'other', says: [...new Set(nowhere.map(({ written }) => written))].slice(0, 3).join(' and ') } : null;
}

function textInTask({ before, after }: Found, task: string, quotes: string[], brought: string[]): TaskWord {
  if (after === null) return null;
  const now = plain(after);
  if (quotes.some(quote => plain(quote) === now) || (/\S\s\S/.test(now) && plain(task).includes(now))) return { state: 'same' };
  const missing = quotes.filter(quote => plain(quote) !== plain(before ?? '') && !brought.some(value => value.includes(plain(quote))));
  const [nearest] = missing.map(says => ({ says, score: likeness(says, after) })).filter(({ score }) => score >= nearlyAsked).sort((a, b) => b.score - a.score);
  return nearest ? { state: 'other', says: nearest.says } : null;
}

const weight = ({ task, kind, before, after }: WordChange) => [task?.state === 'other' ? 0 : 1, kind === 'text' ? 1 : 0, before !== null && after !== null ? 0 : after !== null ? 1 : 2];
const heaviestFirst = (a: WordChange, b: WordChange) => { const [one, other] = [weight(a), weight(b)]; const at = one.findIndex((value, index) => value !== other[index]); return at < 0 ? 0 : one[at] - other[at]; };
const shorten = (value: string | null) => value && value.length > longestText ? `${value.slice(0, longestText)}…` : value;

/**
 * The words and amounts people will see differently once this change is in, read from the change itself and not from
 * what an agent says about it, next to what the task asks for. Tests, documentation, comments and log lines are left
 * out, and so is a text that only moved.
 */
export function wordingOf(files: readonly ChangedDiff[], task: string, rules: Pick<PathRules, 'test' | 'doc'>): Wording {
  const shown = files.flatMap(file => { const source = rules.test(file.path) || rules.doc(file.path) ? null : textSource(file.path, file.diff ?? ''); return source ? [{ file, source }] : []; });
  const read = shown.filter(({ file }) => file.diff !== null);
  const runs = read.flatMap(({ file, source }) => runsOf(file, source));
  dropMoved(runs);
  const otherLines = runs.flatMap(run => [...run.before, ...run.after]).filter(side => !side.line.quiet && side.pieces.every(piece => piece.used)).length;
  const merged = new Map<string, Found & { places: number }>();
  for (const change of runs.flatMap(pairUp)) {
    const key = JSON.stringify([change.kind, ...(change.kind === 'text' ? [] : [change.name, change.of]), change.before, change.after]);
    const held = merged.get(key);
    if (held) held.places += 1; else merged.set(key, { ...change, places: 1 });
  }
  const found = [...merged.values()];
  const amounts = amountsIn(task);
  const days = daysIn(task);
  const nowhere = amountsNowhere(found, amounts);
  const [quotes, brought] = [quotedIn(task), found.flatMap(change => change.after === null ? [] : [plain(change.after)])];
  const changes = found.map((change): WordChange => ({ ...change, before: shorten(change.before), after: shorten(change.after), task: change.kind === 'amount' ? amountInTask(change, amounts, nowhere) : change.kind === 'day' ? dayInTask(change, days, found) : textInTask(change, task, quotes, brought) })).sort(heaviestFirst);
  return { changes, files: read.length, unread: shown.filter(({ file }) => file.diff === null).map(({ file }) => file.path), otherLines };
}
