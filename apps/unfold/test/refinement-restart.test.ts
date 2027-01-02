import test from 'node:test';
import assert from 'node:assert/strict';
import { StructuredModel } from '../src/refinement/model.ts';
import { RefinementDesk } from '../src/refinement/desk.ts';
import { RefinementStore } from '../src/refinement/store.ts';
import type { Refinement } from '../src/refinement/types.ts';
import type { User } from '../src/types.ts';
import { storiesMarkdown } from '../public/core/refine-exports.js';
import { application, login, request } from './api-support.ts';
import { plannerAnswers } from './refiner-stand-in.ts';
import { zipOf, planner, settings, agency, written } from './refinement-support.ts';

test('work that a restart cut off three times, or that changed Stories, stays stopped and asks the model nothing', async t => {
  const { app, id, model } = await written(t);
  const store = new RefinementStore(app.app.store.db);
  const before = model.asked.length;
  for (const cut of [{ kind: 'write', restarts: 3 }, { kind: 'revise' }] as const) {
    store.save({ ...store.get(id)!, failure: null, work: { startedAt: '2026-01-01T00:00:00Z', done: 1, of: 2, step: 'write', latest: '', storyId: '', ...cut } });
    new RefinementDesk({ store, reach: { reachedTenants: () => ['default'], mayEdit: () => true, project: () => ({ tenant: 'default', name: '', text: '' }), projectText: () => '' }, readers: [{ name: 'stand-in', goesTo: '', readChars: 1000, parallel: 1, model: new StructuredModel(settings(model.url)) }] }).resume();
    const left = store.get(id)!;
    assert.equal(left.work, null);
    assert.equal(left.failure?.code, 'interrupted');
  }
  assert.equal(model.asked.length, before);
});

test('writing that a restart cut off goes on with the Epics that were not written', async t => {
  const { app, id, model } = await written(t);
  const store = new RefinementStore(app.app.store.db);
  const whole = store.get(id)!;
  const { epicId } = whole.stories.at(-1)!;
  store.save({ ...whole, joined: false, stories: whole.stories.map(story => story.epicId === epicId ? { ...story, written: false, acceptance: [] } : story), work: { kind: 'write', startedAt: '2026-01-01T00:00:00Z', done: 1, of: 2, step: 'write', latest: '', storyId: '' } });
  model.asked.length = 0;
  const desk = new RefinementDesk({ store, reach: { reachedTenants: () => ['default'], mayEdit: () => true, project: () => ({ tenant: 'default', name: '', text: '' }), projectText: () => '' }, readers: [{ name: 'stand-in', goesTo: '', readChars: 100_000, parallel: 1, model: new StructuredModel(settings(model.url)) }] });
  desk.resume();
  assert.equal(store.get(id)!.work?.restarts, 1);
  await desk.settled(id);
  const done = store.get(id)!;
  assert.deepEqual([done.work, done.failure, done.joined, done.stories.length], [null, null, true, whole.stories.length]);
  assert.ok(done.stories.every(story => story.written));
  assert.ok(!model.asked.some(({ name }) => name === 'outline'));
  assert.equal(model.asked.filter(({ name }) => name === 'stories').length, 1);
});

test('a reading that a restart cut off goes on by itself and asks only about the rest, and one a person stopped waits', async t => {
  const { app, model } = await agency(t);
  const store = new RefinementStore(app.app.store.db);
  const user = { id: 'u-1', name: 'Sam', role: 'operator' } as User;
  const started = () => new RefinementDesk({ store, reach: { reachedTenants: () => ['default'], mayEdit: () => true, project: () => ({ tenant: 'default', name: '', text: '' }), projectText: () => '' }, readers: [{ name: 'stand-in', goesTo: '', readChars: 100_000, parallel: 1, model: new StructuredModel(settings(model.url)) }] });
  const before = started();
  const { id } = before.create(user, { name: 'Planner' });
  for (const [name, content] of [['planner.zip', zipOf(planner)], ['first.txt', Buffer.from('Anna: the hours go to the ledger every night.')], ['second.txt', Buffer.from('Sam: the ledger is somebody else’s.')]] as const) await before.addFile(user, id, name, name === 'planner.zip' ? 'prototype' : 'context', async () => content);
  const { lines } = model.answers;
  model.answers.lines = asked => asked.text.includes('second.txt') ? new Promise(() => {}) : lines(asked);
  const cut = async (desk: RefinementDesk, end: () => unknown) => {
    desk.read(user, id);
    while (store.get(id)!.work?.done !== 1 || !model.asked.some(({ name, text }) => name === 'lines' && text.includes('second.txt'))) await new Promise(resolve => setTimeout(resolve, 10));
    await end();
    await desk.settled(id);
    model.asked.length = 0;
  };
  const asked = async (go: (desk: RefinementDesk) => unknown) => {
    const desk = started();
    go(desk);
    await desk.settled(id);
    assert.equal(store.get(id)!.failure, null);
    return model.asked.splice(0).filter(({ name }) => name === 'lines').map(({ text }) => /\w+\.txt/.exec(text)![0]);
  };

  await cut(before, () => before.stop(user, id));
  const { failure, work } = store.get(id)!;
  assert.deepEqual([work, failure?.code, failure?.kept], [null, 'stopped', 1]);
  assert.match(failure!.message, /^You stopped this\. The model had read 1 of 3 parts/);
  started().resume();
  assert.equal(store.get(id)!.work, null);
  assert.equal(model.asked.length, 0);

  const next = started();
  await cut(next, () => next.close());
  assert.equal(store.get(id)!.failure, null);
  assert.equal(store.get(id)!.work?.kind, 'read');
  model.answers.lines = lines;
  assert.deepEqual(await asked(desk => desk.resume()), ['second.txt']);
  assert.equal(store.get(id)!.stage, 'questions');
  assert.deepEqual(await asked(desk => desk.read(user, id)), ['first.txt', 'second.txt']);
});

test('what a Story uses and nobody fills in is added, only when that Story really uses it', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: { acceptance: string[] }[] }; for (const { acceptance } of stories) acceptance.push('The travel zone counts in the total, as st-1 says'); return { stories }; };
  const entry = { takes: 'screen', usedBy: 'st-2', words: 'travel zone counts in the total', epic: 'e-1', kind: 'crud' };
  model.answers.joining = () => ({ missing: [
    { ...entry, data: 'Travel zone', story: 'st-1', title: 'Visits', check: 'The technician chooses the travel zone on the visit' },
    { ...entry, data: 'Used parts (st-2 and h-1, no screen has them)', story: '', title: 'Parts: choose what was used', check: 'The technician finds a part by its name (q-1)' },
    { ...entry, data: 'Year of building', takes: 'field', story: '', title: 'Year: write it down', check: 'The technician types the year of building' },
    { ...entry, data: 'Shoe size', story: 'st-1', title: 'Visits', words: 'the shoe size is printed', check: 'Somebody types a shoe size' },
  ] });
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id);
  assert.equal(refinement.failure, null);
  const [visits, parts, ledger] = refinement.stories;
  assert.deepEqual([visits.id, parts.title === '', ledger.id, refinement.stories.length], ['st-1', false, 'st-2', 3]);
  assert(visits.acceptance.includes('The technician chooses the travel zone on the visit'));
  assert.deepEqual([visits.fills, parts.fills], [[{ what: 'Travel zone', usedBy: 'st-2' }], [{ what: 'Used parts (no screen has them)', usedBy: 'st-2' }]], 'without the ids the model was given');
  assert.equal(parts.written, true);
  assert(ledger.acceptance.includes('The technician types the year of building'), 'one field is no Story of its own');
  assert.match(model.asked.filter(({ name }) => name === 'stories').at(-1)!.text, /Another Story counts on it, and nobody could fill it in yet: Used parts.*The technician finds a part by its name$/m);
  assert.doesNotMatch(JSON.stringify(refinement), /shoe size/i);
  assert.equal((await call('POST', `/${id}/write`, {})).status, 409);

  const text = storiesMarkdown(refinement);
  assert.match(text, /as “.*Visits: list of today”/);
  assert.doesNotMatch(text, /\bst-\d/);
});

test('work that a Story leaves to another one gets a Story of its own, also when the model copies the label in front of that line', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, setAside: [{ what: 'Route on a map', why: 'For later', evidence: [] }] });
  await call('POST', `/${id}/read`);
  await rested(id);
  const letter = 'The letter to the customer goes out from another Story', route = 'The route on a map is not made here';
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: { outOfScope: string[] }[] }; for (const { outOfScope } of stories) outOfScope.push(letter, route); return { stories }; };
  const entry = { takes: 'screen', usedBy: 'st-2', story: '', epic: 'e-2', kind: 'external-write' };
  model.answers.joining = () => ({ missing: [
    { ...entry, data: 'Letter to the customer', words: `Not here: ${letter}`, title: 'Letter: tell the customer', check: 'The customer gets the letter' },
    { ...entry, data: 'Password', words: `An empty day says so | Not here: Planning by itself`, title: 'Accounts: choose who gets in', check: 'Somebody new signs in' },
    { ...entry, data: 'Map with the route', words: `- Not here: ${route}`, title: 'Route on a map', check: 'The route is on the map' },
    { ...entry, data: 'Shoe size', words: 'An empty day says so | Not here: The shoe size is printed', title: 'Shoes: note the size', check: 'Somebody types a shoe size' },
    { ...entry, data: 'Message to the planner', words: 'An empty day says so', title: 'Message: tell the planner', check: 'The planner gets a message' },
  ] });
  await call('POST', `/${id}/write`, {});
  const { failure, stories } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.map(({ id, fills = [] }) => [id, fills.map(({ what }) => what)]), [['st-1', []], ['st-2', ['Message to the planner']], ['st-3', ['Letter to the customer']], ['st-4', ['Password']]]);
  assert.equal(stories[1].acceptance.includes('The customer gets the letter'), false, 'a Story that leaves this to another one does not promise it as well');
});

test('a needed point of a Story that is left out gets another place', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  model.answers.outline = async asked => { const { epics } = await plannerAnswers.outline(asked) as { epics: { stories: { title: string }[] }[] }; epics[0].stories[0].title = 'The weather widget'; return { epics }; };
  model.answers.placing = () => ({ points: [{ point: 's-1', story: '', epic: 'e-1', title: 'Visits: list of today', kind: 'crud', worth: 'must' }] });
  await call('POST', `/${id}/write`, {});
  const { stories } = await rested(id);
  assert.deepEqual(stories.map(({ state, covers }) => [state, covers]), [['left_out', ['c-1', 's-1']], ['proposed', ['h-1']], ['proposed', ['s-1']]]);
  assert.match(model.asked.find(({ name }) => name === 'placing')!.text, /Left out, because they are about something that was set aside:\n- The weather widget/);
});

test('a Story that delivers a needed point stays when it only shares words with what was set aside', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, setAside: [{ what: 'Parts from the van in the technician app', why: 'For later', evidence: [] }] });
  await call('POST', `/${id}/read`);
  await rested(id);
  const cut = (title: string, covers: string[]) => ({ title, kind: 'crud', worth: 'must', covers, files: [] });
  model.answers.outline = () => ({ epics: [{ title: 'Work orders', outcome: 'Nobody types it twice', stories: [cut('Work order: detail with hours, parts and what the technician sees', ['s-1']), cut('Work order technician: search parts by name', ['h-1']), cut('Work order: technician takes parts from the van', [])] }] });
  await call('POST', `/${id}/write`, {});
  const { stories } = await rested(id);
  assert.deepEqual(stories.map(({ state }) => state), ['proposed', 'proposed', 'left_out']);
});

test('without a model the material can be collected but not read', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url, 'admin', 'test-admin-password-314159');
  const { id } = (await request(app.url, '/api/refinements', { method: 'POST', cookie, body: { name: 'Planner' } })).body.refinement;
  assert.equal((await request(app.url, `/api/refinements/${id}/notes`, { method: 'POST', cookie, body: { text: 'Something' } })).status, 201);
  const refused = await request(app.url, `/api/refinements/${id}/read`, { method: 'POST', cookie });
  assert.deepEqual([refused.status, refused.body.error.code], [409, 'refiner_off']);
});

test('the demo shows a labelled example and calls no model', async t => {
  const app = await application('demo');
  t.after(() => app.close());
  const { refinements, reads } = (await request(app.url, '/api/refinements')).body;
  assert.equal(reads, false);
  assert.deepEqual(refinements.map((entry: { name: string; example: boolean }) => [entry.name, entry.example]), [['Visit planner (example)', true]]);
  const { refinement } = (await request(app.url, `/api/refinements/${refinements[0].id}`)).body as { refinement: Refinement };
  assert.deepEqual(refinement.use, { calls: 0, inputTokens: 0, outputTokens: 0 });
  for (const { evidence } of [...refinement.stories, ...refinement.essence!.screens, ...refinement.essence!.hidden, ...refinement.essence!.setAside]) for (const { path, quote } of evidence) {
    const { file } = (await request(app.url, `/api/refinements/${refinement.id}/files?${new URLSearchParams({ name: path })}`)).body;
    assert(file.content.includes(quote), quote);
  }
});
