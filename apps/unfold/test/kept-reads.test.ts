import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KeptReads } from '../src/kept-reads.ts';

function counting(answers: () => Promise<string> = async () => 'answer') {
  let reads = 0;
  return { load: () => { reads += 1; return answers(); }, get reads() { return reads; } };
}

test('a kept answer is given again until its time is up', async () => {
  let now = 0;
  const kept = new KeptReads<string>({ keepMs: 1000, clock: () => now });
  const source = counting();
  assert.equal(await kept.read('a', source.load), 'answer');
  now = 999;
  await kept.read('a', source.load);
  assert.equal(source.reads, 1);
  now = 1000;
  await kept.read('a', source.load);
  assert.equal(source.reads, 2);
});

test('reads of one key that overlap share one answer, and another key does not', async () => {
  const kept = new KeptReads<string>({ keepMs: 1000 });
  const source = counting();
  await Promise.all([kept.read('a', source.load), kept.read('a', source.load), kept.read('b', source.load)]);
  assert.equal(source.reads, 2);
});

test('another version, a fresh read and a forgotten one read again', async () => {
  const kept = new KeptReads<string>({ keepMs: 1000 });
  const source = counting();
  await kept.read('a', source.load, { version: '1' });
  await kept.read('a', source.load, { version: '1' });
  assert.equal(source.reads, 1);
  await kept.read('a', source.load, { version: '2' });
  assert.equal(source.reads, 2);
  await kept.read('a', source.load, { version: '2', fresh: true });
  assert.equal(source.reads, 3);
  kept.forget();
  await kept.read('a', source.load, { version: '2' });
  assert.equal(source.reads, 4);
});

test('a read that failed is tried again, and does not take a newer answer with it', async () => {
  const kept = new KeptReads<string>({ keepMs: 1000 });
  let fail = (_: Error) => {};
  const failing = kept.read('a', () => new Promise<string>((_, reject) => { fail = reject; }));
  const source = counting();
  await kept.read('a', source.load, { fresh: true });
  fail(new Error('down'));
  await assert.rejects(failing, /down/);
  await kept.read('a', source.load);
  assert.equal(source.reads, 1);
});

test('the oldest answer goes once more keys are read than it keeps', async () => {
  const kept = new KeptReads<string>({ keepMs: 1000, most: 2 });
  const source = counting();
  for (const key of ['a', 'b', 'c', 'c', 'b']) await kept.read(key, source.load);
  assert.equal(source.reads, 3);
  await kept.read('a', source.load);
  assert.equal(source.reads, 4);
});
