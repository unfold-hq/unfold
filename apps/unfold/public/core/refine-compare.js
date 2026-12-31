import { count as number, plural } from './format.js';
import { alike } from './refine-scope.js';

const minutes = seconds => Math.max(1, Math.round(seconds / 60));
const amountRead = { read: 'Material of this size', write: 'Stories for a prototype of this size' };
/** How long a reader took before to read or write about as much, as a sentence. Empty when that never happened here. */
export function tookText(kind, reader) {
  const took = reader?.took?.[kind];
  if (!took) return '';
  const [least, most] = [minutes(took.least), minutes(took.most)];
  return `${amountRead[kind]} took ${least === most ? plural(least, 'minute') : `${number(least)} to ${number(most)} minutes`} ${took.times === 1 ? 'the last time' : `the last ${took.times} times`}.`;
}
/** The model that reads this material: the one that did, the one a person chose on the page, or the only one there is. */
export const readerFor = ({ refinement, readers = [], reader = '' }) => readers.find(({ name }) => name === (reader || refinement.reader)) ?? (readers.length === 1 ? readers[0] : undefined);

/** Whether a person still has to say which model reads the material. With several models Unfold picks none, because the choice decides where the material goes. */
export const readerMissing = ({ refinement, readers = [], reader = '' }) => readers.length > 1 && !refinement.readAt && !readers.some(({ name }) => name === (reader || refinement.reader));

const kinds = [['screens', 'Screens'], ['hidden', 'Not on any screen'], ['setAside', 'Set aside'], ['questions', 'Questions']];
const saidBy = (run, kind) => kind === 'questions' ? run.questions.map(({ ask }) => ask) : run[kind];

/** What only this run names, by kind. Two entries count as the same when they share half of their words. */
export const onlyIn = (run, runs) => kinds.map(([kind, label]) => ({ label, entries: saidBy(run, kind).filter(entry => !runs.some(other => other.id !== run.id && other.readAt && saidBy(other, kind).some(said => alike(said, entry) >= 0.5))) })).filter(({ entries }) => entries.length);
