import { amountText, decimal, namedDate, plural } from './format.js';

/** The most changes shown at once; the rest is behind a fold. */
export const shownWords = 6;
const sharedPart = 0.4;
const wordsIn = value => value.split(/\s+/).filter(Boolean);

/**
 * What two texts share at their start and their end, and what differs in between.
 * @param {string} before
 * @param {string} after
 * @returns {{ start: string, gone: string, added: string, end: string } | null} null when they share too little to read as one sentence.
 */
export function wordDifference(before, after) {
  const [old, now] = [wordsIn(before), wordsIn(after)];
  const most = Math.min(old.length, now.length);
  let start = 0;
  while (start < most && old[start] === now[start]) start += 1;
  let end = 0;
  while (end < most - start && old.at(-1 - end) === now.at(-1 - end)) end += 1;
  if ((start + end) / Math.max(old.length, now.length) < sharedPart) return null;
  const part = (list, from, to) => list.slice(from, to).join(' ');
  return { start: part(now, 0, start), gone: part(old, start, old.length - end), added: part(now, start, now.length - end), end: part(now, now.length - end, now.length) };
}

const cents = name => /(?<!per)cents?$/i.test(name);
const share = name => /(percent|pct)$/i.test(name);
const code = name => /\s/.test(name) || /^(?=.*\d)[A-Z\d]+(?:[-_][A-Z\d]+)*$/.test(name);
const spoken = name => code(name) ? name.trim() : name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();

/** What a number in code means to a reader: cents as money with two decimals, a percentage with its sign. */
export function amountWords(value, name) {
  const number = Number(value);
  if (cents(name) && Number.isInteger(number)) return amountText(number / 100);
  return share(name) ? `${decimal(number)}%` : decimal(number, 4);
}

const day = value => namedDate(`${value}T12:00:00`);
const unit = name => spoken(name).replace(/\s*\b(cents?|percent|pct)$/, '');

/** What an amount or a day is about, in words. */
export const subject = ({ of, name }) => [spoken(of), unit(name)].filter(Boolean).join(', ');

/** A value of a change as a person reads it. */
export const valueOf = (change, value) => change.kind === 'amount' ? amountWords(value, change.name) : change.kind === 'day' ? day(value) : value;

/** Whether words are new, gone or changed. */
export const kindOf = ({ before, after }) => before === null ? 'new' : after === null ? 'gone' : 'changed';

/** Whether a change says something else than the task. */
export const differs = ({ task }) => task?.state === 'other';

/** The changes that differ from what the task says, or an empty list. */
export const unlikeTheTask = entry => (entry?.data?.changes ?? []).filter(differs);

const namedInNote = 10;
const short = text => text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text;

/** What a person sends back with when words or amounts differ from the task: each with what the task says, for the agents to read. */
export function unlikeTheTaskNote(changes) {
  const lines = changes.slice(0, namedInNote).map(change => {
    const [has, says] = [valueOf(change, change.after), change.task.says].map(short);
    if (change.kind === 'text') return `- The task says “${says}”, and the change has “${has}” (${change.path}).`;
    return `- The change has ${has} (${[subject(change), change.path].filter(Boolean).join(', in ')}), and the task names ${says}.`;
  });
  if (changes.length > namedInNote) lines.push(`- And ${plural(changes.length - namedInNote, 'more difference')}, listed on the page of this Work Item.`);
  return `This is not what the task says:\n${lines.join('\n')}\nMake it what the task says, or explain why it has to be different.`;
}
