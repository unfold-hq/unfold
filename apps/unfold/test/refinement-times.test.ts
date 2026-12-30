import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { apartFromProgress, tabName } from '../public/core/refine.js';
import { materialPage } from '../public/screens/refine/material.js';
import { questionsPage } from '../public/screens/refine/questions.js';
import { workNote } from '../public/screens/refine/steps.js';
import { wordsOn } from './words-support.mjs';
import { RefinementDesk } from '../src/refinement/desk.ts';
import { StructuredModel } from '../src/refinement/model.ts';
import { RefinementStore } from '../src/refinement/store.ts';
import { tookBefore } from '../src/refinement/times.ts';
import type { Refinement, TimedReader } from '../src/refinement/types.ts';
import type { User } from '../src/types.ts';
import { modelStandIn, plannerAnswers } from './refiner-stand-in.ts';

process.env.UNFOLD_REFINER_TEST_KEY = randomBytes(12).toString('hex');
const minute = 60_000;
const kilobytes = (count: number) => 'We come back to that next week.\n'.repeat(count * 32);
const text = (path: string, origin: 'prototype' | 'context', bytes: number, kind = 'text') => ({ path, origin, kind, bytes });
const holding = (...materials: object[]) => ({ materials, essence: null }) as unknown as Refinement;

test('an earlier time counts only for about as much, and the last three do', () => {
  const now = holding(text('app.tsx', 'prototype', 200_000), text('talk.txt', 'context', 60_000));
  const time = (seconds: number, shown = 200_000, said = 60_000) => ({ seconds, shown, said });
  assert.equal(tookBefore('read', now, []), undefined);
  assert.deepEqual(tookBefore('read', now, [time(470), time(420), time(540), time(9000)]), { least: 420, most: 540, times: 3 });
  assert.deepEqual(tookBefore('read', now, [time(470, 390_000), time(460, 110_000)]), { least: 460, most: 470, times: 2 });
  assert.equal(tookBefore('read', now, [time(470, 410_000), time(470, 90_000), time(470, 200_000, 130_000), time(470, 200_000, 20_000)]), undefined, 'as much prototype with twice the conversations is something else');
  assert.deepEqual(tookBefore('read', holding(text('app.tsx', 'prototype', 200_000)), [time(300, 200_000, 50_000)]), { least: 300, most: 300, times: 1 }, 'a few pages of notes make no difference');
  assert.deepEqual(tookBefore('read', holding(text('scan.pdf', 'context', 5_000_000, 'pdf')), [time(60, 0, 14_000)]), { least: 60, most: 60, times: 1 }, 'a scan is one question, however large the file is');
  assert.equal(tookBefore('read', holding(), [time(60, 0, 0)]), undefined);
  assert.equal(tookBefore('write', now, [time(60, 0, 0)]), undefined, 'nothing is read yet, so nobody knows how much there is to write');
});

async function office(t: TestContext) {
  const standIn = await modelStandIn();
  t.after(() => standIn.close());
  let clock = Date.parse('2028-02-01T09:00:00Z');
  const takes = { read: 7 * minute, write: 14 * minute };
  standIn.answers.essence = asked => { clock += takes.read; return plannerAnswers.essence(asked); };
  standIn.answers.outline = asked => { clock += takes.write; return plannerAnswers.outline(asked); };
  const store = new RefinementStore(new DatabaseSync(':memory:'));
  const reader = (name: string, model: string) => ({ name, goesTo: '', readChars: 100_000, parallel: 1, model: new StructuredModel({ baseUrl: standIn.url, keyEnv: 'UNFOLD_REFINER_TEST_KEY', model, readChars: 100_000, outputTokens: 4000, timeoutSeconds: 30, parallel: 1 }) });
  const open = () => new RefinementDesk({ store, now: () => new Date(clock).toISOString(), reach: { reachedTenants: () => ['default', 'other'], mayEdit: () => true, project: () => ({ tenant: 'default', name: '', text: '' }), projectText: () => '' }, readers: [reader('Own', 'own-model'), reader('Strong', 'strong-model')] });
  const user = { id: 'u-1', name: 'Sam', role: 'operator' } as User;
  const desk = open();
  const handedIn = async (said: number, tenant = 'default') => {
    const { id } = desk.create(user, { name: 'Planner', tenant });
    await desk.addFile(user, id, 'Visits.tsx', 'prototype', async () => Buffer.from('export const Visits = () => <h1>All visits of today</h1>;'));
    await desk.addText(user, id, { name: 'Talk', text: `Anna: the hours go to the ledger every night.\n${kilobytes(said)}` });
    return id;
  };
  const read = async (id: string, reader = 'Own') => { desk.read(user, id, { reader }); await desk.settled(id); };
  const write = async (id: string) => { desk.write(user, id); await desk.settled(id); };
  const took = (id: string) => Object.fromEntries(desk.shown(user, id).readers.map(({ name, took = {} }) => [name, took]));
  return { standIn, store, open, user, desk, handedIn, read, write, took, takes };
}

test('Unfold remembers how long a whole reading and writing took, by model and Tenant', async t => {
  const { desk, user, handedIn, read, write, took, takes } = await office(t);
  const first = await handedIn(10);
  assert.deepEqual(took(first), { Own: {}, Strong: {} });
  await read(first);
  const once = { least: 420, most: 420, times: 1 };
  assert.deepEqual(took(first), { Own: { read: once }, Strong: {} });
  await write(first);
  const wrote = { least: 840, most: 840, times: 1 };
  assert.deepEqual(took(first), { Own: { read: once, write: wrote }, Strong: {} });

  takes.read = 9 * minute;
  const second = await handedIn(12);
  assert.deepEqual(took(second), { Own: { read: once }, Strong: {} }, 'how much there is to write is known once it is read');
  await read(second);
  assert.deepEqual(took(second), { Own: { read: { least: 420, most: 540, times: 2 }, write: wrote }, Strong: {} });
  assert.deepEqual(took(await handedIn(80)), { Own: {}, Strong: {} }, 'much more was said about this one');
  assert.deepEqual(took(await handedIn(10, 'other')), { Own: {}, Strong: {} }, 'another Tenant has times of its own');

  await desk.remove(user, first);
  assert.deepEqual(took(second).Own.read, { least: 540, most: 540, times: 1 });
});

test('work that was stopped or cut off and went on later does not count as a whole one', async t => {
  const { standIn, store, open, desk, user, handedIn, read, write, took } = await office(t);
  const id = await handedIn(10);
  const { essence } = standIn.answers;
  standIn.answers.essence = () => 'no JSON';
  await read(id);
  assert.equal(store.get(id)!.failure?.kind, 'read');
  standIn.answers.essence = essence;
  await read(id);
  assert.equal(store.get(id)!.failure, null);
  assert.deepEqual(took(id).Own, {}, 'the first time it read a part of it');

  const { stories } = standIn.answers;
  standIn.answers.stories = () => 'no JSON';
  await write(id);
  assert.equal(store.get(id)!.failure?.kind, 'write');
  standIn.answers.stories = stories;
  await write(id);
  assert(store.get(id)!.stories.every(story => story.written));
  assert.deepEqual(took(id).Own, {});

  store.save({ ...store.get(id)!, work: { kind: 'read', startedAt: '2028-02-01T09:00:00Z', done: 0, of: 1, step: 'context', latest: '', storyId: '' } });
  const next = open();
  next.resume();
  await next.settled(id);
  assert.equal(store.get(id)!.work, null);
  assert.deepEqual(took(id).Own, {});
  desk.read(user, id, { reader: 'Own' });
  await desk.settled(id);
  assert.deepEqual(took(id).Own.read?.times, 1);
});

const essence = { purpose: 'Planners see every visit', people: [], core: [], screens: [{ id: 's-1', name: 'Visits', does: 'Shows them', evidence: [] }], hidden: [], setAside: [] };
const refinement = { id: 'rf-1', name: 'Planner', client: '', language: 'en', languageFrom: '', brief: '', projectId: '', reader: '', model: '', readAt: '', work: null, failure: null, materials: [{ path: 'Visits.tsx', origin: 'prototype', kind: 'text', bytes: 40, addedAt: '' }], skipped: [], unread: [], facts: [], essence: null, questions: [], epics: [], stories: [], use: { calls: 0, inputTokens: 0, outputTokens: 0 } };
const own: TimedReader = { name: 'Own', goesTo: 'Our own server', took: { read: { least: 420, most: 540, times: 3 }, write: { least: 850, most: 850, times: 1 } } };
const strong: TimedReader = { name: 'Strong', goesTo: 'A cloud model' };
const page = (more: object = {}, readers = [own]) => ({ refinement: { ...refinement, ...more }, readers, runs: [], reader: '', mayEdit: true, reads: true, projects: [], sending: '', open: new Set<string>() });

test('before a person has it read or written, the page says how long that took before', () => {
  assert.match(materialPage(page()), /It writes in English\. Material of this size took 7 to 9 minutes the last 3 times\.</);
  assert.match(materialPage(page({ readAt: '2028-02-01T09:00:00Z', reader: 'Own' })), /Reading again replaces the questions and the stories\. Material of this size took 7 to 9 minutes the last 3 times\.</);
  assert.doesNotMatch(materialPage(page({}, [strong])), /took/);
  assert.match(questionsPage(page({ readAt: '2028-02-01T09:00:00Z', reader: 'Own', essence })), /Every question is settled<[^]*Stories for a prototype of this size took 14 minutes the last time\.</);

  const choice = materialPage(page({}, [own, strong]));
  assert.match(wordsOn(choice), /Own Our own server Material of this size took 7 to 9 minutes the last 3 times\. Strong A cloud model/);
  assert.equal(choice.match(/Material of this size/g)?.length, 1, 'said beside the model, not once more beside the button');
});

test('while the model works, the page says that nobody has to stay, and the tab what it does', () => {
  const work = (kind: string) => ({ kind, step: kind === 'read' ? 'context' : 'divide', startedAt: '2028-02-01T09:00:00Z', done: 0, of: 1, latest: '', storyId: '' });
  const busy = (kind: string, readers = [own]) => page({ reader: 'Own', work: work(kind) }, readers);
  assert.match(wordsOn(workNote(busy('read'))), /Material of this size took 7 to 9 minutes the last 3 times\. You need not wait here: the model goes on when you close this page\./);
  assert.match(wordsOn(workNote(busy('write'))), /Stories for a prototype of this size took 14 minutes the last time\. You need not wait here/);
  assert.doesNotMatch(workNote(busy('read', [strong])), /took/);
  assert.doesNotMatch(workNote(busy('revise')), /You need not wait/, 'one Story takes less than a minute');

  assert.deepEqual(['read', 'write', 'wish'].map(kind => tabName(busy(kind).refinement, 'Ready')), ['Reading · Planner', 'Writing · Planner', 'Working · Planner']);
  assert.deepEqual([tabName(refinement), tabName(refinement, 'Ready')], ['Planner', 'Ready · Planner']);
});

test('while the model gets further, only the note about its work is drawn again', () => {
  const work = { kind: 'write', step: 'write', startedAt: '2028-02-01T09:00:00Z', done: 1, of: 10, latest: 'Visits: list of today', trail: ['Hours: to the bookkeeping'], waiting: null, storyId: '' };
  const shown = apartFromProgress({ ...refinement, work });
  assert.equal(apartFromProgress({ ...refinement, updatedAt: '2028-02-01T09:05:00Z', use: { calls: 3, inputTokens: 9, outputTokens: 1 }, work: { ...work, step: 'join', done: 2, latest: 'Visits: give away', trail: ['Visits: list of today'], waiting: { code: 'timeout', until: '2028-02-01T09:06:00Z' }, restarts: 1 } }), shown);
  assert.notEqual(apartFromProgress(refinement), shown, 'the model is done');
  assert.notEqual(apartFromProgress({ ...refinement, work: { ...work, kind: 'wish', storyId: 'w-1' } }), shown, 'it works on something else');
  assert.notEqual(apartFromProgress({ ...refinement, stories: [{ id: 'st-1' }], work }), shown, 'there is a Story to read');
});
