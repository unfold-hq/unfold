import { parentPort, workerData } from 'node:worker_threads';
import dictionary from 'dictionary-nl';
import nspell from 'nspell';
import { wrongDutch } from './dutch.ts';

const { material, texts } = workerData as { material: string[]; texts: string[] };
const spelling = nspell(dictionary);
parentPort!.postMessage(texts.map(wrongDutch(word => spelling.correct(word), material)));
