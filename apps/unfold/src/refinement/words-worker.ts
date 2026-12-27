import { parentPort, workerData } from 'node:worker_threads';
import dictionary from 'dictionary-nl';
import nspell from 'nspell';
import { wrongDutch } from './dutch.ts';

const { material, texts } = workerData as { material: string[]; texts: string[] };
const spelling = nspell(dictionary);

/** Whether the dictionary marks a word with a flag `base` fits, or makes it from a word with a flag `form` fits, such as a plural. It writes "ij" as one letter. */
function kind(base: RegExp, form: RegExp): (word: string) => boolean {
  const endings = Object.entries(spelling.rules).filter(([flag]) => form.test(flag)).flatMap(([flag, { entries }]) => entries.filter(({ add }) => add).map(({ add, remove, match }) => ({ flag, add, was: remove ? remove.source.replace(/\$$/, '') : '', match })));
  return word => {
    const written = word.replaceAll('ij', 'ĳ');
    return Boolean(spelling.data[written]?.some(flag => base.test(flag))) || endings.some(({ flag, add, was, match }) => {
      const stem = written.slice(0, -add.length) + was;
      return written.endsWith(add) && Boolean(spelling.data[stem]?.includes(flag)) && (!match || match.test(stem));
    });
  };
}

const isNoun = kind(/^(?:Z[^m]|Y|Cc)/, /^[ZY]/), isVerb = kind(/^[VP]/, /^V/);
parentPort!.postMessage(texts.map(wrongDutch({ correct: word => spelling.correct(word), isNoun, isVerb }, material)));
