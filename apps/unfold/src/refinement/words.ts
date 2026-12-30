import { Worker } from 'node:worker_threads';

const waitMs = 20_000;
const mostChars = 4_000_000;
let last: Promise<unknown> = Promise.resolve();

function look(material: string[], texts: string[]): Promise<string[][]> {
  return new Promise(resolve => {
    const nothing = texts.map(() => []);
    const worker = new Worker(new URL('./words-worker.ts', import.meta.url), { workerData: { material, texts }, env: {}, resourceLimits: { maxOldGenerationSizeMb: 256 }, stdout: true, stderr: true });
    const end = (found: string[][]) => { clearTimeout(timer); resolve(found); void worker.terminate(); };
    const timer = setTimeout(() => end(nothing), waitMs);
    worker.once('message', end);
    worker.once('error', () => end(nothing));
    worker.once('exit', () => end(nothing));
  });
}

/**
 * The words in each Dutch text that do not exist and that `material`, the client's own words, does not hold either. The dictionary takes about
 * 100 MB while it is open, so it opens in a thread of its own, one at a time, and closes afterwards. Nothing is found when that fails.
 */
export function wrongWords(material: readonly string[], texts: readonly string[]): Promise<string[][]> {
  let room = mostChars;
  const kept = material.map(text => { const part = text.slice(0, room); room -= part.length; return part; });
  const found = last.then(() => look(kept, [...texts]));
  last = found;
  return found;
}
