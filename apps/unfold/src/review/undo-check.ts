import type { ChangedDiff } from '../link-providers/index.ts';

/**
 * How one file of an undoing change differs from the exact opposite. `untouched` is a file the undone change has and this
 * one leaves alone, `extra` the other way round, `words` a file where the words differ, and `signs` one with the same
 * words and other signs or another order. The lists say, in the words of the code, what this change `keeps` of what was
 * put in, `takes` away besides, does not put back (`misses`) and puts in besides (`adds`).
 */
export type UndoFile = { path: string; kind: 'untouched' | 'extra' | 'words' | 'signs'; keeps: string[]; takes: string[]; misses: string[]; adds: string[] };
export type UndoComparison = { files: UndoFile[]; unread: number };

type Counts = Map<string, number>;
type Net = { words: Counts; signs: Counts; lines: Counts };

/** The heading lines git writes above the changed lines of a file. */
export const diffHeading = /^(--- |\+\+\+ )(a\/|b\/|\/dev\/null)/;
const word = /[\p{L}\p{N}_]+(?:[.,]\p{N}+)*/gu;
const sign = /[^\s\p{L}\p{N}_,;'"`()[\]{}]/gu;
const longestWord = 60;
/** The most words one list of a file holds. */
export const mostWords = 20;

const count = (counts: Counts, key: string, by: number) => { counts.set(key, (counts.get(key) ?? 0) + by); };

/** What a diff brings (above zero) and takes away (below zero), counted by word, by sign and by line. */
function netOf(diff: string): Net {
  const net: Net = { words: new Map(), signs: new Map(), lines: new Map() };
  for (const line of diff.split('\n')) {
    const by = line[0] === '+' ? 1 : line[0] === '-' ? -1 : 0;
    if (!by || diffHeading.test(line)) continue;
    const body = line.slice(1).trim();
    if (body) count(net.lines, body, by);
    for (const [found] of body.matchAll(word)) count(net.words, found, by);
    for (const [found] of body.replace(word, ' ').matchAll(sign)) count(net.signs, found, by);
  }
  return net;
}

const sums = (put: Counts, out: Counts) => [...new Set([...put.keys(), ...out.keys()])].map(key => ({ key, was: put.get(key) ?? 0, left: (put.get(key) ?? 0) + (out.get(key) ?? 0) })).filter(({ left }) => left !== 0);
const some = (counts: Counts) => [...counts.values()].some(value => value !== 0);

function compareFile(path: string, put: string, out: string): UndoFile | null {
  const [one, other] = [netOf(put), netOf(out)];
  if (!sums(one.lines, other.lines).length) return null;
  const words = sums(one.words, other.words);
  const which = (keep: (was: number, left: number) => boolean) => words.filter(({ was, left }) => keep(was, left)).slice(0, mostWords).map(({ key }) => key.length > longestWord ? `${key.slice(0, longestWord)}…` : key);
  if (words.length) {
    return {
      path, kind: 'words',
      keeps: which((was, left) => was > 0 && left > 0), takes: which((was, left) => left < Math.min(was, 0)),
      misses: which((was, left) => was < 0 && left < 0), adds: which((was, left) => left > Math.max(was, 0)),
    };
  }
  const settled = !sums(one.signs, other.signs).length && (some(one.words) || some(one.signs));
  return settled ? null : { ...emptyLists(), path, kind: 'signs' };
}

const emptyLists = () => ({ keeps: [], takes: [], misses: [], adds: [] });
const before = (file: ChangedDiff) => file.from ?? file.path;

/**
 * Compares a change that has to undo another one (`out`) with that other one (`put`): the files where it is not the
 * exact opposite. It counts words instead of whole lines, because later work may have changed the same line: an undo
 * that keeps the later part of that line is right, and one that brings back the old line is not. `unread` counts the
 * files whose lines the forge did not give.
 */
export function compareUndo(put: readonly ChangedDiff[], out: readonly ChangedDiff[]): UndoComparison {
  const waiting = new Set(out);
  const found: UndoFile[] = [];
  let unread = 0;
  for (const file of put) {
    const answer = [...waiting].find(other => other.path === before(file) && before(other) === file.path) ?? [...waiting].find(other => other.path === file.path || before(other) === file.path);
    if (!answer) { found.push({ ...emptyLists(), path: file.path, kind: 'untouched' }); continue; }
    waiting.delete(answer);
    const renamedBack = file.from !== undefined && answer.path === file.from;
    if (file.diff === null || answer.diff === null || (!file.diff && !answer.diff && !renamedBack)) { unread += 1; continue; }
    const difference = compareFile(answer.path, file.diff, answer.diff);
    if (difference) found.push(difference);
  }
  for (const file of waiting) found.push({ ...emptyLists(), path: file.path, kind: 'extra' });
  return { files: found, unread };
}
