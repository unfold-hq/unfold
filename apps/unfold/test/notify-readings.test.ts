import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workNote } from '../public/screens/refine/steps.js';
import { NtfyChannel, type Transport } from '../src/notify/channels.ts';
import { Notifications } from '../src/notify/service.ts';
import { notificationSettings } from '../src/notify/settings.ts';
import { NotifyStore } from '../src/notify/store.ts';
import { RefinementDesk } from '../src/refinement/desk.ts';
import { StructuredModel } from '../src/refinement/model.ts';
import { RefinementStore } from '../src/refinement/store.ts';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';
import { modelStandIn, plannerAnswers } from './refiner-stand-in.ts';

process.env.UNFOLD_REFINER_TEST_KEY = randomBytes(12).toString('hex');
const sam: User = { id: 'u-sam', name: 'Sam', role: 'operator' };
const noor: User = { id: 'u-noor', name: 'Noor', role: 'operator' };
const minute = 60_000;
const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org/' } });

async function office(t: TestContext) {
  const dataDir = await mkdtemp(join(tmpdir(), 'unfold-readings-'));
  const standIn = await modelStandIn();
  const store = new Store(join(dataDir, 'unfold.sqlite'));
  for (const user of [sam, noor]) store.addUser({ ...user, passwordHash: 'unused' });
  const clock = { now: Date.parse('2028-02-01T09:00:00Z') };
  const reached = new Map([[sam.id, ['default']], [noor.id, ['default']]]);
  const refinements = new RefinementStore(store.db);
  const open = () => new RefinementDesk({
    store: refinements, now: () => new Date(clock.now).toISOString(), reach: { reachedTenants: user => reached.get(user.id)!, mayEdit: () => true, project: () => ({ tenant: 'default', name: '', text: '' }), projectText: () => '' },
    readers: [{ name: 'Own', goesTo: '', readChars: 100_000, parallel: 1, model: new StructuredModel({ baseUrl: standIn.url, keyEnv: 'UNFOLD_REFINER_TEST_KEY', model: 'own-model', readChars: 100_000, outputTokens: 4000, timeoutSeconds: 30, parallel: 1 }) }],
  });
  const desk = open();
  const sent: { topic: string; title: string; message: string; click: string; priority: number }[] = [];
  const cleared: string[] = [];
  const transport: Transport = async (url, _headers, body) => { if (url.pathname.endsWith('/clear')) cleared.push(url.pathname); else sent.push(JSON.parse(body.toString())); return { status: 200 }; };
  const notify = new Notifications(store, { settings, baseUrl: 'https://unfold.example.org', clock: () => clock.now, canRead: () => false, readings: desk, channels: [new NtfyChannel(new NotifyStore(store), settings.ntfy, transport, {})] });
  t.after(async () => { notify.stop(); store.close(); await standIn.close(); await rm(dataDir, { recursive: true, force: true }); });
  const topics = new Map<string, string>();
  const choose = async (user: User, choice: object = {}) => {
    const { body } = await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers: [], quietHours: null, ...choice })) as { body: any };
    topics.set(body.channels[0].topic, user.name);
  };
  const after = async (ms: number) => { clock.now += ms; sent.length = 0; await notify.tick(); return sent.map(notice => [topics.get(notice.topic), notice.title, notice.message]); };
  const handedIn = async (name = 'Planner') => {
    const { id } = desk.create(sam, { name });
    await desk.addFile(sam, id, 'Visits.tsx', 'prototype', async () => Buffer.from('export const Visits = () => <h1>All visits of today</h1>;'));
    return id;
  };
  const read = async (user: User, id: string) => { desk.read(user, id); await desk.settled(id); };
  const write = async (user: User, id: string) => { desk.write(user, id); await desk.settled(id); };
  return { standIn, refinements, reached, open, desk, sent, cleared, choose, after, handedIn, read, write, clock };
}

test('whoever had a prototype read or its Stories written hears that it is done when they are not looking', async t => {
  const { desk, sent, choose, after, handedIn, read, write } = await office(t);
  await choose(sam);
  await choose(noor);
  const id = await handedIn();
  await read(sam, id);
  assert.deepEqual(await after(10_000), [], 'a page in view shows it by then');
  assert.deepEqual(await after(15_000), [['Sam', 'Your prototype is read', 'Planner · 2 questions for you']], 'nobody else is told');
  assert.deepEqual([sent[0].click, sent[0].priority], [`https://unfold.example.org/#refine/${id}/questions`, 3], 'it does not wake the screen');
  assert.deepEqual(await after(minute), [], 'once');

  await write(noor, id);
  const { stories, epics } = desk.shown(noor, id).refinement;
  assert.deepEqual(await after(minute), [['Noor', 'Your Stories are written', `Planner · ${stories.length} Stories in ${epics.length} Epics`]]);
  assert.equal(sent[0].click, `https://unfold.example.org/#refine/${id}/stories`);
});

test('nobody is told what they saw, and a notice they did not need any more is taken back', async t => {
  const { desk, sent, cleared, choose, after, handedIn, read } = await office(t);
  await choose(sam);
  const seen = await handedIn('Seen');
  assert.equal(desk.shown(sam, seen).followed, false);
  await read(sam, seen);
  assert.deepEqual([desk.shown(sam, seen).followed, desk.shown(noor, seen).followed], [true, false]);
  desk.seen(noor, seen);
  assert.equal(desk.shown(sam, seen).followed, true, 'a colleague who looks says nothing about Sam');
  desk.seen(sam, seen);
  assert.equal(desk.shown(sam, seen).followed, false);
  assert.deepEqual(await after(minute), []);

  const later = await handedIn('Later');
  await read(sam, later);
  assert.equal((await after(minute)).length, 1);
  assert.deepEqual(cleared, []);
  desk.seen(sam, later);
  await after(minute);
  assert.equal(cleared.length, 1);
  assert.deepEqual(sent, []);
});

test('a model that could not finish is told as such, and what a person stopped themselves is not', async t => {
  const { standIn, refinements, open, desk, sent, choose, after, handedIn, read, clock } = await office(t);
  await choose(sam);
  const failing = await handedIn('Failing');
  standIn.answers.essence = () => 'no JSON';
  await read(sam, failing);
  assert.deepEqual(await after(minute), [['Sam', 'Reading your prototype stopped', 'Failing · What was done is kept']]);
  assert.equal(sent[0].click, `https://unfold.example.org/#refine/${failing}/questions`);

  const stopped = await handedIn('Stopped');
  let asked = () => {};
  const reading = new Promise<void>(resolve => { asked = resolve; });
  standIn.answers.essence = () => { asked(); return new Promise(() => {}); };
  desk.read(sam, stopped);
  await reading;
  assert.equal(desk.shown(sam, stopped).followed, true);
  await desk.stop(sam, stopped);
  assert.equal(desk.shown(sam, stopped).followed, false);
  assert.deepEqual(await after(minute), []);

  standIn.answers.essence = plannerAnswers.essence;
  const cut = await handedIn('Cut off');
  await read(sam, cut);
  desk.seen(sam, cut);
  const work = { kind: 'read' as const, startedAt: new Date(clock.now).toISOString(), done: 0, of: 1, step: 'context' as const, latest: '', storyId: '' };
  refinements.follow(cut, sam.id, 'read');
  refinements.save({ ...refinements.get(cut)!, work });
  const next = open();
  next.resume();
  await next.settled(cut);
  assert.deepEqual(await after(minute), [['Sam', 'Your prototype is read', 'Cut off · 2 questions for you']], 'a restart in between changes nothing for them');

  refinements.follow(cut, sam.id, 'read');
  refinements.save({ ...refinements.get(cut)!, work: { ...work, restarts: 3 } });
  open().resume();
  assert.deepEqual(await after(minute), [['Sam', 'Reading your prototype stopped', 'Cut off · What was done is kept']], 'Unfold restarted too often to go on');
});

test('their choice, their reach and the end of the prototype hold for this notice too', async t => {
  const { desk, reached, choose, after, handedIn, read, write } = await office(t);
  await choose(sam, { handedOff: false });
  const id = await handedIn();
  await read(sam, id);
  assert.deepEqual(await after(minute), [], 'they turned notices about what they started off');
  await choose(sam);
  reached.set(sam.id, []);
  assert.deepEqual(await after(minute), [], 'they may no longer see it');
  reached.set(sam.id, ['default']);
  assert.equal((await after(minute)).length, 1);

  await write(sam, id);
  await desk.remove(sam, id);
  assert.deepEqual(await after(minute), []);

  await choose(sam, { quietHours: { start: '09:00', end: '12:00', timeZone: 'UTC' } });
  const [quiet, looked] = [await handedIn('Quiet'), await handedIn('Looked at')];
  await read(sam, quiet);
  await read(sam, looked);
  assert.deepEqual(await after(minute), []);
  desk.seen(sam, looked);
  assert.deepEqual(await after(180 * minute), [['Sam', 'Your prototype is read', 'Quiet · 2 questions for you']], 'what they saw meanwhile is not sent when their quiet hours end');
});

test('beside the wait stands how a person hears that it is done, and how to turn that on', () => {
  const work = (kind: string) => ({ kind, step: 'context', startedAt: '2028-02-01T09:00:00Z', done: 0, of: 1, latest: '', storyId: '' });
  const page = (telling: string, kind = 'read') => ({ refinement: { id: 'rf-1', name: 'Planner', language: 'en', reader: 'Own', model: '', work: work(kind) }, readers: [{ name: 'Own', goesTo: '' }], mayEdit: true, telling });
  assert.match(workNote(page('told')), /You need not wait here: you get a message when it is done\./);
  assert.doesNotMatch(workNote(page('told')), /data-action="refine-tell/);
  assert.match(workNote(page('push')), /the model goes on when you close this page\..*data-action="refine-tell".*Tell me when it is done/s);
  assert.match(workNote(page('silent')), /the model goes on when you close this page\. Messages to you do not arrive now\..*data-action="refine-tell-settings"/s);
  assert.match(workNote(page('settings')), /data-action="refine-tell-settings".*Choose how to be told/s);
  assert.match(workNote(page('refused')), /This browser cannot get messages now\..*data-action="refine-tell-settings"/s);
  assert.doesNotMatch(workNote(page('')), /data-action="refine-tell/);
  assert.doesNotMatch(workNote(page('push', 'revise')), /data-action="refine-tell/, 'one Story takes less than a minute');
});
