import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { hashPassword } from '../src/auth.ts';
import { unpackMaterial } from '../src/refinement/files.ts';
import { pdfText } from '../src/refinement/pdf.ts';
import { languageOf } from '../src/refinement/language.ts';
import { isGrounded, blankStory, byNumber, excerpt, isRewrite, numberedSentences, pointsOfPart, putRight, Refiner, type RefinerSettings, withoutIds } from '../src/refinement/refiner.ts';
import { isWrongAddress, pagePaths } from '../src/refinement/pages.ts';
import { foreignTo, spotsIn } from '../src/refinement/letters.ts';
import { goesRound, loggedReason, StructuredModel, type StructuredAnswer, repeatsItself } from '../src/refinement/model.ts';
import { RefinementDesk } from '../src/refinement/desk.ts';
import { RefinementStore } from '../src/refinement/store.ts';
import { sheetOf } from '../src/refinement/sheet.ts';
import type { Refinement, Story, StorySheet } from '../src/refinement/types.ts';
import type { AppConfig, User } from '../src/types.ts';
import { differences, pairNews, readyStories } from '../public/core/refine.js';
import { changedLines, corrected } from '../public/core/refine-changes.js';
import { onlyIn } from '../public/core/refine-compare.js';
import { storiesMarkdown } from '../public/core/refine-exports.js';
import { packFiles } from '../public/core/refine-files.js';
import { comparePage } from '../public/screens/refine/compare.js';
import { storyForm, summaryForm } from '../public/screens/refine/dialogs.js';
import { materialPage } from '../public/screens/refine/material.js';
import { questionsPage } from '../public/screens/refine/questions.js';
import { workNote } from '../public/screens/refine/steps.js';
import { wordsOn } from './words-support.mjs';
import { storiesPage } from '../public/screens/refine/stories.js';
import { refinerSettings } from '../src/config.ts';
import { knownSecrets } from '../src/redaction.ts';
import { wrongDutch } from '../src/refinement/dutch.ts';
import { partsOfSentence, partsText, placesIn, storiesText, storySentence } from '../src/refinement/prompts.ts';
import { wrongWords } from '../src/refinement/words.ts';
import { alike, asideTogether, calledShort, corePoints, gaps, pointsToDeliver, titled, withoutCircles } from '../public/core/refine-scope.js';
import { application, login, request } from './api-support.ts';
import { modelStandIn, plannerAnswers, sentencesSaying, versionsIn, writtenAgain } from './refiner-stand-in.ts';

const text = (value: string) => new TextEncoder().encode(value);
const zipOf = (files: Record<string, string>) => Buffer.concat(packFiles(Object.entries(files).map(([path, content]) => ({ path, content: text(content) }))));
const planner = { 'planner/src/pages/Visits.tsx': 'export const Visits = () => <h1>All visits of today</h1>;', 'planner/package.json': '{"name":"planner"}' };
const settings = (baseUrl: string) => ({ baseUrl, keyEnv: 'UNFOLD_REFINER_TEST_KEY', model: 'stand-in', readChars: 100_000, outputTokens: 4000, timeoutSeconds: 30, parallel: 2 });
process.env.UNFOLD_REFINER_TEST_KEY = randomBytes(12).toString('hex');

async function agency(t: TestContext, more: object = {}) {
  const model = await modelStandIn();
  t.after(() => model.close());
  const app = await application('live', config => { config.refiner = { ...settings(model.url), ...more }; });
  t.after(() => app.close());
  const as = async (id: string, role: User['role']) => {
    const password = randomBytes(24).toString('hex');
    app.app.store.addUser({ id, name: id, role, passwordHash: await hashPassword(password) });
    const { cookie } = await login(app.url, id, password);
    const call = async (method: string, path: string, body?: object) => request(app.url, `/api/refinements${path}`, { method, cookie, ...(body ? { body } : {}) });
    const drop = async (id: string, name: string, content: Buffer | string) => {
      const response = await fetch(`${app.url}/api/refinements/${id}/files?${new URLSearchParams({ name })}`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1', 'content-type': 'application/octet-stream' }, body: new Uint8Array(Buffer.from(content)) });
      return { status: response.status, body: await response.json() as { refinement: Refinement } };
    };
    const rested = async (id: string): Promise<Refinement> => {
      for (;;) {
        const { refinement } = (await call('GET', `/${id}`)).body as { refinement: Refinement };
        if (!refinement.work) return refinement;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    };
    return { call, drop, rested };
  };
  return { app, model, operator: await as('po', 'operator'), viewer: await as('guest', 'viewer') };
}

async function written(t: TestContext) {
  const world = await agency(t);
  const { call, drop, rested } = world.operator;
  const { id } = (await call('POST', '', { name: 'Planner', language: 'nl' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  assert.equal((await call('POST', `/${id}/read`)).status, 202);
  await rested(id);
  assert.equal((await call('POST', `/${id}/write`, {})).status, 202);
  return { ...world, id, refinement: await rested(id) };
}

/** The questions that only put words right, which come after any other. */
const mends = new Set(['mending', 'words']);

test('a dropped prototype becomes an essence, questions, and Epics with Stories a person approves', async t => {
  const { operator: { call, rested }, model, id, refinement } = await written(t);
  assert.equal(refinement.failure, null);
  assert.deepEqual(refinement.materials.map(({ path, origin }) => [path, origin]), [['src/pages/Visits.tsx', 'prototype'], ['package.json', 'prototype'], ['conversation.txt', 'context']]);
  assert.deepEqual(refinement.facts.map(fact => fact.evidence), [[{ path: 'conversation.txt', quote: 'Anna: the hours go to the ledger every night.' }]]);
  assert.deepEqual(refinement.epics.map(epic => epic.title), ['Planning', 'Ledger']);
  assert.deepEqual(refinement.stories.map(story => [story.id, story.epicId, story.covers, story.state]), [['st-1', 'e-1', ['c-1', 's-1'], 'proposed'], ['st-2', 'e-2', ['h-1'], 'proposed']]);
  assert(model.asked.every(asked => mends.has(asked.name) || asked.system.includes('Write every text in Dutch')));

  assert.equal((await call('POST', `/${id}/decide`, { stories: ['st-1', 'st-2'], state: 'approved' })).status, 200);
  const sheet = (await call('GET', `/${id}/sheet`)).body as StorySheet;
  assert.deepEqual(sheet.stories.map(story => [story.id, story.tentative]), [['st-1', true], ['st-2', true]], 'the important question is still open');
  assert.equal((await call('POST', `/${id}/read`)).body.error.code, 'refinement_approved');

  await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer: 'A new one' });
  const after = await rested(id);
  assert(after.stories.every(story => story.outdated));
  const busy = await call('POST', `/${id}/refresh`);
  assert.equal(busy.status, 202);
  assert.match(storiesPage({ refinement: busy.body.refinement, mayEdit: true, filter: 'all', reads: true, open: new Set() }), /2 stories rest on an answer that changed[^]*The model is bringing them up to date, 0 of 2 done[^]*Changing now/);
  const fresh = await rested(id);
  assert.deepEqual(fresh.stories.map(story => [story.outdated, story.state, story.version]), [[false, 'proposed', 2], [false, 'proposed', 2]]);
  assert.deepEqual(fresh.stories.map(story => story.lastApproved?.title), after.stories.map(story => story.title));
  assert.match(model.asked.findLast(({ name }) => !mends.has(name))!.text, /answered\): A new one/);
  assert.equal((await call('POST', `/${id}/refresh`)).body.error.code, 'refinement_fresh');
});

test('Unfold keeps only words that are really in the file, and calls a value the client’s only when the client said it', async t => {
  const { refinement } = await written(t);
  const [story] = refinement.stories;
  assert.deepEqual(story.evidence, [{ path: 'src/pages/Visits.tsx', quote: 'All visits of today' }]);
  assert.equal(story.value.basis, 'assumed');
});

test('a change makes a new version that has to be approved again, and nobody overwrites a colleague unseen', async t => {
  const { operator: { call }, id } = await written(t);
  await call('POST', `/${id}/decide`, { stories: ['st-1'], state: 'approved' });
  const { refinement } = (await call('PATCH', `/${id}/stories/st-1`, { size: 'large', version: 1 })).body as { refinement: Refinement };
  assert.deepEqual([refinement.stories[0].size, refinement.stories[0].version, refinement.stories[0].state], ['large', 2, 'proposed']);
  assert.equal((await call('PATCH', `/${id}/stories/st-1`, { size: 'small', version: 1 })).status, 409);
  assert.equal((await call('PATCH', `/${id}/stories/st-1`, { size: 'huge' })).status, 400);
  assert.equal((await call('POST', `/${id}/stories/st-1/work`, { workItemId: '12' })).body.error.code, 'refinement_story_unapproved');
  await call('POST', `/${id}/decide`, { stories: ['st-1'], state: 'approved' });
  assert.equal((await call('POST', `/${id}/stories/st-1/work`, { workItemId: '12' })).body.refinement.stories[0].workItemId, '12');
  const added = (await call('POST', `/${id}/stories`, { epicId: 'e-1', title: 'Visits: print' })).body.refinement as Refinement;
  assert.deepEqual(added.stories.map(story => story.id), ['st-1', 'st-3', 'st-2']);
  assert.equal((await call('POST', `/${id}/decide`, { stories: ['st-3'], state: 'approved' })).body.error.code, 'refinement_story_unfinished');
});

test('viewers read and change nothing, and a refinement of another Tenant does not exist for them', async t => {
  const { viewer, operator, id, app } = await written(t);
  assert.equal((await viewer.call('GET', `/${id}`)).body.mayEdit, false);
  for (const [method, path, body] of [['POST', '', { name: 'x' }], ['PATCH', `/${id}`, { name: 'x' }], ['DELETE', `/${id}`], ['POST', `/${id}/read`], ['POST', `/${id}/write`, {}], ['POST', `/${id}/refresh`], ['POST', `/${id}/stop`], ['POST', `/${id}/assume`], ['POST', `/${id}/decide`, { stories: ['st-1'], state: 'approved' }], ['PATCH', `/${id}/stories/st-1`, { title: 'x' }], ['POST', `/${id}/stories/st-1/revise`, { remark: 'x' }]] as const) assert.equal((await viewer.call(method, path, body)).status, 403, `${method} ${path}`);
  const store = new RefinementStore(app.app.store.db);
  store.save({ ...store.get(id)!, id: 'rf-0123456789ab', tenant: 'elsewhere' });
  assert.equal((await viewer.call('GET', '/rf-0123456789ab')).status, 404);
  assert.deepEqual((await viewer.call('GET', '')).body.refinements.map((entry: { id: string }) => entry.id), [id]);
  assert.equal((await operator.call('DELETE', `/${id}`)).status, 200);
  assert.equal(store.content(id, 'conversation.txt'), undefined);
});

test('a person changes the summary that the offer opens with, and a line that goes leaves the others their number', async t => {
  const { operator: { call, drop, rested }, viewer, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, core: ['The planner sees every visit', 'Nobody types hours twice', 'A technician works without signal'] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const change = (body: object) => call('PATCH', `/${id}/essence`, body);
  await drop(id, 'planner.zip', zipOf(planner));
  assert.equal((await change({ purpose: 'Too early' })).body.error.code, 'refinement_unread');
  await call('POST', `/${id}/read`);
  const read = await rested(id);

  const { status, body } = await change({ purpose: ' The planner runs the day from one list. ', core: [{ id: 'c-2', what: ' ' }, { id: 'c-3', what: 'A technician works in a cellar' }] });
  const { essence } = body.refinement as Refinement;
  assert.deepEqual([status, essence], [200, { ...read.essence, purpose: 'The planner runs the day from one list.', core: ['The planner sees every visit', '', 'A technician works in a cellar'] }]);
  assert.deepEqual(corePoints(essence), [{ id: 'c-1', what: 'The planner sees every visit' }, { id: 'c-3', what: 'A technician works in a cellar' }]);
  assert.deepEqual((await change({ core: [{ id: 'c-1', what: 'The planner sees today' }] })).body.refinement.essence, { ...essence, core: ['The planner sees today', '', 'A technician works in a cellar'] }, 'what is not sent stays');
  for (const [wrong, code] of [[{ purpose: ' ' }, 'refinement_invalid'], [{ core: 'c-1' }, 'refinement_invalid'], [{ core: [{ id: 'c-1' }] }, 'refinement_invalid'], [{ core: [{ id: 'c-2', what: 'Back again' }] }, 'refinement_entry_not_found'], [{ core: [null] }, 'refinement_invalid']] as const) assert.equal((await change(wrong)).body.error.code, code);
  assert.equal((await viewer.call('PATCH', `/${id}/essence`, { purpose: 'Mine' })).status, 403);

  const page = (refinement: Refinement, mayEdit = true) => questionsPage({ refinement, mayEdit, mayStart: true, reads: true, open: new Set() });
  const now = (await call('GET', `/${id}`)).body.refinement as Refinement;
  assert.match(wordsOn(page(now)), /What it is for Edit the summary .* The planner sees today A technician works in a cellar What we do not know yet/);
  assert.match(page(now), /data-action="refine-summary"/);
  assert.doesNotMatch(page(now, false), /refine-summary/);
  assert.deepEqual([...summaryForm(now).matchAll(/<textarea [^>]*name="([^"]+)"/g)].map(([, name]) => name), ['purpose', 'c-1', 'c-3']);

  await call('POST', `/${id}/write`, {});
  await rested(id);
  assert.match(model.asked.find(({ name }) => name === 'outline')!.text, /The planner runs the day from one list\.[^]*- c-1 The planner sees today\n- c-3 A technician works in a cellar\n/);

  let go = () => {};
  const held = new Promise<void>(resolve => { go = resolve; });
  model.answers.essence = async asked => { await held; return plannerAnswers.essence(asked); };
  await call('POST', `/${id}/read`);
  assert.equal((await change({ purpose: 'Lost' })).body.error.code, 'refinement_working', 'a new summary is on its way');
  go();
  await rested(id);
});

test('an Epic that fails keeps the others, and going on writes only what is missing', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  model.answers.stories = asked => /of e-2/.test(asked.text) ? 'no JSON' : plannerAnswers.stories(asked);
  await call('POST', `/${id}/write`, {});
  const half = await rested(id);
  assert.deepEqual(half.stories.map(story => story.written), [true, false]);
  assert.equal(half.failure?.code, 'bad_reply');
  model.answers.stories = plannerAnswers.stories;
  const before = model.asked.length;
  await call('POST', `/${id}/write`, {});
  assert.deepEqual((await rested(id)).stories.map(story => story.written), [true, true]);
  assert.deepEqual(model.asked.slice(before).map(({ name }) => name), ['stories', 'joining', 'ordering']);
});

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

test('a zip leaves out installed packages, generated code and files that may hold a key, and says so', () => {
  const { files, skipped } = unpackMaterial('app.zip', 'prototype', zipOf({ 'app/src/App.tsx': 'export default 1', 'app/node_modules/x/index.js': 'x', 'app/.env': 'KEY=secret', 'app/dist/index.js': 'x', 'app/docs/plan.md': '# Plan', 'app/package-lock.json': '{}' }));
  assert.deepEqual(files.map(({ path, origin }) => [path, origin]), [['src/App.tsx', 'prototype'], ['docs/plan.md', 'context']]);
  assert.deepEqual(skipped.map(({ path }) => path).sort(), ['.env', 'dist/', 'node_modules/', 'package-lock.json']);
  assert.deepEqual(unpackMaterial('app.zip', 'prototype', Buffer.from('not a zip')).files, []);
});

test('a second project whose files have the same names does not overwrite the first, and a newer version does', async t => {
  const { operator: { call, drop } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const other = await drop(id, 'site.zip', zipOf({ 'site/package.json': '{"name":"site"}', 'site/a.ts': '1', 'site/b.ts': '2' }));
  assert.deepEqual(other.body.refinement.materials.map(({ path }) => path), ['src/pages/Visits.tsx', 'package.json', 'site/package.json', 'a.ts', 'b.ts']);
  const newer = await drop(id, 'planner.zip', zipOf({ ...planner, 'planner/package.json': '{"name":"planner","version":"2"}' }));
  assert.equal(newer.body.refinement.materials.length, 5);
});

test('a mail, a long table and a compressed zip are read as text', () => {
  const mail = unpackMaterial('hours.eml', 'context', Buffer.from('Subject: Hours\r\nFrom: a@example.com\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nThe rate is 95 an hour.'));
  assert.match(mail.files[0].content.toString(), /The rate is 95 an hour/);
  const table = unpackMaterial('list.csv', 'context', Buffer.from(`name;kind\n${Array.from({ length: 500 }, (_, at) => `Machine ${at};${at % 2 ? 'boiler' : 'pump'}`).join('\n')}`)).files[0].content.toString();
  assert.match(table, /500 rows/);
  assert(table.length < 6000);
  const name = text('note.md'), content = deflateRawSync(Buffer.from('# Hello'));
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(content.length, 18); local.writeUInt32LE(7, 22); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(content.length, 20); central.writeUInt32LE(7, 24); central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + content.length, 16);
  assert.equal(unpackMaterial('x.zip', 'context', Buffer.concat([local, name, content, central, name, end])).files[0].content.toString(), '# Hello');
});

test('an endpoint that refuses a JSON schema gets the shape in words, and a broken reply is asked for once more', async t => {
  const world = await modelStandIn();
  t.after(() => world.close());
  const model = new StructuredModel(settings(world.url));
  world.refuseSchema = true;
  const heard: string[] = [];
  const question = { name: 'outline', system: 'You divide the work.', parts: [{ text: 'x' }], schema: { type: 'object' } };
  const { value } = await model.ask({ ...question, onText: soFar => heard.push(soFar) });
  assert.equal((value.epics as unknown[]).length, 2);
  assert(heard.length > 1);
  assert.match(world.asked[0].system, /Answer with one JSON object/);
  let times = 0;
  world.answers.outline = asked => (times += 1) === 1 ? 'Sorry, here it is' : plannerAnswers.outline(asked);
  assert.equal((await model.ask(question)).use.inputTokens, 200);
  world.answers.outline = () => 'never';
  await assert.rejects(model.ask(question), { code: 'bad_reply' });
  world.status = 429;
  await assert.rejects(model.ask(question), { code: 'rate_limited' });
  world.status = 400;
  const logged = t.mock.method(console, 'error', () => {});
  await assert.rejects(model.ask(question), { code: 'refused', message: /trying again does not help/ });
  assert.deepEqual(JSON.parse(String(logged.mock.calls[0].arguments[0])), { level: 'error', event: 'refiner.refused', model: model.model, question: 'outline', status: 400, code: 'refused', reason: 'refused' });
});

test('the log says why the gateway refused, without the key and without the material', () => {
  const parts = [{ text: 'Anna said the hours go to the ledger every night, except on Sunday.' }];
  const said = (message: string) => loggedReason(JSON.stringify({ error: { message } }), { parts }, ['the-secret-key']);
  assert.equal(said('temperature is not supported for the-secret-key'), 'temperature is not supported for [redacted]');
  assert.doesNotMatch(said('invalid input: said the hours go to the ledger every night'), /ledger/);
  assert.equal(loggedReason('upstream says no', { parts }, []), 'upstream says no');
  assert.equal(said(`busy for key ${'0a'.repeat(32)} now`), 'busy for key [left out] now');
});

test('the Stories follow the language of what was said, until a person chooses', async t => {
  const text = (value: string) => () => value;
  const dutch = 'De klant wil dat het overzicht niet te vol wordt. Een monteur moet zijn bonnen ook onderweg zien, maar geen prijzen.';
  assert.equal(languageOf([{ path: 'gesprek.txt', origin: 'context', text: text(dutch) }, { path: 'a.html', origin: 'prototype', text: text('<p>The customer and you will have the list when they are there, not every day.</p>') }]), 'nl');
  assert.equal(languageOf([{ path: 'a.html', origin: 'prototype', text: text(`<script>the and you are not</script><p>${dutch}</p>`) }]), 'nl');
  assert.equal(languageOf([{ path: 'a.tsx', origin: 'prototype', text: text('export const x = 1') }]), null);

  const { operator: { call, drop } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner', language: 'en' })).body.refinement;
  await drop(id, 'gesprek.txt', dutch);
  const { language, languageFrom } = (await call('GET', `/${id}`)).body.refinement;
  assert.deepEqual([language, languageFrom], ['nl', 'material']);
  assert.equal((await call('PATCH', `/${id}`, { language: 'fr' })).body.refinement.language, 'fr');
  await drop(id, 'nog-een.txt', dutch);
  assert.equal((await call('GET', `/${id}`)).body.refinement.language, 'fr');
});

const pdfOf = (lines: string[]) => {
  const drawn = lines.length ? `BT /F1 12 Tf 40 700 Td ${lines.map(line => `(${line}) Tj 0 -16 Td`).join(' ')} ET` : '';
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${drawn.length}>>stream\n${drawn}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let written = '%PDF-1.4\n';
  const places = objects.map((object, index) => { const place = written.length; written += `${index + 1} 0 obj${object}endobj\n`; return place; });
  const start = written.length;
  return Buffer.from(`${written}xref\n0 6\n0000000000 65535 f \n${places.map(place => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`);
};

test('a PDF gives its text, and a scan or a broken file gives none', async () => {
  assert.equal(await pdfText(pdfOf(['Work order 31877', 'hours go to the ledger every night'])), 'Work order 31877\nhours go to the ledger every night');
  assert.equal(await pdfText(pdfOf([])), '');
  assert.equal(await pdfText(Buffer.from('%PDF-1.4 broken')), '');
});

test('a model that refuses a PDF gets its text, and only a scan stays unread', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.refuseFiles = true;
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'work-order.pdf', pdfOf(['Work order 31877', 'hours go to the ledger every night']));
  await drop(id, 'scan.pdf', pdfOf([]));
  await call('POST', `/${id}/read`);
  const read = await rested(id);
  assert.equal(read.failure, null);
  assert.deepEqual(read.facts.map(fact => fact.evidence), [[{ path: 'work-order.pdf', quote: 'hours go to the ledger every night' }]]);
  assert.deepEqual(read.unread.map(({ path }) => path), ['scan.pdf']);
  assert.match(read.unread[0].why, /no text to select/);
});

test('questions that say the same become one, few are heavy, and a point stands in one list', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const ask = (text: string, proposal: string) => ({ ask: text, why: 'It decides the screens.', proposal, options: [proposal.toUpperCase(), 'Something else'], weight: 'high', evidence: [] });
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object,
    hidden: [{ what: 'Client portal', why: 'It was named', evidence: [] }, { what: 'Hours to the ledger', why: 'It was said', evidence: [] }], setAside: [{ what: 'The client portal', why: 'It is for later', evidence: [] }],
    questions: [ask('What happens when a technician has no photo app?', 'They add the photo later'), ask('What happens when a technician has no signature app?', 'They add the signature later'), ask('Who may change the price of a visit?', 'Only the lead'), ask('Who may change the time of a visit?', 'Every planner'), ask('Which ledger is it?', 'The one they use now'), ask('Is there an app for the road?', 'No, the browser'), ask('How long are visits kept?', 'Seven years')] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const { questions, essence } = await rested(id);
  assert.equal(questions.length, 6);
  assert.match(questions[0].why, /no signature app\?$/, 'what was put together is still named');
  assert.deepEqual(questions.map(question => question.weight), ['high', 'high', 'high', 'high', 'normal', 'normal']);
  assert.deepEqual(questions[0].options, ['Something else']);
  assert.deepEqual(essence!.hidden.map(entry => entry.what), ['Hours to the ledger']);
  assert.deepEqual(essence!.setAside.map(entry => entry.what), ['The client portal']);
});

test('texts are alike by the words they share', () => {
  assert.equal(alike('Rights per role', 'rights, per role!'), 1);
  assert(alike('Rights per role', 'Rights per region') < 0.6);
  assert.equal(alike('', ''), 0);
});

test('what no Story delivers gets a place, and what still has none is shown', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: ['Hours to the ledger', 'Certificate as a file', 'Work without a connection', 'Surcharge at night'].map(what => ({ what, why: 'It was said', evidence: [] })) });
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: [{ title: 'Visits: list of today', kind: 'crud', worth: 'must', covers: ['s-1 Visits', 'hours to the ledger'], files: [] }] }] });
  model.answers.placing = () => ({ points: [
    { point: 'h-2', story: '', epic: 'e-1', title: 'Certificate: made as a file', kind: 'logic', worth: 'must' },
    { point: 'h-3', story: 'st-1', epic: 'e-1', title: 'Visits: list of today', kind: 'crud', worth: 'must' },
    { point: 's-1', story: '', epic: 'e-1', title: 'Visits once more', kind: 'crud', worth: 'must' },
    { point: 'c-1', story: '', epic: 'e-1', title: 'Visits: give one to a technician', kind: 'crud', worth: 'must' },
  ] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id);
  assert.deepEqual(refinement.stories.map(story => [story.id, story.covers]), [['st-1', ['s-1', 'h-1', 'h-3']], ['st-2', ['h-2']], ['st-3', ['c-1']]], 'a core point without a Story gets one');
  assert.deepEqual(gaps(refinement).map(point => point.what), ['Surcharge at night']);
  assert.deepEqual(gaps({ ...refinement, stories: refinement.stories.slice(0, 1), traced: undefined }).map(point => point.id), ['h-2', 'h-4'], 'Stories made before they named the core are not asked for it');
  const asked = model.asked.find(entry => entry.name === 'placing')!;
  assert.match(asked.text, /Points without a Story:\n- c-1 A planner gives every visit a technician\n- h-2 Certificate as a file\n- h-3 Work without a connection\n- h-4 Surcharge at night/);
  assert.match(model.asked.find(entry => entry.name === 'stories')!.text, /st-1 Visits: list of today\. It delivers: Visits; Hours to the ledger; Work without a connection/);
});

test('a point that an answer leaves out of the first version gets a place outside it, also when it is part of the core', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, core: ['A planner gives every visit a technician', 'A technician does the maintenance'], hidden: ['Maintenance: plan per year', 'Maintenance: parts in the van', 'Hours to the ledger', 'Certificate as a file', 'Surcharge at night'].map(what => ({ what, why: 'It was said', evidence: [] })) });
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: [{ title: 'Visits: list of today', kind: 'crud', worth: 'must', covers: ['c-1', 's-1'], files: [] }] }] });
  const place = (point: string, title: string, leftOutBy = 'none') => ({ point, leftOutBy, story: '', epic: 'e-1', title, kind: 'crud', worth: 'must' });
  model.answers.placing = () => ({ points: [place('c-2', 'Maintenance: a year ahead', 'q-1'), place('h-1', 'Maintenance: a year ahead', 'q-1'), place('h-2', 'Maintenance: a year ahead', 'q-1'), place('h-3', 'Ledger: hours every night'), place('h-4', 'Certificate: made as a file'), place('h-5', 'Rates: surcharge at night')] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const divided = async () => { await call('POST', `/${id}/write`, { again: true }); const refinement = await rested(id); assert.equal(refinement.failure, null); return refinement; };
  const outside = ({ stories }: Refinement) => stories.filter(({ heldBy }) => heldBy).map(({ title, covers, state, heldBy }) => [title, covers, state, heldBy]);
  await call('POST', `/${id}/questions/q-1`, { state: 'assumed' });
  assert(!outside(await divided()).some(([, covers]) => covers!.includes('c-2')), 'what we only assume never leaves the core out');
  await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer: 'The first version is the planning. Maintenance comes a year later.' });
  const refinement = await divided();
  assert.deepEqual(outside(refinement), [['Maintenance: a year ahead', ['c-2', 'h-1', 'h-2'], 'left_out', 'q-1']], 'points of the same work stay together');
  assert.deepEqual(gaps({ ...refinement, traced: true }), []);
  assert.match(model.asked.findLast(({ name }) => name === 'placing')!.text, /Maintenance comes a year later/);
});

test('what of the prototype is in no Story is for a person to add or to leave out, and nothing is left out without a word', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: ['Hours to the ledger', 'Hours to the payroll'].map(what => ({ what, why: 'It was said', evidence: [] })) });
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: [{ title: 'Visits: list of today', kind: 'crud', worth: 'must', covers: ['s-1'], files: [] }, { title: 'Ledger: hours every night', kind: 'crud', worth: 'should', covers: ['h-1'], files: [] }] }] });
  model.answers.placing = () => ({ points: [] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const sheet = async () => (await call('GET', `/${id}/sheet`)).body as StorySheet, missing = async () => (await sheet()).missing.map(point => point.id);
  const aside = async (entry: string, keep: boolean) => (await call('POST', `/${id}/aside/${entry}`, { keep })).body.refinement as Refinement;
  assert.deepEqual(await missing(), ['c-1', 'h-2']);
  assert.equal((await call('POST', `/${id}/aside/c-1`, { keep: false })).status, 404, 'the goal cannot do without the core');
  assert.equal((await call('POST', `/${id}/aside/s-1`, { keep: false })).status, 404, 'a Story delivers this');

  const out = await aside('h-2', false);
  assert.deepEqual(out.essence!.setAside.at(-1), { id: 'x-2', point: 'h-2', what: 'Hours to the payroll', why: '', evidence: [], keep: false, chosenBy: 'po' });
  assert.deepEqual(await missing(), ['c-1']);
  const back = await aside('x-2', true);
  assert.deepEqual([back.essence!.setAside.length, pointsToDeliver(back.essence).map(point => point.id)], [2, ['s-1', 'h-1', 'h-2']], 'it is itself again, once');
  assert.deepEqual([(await aside('h-2', false)).essence!.setAside.length, await missing()], [2, ['c-1']]);
  const page = storiesPage({ refinement: await rested(id), mayEdit: true, mayStart: true, open: new Set(), filter: 'all' });
  assert.match(page, /1 point of the prototype is in no story/);
  assert.doesNotMatch(page, /Leave it out/);

  await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'left_out' });
  assert.deepEqual([await missing(), (await sheet()).leftOut.map(({ title, epic, why }) => [title, epic.title, why])], [['c-1'], [['Ledger: hours every night', 'Planning', '']]], 'what a person left out was not forgotten');
  assert.deepEqual((await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'proposed' })).body.refinement.stories[1].leftOutBy, undefined);
  assert.deepEqual((await sheet()).leftOut, []);

  await call('POST', `/${id}/wishes`, { asideId: 'x-2' });
  await rested(id);
  const taken = (await call('POST', `/${id}/wishes/w-1`, { state: 'taken' })).body.refinement as Refinement;
  assert.deepEqual([taken.stories.at(-2)!.covers, gaps(taken).map(point => point.id)], [['h-2'], ['c-1']], 'a wish about it delivers the point itself');
});

test('a Story that was the same work twice, or about something set aside, is not named as left out', async t => {
  const { operator: { call }, id, app } = await written(t);
  await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'left_out' });
  const store = new RefinementStore(app.app.store.db), named = (change: Partial<Refinement>) => sheetOf({ ...store.get(id)!, ...change }).leftOut.map(story => story.title);
  const twice = { id: 'cl-1', kind: 'same_work', stories: [{ id: 'st-1', version: 1, words: '' }, { id: 'st-2', version: 1, words: '' }], because: '', change: 'st-2', proposal: '' } as const;
  const { essence, epics } = store.get(id)!;
  assert.deepEqual([named({}), named({ clashes: [{ ...twice, stories: [...twice.stories] }] })], [['Ledger: hours every night'], []]);
  assert.deepEqual(named({ essence: { ...essence!, setAside: [{ id: 'x-1', what: 'Ledger', why: '', evidence: [], keep: false }] }, epics }), []);
});

test('work on what was set aside is left out in sight until a person brings it back', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => { const essence = await plannerAnswers.essence(asked) as { screens: object[] }; return { ...essence, screens: [...essence.screens, { name: 'Weather', does: 'Shows rain', evidence: [] }] }; };
  model.answers.outline = async asked => { const { epics } = await plannerAnswers.outline(asked) as { epics: { stories: object[] }[] }; epics[0].stories.push({ title: 'Weather: widget on the visits', kind: 'dashboard', worth: 'must', covers: ['s-2'], files: [] }); return { epics }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id);
  assert.equal(refinement.failure, null);
  assert.deepEqual(refinement.stories.map(story => [story.title, story.state, story.written]), [['Visits: list of today', 'proposed', true], ['Weather: widget on the visits', 'left_out', false], ['Ledger: hours every night', 'proposed', true]]);
  assert.equal(model.asked.some(entry => entry.name === 'placing'), false, 'a screen that was set aside asks for no Story');
  const page = storiesPage({ refinement, mayEdit: true, mayStart: true, open: new Set(), filter: 'all' });
  assert.match(page, /1 story is left out, because it is about something that was set aside/);
});

test('work that an open question leaves out of the first version stays out of the Stories until a person brings it back', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.outline = async asked => {
    const { epics } = await plannerAnswers.outline(asked) as { epics: { stories: Record<string, unknown>[] }[] };
    epics[0].stories[0].leftOutBy = 'q-1';
    epics[1].stories[0].leftOutBy = 'q-1';
    return { epics };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const divided = await rested(id);
  assert.equal(divided.failure, null);
  assert.deepEqual(divided.stories.map(story => [story.title, story.state, story.written, story.heldBy]), [['Visits: list of today', 'proposed', true, undefined], ['Ledger: hours every night', 'left_out', false, 'q-1']], 'the core is never left out by a question');
  assert.equal(model.asked.some(({ name }) => name === 'placing'), false);
  assert.match(model.asked.find(({ name }) => name === 'stories')!.text, /Not in the first version, because of the answer to a question:\n- Ledger: hours every night \(q-1\)/);
  const page = (refinement: Refinement) => storiesPage({ refinement, mayEdit: true, mayStart: true, reads: true, open: new Set(), filter: 'all' });
  assert.match(page(divided), /1 story is not in the first version, and not in the amount/);
  assert.match(page(divided), /nobody confirmed it yet/);

  const answered = (await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer: 'Do it at once' })).body.refinement as Refinement;
  assert.equal(answered.stories[1].state, 'left_out', 'an answer never moves a Story by itself');
  assert.match(page(answered), /This answer changed after the work was divided/);
  assert.deepEqual(((await call('GET', `/${id}/sheet`)).body as StorySheet).leftOut.map(({ title, why }) => [title, why]), [['Ledger: hours every night', 'Do it at once']]);

  const back = (await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'proposed' })).body.refinement as Refinement;
  assert.deepEqual([back.stories[1].state, back.stories[1].heldBy, back.stories[1].outdated], ['proposed', undefined, false]);
  assert.match(page(back), /1 story has only a title/);
  await call('POST', `/${id}/write`, {});
  assert.equal((await rested(id)).stories[1].written, true);
});

test('the screen the model names decides what is set aside, and what rests on it goes along', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const quote = 'All visits of today', path = 'src/pages/Visits.tsx';
  model.answers.essence = async asked => {
    const essence = await plannerAnswers.essence(asked) as { screens: object[]; hidden: object[] };
    return { ...essence, screens: [...essence.screens, { name: 'Weather', does: 'Shows rain', evidence: [] }, { name: 'Stock', does: 'Counts parts', evidence: [] }],
      hidden: [...essence.hidden, { what: 'Forecast from a weather service', why: 'It is made up', evidence: [{ path, quote }] }, { what: 'Hosting', why: 'It has to run', evidence: [{ path, quote }] }],
      setAside: [{ what: 'The weather with rain and wind for the week, and a forecast', screen: 'Weather', why: 'Nobody asked', instead: '', evidence: [{ path, quote: quote.toUpperCase() }] }, { what: 'Colours of parts', screen: '', why: 'Decoration', instead: '', evidence: [] }, { what: 'Prices seen by the office', screen: 'Stock', why: 'Later', instead: '', evidence: [] }] };
  };
  model.answers.outline = async asked => { const { epics } = await plannerAnswers.outline(asked) as { epics: { stories: object[] }[] }; epics[0].stories.push({ title: 'Outlook for the planner', kind: 'dashboard', worth: 'must', covers: ['Weather'], files: [] }); return { epics }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { essence, stories } = await rested(id);
  const hidden = essence!.hidden.map(({ what }) => what);
  assert.equal(hidden.includes('Forecast from a weather service'), false);
  assert.equal(hidden.includes('Hosting'), true, 'one sentence can say two things');
  const names = pointsToDeliver(essence!).map(({ what }: { what: string }) => what);
  assert.deepEqual([names.includes('Weather'), names.includes('Stock')], [false, true], 'a part does not take a screen along, also when the model names one it is not about');
  assert.equal(stories.find(story => story.title === 'Outlook for the planner')!.state, 'left_out');
});

test('what nobody said becomes one question that both Stories go by', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.stories = async asked => {
    const { stories } = await plannerAnswers.stories(asked) as { stories: object[] };
    return { stories: stories.map(entry => ({ ...entry, clarity: 'unclear', assumes: [], unsettled: { ask: 'Who may change the hours afterwards?', why: 'It decides who sees the button', proposal: 'Only the office may change the hours', options: ['Only the office may change the hours', 'The technician too'] } })) };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  const before = (await rested(id)).questions.length;
  await call('POST', `/${id}/write`, {});
  const { questions, stories } = await rested(id);
  assert.equal(questions.length, before + 1);
  const added = questions.at(-1)!;
  assert.deepEqual([added.id, added.weight, added.state, added.options], [`q-${before + 1}`, 'normal', 'open', ['The technician too']]);
  assert.deepEqual(stories.map(story => [story.assumes, story.clarity, story.outdated]), stories.map(() => [[added.id], 'partly', false]));
});

test('a Story is only left out by a question when the answer plainly says so, and never most of the work', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const part = (title: string, more = {}) => ({ title, kind: 'crud', worth: 'must', covers: [], files: [], leftOutBy: 'q-1', ...more });
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'It runs', stories: [part('Project setup', { kind: 'foundation' }), part('Visits: list', { covers: ['c-1', 's-1'] }), part('Hours: import'), part('Hours: ledger', { covers: ['h-1'] }), part('Rates per zone'), part('Start page'), part('Reports', { leftOutBy: 'none' })] }] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const out = async () => { await call('POST', `/${id}/write`, { again: true }); const { stories, failure } = await rested(id); assert.equal(failure, null); return stories.filter(story => story.heldBy).map(({ title }) => title); };
  model.answers.holding = () => ({ stories: [{ id: 'st-3', because: 'It is done', first: 'yes' }, { id: 'st-4', because: 'It comes later', first: 'no' }, { id: 'st-6', because: 'Another ledger comes later', first: 'no' }] });
  assert.deepEqual(await out(), ['Hours: ledger'], 'without an answer a Story stays in, and so does one that neither the question nor the answer is about');
  assert.match(model.asked.find(({ name }) => name === 'holding')!.text, /^The Stories:\nst-3 Hours: import\n  .+ We go by: .+\nst-4 Hours: ledger/);
  model.answers.holding = () => 'no idea';
  assert.deepEqual(await out(), []);
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'It runs', stories: [part('Visits: list', { covers: ['c-1', 's-1'] }), part('Ledger: import'), part('Hours: ledger', { covers: ['h-1'] })] }] });
  model.answers.holding = plannerAnswers.holding;
  assert.deepEqual(await out(), [], 'when most of the work would go, all of it stays');
});

test('a Story that delivers three points is split when no point gets lost', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: ['Work without a connection', 'Certificate as a file', 'Mail to the client'].map(what => ({ what, why: 'It was said', evidence: [] })) });
  model.answers.outline = () => ({ epics: [{ title: 'Technician', outcome: 'Work on site', stories: [{ title: 'Visits: everything on site', kind: 'crud', worth: 'must', covers: ['c-1', 's-1', 'h-1', 'h-2'], files: ['src/pages/Visits.tsx'] }, { title: 'Mail', kind: 'logic', worth: 'should', covers: ['h-3'], files: [] }] }] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const divided = async () => { await call('POST', `/${id}/write`, { again: true }); const { stories, failure } = await rested(id); assert.equal(failure, null); return stories.map(story => [story.id, story.covers]); };
  const parts = (...covers: string[][]) => () => ({ stories: [{ id: 'st-1', parts: covers.map((these, index) => ({ title: `Visits: piece ${index}`, kind: 'crud', worth: 'must', covers: these })) }] });
  model.answers.splitting = parts(['s-1', 'h-2'], ['h-1', 'h-3']);
  assert.deepEqual(await divided(), [['st-1', ['s-1', 'h-2']], ['st-3', ['h-1', 'c-1']], ['st-2', ['h-3']]]);
  model.answers.splitting = parts(['s-1'], ['h-1']);
  assert.deepEqual(await divided(), [['st-1', ['c-1', 's-1', 'h-1', 'h-2']], ['st-2', ['h-3']]], 'a split that loses a point is not taken');
  model.answers.splitting = parts(['s-1'], ['h-1'], ['h-2']);
  assert.equal((await divided()).length, 4);
  const outline = model.answers.outline;
  model.answers.outline = async asked => { const { epics } = await outline(asked) as { epics: { stories: { covers: string[] }[] }[] }; epics[0].stories[1].covers.push('h-2'); return { epics }; };
  assert.deepEqual(await divided(), [['st-1', ['s-1', 'h-2']], ['st-3', ['h-1', 'c-1']], ['st-2', ['h-3', 'h-2']]], 'what another Story delivers gets no part of its own');
  assert.equal(model.asked.some(({ name }) => name === 'merging'), false, 'fewer Stories than points have nothing to join');
});

const withFileExport: typeof plannerAnswers.essence = async asked => ({
  ...await plannerAnswers.essence(asked) as object,
  setAside: ['Weather widget', 'Visits as a PDF', 'Dark colours'].map(what => ({ what, why: 'It works without', evidence: [] })),
  questions: [{ ask: 'How does the office get the visits of a week?', why: 'It decides the export', proposal: 'Every visit can be saved as a PDF', options: ['Only on the screen'], weight: 'high', evidence: [] }],
});
const asksForPdf = (first = 'yes') => () => ({ entries: [{ id: 'x-1', question: 'q-1', because: 'The answer is about the visits', first: 'yes' }, { id: 'x-2', question: 'q-1', because: 'It is saved as a PDF', first }, { id: 'x-3', question: 'none', because: 'No answer is about it', first: 'no' }] });
const withPdfStory: typeof plannerAnswers.outline = async asked => {
  const { epics } = await plannerAnswers.outline(asked) as { epics: { stories: object[] }[] };
  if (/x-2 Visits as a PDF/.test(asked.text)) epics[0].stories.push({ title: 'Visits: saved as a PDF', kind: 'logic', worth: 'should', covers: ['x-2'], files: [] });
  return { epics };
};
const asideIn = ({ essence }: Refinement) => essence!.setAside.map(({ keep, keptBy, chosenBy }) => [keep, keptBy, chosenBy]);

test('what an answer asks for after all is in the first version, with that answer beside it, until a person leaves it out', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  Object.assign(model.answers, { essence: withFileExport, keeping: asksForPdf(), outline: withPdfStory });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  assert.deepEqual(asideIn(await rested(id)), [[false, undefined, undefined], [false, undefined, undefined], [false, undefined, undefined]]);
  await call('POST', `/${id}/write`, {});
  const divided = await rested(id);
  assert.equal(divided.failure, null);
  assert.deepEqual(asideIn(divided), [[false, undefined, undefined], [true, 'q-1', undefined], [false, undefined, undefined]], 'a thing the answer does not name stays out, whatever the model says');
  assert.deepEqual([divided.stories.map(story => story.covers), gaps(divided)], [[['c-1', 's-1'], ['x-2'], ['h-1']], []]);
  assert.match(model.asked.find(({ name }) => name === 'keeping')!.text, /^What was set aside:\nx-1 Weather widget \(It works without\)\nx-2 Visits as a PDF .+\nx-3 .+\n\nThe answers we go by:\nq-1 How does the office get the visits of a week\? We go by: Every visit can be saved as a PDF$/);
  const page = questionsPage({ refinement: divided, mayEdit: true, mayStart: true, reads: true, open: new Set() });
  assert.match(wordsOn(page), /An answer asks for it: How does the office get the visits of a week\? Every visit can be saved as a PDF /);
  assert.equal(page.match(/An answer asks for it/g)!.length, 1);

  const out = (await call('POST', `/${id}/aside/x-2`, { keep: false })).body.refinement as Refinement;
  assert.deepEqual(asideIn(out)[1], [false, undefined, 'po']);
  await call('POST', `/${id}/write`, { again: true });
  assert.deepEqual(asideIn(await rested(id))[1], [false, undefined, 'po'], 'what a person chose stays');
  assert.doesNotMatch(model.asked.findLast(({ name }) => name === 'keeping')!.text, /x-2/);
});

test('when the answer that asked for it changes, a thing goes aside again until the new answer asks for it too', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  Object.assign(model.answers, { essence: withFileExport, keeping: asksForPdf(), outline: withPdfStory });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const answered = async (answer: string) => (await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer })).body.refinement as Refinement;
  model.answers.revision = async asked => { const { stories: [story] } = await plannerAnswers.revision(asked) as { stories: object[] }; return { stories: [{ ...story, covers: /"covers": \[\s*"x-2"/.test(asked.text) ? ['x-2'] : ['s-1'] }] }; };
  const refreshed = async () => { await call('POST', `/${id}/refresh`); const refinement = await rested(id); assert.equal(refinement.failure, null); return refinement; };

  const again = await answered('As a PDF with our logo');
  assert.deepEqual([asideIn(again)[1], again.stories[1].outdated], [[false, undefined, undefined], true]);
  const both = await refreshed();
  assert.deepEqual([asideIn(both)[1], both.stories[1].state, both.stories[1].outdated], [[true, 'q-1', undefined], 'proposed', false]);

  await answered('Only on the screen, the PDF comes later');
  model.answers.keeping = asksForPdf('no');
  const later = await refreshed();
  assert.deepEqual([asideIn(later)[1], later.stories[1].state, later.stories[1].outdated], [[false, undefined, undefined], 'left_out', false]);
  assert(later.stories.every(story => story.outdated === false));
});

test('Stories that the model cannot write in one answer are asked for one by one', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: [{ title: 'Visits: list of today', kind: 'crud', worth: 'must', covers: ['c-1', 's-1'], files: [] }, { title: 'Ledger: hours every night', kind: 'external-write', worth: 'should', covers: ['h-1'], files: [] }] }] });
  const wanted = (text: string) => [...text.slice(text.indexOf('Write out these Stories')).matchAll(/^- (st-\d+)/gm)].map(([, id]) => id);
  model.answers.stories = asked => wanted(asked.text).length > 1 ? 'no answer at all' : plannerAnswers.stories({ ...asked, text: wanted(asked.text)[0] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.map(({ written }) => written), [true, true]);
  assert.deepEqual(model.asked.filter(({ name }) => name === 'stories').map(({ text }) => wanted(text)), [['st-1', 'st-2'], ['st-1', 'st-2'], ['st-1'], ['st-2']]);
});

test('a Story the model skips is asked for again, and ids stay out of titles', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const part = (title: string, covers: string[]) => ({ title, kind: 'crud', worth: 'must', covers, files: [] });
  model.answers.outline = () => ({ epics: [{ title: 'e-1: Planning', outcome: 'It runs', stories: [part('st-1 Visits: list', ['c-1', 's-1']), part('Hours: ledger', ['h-1'])] }, { title: 'Wrong address', outcome: 'Nobody gets lost', stories: [part('Pagina niet gevonden', [])] }] });
  const asked: string[][] = [];
  model.answers.stories = async said => {
    const { stories } = await plannerAnswers.stories(said) as { stories: { id: string }[] };
    asked.push([...said.text.split('Write out these Stories of')[1].matchAll(/^- (st-\d+)/gm)].map(([, id]) => id));
    return { stories: stories.filter(({ id }) => id === (asked.length < 3 ? 'st-1' : 'st-2')).map(entry => ({ ...entry, title: entry.id })) };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { epics, stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(asked, [['st-1', 'st-2'], ['st-2'], ['st-2']]);
  assert.deepEqual([epics.map(({ title }) => title), stories.map(({ title, written }) => [title, written])], [['Planning'], [['Visits: list', true], ['Hours: ledger', true]]]);
});

test('Stories never wait on each other in a circle', () => {
  const waits = (stories: [string, string[]][]) => withoutCircles(stories.map(([id, dependsOn]) => ({ ...blankStory(id, 'e-1'), dependsOn }))).map(({ id, dependsOn }: Story) => [id, dependsOn]);
  assert.deepEqual(waits([['a', ['b', 'c']], ['b', ['a']], ['c', []]]), [['a', ['c']], ['b', ['a']], ['c', []]], 'a wait on a later Story stays when it closes no circle');
  assert.deepEqual(waits([['a', ['c']], ['b', ['a']], ['c', ['b']]]), [['a', []], ['b', ['a']], ['c', ['b']]]);
  assert.deepEqual(waits([['a', ['a', 'gone']]]), [['a', ['gone']]]);
});

test('a Story waits on the one that makes what it uses, also when that stands in another Epic', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const waits = ({ stories }: Refinement) => stories.map(story => [story.id, story.dependsOn]);
  const uses = (...madeBy: string[]) => madeBy.map(from => ({ data: 'The hours', madeBy: from }));
  model.answers.ordering = () => ({ stories: [{ id: 'st-1', uses: uses('st-2', 'st-1', 'none', 'st-9') }, { id: 'st-9', uses: uses('st-1') }] });
  await call('POST', `/${id}/write`, {});
  const ordered = await rested(id);
  assert.deepEqual(waits(ordered), [['st-1', ['st-2']], ['st-2', []]], 'only on Stories that are there, and never on itself');
  assert.deepEqual([ordered.compared, ordered.stories[0].version], [true, 1]);
  assert.match(model.asked.find(({ name }) => name === 'ordering')!.text, /st-1 \(e-1\) Visits[^]*A visit without a technician[^]*st-2 \(e-2\) Ledger/);
  assert.equal((await call('POST', `/${id}/write`, {})).status, 409);

  model.answers.ordering = () => ({ stories: [{ id: 'st-1', uses: uses('st-2') }, { id: 'st-2', uses: uses('st-1') }] });
  await call('POST', `/${id}/write`, { again: true });
  assert.deepEqual(waits(await rested(id)), [['st-1', []], ['st-2', ['st-1']]], 'and never in a circle');

  model.answers.ordering = () => 'no answer at all';
  await call('POST', `/${id}/write`, { again: true });
  const kept = await rested(id);
  assert.deepEqual([kept.failure, waits(kept)], [null, [['st-1', []], ['st-2', []]]], 'an answer nobody can use costs no Stories');
});

test('an open choice about where it runs holds up only the work on that', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const titles = ['Project: set up', 'Hosting: choose and set up', 'Mail: send in the background', 'Visits: list of today', 'Hosting: watch over it'];
  const kinds = ['foundation', 'infrastructure', 'connection', 'crud', 'infrastructure'];
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: titles.map((title, index) => ({ title, kind: kinds[index], worth: 'must', covers: index === 3 ? ['c-1', 's-1', 'h-1'] : [], files: [] })) }] });
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: { id: string }[] }; return { stories: stories.map(entry => ({ ...entry, title: titles[Number(entry.id.slice(3)) - 1], kind: kinds[Number(entry.id.slice(3)) - 1], dependsOn: entry.id === 'st-3' ? ['st-2'] : [] })) }; };
  model.answers.ordering = () => ({ stories: Object.entries({ 'st-1': ['st-2'], 'st-4': ['st-3', 'st-2'], 'st-5': ['st-2'] }).map(([story, first]) => ({ id: story, uses: first.map(madeBy => ({ data: 'What it needs', madeBy })) })) });
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.map(story => [story.id, story.dependsOn]), [['st-1', []], ['st-2', []], ['st-3', []], ['st-4', ['st-3']], ['st-5', ['st-2']]]);
});

test('a written Story with too many checks is split, and every check stands in one part', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const checks = Array.from({ length: 12 }, (_, index) => `Check ${index + 1} holds`);
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: object[] }; return { stories: stories.map((entry, index) => index || !/of e-1/.test(asked.text) ? entry : { ...entry, acceptance: checks, systems: ['Archive', 'Maps'] }) }; };
  const part = (title: string, numbers: unknown[], covers: string[] = [], want = 'to do st-2') => ({ title, As_a: 'planner', I_want: want, so_that: '', kind: 'logic', size: 'normal', checks: numbers, covers });
  model.answers.sizing = () => ({ stories: [{ id: 'st-1', parts: [part('Visits: list', [3, 1, 2], ['s-1']), part('Visits: send to Maps', [4, 5, 6, 3, 99, 'x'], ['s-1', 'h-1']), part('Visits: no sentence', [7], [], ''), part('Visits: nothing', [1])] }, { id: 'st-2', parts: [part('A', [1]), part('B', [2])] }] });
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.map(story => [story.id, story.epicId, story.title, story.dependsOn]), [['st-1', 'e-1', 'Visits: list', []], ['st-3', 'e-1', 'Visits: send to Maps', ['st-1']], ['st-2', 'e-2', 'Ledger: hours every night', []]]);
  assert.deepEqual(stories.slice(0, 2).map(({ acceptance }) => acceptance), [[1, 2, 3, 7, 8, 9, 10, 11, 12], [4, 5, 6]].map(numbers => numbers.map(number => checks[number - 1])), 'what got no part stays with the first');
  assert.deepEqual(stories.slice(0, 2).map(({ covers, systems, assumes, written, version }) => [covers, systems, assumes, written, version]), [[['s-1', 'c-1'], ['Archive', 'Maps'], ['q-1'], true, 2], [['s-1'], ['Maps'], ['q-1'], true, 1]], 'a part without a point of its own works on the same screen');
  assert.doesNotMatch(stories[1].want, /st-2/);
  assert.doesNotMatch(model.asked.find(({ name }) => name === 'sizing')!.text.split('Split these Stories:')[1], /st-2/, 'a Story of the usual size is not offered');

  model.answers.sizing = () => ({ stories: [{ id: 'st-1', parts: [part('Everything', checks.map((_, index) => index + 1))] }] });
  await call('POST', `/${id}/write`, { again: true });
  assert.deepEqual((await rested(id)).stories.map(({ acceptance }) => acceptance.length), [12, 2], 'one part is no split');
});

test('a part of a Story keeps the screens it works on, and never reads as an idea of the model', () => {
  const whole = ['c-1', 's-1', 's-2', 'h-1'];
  assert.deepEqual(pointsOfPart([], whole), ['s-1', 's-2'], 'it names nothing');
  assert.deepEqual(pointsOfPart(['c-1'], whole), ['c-1', 's-1', 's-2'], 'it names only what has to work first');
  assert.deepEqual([['s-2'], ['h-1'], ['c-1', 'h-1']].map(own => pointsOfPart(own, whole)), [['s-2'], ['h-1'], ['c-1', 'h-1']], 'hidden work is not on a screen because the rest of the Story is');
  assert.deepEqual([[], ['c-1']].map(own => pointsOfPart(own, ['c-1', 'h-1'])), [['c-1', 'h-1'], ['c-1']], 'the whole has no screen');
});

test('a button or step of the prototype that no Story holds is added, and one without a place is shown', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const button = (words: string) => `<button onClick={act}>${words}</button>`;
  await drop(id, 'planner.zip', zipOf({
    ...planner, 'planner/src/pages/Hours.tsx': ['Copy last week', 'Remove these hours', 'Print the list', 'Send to the ledger', 'Try as another user', 'Undo'].map(button).join('\n'),
    'planner/src/components/ui/button.tsx': button('Bare button'), 'planner/src/mocks/visits.ts': 'export const removeVisit = () => {};',
  }));
  await call('POST', `/${id}/read`);
  await rested(id);
  const step = (quote: string, story = 'none', words = '') => ({ what: `Planner: ${quote}`, quote, story, words });
  model.answers.combing = () => ({ steps: [step('Copy last week'), step('Remove these hours', 'st-1', 'Hours can be removed'), step('Print the list', 'st-1', 'A visit without a technician stands at the top'), step('Send to the ledger'), step('Try as another user'), step('Undo'), step('Archive all'), step('Copy last week')] });
  const place = (number: number, more: object) => ({ number, story: 'none', words: '', is: 'work', step: '', addTo: 'none', epic: 'e-1', title: '', kind: 'crud', check: `Check ${number} holds`, ...more });
  model.answers.lacking = ({ text }) => /1\. Planner: Undo/.test(text) ? { steps: [] } : { steps: [
    place(1, { step: 'A planner copies the hours of last week', title: 'Hours: copy a week' }), place(2, { step: 'A planner removes hours', addTo: 'st-1' }),
    place(3, { story: 'st-2', words: 'A visit without a technician stands at the top' }), place(4, { is: 'nothing' }),
  ] };
  await call('POST', `/${id}/write`, {});
  const { stories, essence, failure, combed, unread } = await rested(id);
  assert.deepEqual([failure, combed, unread.map(({ why }) => why).filter(why => /compared/.test(why))], [null, 'all', []]);
  assert.deepEqual(essence!.steps!.map(({ id: step, what, evidence }) => [step, what, evidence[0].quote]), [['p-1', 'A planner copies the hours of last week', 'Copy last week'], ['p-2', 'A planner removes hours', 'Remove these hours'], ['p-3', 'Planner: Undo', 'Undo']]);
  assert.deepEqual(stories.map(story => [story.id, story.epicId, story.written, story.fills?.map(({ usedBy }) => usedBy)]), [['st-1', 'e-1', true, ['p-2']], ['st-3', 'e-1', true, ['p-1']], ['st-2', 'e-2', true, undefined]]);
  assert.deepEqual(stories[1].covers, ['p-1']);
  assert.ok(stories[0].covers.includes('p-2') && stories[0].acceptance.includes('Check 2 holds'));
  assert.deepEqual(gaps({ essence, stories, traced: true }).map(({ id: gap }) => gap), ['p-3'], 'a step nobody gave a place is for a person');
  const asked = model.asked.filter(({ name }) => name === 'combing');
  assert.equal(asked.length, 1);
  assert.doesNotMatch(asked[0].text, /Bare button|removeVisit/, 'a kit of components and example data hold no steps');
  assert.match(asked[0].text, /The Stories:\nst-1[^]*Copy last week/);
  assert.match(model.asked.filter(({ name }) => name === 'stories').at(-1)!.text, /The prototype shows it, and no Story did it yet: A planner copies the hours of last week/);

  const { body } = await call('POST', `/${id}/aside/p-3`, { keep: false });
  assert.deepEqual([body.refinement.essence.setAside.at(-1).point, gaps(body.refinement)], ['p-3', []]);
  model.answers.combing = () => 'no answer at all';
  await call('POST', `/${id}/write`, { again: true });
  const again = await rested(id);
  assert.deepEqual([again.failure, again.combed, again.essence!.steps, again.essence!.setAside.at(-1)!.point], [null, 'part', [], undefined]);
  assert.deepEqual(again.unread.filter(({ why }) => /compared/.test(why)).map(({ path }) => path), ['src/pages/Hours.tsx'], 'what nobody compared is named');
  model.answers.combing = plannerAnswers.combing;
  await call('POST', `/${id}/write`, { again: true });
  assert.deepEqual([(await rested(id)).combed, (await rested(id)).unread.length], ['all', 1]);
});

test('files of the prototype in which the model found no step are asked about once more, on their own', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const buttons = ['Copy last week', 'Plan the route', 'Count the stock'], inCode = (text: string) => buttons.filter(words => text.includes(`>${words}<`));
  await drop(id, 'planner.zip', zipOf({ ...planner, ...Object.fromEntries(buttons.map((words, index) => [`planner/src/pages/Page${index}.tsx`, `<button onClick={act}>${words}</button>`])) }));
  await call('POST', `/${id}/read`);
  await rested(id);
  model.answers.combing = ({ text }) => ({ steps: inCode(text).slice(0, 1).map(quote => ({ what: `Planner: ${quote}`, quote, story: 'none', words: '' })) });
  model.answers.lacking = () => ({ steps: [] });
  await call('POST', `/${id}/write`, {});
  const { essence, failure, combed } = await rested(id);
  assert.deepEqual([failure, combed], [null, 'all']);
  assert.deepEqual(model.asked.filter(({ name }) => name === 'combing').map(({ text }) => inCode(text)), [buttons, buttons.slice(1)], 'once more and no third time');
  assert.deepEqual(essence!.steps!.map(({ what }) => what), ['Planner: Copy last week', 'Planner: Plan the route']);
});

test('a step counts as held when the words stand between quote marks, and small new work joins the Story its title begins with', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const buttons = ['Copy last week', 'Plan the route', 'Count the stock'];
  await drop(id, 'planner.zip', zipOf({ ...planner, 'planner/src/pages/Hours.tsx': buttons.map(words => `<button onClick={act}>${words}</button>`).join('\n') }));
  await call('POST', `/${id}/read`);
  await rested(id);
  const held = '“A visit without a technician stands at the top”';
  model.answers.combing = () => ({ steps: buttons.map((quote, index) => ({ what: `Planner: ${quote}`, quote, story: index ? 'none' : 'st-1', words: index ? '' : held })) });
  const place = (number: number, title: string) => ({ number, story: 'none', words: '', is: 'work', step: '', addTo: 'none', epic: 'e-1', title, kind: 'crud', check: `Check ${number} holds` });
  model.answers.lacking = () => ({ steps: [place(1, 'Visits: list of today: plan the route'), place(2, 'Visits: count the stock')] });
  await call('POST', `/${id}/write`, {});
  const { stories, essence, failure } = await rested(id);
  assert.deepEqual([failure, essence!.steps!.map(({ what }) => what)], [null, ['Planner: Plan the route', 'Planner: Count the stock']]);
  assert.deepEqual(stories.map(({ id: story, fills }) => [story, fills?.map(({ usedBy }) => usedBy)]), [['st-1', ['p-1']], ['st-3', ['p-2']], ['st-2', undefined]]);
  assert.ok(stories[0].acceptance.includes('Check 1 holds'));
});

test('a rewritten Story keeps the points and answers it held, unless a remark took them out', async t => {
  const { model, operator: { call, rested }, id } = await written(t);
  const text = (title: string, covers: string[] = [], assumes: string[] = []) => ({ title, role: 'planner', want: 'to see every visit of today', soThat: '', value: { outcome: '', basis: 'assumed' }, kind: 'crud', worth: 'must', clarity: 'clear', size: 'normal', acceptance: ['The list shows today'], outOfScope: [], systems: [], evidence: [], covers, assumes, dependsOn: [] });
  const rewritten = async (path: string, stories: object[], body: object = {}) => {
    model.answers.revision = () => ({ stories });
    assert.equal((await call('POST', `/${id}/${path}`, body)).status, 202);
    const refinement = await rested(id);
    assert.equal(refinement.failure, null);
    return refinement;
  };
  const holds = ({ stories }: Refinement) => stories.map(({ id, covers, assumes }) => [id, covers, assumes]);
  const places = [{ path: 'src/pages/Visits.tsx', quote: 'All visits of today' }];

  const split = await rewritten('stories/st-1/revise', [text('Visits: list'), text('Visits: filter', ['s-1'])], { remark: 'Make the filter a Story of its own' });
  assert.deepEqual(holds(split), [['st-1', ['c-1', 's-1'], ['q-1']], ['st-3', ['s-1'], []], ['st-2', ['h-1'], ['q-1']]], 'what no part names stays with the first, and both work on the screen');
  assert.deepEqual(split.stories.slice(0, 2).map(({ evidence }) => evidence), [places, places], 'a part without places of its own keeps those of the Story');
  assert.deepEqual(gaps(split), []);

  await call('PATCH', `/${id}/stories/st-2`, { assumes: ['q-1', 'q-2'] });
  assert.deepEqual(holds(await rewritten('stories/st-2/revise', [text('Ledger: hours at night')], { remark: 'Say when it runs' })).at(-1), ['st-2', ['h-1'], ['q-1', 'q-2']], 'a text that names nothing took nothing out');
  await call('POST', `/${id}/questions/q-2`, { state: 'answered', answer: 'Only the lead' });
  assert.deepEqual(holds(await rewritten('refresh', [text('Ledger: hours at night', ['h-1'], ['q-1'])])).at(-1), ['st-2', ['h-1'], ['q-1', 'q-2']], 'a Story goes by the answer it was brought up to date with');
  assert.deepEqual(holds(await rewritten('stories/st-2/revise', [text('Ledger: hours at night', ['h-1'], ['q-1'])], { remark: 'Everybody may do this' })).at(-1), ['st-2', ['h-1'], ['q-1']], 'a remark can take an answer out');
});

test('a person sees what the model changed in a Story and can put it back as it was', async t => {
  const { model, viewer, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const [was] = (await rested(id)).stories;
  const text = (title: string, more: object = {}) => ({ title, role: was.role, want: was.want, soThat: was.soThat, value: was.value, kind: 'crud', worth: 'must', clarity: 'clear', size: 'large', acceptance: ['A visit without a technician stands at the top of the list', 'The list has a <filter>'], outOfScope: [], systems: [], evidence: [], covers: [], assumes: [], dependsOn: [], ...more });
  const changed = async (...stories: object[]) => {
    model.answers.revision = () => ({ stories });
    assert.equal((await call('POST', `/${id}/stories/st-1/revise`, { remark: 'Add a filter' })).status, 202);
    return rested(id);
  };
  const page = (refinement: Refinement, mayEdit = true) => storiesPage({ refinement, mayEdit, filter: 'all', reads: true, open: new Set(['st-1']) });

  const after = await changed(text('Visits: list with a filter')), [story] = after.stories;
  assert.deepEqual([story.title, story.previous?.title, story.previous?.acceptance, story.previous?.clashes], ['Visits: list with a filter', was.title, was.acceptance, undefined]);
  assert.deepEqual(changedLines({ ...story, previous: story.previous! }).map(({ part, was, now }) => [part, was, now]), [
    ['Title', was.title, 'Visits: list with a filter'],
    ['Done when', 'A visit without a technician stands at the top', 'A visit without a technician stands at the top of the list'], ['Done when', 'An empty day says so', ''], ['Done when', '', 'The list has a <filter>'],
    ['Not included', 'Planning by itself', ''], ['Size beside the others', 'Normal', 'Large'],
  ]);
  assert.match(page(after), /1 story changed after a remark[^]*at the top <ins>of the list<\/ins>[^]*Done when<[^]*<del>An empty day says so<\/del>[^]*Done when, gone<[^]*<ins>The list has a &lt;filter&gt;<\/ins>[^]*Done when, new<[^]*Put it back as it was[^]*Changed after a remark \(6\)/);
  assert.doesNotMatch(page(after, false), /Put it back as it was/);

  const [twice] = (await changed(text('Visits: list with a filter', { worth: 'could', dependsOn: ['st-2'], systems: ['Calendar'] }))).stories;
  assert.deepEqual(twice.previous, story.previous, 'nobody decided yet, so the text from before the first change is the way back');
  assert.match(page({ ...after, stories: [twice, after.stories[1]] }), /<ins>Calendar<[^]*Touches, new<[^]*Ledger: hours every night<[^]*After, new<[^]*Worth</);

  assert.equal((await viewer.call('DELETE', `/${id}/stories/st-1/change`)).status, 403);
  const back = (await call('DELETE', `/${id}/stories/st-1/change`)).body.refinement.stories[0] as Refinement['stories'][number];
  assert.deepEqual(back, { ...was, version: 4, changedBy: back.changedBy });
  assert.equal((await call('DELETE', `/${id}/stories/st-1/change`)).status, 404, 'it is as it was');

  const { stories: [approved] } = (await call('POST', `/${id}/decide`, { stories: ['st-1'], state: 'approved' })).body.refinement as Refinement;
  const [again] = (await changed(text('Visits: list with a filter'))).stories;
  assert.deepEqual([again.state, again.lastApproved?.title], ['proposed', was.title]);
  assert.deepEqual((await call('DELETE', `/${id}/stories/st-1/change`)).body.refinement.stories[0], { ...approved, version: approved.version + 2 }, 'somebody had approved this very text');

  const none = async (change: Promise<{ body: { refinement: Refinement } }>) => assert.equal('previous' in (await change).body.refinement.stories[0], false);
  await changed(text('Visits: list with a filter'));
  assert.equal('previous' in (await changed({ ...was })).stories[0], false, 'a change that undid the one before left nothing to put back');
  await changed(text('Visits: list with a filter'));
  await none(call('PATCH', `/${id}/stories/st-1`, { size: 'small' }));
  await changed(text('Visits: list with two filters'));
  await none(call('POST', `/${id}/decide`, { stories: ['st-1'], state: 'approved' }));
  const split = await changed(text('Visits: list'), text('Visits: filter'));
  assert.equal(split.stories.some(({ previous }) => previous), false, 'one Story became two, so there is no way back');
});

test('every pair of Stories that does not go together can be changed with one press', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { app, operator: { call, drop, rested }, viewer, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const pair = (words: string, because: string, change: string, proposal: string) => ({ kind: 'contradiction', stories: [{ id: 'st-1', words }, { id: 'st-2', words: 'An empty day says so' }], because, change, proposal });
  checker.answers.comparing = () => ({ clashes: [pair('stands at the top', 'Nobody fills the day', 'st-2', 'Say who fills the day'), pair('An empty day says so', 'Both build the message', 'st-1', 'Leave the empty day out'), pair('Planning by itself', 'One plans and the other does not', 'st-2', 'Name the planning')] });
  await call('POST', `/${id}/write`, {});
  const before = await rested(id), [list, ledger] = before.stories, askedBefore = model.asked.length;
  const bodyOf = ({ title, role, want, soThat, value, kind, worth, clarity, size, acceptance, outOfScope, systems, covers, evidence, assumes, dependsOn }: Refinement['stories'][number]) => ({ title, role, want, soThat, value, kind, worth, clarity, size, acceptance, outOfScope, systems, covers, evidence, assumes, dependsOn });
  const waits: { go?: () => void } = {}, started = new Promise<void>(resolve => { waits.go = resolve; });
  model.answers.revision = async ({ text }) => {
    await started;
    return { stories: [text.includes('Leave the empty day out') ? bodyOf(list) : text.includes('Name the planning') ? { ...bodyOf(ledger), title: 'Ledger: hours and planning', acceptance: ['The planning is named'] } : { ...bodyOf(ledger), title: 'Ledger: hours', acceptance: [...ledger.acceptance, 'The day names who fills it'] }] };
  };
  const page = (refinement: Refinement, mayEdit = true) => storiesPage({ refinement, mayEdit, filter: 'all', reads: true, open: new Set() });
  assert.match(page(before), /3 pairs of stories do not go together[^]*Change all 3 as proposed[^]*href="#refine\/rf-[^"]*\/stories\/st-1"/);

  assert.equal((await viewer.call('POST', `/${id}/clashes`)).status, 403);
  const busy = await call('POST', `/${id}/clashes`), working = busy.body.refinement as Refinement;
  assert.deepEqual([busy.status, working.work!.kind, working.work!.step, working.work!.of], [202, 'revise', 'pairs', 3]);
  assert.match(page(working), /3 pairs of stories do not go together[^]*The model is changing these stories, 0 of 3 done/, 'the pairs stay where they are while the model works');
  assert.deepEqual([readyStories(before).length, readyStories(working).length], [2, 0], 'nobody approves a text that is about to change');
  assert.equal((await call('POST', `/${id}/clashes`)).body.error.code, 'refinement_working');
  waits.go!();
  const after = await rested(id);
  assert.deepEqual([after.failure, after.clashes!.map(({ id, tried }) => [id, tried])], [null, [['x-2', true]]]);
  assert.deepEqual(after.stories.map(({ title, version }) => [title, version]), [[list.title, 1], ['Ledger: hours and planning', 3]], 'the second change of a Story starts from the first');
  assert.match(model.asked.slice(askedBefore).find(({ text }) => text.includes('Name the planning'))!.text, /Ledger: hours[^]*The day names who fills it/);
  const { previous } = after.stories[1];
  assert.deepEqual([previous!.title, previous!.clashes!.map(({ id }) => id), previous!.clash!.id], [ledger.title, ['x-1', 'x-3'], 'x-1']);
  assert.equal((await call('POST', `/${id}/clashes`)).body.error.code, 'refinement_paired', 'what the model tried is up to a person');

  const store = new RefinementStore(app.app.store.db), { clashes: _, ...older } = previous!, kept = store.get(id)!;
  store.save({ ...kept, stories: [kept.stories[0], { ...kept.stories[1], previous: older }] });
  const one = (await call('DELETE', `/${id}/stories/st-2/change`)).body.refinement as Refinement;
  assert.deepEqual([one.clashes!.map(({ id }) => id), 'clash' in one.stories[1]], [['x-2', 'x-1'], false], 'a change from before there could be more pairs gives its one pair back');
  store.save(kept);
  const back = (await call('DELETE', `/${id}/stories/st-2/change`)).body.refinement as Refinement;
  assert.deepEqual([back.stories[1].title, back.clashes!.map(({ id }) => id)], [ledger.title, ['x-2', 'x-1', 'x-3']]);
  await call('DELETE', `/${id}/clashes/x-3`);
  const leaves: { go?: () => void } = {}, later = new Promise<void>(resolve => { leaves.go = resolve; });
  model.answers.revision = async () => { await later; return { stories: [{ ...bodyOf(ledger), title: 'Too late' }] }; };
  await call('POST', `/${id}/clashes`);
  await call('DELETE', `/${id}/clashes/x-1`);
  leaves.go!();
  const left = await rested(id);
  assert.deepEqual([left.stories[1].title, left.clashes!.map(({ id }) => id)], [ledger.title, ['x-2']], 'somebody left both as they are meanwhile');
});

test('a change for a pair of Stories goes by no answer that neither of them went by, and a remark may', async t => {
  const { app, operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const store = new RefinementStore(app.app.store.db), before = store.get(id)!, [list, ledger] = before.stories, proposal = 'Name the day';
  model.answers.revision = () => ({ stories: [{ ...ledger, title: 'Ledger: hours', assumes: ['q-1', 'q-2'] }] });
  const changed = async (ofList: string[], ofLedger: string[], clash?: string) => {
    store.save({ ...before, stories: [{ ...list, assumes: ofList }, { ...ledger, assumes: ofLedger }], clashes: [{ id: 'x-1', kind: 'contradiction', stories: [{ id: 'st-1', version: 1, words: list.title }, { id: 'st-2', version: 1, words: ledger.title }], because: '', change: 'st-2', proposal }] });
    await call('POST', `/${id}/stories/st-2/revise`, { remark: proposal, clash });
    return (await rested(id)).stories[1].assumes;
  };
  assert.deepEqual(await changed([], [], 'x-1'), []);
  assert.deepEqual(await changed([], ['q-1'], 'x-1'), ['q-1']);
  assert.deepEqual(await changed(['q-2'], ['q-1'], 'x-1'), ['q-1', 'q-2'], 'the work moves, and the answer with it');
  assert.deepEqual(await changed([], []), ['q-1', 'q-2']);
});

test('two Stories that do not go together are shown to a person, who changes one or leaves both', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, viewer, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const pair = (one: string, other: string, more: object = {}) => ({ kind: 'contradiction', stories: [{ id: 'st-1', words: one }, { id: 'st-2', words: other }], because: 'st-2 empties the day that st-1 shows', change: 'st-2', proposal: 'Keep the visits of the day', ...more });
  checker.answers.comparing = () => ({ clashes: [
    pair('stands at the top', 'an empty day'),
    pair('stands at the top', 'an empty day'),
    pair('words nobody wrote', 'an empty day', { because: 'Made up' }),
    pair('stands at the top', 'an empty day', { because: 'No third one', change: 'st-3' }),
    pair('An empty day', 'An empty day', { kind: 'same_work', because: 'Both build the message', change: 'st-1' }),
    { ...pair('', ''), stories: [{ id: 'st-1', words: 'An empty day' }, { id: 'st-1', words: 'at the top' }] },
    pair('- Not here: Planning by itself', 'An empty day', { because: 'Nobody makes the planning', proposal: 'Make the planning here' }),
  ] });
  await call('POST', `/${id}/write`, {});
  const { clashes, failure, ...refinement } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(clashes!.map(({ id, kind, change }) => [id, kind, change]), [['x-1', 'contradiction', 'st-2'], ['x-2', 'same_work', 'st-1'], ['x-3', 'contradiction', 'st-2']]);
  assert.equal(clashes![2].stories[0].words, 'Planning by itself', 'a line that says what is left out, without the label the model read in front of it');
  assert.deepEqual(clashes![0].stories, [{ id: 'st-1', version: 1, words: 'A visit without a technician stands at the top' }, { id: 'st-2', version: 1, words: 'An empty day says so' }]);
  assert.match(clashes![0].because, /^“Ledger: hours every night” empties the day that “.*Visits: list of today” shows$/);
  const page = (more: object = {}, mayEdit = true) => storiesPage({ refinement: { ...refinement, clashes, ...more } as Refinement, mayEdit, filter: 'all', reads: true, open: new Set() });
  assert.match(page(), /3 pairs of stories do not go together[^]*They contradict each other[^]*Keep the visits of the day[^]*Change it like this[^]*Leave both as they are/);
  assert.match(wordsOn(page()), /“Ledger” empties the day that “[^”:]+” shows Proposal for “Ledger”/);
  assert.doesNotMatch(page({}, false), /Change it like this|Leave both/);
  assert.match(page({ clashes: null }), /Nobody checked whether the stories contradict each other/);
  assert.doesNotMatch(page({ clashes: undefined }), /go together|contradict/);

  assert.equal((await viewer.call('DELETE', `/${id}/clashes/x-2`)).status, 403);
  assert.equal((await call('POST', `/${id}/stories/st-1/revise`, { remark: clashes![1].proposal, clash: 'x-2' })).status, 202);
  const kept = await rested(id);
  assert.deepEqual(kept.clashes!.map(({ id, tried }) => [id, tried]), [['x-1', undefined], ['x-2', true], ['x-3', undefined]], 'both Stories still build the message, so that pair is not settled');
  assert.match(page(kept), /Change the other 2 as proposed[^]*Both build the message[^]*The model tried this,<\/strong> and the two still do not go together/);
  assert.equal((await call('POST', `/${id}/stories/st-1/revise`, { remark: 'Do it', clash: 'x-9' })).status, 404);
  const left = await call('DELETE', `/${id}/clashes/x-2`);
  assert.deepEqual([left.status, left.body.refinement.clashes.length], [200, 2]);
  assert.equal((await call('DELETE', `/${id}/clashes/x-2`)).status, 404);
  assert.equal((await call('POST', `/${id}/stories/st-2/revise`, { remark: clashes![0].proposal, clash: 'x-1' })).status, 202);
  const settled = await rested(id);
  assert.deepEqual([settled.stories.map(({ version }) => version), settled.clashes!.map(({ id }) => id)], [[2, 2], ['x-3']]);
  assert.match(model.asked.at(-1)!.system, /- Answer with one Story\. What the remark does not name stays in it/, 'without room for a second one');
  assert.match(page(settled), /1 pair of stories does not go together[^]*Nobody makes the planning/, 'the other pair stands, because the Story that changed still says what it said');
  assert.equal((await call('POST', `/${id}/stories/st-2/revise`, { remark: clashes![2].proposal, clash: 'x-3' })).status, 202);
  const same = await rested(id);
  assert.deepEqual([same.failure, same.stories[1].version, same.clashes!.map(({ id, tried }) => [id, tried])], [null, 2, [['x-3', true]]], 'nothing changed, so nothing is settled');
  assert.equal(pairNews(same), '1 pair of stories still does not go together.');
  const back = (await call('DELETE', `/${id}/stories/st-2/change`)).body.refinement as Refinement;
  assert.deepEqual([back.stories[1].title, back.clashes!.map(({ id }) => id)], [refinement.stories[1].title, ['x-3', 'x-1']], 'the pair that the change had settled is back too');
  const { stories } = (await call('PATCH', `/${id}/stories/st-2`, { acceptance: ['Without a visit the day says so'] })).body.refinement as Refinement;
  assert.doesNotMatch(page({ stories, clashes: settled.clashes }), /go together/, 'gone once its words are');

  checker.answers.comparing = () => 'no answer at all';
  await call('POST', `/${id}/write`, { again: true });
  const unchecked = await rested(id);
  assert.deepEqual([unchecked.failure, unchecked.clashes], [null, null]);
  assert.equal(model.asked.some(({ name }) => name === 'comparing'), false);
});

test('a sentence about Stories calls each one by its short name, and by its whole title when that name could mean another', () => {
  const stories = ['Loans: lend and take back', 'Shelves: list', 'Shelves: move a book', 'Catalogue', 'Sign in: codes (4 digits)'].map(title => ({ title }));
  const said = (text: string) => calledShort(text, stories);
  assert.equal(said('Loans: lend and take back and Shelves: move a book change the same place'), '“Loans” and “Shelves: move a book” change the same place');
  assert.equal(said('Take it out of “Loans: lend and take back”, "Sign in: codes (4 digits)" keeps it'), 'Take it out of “Loans”, “Sign in” keeps it');
  assert.equal(said('the list in St Sign in: codes (4 digits)'), 'the list in “Sign in”');
  assert.equal(said('Catalogue shows it, and so do Shelves: listed ones'), 'Catalogue shows it, and so do Shelves: listed ones');
  assert.equal(calledShort('Catalogue shows it', [{ title: 'Catalogue' }]), 'Catalogue shows it');
});

test('the order and the contradictions are looked for at the same time, and both are kept', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested } } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  let compared = () => {};
  const comparing = new Promise<void>(done => { compared = done; });
  checker.answers.ordering = async () => { await comparing; return { stories: [{ id: 'st-2', uses: [{ data: 'The visits', madeBy: 'st-1' }] }] }; };
  checker.answers.comparing = () => { compared(); return { clashes: [{ kind: 'contradiction', stories: [{ id: 'st-1', words: 'stands at the top' }, { id: 'st-2', words: 'an empty day' }], because: 'One empties the day', change: 'st-2', proposal: 'Keep the visits' }] }; };
  await call('POST', `/${id}/write`, {});
  const { failure, stories, clashes, compared: done } = await rested(id);
  assert.deepEqual([failure, done, stories.map(({ dependsOn }) => dependsOn), clashes!.map(({ change }) => change)], [null, true, [[], ['st-1']], ['st-2']]);
});

test('the model is told to take rules that no screen shows from the code, and to read the files that hold them', async t => {
  const { model } = await written(t);
  const system = (name: string) => model.asked.find(asked => asked.name === name)!.system;
  assert.match(system('stories'), /rules that no screen shows[^]*with the number and the unit as the code has them/);
  assert.match(system('outline'), /Name the files that hold its rules too/);
});

test('work on all Stories together that failed goes on without writing them again', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  model.answers.ordering = () => { model.status = 401; return {}; };
  model.answers.joining = () => { model.status = 401; return { missing: [] }; };
  await call('POST', `/${id}/write`, {});
  const stopped = await rested(id);
  assert.deepEqual([stopped.failure?.kind, stopped.joined, stopped.compared], ['write', true, false]);
  model.status = 200;
  model.answers.ordering = () => ({ stories: [{ id: 'st-2', uses: [{ data: 'The visits', madeBy: 'st-1' }] }] });
  const before = model.asked.length;
  assert.equal((await call('POST', `/${id}/write`, {})).status, 202);
  assert.deepEqual((await rested(id)).stories[1].dependsOn, ['st-1']);
  assert.deepEqual(model.asked.slice(before).map(({ name }) => name), ['ordering']);
});

test('the answers stand right before the Stories they hold for', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer: 'A new ledger' });
  await call('POST', `/${id}/write`, {});
  await rested(id);
  assert.match(model.asked.find(entry => entry.name === 'stories')!.text, /These answers hold[^\n]*\n- q-1 Which ledger is it\? A new ledger\n\nOur own proposals, which nobody confirmed\.[^\n]*\n- q-2 Who may change a visit\? Every planner\n\nWrite out/, 'a proposal is no answer of the client');
});

test('a prototype in one large page is read in parts, and a Story is written from the pieces it rests on', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const filler = (count: number) => Array.from({ length: count }, (_, index) => `<div class="row">Row number ${index} of the example</div>`).join('\n');
  const page = `<html><style>${'.a{color:red}\n'.repeat(60_000)}</style><body>${filler(3500)}\n<section><h1>All visits of today</h1></section>\n${filler(3500)}\n<script>const font='${'QUJD'.repeat(300_000)}';\n${'function lib(a){return a};'.repeat(10_000)}\n</script><h1>Certificate for the client</h1>\n</body></html>`;
  assert(page.length > 2_300_000);
  model.answers.prototype = ({ text }) => ({ found: ['All visits of today', 'Certificate for the client'].filter(title => text.includes(title)).map(title => ({ what: `Screen ${title}`, kind: 'screen', quote: title })) });
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, screens: [{ name: 'Certificate', does: 'Shows the certificate', evidence: [{ path: 'index.html', quote: 'Certificate for the client' }] }] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const dropped = await drop(id, 'index.html', page);
  assert.equal(dropped.status, 201);
  assert.match(dropped.body.refinement.skipped[0].why, /^Unfold reads [\d,]+ of the 2,\d{3},\d{3} characters of this page\. Left out: 840,0\d\d of styling; 1,199,\d{3} of pictures, fonts and other files inside it; 259,200 of very long lines, such as a library or data\.$/);
  await call('POST', `/${id}/read`);
  const refinement = await rested(id);
  assert.equal(refinement.failure, null);
  assert.deepEqual(refinement.unread, []);
  const parts = model.asked.filter(entry => entry.name === 'prototype');
  assert(parts.length >= 4 && parts.every(entry => entry.text.length < 101_000));
  assert.equal(parts.some(entry => entry.text.includes('color:red') || entry.text.includes('QUJDQUJD')), false, 'styling and embedded files are not read');
  assert.match(model.asked.find(entry => entry.name === 'essence')!.text, /- \[screen\] Screen All visits of today \(index\.html: "All visits of today"\)\n- \[screen\] Screen Certificate for the client/);
  assert.deepEqual(refinement.essence!.screens[0].evidence, [{ path: 'index.html', quote: 'Certificate for the client' }]);
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const [first] = model.asked.filter(entry => entry.name === 'stories' && entry.text.includes('of e-1 Planning'));
  assert.match(first.text, /<h1>Certificate for the client<\/h1>/, 'the end of the page is there, not only its beginning');
});

test('a page that is one long line of code is the prototype itself and stays whole', () => {
  const page = `<html><script>${'const screen=1;'.repeat(20_000)}</script></html>`;
  const { files, skipped } = unpackMaterial('index.html', 'prototype', Buffer.from(page));
  assert.equal(files[0].content.toString(), page);
  assert.deepEqual(skipped, []);
  assert.match(unpackMaterial('index.html', 'prototype', Buffer.from('a b\n'.repeat(900_000))).skipped[0].why, /3 MiB/);
});

test('an excerpt keeps the text around the words that were found', () => {
  const text = `${'a '.repeat(500)}first place ${'b '.repeat(500)}second place ${'c '.repeat(500)}`;
  const shown = excerpt(text, ['First  place', 'second place', 'not there'], 300);
  assert(shown.includes('first place') && shown.includes('second place') && shown.length < 400);
  assert.match(excerpt(text, [], 100), /^a a [\s\S]*\[the rest of this file is left out\]$/);
  assert.equal(excerpt('short', [], 100), 'short');
});

test('a second model reads the same files in a refinement of its own, and both outcomes stand side by side', async t => {
  const strong = await modelStandIn();
  t.after(() => strong.close());
  const own = await modelStandIn();
  t.after(() => own.close());
  own.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: [{ what: 'Certificate as a file', why: 'It was said', evidence: [] }] });
  own.refuseFiles = true;
  const app = await application('live', config => { config.refiner = { ...settings(strong.url), name: 'Strong', goesTo: 'A cloud in Europe', others: [{ ...settings(own.url), model: 'own', name: 'Own', goesTo: 'Our own server' }] }; });
  t.after(() => app.close());
  const password = randomBytes(24).toString('hex');
  app.app.store.addUser({ id: 'po', name: 'po', role: 'operator', passwordHash: await hashPassword(password) });
  const { cookie } = await login(app.url, 'po', password);
  const call = async (method: string, path: string, body?: object) => request(app.url, `/api/refinements${path}`, { method, cookie, ...(body ? { body } : {}) });
  const rested = async (id: string) => { for (;;) { const { body } = await call('GET', `/${id}`); if (!body.refinement.work) return body; await new Promise(resolve => setTimeout(resolve, 10)); } };
  const { id } = (await call('POST', '', { name: 'Planner', client: 'Client' })).body.refinement;
  assert.deepEqual((await call('GET', `/${id}`)).body.readers, [{ name: 'Strong', goesTo: 'A cloud in Europe' }, { name: 'Own', goesTo: 'Our own server' }]);
  for (const [name, content] of [['planner.zip', zipOf(planner)], ['scan.pdf', Buffer.from('%PDF-1.4 no text')]] as const) assert.equal((await fetch(`${app.url}/api/refinements/${id}/files?${new URLSearchParams({ name, origin: name === 'scan.pdf' ? 'context' : '' })}`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1', 'content-type': 'application/octet-stream' }, body: new Uint8Array(content) })).status, 201);
  assert.equal((await call('POST', `/${id}/read`, { reader: 'Nobody' })).status, 400);
  assert.equal((await call('POST', `/${id}/read`, { reader: 'Strong' })).status, 202);
  assert.deepEqual((await rested(id)).runs, [], 'one reading is nothing to compare');
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const before = own.asked.length;
  const again = await call('POST', `/${id}/again`, { reader: 'Own' });
  assert.equal(again.status, 202);
  const other = again.body.refinement.id;
  assert.notEqual(other, id);
  const { refinement, runs } = await rested(other);
  assert.equal(before, 0, 'the other model saw nothing until somebody chose it');
  assert.deepEqual([refinement.reader, refinement.model, refinement.client, refinement.materials.length, refinement.stories.length], ['Own', 'own', 'Client', 3, 0]);
  assert.match(refinement.unread[0].why, /Own does not open PDF files|could not be read|PDF/);
  assert.equal(refinement.unread[0].path, 'scan.pdf');
  assert.deepEqual(runs.map((run: { reader: string; epics: object[]; hidden: string[] }) => [run.reader, run.epics.length, run.hidden]), [['Strong', 2, ['Hours to the ledger']], ['Own', 0, ['Certificate as a file']]]);
  assert.deepEqual(onlyIn(runs[1], runs), [{ label: 'Not on any screen', entries: ['Certificate as a file'] }]);
  await call('POST', `/${other}/write`, {});
  await rested(other);
  assert(own.asked.some(entry => entry.name === 'stories'), 'the Stories come from the model that read');
  const shown = await rested(id);
  assert.equal(shown.refinement.reader, 'Strong');
  assert.match(comparePage({ ...shown, open: new Set() }), /The outcomes side by side[\s\S]*What only one of them found[\s\S]*How each divides the work/);
});

test('a refinement whose model is no longer set says so, and one from before there was a choice goes on', async t => {
  const { app, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const store = new RefinementStore(app.app.store.db);
  const { reader, ...older } = store.get(id)!;
  assert.equal(reader, undefined);
  store.save({ ...older, model: 'stand-in' } as Refinement);
  assert.equal((await call('POST', `/${id}/read`)).status, 202);
  assert.equal((await rested(id)).reader, 'stand-in');
  store.save({ ...store.get(id)!, reader: 'Gone', model: 'gone' });
  const refused = await call('POST', `/${id}/write`, {});
  assert.deepEqual([refused.status, refused.body.error.code], [409, 'refiner_gone']);
});

test('every model to choose from has a name and a key of its own that Unfold never shows', t => {
  const name = 'UNFOLD_REFINER_TEST_OTHER';
  process.env[name] = randomBytes(12).toString('hex');
  t.after(() => { delete process.env[name]; });
  const one = { baseUrl: 'https://litellm.test/v1', keyEnv: 'UNFOLD_REFINER_TEST_KEY', model: 'one' };
  const both = refinerSettings({ ...one, others: [{ ...one, keyEnv: name, model: 'two', name: 'Two', goesTo: 'Our own server', parallel: 1 }] }, 'live')!;
  assert.deepEqual([both.model, both.others?.[0].name, both.others?.[0].parallel, both.parallel], ['one', 'Two', 1, 4]);
  assert.equal('others' in refinerSettings(one, 'live')!, false);
  assert(knownSecrets({ runtime: {}, auth: {}, refiner: both } as unknown as AppConfig).includes(process.env[name]!));
  assert.throws(() => refinerSettings({ ...one, others: [one] }, 'live'), /names one twice/);
  assert.throws(() => refinerSettings({ ...one, others: [{ ...one, name: 'Two', others: [] }] }, 'live'), /others\[0\]\.others is not a setting/);
  assert.throws(() => refinerSettings({ ...one, others: [{ ...one, name: 'Two', keyEnv: 'UNFOLD_REFINER_UNSET_X' }] }, 'live'), /others\[0\]\.keyEnv names/);
});

test('a person agrees with the smaller proposals at once and the heavy question stays open', async t => {
  const { operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const read = await rested(id);
  const model = { mayEdit: true, mayStart: true, reads: true, readers: [], open: new Set<string>(), filter: 'all' };
  assert.match(questionsPage({ ...model, refinement: read }), /1 question moves the amount of work/);
  assert.equal((await call('POST', `/${id}/assume`, { weight: 'light' })).status, 400);
  const { refinement } = (await call('POST', `/${id}/assume`, { weight: 'normal' })).body as { refinement: Refinement };
  assert.deepEqual(refinement.questions.map(({ weight, state }) => [weight, state]), [['high', 'open'], ['normal', 'assumed']]);
});

test('an answer that no Story goes by is for a person to look at, until the answer changes or the work is divided again', async t => {
  const { operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  assert.equal((await call('POST', `/${id}/questions/q-2`, { checked: true })).body.error.code, 'refinement_question_open');
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const placed = async () => ((await call('GET', `/${id}/sheet`)).body as StorySheet).unplaced;
  const answer = async (body: object) => (await call('POST', `/${id}/questions/q-2`, body)).body.refinement as Refinement;
  const page = (refinement: Refinement, mayEdit = true) => storiesPage({ refinement, mayEdit, mayStart: true, reads: true, open: new Set(), filter: 'all' });
  assert.deepEqual(await placed(), ['q-2']);
  assert.doesNotMatch(page(await rested(id)), /in no story/, 'it is still open');
  const settled = await answer({ state: 'assumed' });
  assert.match(wordsOn(page(settled)), /1 answer is named in no story .* Who may change a visit\? Every planner Add a story Nothing to add/);
  assert.match(page(settled), /data-answer="q-2"[^]*data-action="refine-checked"/);
  assert.doesNotMatch(page(settled, false), /refine-checked/);
  assert.match(storyForm(settled, null, 'ep-1', [], ['q-2']), /name="acceptance"[^>]*>Every planner<\/textarea>[^]*open[^]*The answers it goes by[^]*name="assumes" value="q-2" checked>[^]*Who may change a visit\?[^]*name="assumes" value="q-1">/);

  assert.equal((await answer({ checked: true })).questions[1].checkedBy, settled.questions[1].answeredBy);
  assert.deepEqual(await placed(), []);
  assert.deepEqual([(await answer({ state: 'answered', answer: 'Every planner' })).questions[1].checkedBy, await placed()], [settled.questions[1].answeredBy, []], 'the same answer');
  assert.deepEqual([(await answer({ state: 'answered', answer: 'Only the lead' })).questions[1].checkedBy, await placed()], [undefined, ['q-2']]);

  const { version, epicId } = (await rested(id)).stories[0];
  await call('PATCH', `/${id}/stories/st-1`, { version, epicId, assumes: ['q-1', 'q-2'] });
  assert.deepEqual(await placed(), []);
  await call('PATCH', `/${id}/stories/st-1`, { assumes: ['q-1'] });
  await answer({ checked: true });
  await call('POST', `/${id}/write`, { again: true });
  await rested(id);
  assert.deepEqual(await placed(), ['q-2']);
});

test('a checker finds the Stories behind the answers that no Story names, and says of the others what is missing or why nothing is', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const more = (ask: string, proposal: string) => ({ ask, why: '', proposal, options: [], weight: 'normal', evidence: [] });
  model.answers.essence = given => {
    const said = plannerAnswers.essence(given) as { questions: object[] };
    return { ...said, questions: [...said.questions, more('Does it plan by itself?', 'Yes, at night'), more('Is the list printed?', 'Yes, every morning'), more('How many planners are there?', 'Three'), more('Who gets a copy?', 'The driver')] };
  };
  await call('POST', `/${id}/read`);
  await rested(id);
  const built = (story: string, words: string) => ({ id: story, words }), found = (number: number, follows: string, stories: object[] = [], because = '') => ({ number, asks: '', stories, follows, because });
  checker.answers.answering = () => ({ answers: [
    found(1, 'story', [built('st-1', 'without a technician stands at the top'), built('st-1', 'An empty day'), built('st-2', 'words nobody wrote')]),
    found(2, 'story', [built('st-1', 'Planning by itself')]),
    found(3, 'nobody', [], 'st-1 prints nothing'),
    found(4, 'nothing', [], 'It is only how many people there are'),
    found(5, 'perhaps', [], 'Hard to say'),
  ] });
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id), { system, text } = checker.asked.find(({ name }) => name === 'answering')!;
  assert.match(text, /^The answers:\n1\. Who may change a visit\? The answer: Every planner\n2\. Does it plan by itself\?[^]*The Stories:\nst-1 [^]*Not here: Planning by itself/);
  assert.match(system, /never copy from such a line/);
  assert.deepEqual(refinement.stories.map(({ assumes, version }) => [assumes, version]), [[['q-1', 'q-2'], 1], [['q-1'], 1]]);
  assert.deepEqual(refinement.questions.map(({ finding, checkedBy }) => [finding, checkedBy]), [[undefined, undefined], [undefined, undefined], [undefined, undefined], ['“Visits: list of today” prints nothing', undefined], ['It is only how many people there are', refinement.reader], [undefined, undefined]]);

  const settled = (await call('POST', `/${id}/assume`, {})).body.refinement as Refinement;
  const page = (shown: Refinement, mayEdit = true) => storiesPage({ refinement: shown, mayEdit, mayStart: true, reads: true, open: new Set(), filter: 'all' });
  assert.match(wordsOn(page(settled)), /3 answers are named in no story .* Yes, every morning “Visits: list of today” prints nothing .* 1 answer asks for nothing to be built .* It is only how many people there are/);
  const only = { ...settled, questions: settled.questions.filter(({ id }) => ['q-1', 'q-2', 'q-4'].includes(id)) };
  assert.match(page(only), /1 answer asks for work that is in no story[^]*Add a story for it, or change the answer/);
  const looked = (await call('POST', `/${id}/questions/q-4`, { checked: true })).body.refinement as Refinement;
  assert.deepEqual([looked.questions[3].finding, looked.questions[3].checkedBy], [undefined, 'po']);
  const changed = (await call('POST', `/${id}/questions/q-5`, { state: 'answered', answer: 'Thirty, and each sees only their own' })).body.refinement as Refinement;
  assert.deepEqual([changed.questions[4].finding, changed.questions[4].checkedBy], [undefined, undefined]);

  checker.answers.answering = () => 'no answer at all';
  await call('POST', `/${id}/write`, { again: true });
  const without = await rested(id);
  assert.deepEqual([without.failure, without.stories[0].assumes, without.questions.some(({ finding, checkedBy }) => finding || checkedBy)], [null, ['q-1'], false]);
});

test('work that an answer asks for and no Story builds is added after a second look, to a Story or as one of its own', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  const more = (ask: string, proposal: string) => ({ ask, why: '', proposal, options: [], weight: 'normal', evidence: [] });
  model.answers.essence = given => {
    const said = plannerAnswers.essence(given) as { questions: object[] };
    return { ...said, questions: [...said.questions, more('Is the list printed?', 'Yes, every morning'), more('Who gets a copy?', 'The driver, by mail'), more('Does the driver hear of a change?', 'Yes, in the same mail'), more('Is an empty day shown?', 'Yes'), more('Who signs it off?', 'The lead')] };
  };
  await call('POST', `/${id}/read`);
  await rested(id);
  checker.answers.answering = ({ text }) => ({ answers: [...text.matchAll(/^(\d+)\. /gm)].map(([, number]) => ({ number: Number(number), asks: '', stories: [], follows: 'nobody', because: 'Nothing does this' })) });
  const place = (number: number, given: object) => ({ number, story: 'none', words: '', missing: 'Something', addTo: 'none', epic: 'e-1', title: '', kind: 'crud', check: 'It is there', ...given }), copy = { title: 'Copy: a mail for the driver', kind: 'external-write' };
  checker.answers.adding = () => ({ answers: [
    place(1, { story: 'st-1', words: 'A visit without a technician' }),
    place(2, { missing: 'A print of the list', addTo: 'st-1', check: 'The planner prints the list of st-1' }),
    place(3, { ...copy, missing: 'A mail to the driver', check: 'The driver gets the list by mail' }),
    place(4, { ...copy, missing: 'A mail when it changes', check: 'The driver gets a mail when a visit moves' }),
    place(5, { addTo: 'st-1', check: 'An empty day says so' }),
    place(6, {}),
  ] });
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id), [visits, mail, ledger] = refinement.stories;
  assert.equal(refinement.failure, null);
  assert.match(checker.asked.find(({ name }) => name === 'adding')!.text, /^The answers:\n1\. Who may change a visit\? The answer: Every planner\n[^]*The Epics:\n- e-1 Planning: [^]*The Stories:\nst-1 /);
  assert.deepEqual([visits.id, mail.id, ledger.id, refinement.stories.length, mail.written, visits.version, mail.version], ['st-1', 'st-3', 'st-2', 3, true, 2, 1]);
  assert.deepEqual([visits.assumes, mail.assumes], [['q-1', 'q-2', 'q-6', 'q-3'], ['q-4', 'q-5', 'q-1']], 'they go by the answers, also when the model that writes names none');
  assert(visits.acceptance.includes('The planner prints the list of “Visits: list of today”'), 'without the id the model gave');
  assert.deepEqual([visits.fills, mail.fills], [[{ what: 'A print of the list', usedBy: 'q-3' }], [{ what: 'A mail to the driver', usedBy: 'q-4' }, { what: 'A mail when it changes', usedBy: 'q-5' }]], 'one Story for what gets the same title');
  assert.deepEqual(refinement.questions.map(({ finding }) => finding), [undefined, undefined, undefined, undefined, undefined, undefined, 'Nothing does this']);
  assert.match(model.asked.filter(({ name }) => name === 'stories').at(-1)!.text, /The answer to q-4 and q-5 asks for it, and no Story did it yet: A mail to the driver; A mail when it changes\. It must hold that: The driver gets the list by mail The driver gets a mail when a visit moves$/m);

  const settled = (await call('POST', `/${id}/assume`, {})).body.refinement as Refinement;
  const page = storiesPage({ refinement: settled, mayEdit: true, mayStart: true, reads: true, open: new Set(), filter: 'all' });
  assert.match(wordsOn(page), /1 answer asks for work that is in no story .* Who signs it off\? .* 3 answers asked for work that was in no story, now added A print of the list Asked for in the answer to “Is the list printed\?”, now in Visits: list of today/);
  assert.equal(checker.asked.filter(({ name }) => name === 'adding').length, 1);
});

test('a second look that names a Story and still gives the missing work a place of its own adds that work', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested } } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const second = { number: 1, story: 'st-1', words: 'A visit without a technician', missing: 'An export of the list', covers: [], epic: 'e-1', kind: 'crud', check: 'The planner gets the list as a file' };
  checker.answers.answering = () => ({ answers: [{ number: 1, asks: '', stories: [], follows: 'nobody', because: 'The list is shown and never exported' }] });
  const added = async (given: object) => { checker.answers.adding = () => ({ answers: [{ ...second, ...given }] }); await call('POST', `/${id}/write`, { again: true }); const { stories, questions } = await rested(id); return { filled: stories.flatMap(story => story.fills?.map(({ what }) => [story.id, what]) ?? []), open: questions.some(({ finding }) => finding) }; };

  assert.deepEqual(await added({ addTo: 'none', title: 'List: export to a file' }), { filled: [['st-3', 'An export of the list']], open: false });
  assert.deepEqual(await added({ addTo: 'st-1', title: '' }), { filled: [], open: false });
  assert.deepEqual(await added({ addTo: 'none', title: '' }), { filled: [], open: false });
});

test('work that is added for an answer is no longer a gap or left out, unless a person left it out', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const thing = (what: string) => ({ what, why: 'It was said', evidence: [] }), asks = (ask: string, proposal: string) => ({ ask, why: '', proposal, options: [], weight: 'normal', evidence: [] });
  model.answers.essence = given => {
    const said = plannerAnswers.essence(given) as { questions: object[]; setAside: object[] };
    return { ...said, hidden: ['Hours to the ledger', 'Print of the list', 'Sign-off by the lead'].map(thing), setAside: [...said.setAside, thing('Mail to the driver')], questions: [said.questions[0], asks('Is the list printed?', 'Yes, every morning'), asks('Who gets a copy?', 'The driver, by mail'), asks('Who signs it off?', 'The lead')] };
  };
  model.answers.placing = () => ({ points: [] });
  checker.answers.answering = ({ text }) => ({ answers: [...text.matchAll(/^(\d+)\. /gm)].map(([, number]) => ({ number: Number(number), asks: '', stories: [], follows: 'nobody', because: 'Nothing does this' })) });
  const place = (number: number, given: object) => ({ number, story: 'none', words: '', addTo: 'none', epic: 'e-1', title: '', kind: 'crud', check: `Check ${number}`, ...given });
  checker.answers.adding = () => ({ answers: [
    place(1, { missing: 'The list on paper, a print', addTo: 'st-1', covers: ['h-2', 'x-1', 'h-1'] }),
    place(2, { missing: 'A copy', title: 'Copy: a mail for the driver', covers: ['x-2'] }),
    place(3, { missing: 'A button', title: 'Day: sign-off by the lead', covers: ['h-3', 'x-3'] }),
  ] });
  await call('POST', `/${id}/read`);
  await rested(id);
  const missing = async () => ((await call('GET', `/${id}/sheet`)).body as StorySheet).missing.map(point => point.id);
  const written = async (input: object) => { await call('POST', `/${id}/write`, input); const { stories, essence, questions } = await rested(id); return { covers: stories.map(story => [story.id, story.covers]), aside: essence!.setAside.map(({ what, keep, keptBy }) => [what, keep, ...keptBy ? [keptBy] : []]), open: questions.filter(({ finding }) => finding).map(({ ask }) => ask) }; };

  assert.deepEqual(await written({}), { covers: [['st-1', ['c-1', 's-1', 'h-2']], ['st-3', ['x-2']], ['st-4', ['h-3']], ['st-2', ['h-1']]], aside: [['Weather widget', false], ['Mail to the driver', true, 'q-3']], open: [] });
  assert.deepEqual(await missing(), []);
  assert.match(checker.asked.find(({ name }) => name === 'adding')!.text, /\n\nIn no Story:\n- h-2 Print of the list\n- h-3 Sign-off by the lead\n- x-1 Weather widget\n- x-2 Mail to the driver\n\nThe Epics:/);

  const added = checker.answers.adding;
  checker.answers.adding = () => ({ answers: [] });
  assert.deepEqual((await written({ again: true })).aside, [['Weather widget', false], ['Mail to the driver', false]], 'it is asked again when the work is divided again');
  assert.deepEqual(await missing(), ['h-2', 'h-3']);
  await call('POST', `/${id}/aside/h-3`, { keep: false });
  checker.answers.adding = added;
  assert.deepEqual(await written({ again: true }), { covers: [['st-1', ['c-1', 's-1', 'h-2']], ['st-3', ['x-2']], ['st-2', ['h-1']]], aside: [['Weather widget', false], ['Mail to the driver', true, 'q-3'], ['Sign-off by the lead', false]], open: ['Who signs it off?'] });
  assert.deepEqual(await missing(), []);
});

test('the Stories page opens with what is built and for whom, and many Epics start folded', () => {
  const epics = Array.from({ length: 5 }, (_, index) => ({ id: `e-${index + 1}`, title: `Epic ${index + 1}`, outcome: 'It works' }));
  const refinement = { id: 'rf-1', language: 'en', work: null, joined: true, questions: [], epics, stories: [], essence: { purpose: 'Planners see every visit', people: [{ name: 'Planner', needs: 'a list' }], core: [], screens: [], hidden: [], setAside: [] } };
  const page = (open: Set<string>, few = 5) => storiesPage({ refinement: { ...refinement, epics: epics.slice(0, few) }, mayEdit: true, mayStart: true, reads: true, open, filter: 'all' });
  const unfolded = (html: string) => html.match(/<details [^>]*id="epic-[^>]* open>/g)?.length ?? 0;
  assert.match(page(new Set()), /Planners see every visit[^]*Planner[^]*Epic 1/);
  assert.equal(unfolded(page(new Set())), 0);
  assert.equal(unfolded(page(new Set(['epic-e-2']))), 1);
  assert.equal(unfolded(page(new Set(), 3)), 3);
});

test('the last things the model wrote down stay in sight while it works, and a restart is told', () => {
  const work = { kind: 'read', step: 'context', startedAt: '2026-01-01T00:00:00Z', done: 1, of: 3, latest: 'Newest', trail: ['Oldest', 'Older'], storyId: '', restarts: 1 };
  const html = workNote({ refinement: { language: 'en', work }, mayEdit: true });
  assert.match(html, /Unfold restarted in between[^]*Newest[^]*Older[^]*Oldest/);
});

test('Stories that were cut too small become one that delivers all of it, and work on another system stays apart', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const cut = (title: string, more = {}) => ({ title, kind: 'crud', worth: 'should', covers: [], files: [], ...more });
  model.answers.outline = () => ({ epics: [
    { title: 'Planning', outcome: 'A planner runs the day', stories: [cut('Visits: list', { covers: ['s-1'] }), cut('Visits: detail', { worth: 'must', files: ['src/pages/Visits.tsx'] }), cut('Visits: one field'), cut('Visits: form'), cut('Rights: roles'), cut('Setup: project', { kind: 'foundation' }), cut('Setup: page for a wrong address')] },
    { title: 'Ledger', outcome: 'Hours arrive by themselves', stories: [cut('Ledger: hours every night', { kind: 'external-write', covers: ['h-1'] })] },
  ] });
  model.answers.merging = () => ({ groups: [{ keep: 'st-1', join: ['st-2', 'st-3', 'st-4', 'st-8'], title: 'Visits: list, detail and form' }, { keep: 'st-6', join: ['st-7', 'st-2'], title: '' }] });
  await call('POST', `/${id}/write`, {});
  const { stories, epics, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.map(story => story.id), ['st-1', 'st-5', 'st-6', 'st-8']);
  assert.deepEqual([stories[0].covers, epics.length], [['s-1'], 2]);
  assert.match(model.asked.find(({ name }) => name === 'merging')!.text, /8 Stories for 2 screens/);
});

test('a model that fails for a moment is asked again, and a refusal that stays is not', async t => {
  const model = await modelStandIn();
  t.after(() => model.close());
  const question = { name: 'joining', system: 'nobody can fill in', parts: [{ text: 'x' }], schema: { type: 'object' } };
  const patient = new StructuredModel(settings(model.url), { waits: [1, 1] });
  let left = 2;
  const flaky: typeof fetch = async (url, init) => { if (left) { left -= 1; return new Response('{"error":{"message":"overloaded"}}', { status: 503 }); } return fetch(url, init); };
  assert.deepEqual((await new StructuredModel(settings(model.url), { waits: [1, 1], fetch: flaky }).ask(question)).value, { missing: [] });
  let calls = 0;
  const count = (status: number): typeof fetch => async () => { calls += 1; return new Response('{"error":{"message":"no"}}', { status }); };
  await assert.rejects(new StructuredModel(settings(model.url), { waits: [1, 1], fetch: count(503) }).ask(question), { code: 'provider_error' });
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(new StructuredModel(settings(model.url), { waits: [1, 1], fetch: count(401) }).ask(question), { code: 'key_rejected' });
  assert.equal(calls, 1);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 20);
  await assert.rejects(new StructuredModel(settings(model.url), { waits: [60_000, 60_000], fetch: count(503) }).ask({ ...question, signal: stop.signal }), { code: 'stopped' });
  assert.deepEqual((await patient.ask(question)).value, { missing: [] });
});

test('an outage of minutes is waited out with longer pauses and told, and only a model that breaks on a file gives up sooner', async t => {
  const model = await modelStandIn();
  t.after(() => model.close());
  let calls = 0;
  const down: typeof fetch = async () => { calls += 1; return new Response('{"error":{"message":"overloaded"}}', { status: 503 }); };
  const waits = [1, 1, 1, 1, 1];
  const question = { name: 'joining', system: 'nobody can fill in', parts: [{ text: 'x' }], schema: { type: 'object' } };
  await assert.rejects(new StructuredModel(settings(model.url), { waits, fetch: down }).ask(question), { code: 'provider_error' });
  assert.equal(calls, 6);
  calls = 0;
  const withFile = { ...question, parts: [{ pdf: { name: 'a.pdf', content: Buffer.from('x') } }] };
  await assert.rejects(new StructuredModel(settings(model.url), { waits, fetch: down }).ask(withFile), { code: 'provider_error' });
  assert.equal(calls, 6, 'a model that is down says nothing about the file');
  calls = 0;
  const broken: typeof fetch = async () => { calls += 1; return new Response('{"error":{"message":"internal error"}}', { status: 500 }); };
  await assert.rejects(new StructuredModel(settings(model.url), { waits, fetch: broken }).ask(withFile), { code: 'file_refused' });
  assert.equal(calls, 3);
  const told: unknown[] = [];
  const back: typeof fetch = async (url, init) => calls++ < 4 ? down(url, init) : fetch(url, init);
  await new StructuredModel(settings(model.url), { waits, fetch: back }).ask({ ...question, onWait: waiting => told.push(waiting?.code ?? null) });
  assert.deepEqual(told.slice(0, 2), ['provider_error', null]);
  assert.equal(told.at(-1), null);
});

test('the page hears of a wait only when every question waits', async () => {
  const until = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
  const asked: { onWait: NonNullable<Parameters<StructuredModel['ask']>[0]['onWait']>; answer: () => void }[] = [];
  const model = { model: 'm', ask: (question: Parameters<StructuredModel['ask']>[0]) => new Promise<StructuredAnswer>(resolve => { asked.push({ onWait: question.onWait!, answer: () => resolve({ value: {}, use: { inputTokens: 0, outputTokens: 0 } }) }); }) };
  const told: (string | undefined)[] = [];
  const refiner = new Refiner(model, { ...settings('http://model.example'), name: 'Stand-in', goesTo: '' } as RefinerSettings, () => {}, undefined, waiting => told.push(waiting?.code));
  const ask = (name: string) => (refiner as unknown as { ask(question: object): Promise<unknown> }).ask({ name, parts: [] });
  const both = [ask('one'), ask('two')];
  asked[0].onWait({ code: 'provider_error', until: until(40) });
  assert.deepEqual(told, []);
  asked[1].onWait({ code: 'provider_error', until: until(20) });
  assert.deepEqual(told, ['provider_error']);
  asked[1].onWait(null);
  assert.deepEqual(told, ['provider_error', undefined]);
  asked[1].onWait({ code: 'provider_error', until: until(2) });
  assert.equal(told.length, 2, 'a pause of two seconds is not worth a message');
  asked.forEach(({ answer }) => answer());
  await Promise.all(both);
});

test('a wait for the model says who it waits for and when it is asked again', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const work = { kind: 'write', step: 'divide', startedAt: '2026-01-01T00:00:00Z', done: 0, of: 1, latest: '', storyId: '', waiting: { code: 'provider_error', until: '2026-01-01T00:00:40Z' } };
  assert.match(workNote({ refinement: { language: 'en', reader: 'Opus', work }, mayEdit: true }, now), /Opus is not answering right now\.<\/strong> Unfold tries again by itself<span aria-hidden="true"> in 40 seconds<\/span>/);
  assert.match(workNote({ refinement: { language: 'en', reader: '', model: 'opus-model', work }, mayEdit: true }, now + 41_000), /opus-model [^]*<span aria-hidden="true"> now<\/span>/);
});

test('a refusal for money waits for a running answer, and is final only when nothing runs', async t => {
  const model = await modelStandIn();
  t.after(() => model.close());
  const question = { name: 'joining', system: 'nobody can fill in', parts: [{ text: 'x' }], schema: { type: 'object' } };
  const answer = '{"choices":[{"message":{"content":"{\\"missing\\":[]}"},"finish_reason":"stop"}]}';
  const spent = () => new Response('{"error":{"message":"Budget has been exceeded! Current cost: 9.9, Max budget: 10","type":"budget_exceeded"}}', { status: 400 });
  let release = () => {};
  let running = false, refused = 0;
  const reserving: typeof fetch = async () => {
    if (running) { refused += 1; return spent(); }
    running = true;
    const body = new ReadableStream({ start: stream => { release = () => { running = false; stream.enqueue(new TextEncoder().encode(answer)); stream.close(); }; } });
    return new Response(body, { headers: { 'content-type': 'application/json' } });
  };
  const shared = new StructuredModel(settings(model.url), { waits: [1, 1], fetch: reserving });
  const first = shared.ask(question);
  await new Promise(resolve => setTimeout(resolve, 5));
  const second = shared.ask(question);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(refused, 1);
  release();
  assert.deepEqual((await first).value, { missing: [] });
  await new Promise(resolve => setTimeout(resolve, 20));
  release();
  assert.deepEqual((await second).value, { missing: [] });
  let calls = 0;
  await assert.rejects(new StructuredModel(settings(model.url), { waits: [1, 1], fetch: async () => { calls += 1; return spent(); } }).ask(question), (error: Error & { code: string }) => ['budget_exceeded', 'spend_limit_reached'].includes(error.code) && /Go on later today or tomorrow/.test(error.message));
  assert.equal(calls, 2);
});

test('a used up spending limit says whose it is', async () => {
  const told = async (message: string) => {
    const refusal = async () => new Response(JSON.stringify({ error: { message, type: 'budget_exceeded', param: null, code: '429' } }), { status: 429 });
    const model = new StructuredModel(settings('http://127.0.0.1:1/v1'), { waits: [1, 1], fetch: refusal });
    return model.ask({ name: 'joining', system: 'read', parts: [{ text: 'x' }], schema: {} }).then(() => '', (error: Error) => error.message.split(' at the model gateway')[0]);
  };
  assert.equal(await told('Budget has been exceeded! Team=planning-readers Current cost: 30.04, Max budget: 30.0'), 'The spending limit of the team “planning-readers”');
  assert.equal(await told('Budget has been exceeded! Team=0f8fad5b-d9cb-469f-a165-70867728950e Current cost: 30.04, Max budget: 30.0'), 'The spending limit of the team that Unfold’s key belongs to');
  assert.equal(await told('ExceededBudget: User=anna@example.test over budget. Spend=1.0, Budget=0.01'), 'The spending limit of the person that Unfold’s key belongs to');
  assert.equal(await told('ExceededBudget: Key over 1d budget. Spend=2.0, Budget=1.0'), 'The spending limit of Unfold’s own key');
  assert.equal(await told('Budget has been exceeded'), 'A spending limit');
});

test('twelve questions at once get through a gateway that has room for two, even before the first one answers', async t => {
  const model = await modelStandIn();
  t.after(() => model.close());
  let out = 0, refused = 0;
  const narrow: typeof fetch = async () => {
    if (out >= 2) { refused += 1; return new Response('{"error":{"message":"Budget has been exceeded! Current cost: 9.9, Max budget: 10","type":"budget_exceeded"}}', { status: 400 }); }
    out += 1;
    await new Promise(resolve => setTimeout(resolve, 30));
    out -= 1;
    return Response.json({ choices: [{ message: { content: '{"missing":[]}' }, finish_reason: 'stop' }] });
  };
  const shared = new StructuredModel(settings(model.url), { waits: [1, 1], fetch: narrow });
  const answers = await Promise.all(Array.from({ length: 12 }, () => shared.ask({ name: 'joining', system: '', parts: [{ text: 'x' }], schema: {} })));
  assert.equal(answers.length, 12);
  assert(refused >= 10 && refused < 80, String(refused));
  let calls = 0;
  const empty = new StructuredModel(settings(model.url), { waits: [1, 1], fetch: async () => { calls += 1; return new Response('{"error":{"message":"Budget has been exceeded!","type":"budget_exceeded"}}', { status: 400 }); } });
  const failed = await Promise.allSettled(Array.from({ length: 12 }, () => empty.ask({ name: 'joining', system: '', parts: [{ text: 'x' }], schema: {} })));
  assert(failed.every(({ status }) => status === 'rejected'));
  assert(calls < 40, String(calls));
});

test('a model that takes two questions at once answers all twelve, and rests as long as it asks', async () => {
  let out = 0, refused = 0;
  const busy = (header?: string) => new Response('{"error":{"message":"Max parallel requests reached for key 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}}', { status: 429, headers: header ? { 'retry-after': header } : {} });
  const answer = () => Response.json({ choices: [{ message: { content: '{"missing":[]}' }, finish_reason: 'stop' }] });
  const narrow: typeof fetch = async () => {
    if (out >= 2) { refused += 1; return busy('60'); }
    out += 1;
    await new Promise(resolve => setTimeout(resolve, 20));
    out -= 1;
    return answer();
  };
  const question = { name: 'joining', system: '', parts: [{ text: 'x' }], schema: {} };
  const shared = new StructuredModel(settings('http://model.example'), { waits: [1, 1], fetch: narrow });
  assert.equal((await Promise.all(Array.from({ length: 12 }, () => shared.ask({ ...question })))).length, 12);
  assert(refused >= 10, String(refused));
  let calls = 0;
  const times: number[] = [];
  const resting = new StructuredModel(settings('http://model.example'), { waits: [1, 1], fetch: async () => { calls += 1; times.push(Date.now()); return calls === 1 ? busy('0.2') : answer(); } });
  await resting.ask({ ...question });
  assert(times[1] - times[0] >= 190, String(times[1] - times[0]));
  calls = 0;
  const never = new StructuredModel(settings('http://model.example'), { waits: [1, 1], fetch: async () => { calls += 1; return busy(); } });
  const all = await Promise.allSettled(Array.from({ length: 6 }, () => never.ask({ ...question })));
  assert(all.every(result => result.status === 'rejected' && result.reason.code === 'rate_limited'));
  assert(calls <= 36, String(calls));
});

test('a question with a PDF that a gateway refuses in its own words counts as a refused file', async () => {
  const parts = [{ text: 'x' }, { pdf: { name: 'a.pdf', content: Buffer.from('%PDF') } }];
  const answering = (status: number, message: string, count = { calls: 0 }) => ({ count, model: new StructuredModel(settings('http://model.example'), { waits: [1, 1], fetch: async () => { count.calls += 1; return Response.json({ error: { message } }, { status }); } }) });
  const ask = (model: StructuredModel, given: typeof parts | { text: string }[] = parts) => model.ask({ name: 'facts', system: '', parts: given, schema: {} });
  await assert.rejects(ask(answering(400, 'Failed to deserialize the JSON body into the target type: messages[1]: data did not match any variant of untagged enum MessageContent').model), { code: 'file_refused' });
  await assert.rejects(ask(answering(401, 'Invalid API key').model), { code: 'key_rejected' });
  const broken = answering(500, 'Internal server error');
  await assert.rejects(ask(broken.model), { code: 'file_refused' });
  assert.equal(broken.count.calls, 3, 'a failure that may pass is tried again first');
  await assert.rejects(ask(answering(400, 'Failed to deserialize').model, [{ text: 'x' }]), { code: 'refused' });
});

test('what is set aside says what comes instead only when that rests on what stays', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const before = plannerAnswers.essence;
  model.answers.essence = asked => ({ ...before(asked) as object, setAside: [{ what: 'Route map', why: 'For later', instead: 'The planner sees every visit in a list', evidence: [] }, { what: 'Weather', why: 'Nobody asked', instead: 'Customers call us', evidence: [] }, { what: 'Dark mode', why: 'Decoration', instead: '', evidence: [] }] });
  await call('POST', `/${id}/read`);
  const { essence } = await rested(id);
  assert.deepEqual(essence!.setAside.map(entry => entry.instead), ['The planner sees every visit in a list', undefined, undefined]);
});

test('the name of a person stands apart from their part in the work, and only when the material holds it', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const people = [{ part: 'Planner (Anna)', who: ['Anna', 'Zoë'], needs: 'one list of today' }, { part: 'Bookkeeper', who: ['Ann'], needs: 'hours that are right' }, { part: 'Anna', who: ['Anna'], needs: 'less to type' }, { part: 'Technician', who: [], needs: 'a route' }];
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, people, purpose: 'Anna sees every visit of today.', core: ['The list shows Anna what moved', 'Zoë moves a visit'] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  const refinement = await rested(id);
  assert.deepEqual(refinement.essence!.people, [{ name: 'Planner', who: ['Anna'], needs: 'one list of today' }, { name: 'Bookkeeper', needs: 'hours that are right' }, { name: 'Anna', needs: 'less to type' }, { name: 'Technician', needs: 'a route' }]);
  assert.deepEqual([refinement.essence!.purpose, refinement.essence!.core], ['The planner sees every visit of today.', ['The list shows the planner what moved', 'Zoë moves a visit']], 'the summary goes to the client');
  assert.match(wordsOn(questionsPage({ refinement, mayEdit: true, mayStart: true, reads: true, open: new Set() })), /People 4 Planner one list of today Anna Bookkeeper/);
  await call('POST', `/${id}/write`, {});
  await rested(id);
  assert.match(model.asked.find(({ name }) => name === 'outline')!.text, /People:\n- Planner \(Anna\): one list of today\n- Bookkeeper: hours that are right\n/);
});

test('a long text ends at a whole word, and a reading is dated when it is done', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const before = plannerAnswers.essence;
  const long = 'surcharge rules per contract, '.repeat(40);
  model.answers.essence = asked => ({ ...before(asked) as object, hidden: [{ what: 'Surcharges per contract and the paper logbook '.repeat(8).trim(), why: long, evidence: [] }] });
  const { body } = await call('POST', `/${id}/read`);
  const { essence, readAt } = await rested(id);
  assert.equal(essence!.hidden[0].what.length, 367);
  assert.match(essence!.hidden[0].why, / (surcharge|rules|per|contract)…$/);
  assert.ok(essence!.hidden[0].why.length <= 600);
  assert.ok(readAt > body.refinement.work.startedAt);
});

test('a text with letters that the material does not use is written again, and only that text', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const before = plannerAnswers.essence;
  model.answers.essence = asked => ({ ...before(asked) as object, purpose: 'The biggest customer组 sees every visit', core: ['A planner算 calculates nothing', 'Visits are in one list'] });
  model.answers.spelling = ({ text }) => text.includes('2. ') ? ({ texts: [{ number: '1', text: 'The biggest customer group sees every visit' }, { number: '2', text: 'Still算 wrong' }, { number: '9', text: 'Nothing asked for this' }] }) : { texts: [{ number: '1', text: 'A planner calculates nothing' }] };
  await call('POST', `/${id}/read`);
  const { essence, failure } = await rested(id);
  assert.equal(failure, null);
  assert.equal(essence!.purpose, 'The biggest customer group sees every visit');
  assert.deepEqual(essence!.core, ['A planner calculates nothing', 'Visits are in one list']);
  const asked = model.asked.filter(({ name }) => name === 'spelling');
  assert.deepEqual(asked.map(({ text }) => text), ['1. "The biggest customer组 sees every visit"\n2. "A planner算 calculates nothing"', '1. "A planner算 calculates nothing"'], 'what is still wrong is asked once more by itself');
});

test('letters that the material uses itself and quotes are left alone', () => {
  assert.equal(foreignTo(['Клиент wil een lijst'])('Клиент'), false);
  assert.equal(foreignTo(['A list'])('Клиент'), true);
  assert.equal(foreignTo(['A list'])('Café, 5 µm, € 12'), false);
  assert.deepEqual(spotsIn({ quote: '組', facts: [{ point: '組', path: '組' }] }, foreignTo([])).map(({ text }) => text), ['組']);
});

test('a question asks for the room it needs, and for all of it when the answer was cut off', async () => {
  const rooms: number[] = [];
  const short: typeof fetch = async (_url, init) => {
    rooms.push(JSON.parse(String(init?.body)).max_tokens);
    const whole = rooms.length > 1;
    return Response.json({ choices: [{ message: { content: whole ? '{"missing":[]}' : '{"missing":[' }, finish_reason: whole ? 'stop' : 'length' }] });
  };
  const roomy = { ...settings('http://model.example'), outputTokens: 64_000 };
  await new StructuredModel(roomy, { fetch: short }).ask({ name: 'joining', system: '', parts: [{ text: 'x' }], schema: {} });
  assert.deepEqual(rooms, [16_000, 64_000]);
  rooms.length = 0;
  await assert.rejects(new StructuredModel(roomy, { fetch: short }).ask({ name: 'outline', system: '', parts: [{ text: 'x' }], schema: {} }), { code: 'cut_off' });
  assert.deepEqual(rooms, [64_000]);
});

test('a question that says what it needs gets twice that once, unless the model thinks first', async () => {
  const roomy = { ...settings('http://model.example'), outputTokens: 64_000 };
  const question = { name: 'quotes', system: '', parts: [{ text: 'x' }], schema: {}, room: 500 };
  const rooms: number[] = [];
  const cut = (message: object): typeof fetch => async (_url, init) => {
    rooms.push(JSON.parse(String(init?.body)).max_tokens);
    return Response.json({ choices: [{ message: { content: `{"quotes":[{"quote":"${'long '.repeat(1000)}`, ...message }, finish_reason: 'length' }] });
  };
  await assert.rejects(new StructuredModel(roomy, { fetch: cut({}) }).ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms.splice(0), [500, 1000]);
  const thinking = new StructuredModel(roomy, { fetch: cut({ reasoning_content: 'Let me see' }) });
  await assert.rejects(thinking.ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms.splice(0), [500, 64_000]);
  await assert.rejects(thinking.ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms.splice(0), [16_000, 64_000], 'a model that thought once keeps its room');
  await assert.rejects(new StructuredModel(roomy, { fetch: cut({ content: '' }) }).ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms.splice(0), [500, 64_000], 'room that went to no text went to thinking');
  await assert.rejects(new StructuredModel({ ...roomy, effort: 'high' }, { fetch: cut({}) }).ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms, [16_000, 64_000]);
});

test('an answer that keeps repeating itself is broken off and asked for once more', async () => {
  let asked = 0, closed = 0, sent = 0;
  const endless = (field: string) => new Response(new ReadableStream({
    pull(controller) { sent += 1; controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { [field]: 'the van goes out and the van comes back, ' } }] })}\n\n`)); },
    cancel() { closed += 1; },
  }), { headers: { 'content-type': 'text/event-stream' } });
  const good = () => Response.json({ choices: [{ message: { content: '{"quotes":[]}' }, finish_reason: 'stop' }] });
  const question = { name: 'quotes', system: '', parts: [{ text: 'x' }], schema: {} };
  for (const field of ['content', 'reasoning_content']) {
    asked = 0; closed = 0; sent = 0;
    const model = new StructuredModel(settings('http://model.example'), { fetch: async () => (asked += 1) === 1 ? endless(field) : good() });
    assert.deepEqual((await model.ask(question)).value, { quotes: [] });
    assert.deepEqual([asked, closed], [2, 1], 'the first answer is closed, so the model stops writing');
    assert(sent < 60);
  }
  await assert.rejects(new StructuredModel(settings('http://model.example'), { fetch: async () => endless('content') }).ask(question), { code: 'bad_reply' });
});

test('a list whose entries look alike does not count as repeating', () => {
  const list = (count: number, pretty?: number) => JSON.stringify({ points: Array.from({ length: count }, (_, index) => ({ number: String(index + 1), story: '', epic: 'new', quote: '' })) }, null, pretty);
  assert.equal(repeatsItself(list(200)), false);
  assert.equal(repeatsItself(list(200, 2)), false);
  assert.equal(repeatsItself(`${list(3)}${'\n'.repeat(1300)}`), true);
  assert.equal(repeatsItself(`${list(3)}${'and so on, '.repeat(30)}`), false);
  assert.deepEqual([goesRound(list(400)), goesRound(list(400, 2))], [false, false]);
  const checks = Array.from({ length: 80 }, (_, index) => `The list shows visit ${index} of the planner when the planner opens the list of ${['today', 'tomorrow'][index % 2]}`);
  assert.deepEqual([repeatsItself(JSON.stringify(checks)), goesRound(JSON.stringify(checks))], [false, true], 'the same sentence with another number does');
});

test('the prototype stands next to what was said where both have words, with the way to its question', () => {
  const both = [{ path: 'app.tsx', quote: 'a year later' }, { path: 'talk.txt', quote: 'every quarter' }];
  const refinement = { id: 'rf-1', language: 'en', work: null, stories: [], facts: [], materials: [{ path: 'app.tsx', origin: 'prototype' }, { path: 'talk.txt', origin: 'context' }], questions: [{ id: 'q-1', ask: 'How often?', why: 'It moves the work', proposal: 'Every quarter', options: [], weight: 'high', state: 'open', answer: '', evidence: [both[1]] }], essence: { purpose: 'Checks', people: [], core: [], screens: [], setAside: [], hidden: [{ id: 'h-1', what: 'Next check by size', why: 'Large ones go more often', evidence: both }, { id: 'h-2', what: 'Mail', why: 'It was said', evidence: [both[1]] }] } };
  assert.deepEqual(differences(refinement).map((entry: { id: string }) => entry.id), ['h-1']);
  const html = questionsPage({ refinement, mayEdit: true, open: new Set<string>() });
  assert.match(html, /id="q-1"[^]*data-id="h-1"[^]*See the prototype next to what was said[^]*The prototype<[^]*a year later[^]*What was said<[^]*every quarter[^]*data-id="q-1"[^]*Go to the question about this/);
  assert.equal(html.match(/id="h-1"/g)?.length, 2);
});

test('what the client said about time and money is kept only with their own words, and no amount is made up', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', 'Anna: we must be over before 1 March 2028. I had sixty to seventy thousand in mind. Some orders get lost. An order is 90 euros. The old package goes from 2,000 to 3,500 a year.');
  const heard = (about: string, says: string, quote: string, more = {}, path = 'talk.txt') => ({ about, says, firm: false, date: '', from: 0, to: 0, evidence: [{ path, quote }], ...more });
  model.answers.heard = () => ({ heard: [
    heard('deadline', 'It has to work before 1 March 2028', 'before 1 March 2028', { firm: true, date: '2028-03-01', from: 5 }),
    heard('deadline', 'A day that does not exist', 'before 1 March 2028', { date: '2028-02-31' }),
    heard('budget', 'Sixty to seventy thousand euros', 'sixty to seventy thousand', { from: 70_000, to: 60_000 }),
    heard('worth', 'Some orders get lost', 'Some orders get lost'),
    heard('worth', 'An order that gets lost is 90 euros', 'An order is 90 euros', { from: 90, to: 90 }),
    heard('worth', 'The old package gets more expensive', 'from 2,000 to 3,500 a year', { from: 2_000, to: 3_500 }),
    heard('budget', 'A hundred thousand', 'a hundred thousand', { from: 100_000, to: 100_000 }),
    heard('budget', 'Words of the prototype', 'All visits of today', { from: 1 }, 'src/pages/Visits.tsx'),
  ] });
  await call('POST', `/${id}/read`);
  const refinement = await rested(id);
  assert.deepEqual(refinement.heard!.map(({ about, firm, date, fromCents, toCents }) => [about, firm, date, fromCents, toCents]), [
    ['deadline', true, '2028-03-01', null, null], ['deadline', false, '', null, null], ['budget', false, '', 6_000_000, 7_000_000], ['worth', false, '', null, null], ['worth', false, '', null, null], ['worth', false, '', 200_000, 350_000],
  ], 'an amount that is not for a year is no worth to count with');
  assert.match(questionsPage({ refinement, mayEdit: true, open: new Set<string>() }), /When<[^]*before 1 March 2028[^]*Budget<[^]*Not settled yet[^]*sixty to seventy thousand/);
  assert.deepEqual((await call('GET', `/${id}/sheet`)).body.heard, refinement.heard);
});

test('the day of a deadline is the one the client named, and never the day of the talk', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', 'Friday 4 June 2027. Anna: the lease ends on 1 March. We open before 15 May 2028. It has to work before the summer. The board wants it by Christmas.');
  const deadline = (says: string, quote: string, date: string) => ({ about: 'deadline', says, firm: true, date, from: 0, to: 0, evidence: [{ path: 'talk.txt', quote }] });
  model.answers.heard = () => ({ heard: [
    deadline('They have to be out before the lease ends', 'the lease ends on 1 March', '2027-06-04'),
    deadline('It works before 15 May 2028', 'We open before 15 May 2028', '2020-06-04'),
    deadline('It has to work before the summer', 'It has to work before the summer', '2020-06-04'),
    deadline('It has to be there by Christmas', 'The board wants it by Christmas', '2099-12-25'),
  ] });
  await call('POST', `/${id}/read`);
  assert.deepEqual((await rested(id)).heard!.map(({ date }) => date), ['2028-03-01', '2028-05-15', '', '2099-12-25']);
});

test('with several models nobody is chosen for a person, and a second one is offered only after the reading', async t => {
  const { app, model, operator: { call, drop } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const store = new RefinementStore(app.app.store.db);
  const user = { id: 'u-1', name: 'Sam', role: 'operator' } as User;
  const reader = (name: string) => ({ name, goesTo: '', readChars: 100_000, parallel: 1, model: new StructuredModel(settings(model.url)) });
  const desk = new RefinementDesk({ store, reach: { reachedTenants: () => ['default'], mayEdit: () => true, project: () => ({ tenant: 'default', name: '', text: '' }), projectText: () => '' }, readers: [reader('Strong'), reader('Own')] });
  assert.throws(() => desk.read(user, id), /Choose which model reads it/);
  assert.equal(model.asked.length, 0);
  const page = (refinement: Refinement, chosen = '') => materialPage({ refinement, readers: desk.readers, runs: [], reader: chosen, mayEdit: true, reads: true, projects: [], sending: '', open: new Set<string>() });
  const readButton = (html: string) => /<button[^>]*data-action="refine-read"[^>]*>/.exec(html)![0];
  assert.doesNotMatch(page(store.get(id)!), / checked/);
  assert.match(readButton(page(store.get(id)!)), /disabled/);
  assert.doesNotMatch(readButton(page(store.get(id)!, 'Own')), /disabled/);
  assert.doesNotMatch(page(desk.read(user, id, { reader: 'Own' })), /Read it with Strong too/);
  await desk.settled(id);
  assert.match(page(store.get(id)!), /Read it with Strong too/);
  assert.equal(desk.read(user, id).reader, 'Own');
  await desk.settled(id);
});

test('a wish on top of the scope is worked out apart, and counts once a person takes it in', async t => {
  const { operator: { call, rested }, viewer, model, id } = await written(t);
  const sheet = async () => (await call('GET', `/${id}/sheet`)).body as StorySheet;
  const wishes = `/${id}/wishes`;
  await call('POST', `/${id}/decide`, { stories: ['st-1', 'st-2'], state: 'approved' });

  assert.equal((await viewer.call('POST', wishes, { ask: 'A map' })).status, 403);
  assert.equal((await call('POST', wishes, { ask: '  ' })).status, 400);
  assert.equal((await call('POST', wishes, { ask: 'Show the visits on a map' })).status, 202);
  const worked = await rested(id);
  const [wish] = worked.wishes!;
  assert.deepEqual([wish.title, wish.epic, wish.state], ['Visits on a map', { id: 'e-3', title: 'Map', outcome: 'A planner sees where everyone is' }, 'open']);
  assert.deepEqual(wish.stories.map(story => [story.id, story.epicId, story.dependsOn, story.state]), [['st-3', 'e-3', ['st-1'], 'proposed'], ['st-4', 'e-3', ['st-3'], 'proposed']]);
  assert.deepEqual(worked.stories.map(story => story.id), ['st-1', 'st-2'], 'the scope is as it was');
  const before = await sheet();
  assert.deepEqual([before.stories.length, before.wishes.map(entry => [entry.id, entry.why, entry.stories.map(story => story.tentative)])], [2, [['w-1', '', [true, true]]]]);
  assert.match(model.asked.findLast(({ name }) => !mends.has(name))!.text, /<wish>\nShow the visits on a map\n<\/wish>/);
  assert.match(storiesPage({ refinement: worked, mayEdit: true, reads: true, filter: 'all', open: new Set(['w-1']) }), /Take it in/);

  await call('POST', `/${id}/stories`, { epicId: 'e-1', title: 'Added by hand' });
  const taken = (await call('POST', `${wishes}/w-1`, { state: 'taken' })).body.refinement as Refinement;
  assert.deepEqual(taken.stories.map(story => [story.id, story.state]), [['st-1', 'approved'], ['st-5', 'proposed'], ['st-2', 'approved'], ['st-3', 'approved'], ['st-4', 'approved']]);
  assert(taken.stories[0].acceptance.includes('A visit opens on the map'));
  assert.deepEqual([taken.epics.at(-1)!.title, taken.wishes![0].took, (await sheet()).wishes], ['Map', ['st-3', 'st-4'], []]);
  assert.equal((await call('DELETE', `${wishes}/w-1`)).body.error.code, 'refinement_wish_taken');

  const out = (await call('POST', `${wishes}/w-1`, { state: 'later' })).body.refinement as Refinement;
  assert.deepEqual([out.epics.length, out.stories.map(story => story.id), out.wishes![0].stories.map(story => story.id), out.wishes![0].state], [2, ['st-1', 'st-5', 'st-2'], ['st-3', 'st-4'], 'later']);
  assert(!out.stories[0].acceptance.includes('A visit opens on the map'));
  await call('POST', `${wishes}/w-1`, { state: 'taken' });
  await call('POST', `/${id}/stories/st-3/work`, { workItemId: '7' });
  assert.equal((await call('POST', `${wishes}/w-1`, { state: 'open' })).body.error.code, 'refinement_wish_started');
});

test('a wish asks what decides the work, and one about a point that was set aside puts it back when it is taken in', async t => {
  const { operator: { call, rested }, model, id } = await written(t);
  await call('POST', `/${id}/wishes`, { ask: 'something with maps' });
  const [asking] = (await rested(id)).wishes!;
  assert.deepEqual([asking.question, asking.options, asking.stories, asking.epic], ['Only to look at, or also to plan on?', ['Only to look at', 'Also to plan on'], [], null]);
  assert.equal((await call('POST', `/${id}/wishes/w-1`, { state: 'taken' })).body.error.code, 'refinement_wish_unfinished');
  assert.equal((await call('POST', `/${id}/wishes/w-1/answer`, {})).status, 400);
  await call('POST', `/${id}/wishes/w-1/answer`, { answer: 'Only to look at' });
  assert.equal((await rested(id)).wishes![0].stories.length, 2);
  assert.match(model.asked.findLast(({ name }) => !mends.has(name))!.text, /The answer: Only to look at/);

  await call('POST', `/${id}/wishes`, { asideId: 'x-1' });
  const aside = (await rested(id)).wishes![1];
  assert.deepEqual([aside.ask, aside.stories.map(story => [story.id, story.covers])], ['Weather widget', [['st-5', ['x-1']], ['st-6', []]]]);
  assert.equal((await call('POST', `/${id}/wishes`, { asideId: 'x-1' })).body.error.code, 'refinement_wish_known');
  const taken = (await call('POST', `/${id}/wishes/w-2`, { state: 'taken' })).body.refinement as Refinement;
  assert.equal(taken.essence!.setAside[0].keep, true);
  assert.deepEqual(gaps(taken), []);
  const out = (await call('POST', `/${id}/wishes/w-2`, { state: 'open' })).body.refinement as Refinement;
  assert.equal(out.essence!.setAside[0].keep, false);

  await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer: 'A new one' });
  const stale = (await call('POST', `/${id}/wishes/w-1`, { state: 'taken' })).body.refinement as Refinement;
  assert.deepEqual(stale.stories.slice(-2).map(story => [story.state, story.outdated]), [['proposed', true], ['proposed', true]], 'what rests on another answer is not approved unseen');
  await call('POST', `/${id}/wishes/w-1`, { state: 'open' });

  await call('POST', `/${id}/write`, { again: true });
  const again = await rested(id);
  assert.deepEqual(again.wishes!.map(wish => [wish.ask, wish.stories.length, wish.state]), [['something with maps', 0, 'open'], ['Weather widget', 0, 'open']]);
});

test('a wish in words about a point that was set aside is that point, whether the model says so or it has the same name', async t => {
  const { operator: { call, rested }, model, id } = await written(t);
  const { wish } = model.answers;
  const work = async (title: string, aside: string, named = '') => {
    model.answers.wish = async asked => { const { stories: [first, ...rest], ...made } = await wish(asked) as { stories: { title: string }[] }; return { ...made, title, aside, stories: [{ ...first, title: named || first.title }, ...rest] }; };
    await call('POST', `/${id}/wishes`, { ask: 'Show me if it will rain' });
    const [made] = (await rested(id)).wishes!;
    const { wishes } = (await call('GET', `/${id}/sheet`)).body as StorySheet;
    await call('DELETE', `/${id}/wishes/${made.id}`);
    return [made.asideId, made.stories.flatMap(story => story.covers), wishes[0].why];
  };
  const aboutIt = ['x-1', ['x-1'], 'Nobody asked for it'];
  assert.deepEqual(await work('Rain on screen', 'x-1'), aboutIt);
  assert.match(model.asked.findLast(({ name }) => !mends.has(name))!.text, /set aside, by id:\nx-1 Weather widget/);
  assert.deepEqual(await work('Weather widget', 'none'), aboutIt);
  assert.deepEqual(await work('Rain on screen', 'none', 'Weather: rain per hour in a widget'), aboutIt);
  assert.deepEqual(await work('Rain on screen', 'none'), ['', [], '']);
});

test('a wish is about what was set aside when its words and the titles of its Stories name all of it', () => {
  const aside = (id: string, what: string, keep = false) => ({ id, what, keep });
  const about = (...texts: string[]) => asideTogether({ setAside: [aside('x-1', 'Newsletter'), aside('x-2', 'Print the seating plan'), aside('x-3', 'Calendar', true)] }, texts)?.id;
  assert.deepEqual([about('Tell members about new books', 'Newsletter: sign up'), about('Remind members in time', 'Reminder: link to the newsletter')], ['x-1', undefined]);
  assert.deepEqual([about('The plan on paper', 'Tables: print the seating'), about('Print the list of tables')], ['x-2', undefined]);
  assert.equal(about('Calendar'), undefined);
});

test('a wish that fails keeps its words, and one the first version covers takes no work', async t => {
  const { operator: { call, rested }, model, id } = await written(t);
  const { wish } = model.answers;
  model.answers.wish = () => ({ title: '', question: '', options: [], already: [], epic: 'new', epicTitle: '', epicOutcome: '', stories: [], changes: [] });
  await call('POST', `/${id}/wishes`, { ask: 'A list of today' });
  const failed = await rested(id);
  assert.deepEqual([failed.failure?.kind, failed.failure?.storyId, failed.wishes!.map(entry => entry.ask)], ['wish', 'w-1', ['A list of today']]);
  const shown = (refinement: Refinement) => storiesPage({ refinement, mayEdit: true, reads: true, filter: 'all', open: new Set() });
  assert.match(shown(failed), /A list of today[^]*The model could not work this wish out[^]*data-action="refine-wish-again"/, 'the reason stands at the wish');
  await call('POST', `/${id}/wishes`, { ask: 'A list of tomorrow' });
  const twice = await rested(id);
  assert.equal(shown(twice).match(/The model could not work this wish out/g)?.length, 1, 'only at the wish it is about');
  assert.equal((await call('DELETE', `/${id}/wishes/w-2`)).body.refinement.failure, null, 'the reason goes with its wish');
  model.answers.wish = async asked => ({ ...await wish(asked) as object, stories: [], already: ['st-1', 'st-9'] });
  await call('POST', `/${id}/wishes/w-1/answer`, {});
  const covered = await rested(id);
  assert.deepEqual([covered.failure, covered.wishes![0].already, covered.wishes![0].epic], [null, ['st-1'], null]);
  assert.match(storiesPage({ refinement: covered, mayEdit: true, reads: true, filter: 'all', open: new Set(['w-1']) }), /takes no extra work/);
});

test('a page of the prototype is known by its place', () => {
  assert.deepEqual(pagePaths(['p/src/pages/invoices.tsx', 'p/src/pages/not-found.tsx', 'p/src/pages/components/row.tsx', 'p/src/pages/invoices.test.tsx', 'p/src/routes.tsx', 'p/src/components/ui.tsx', 'p/index.html']), ['p/src/pages/invoices.tsx']);
  assert.deepEqual(pagePaths(['app/orders/page.tsx', 'app/orders/layout.tsx', 'src/routes/stock/+page.svelte', 'src/views/Home.vue']), ['app/orders/page.tsx', 'src/routes/stock/+page.svelte', 'src/views/Home.vue']);
  assert.deepEqual(pagePaths(['index.html', 'orders.html', 'app.js']), ['index.html', 'orders.html']);
});

test('a page the model does not name is asked about until it has a place', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const page = (name: string) => `export const ${name} = () => <h1>${name} here</h1>;`;
  const files = { ...planner, ...Object.fromEntries(['Invoices', 'Day', 'Portal', 'Blank', 'Lost'].map(name => [`planner/src/pages/${name}.tsx`, page(name)])) };
  const answer = (name: string, is: string, more: object = {}) => ({ path: `src/pages/${name}.tsx`, is, screen: '', name: '', does: '', why: '', quote: `${name} here`, ...more });
  model.answers.pages = () => ({ pages: [
    answer('Invoices', 'screen', { name: 'Invoices', does: 'Sends an invoice to the ledger' }), answer('Day', 'part', { screen: 's-1' }),
    answer('Portal', 'aside', { name: 'Client portal', why: 'Nobody asked for it' }), answer('Blank', 'none'), { ...answer('Visits', 'screen', { name: 'Again' }) },
  ] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(files));
  await call('POST', `/${id}/read`);
  const { failure, essence, unread } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(essence!.screens.map(screen => [screen.id, screen.name, screen.evidence.map(({ path }) => path)]), [['s-1', 'Visits', ['src/pages/Visits.tsx', 'src/pages/Day.tsx']], ['s-2', 'Invoices', ['src/pages/Invoices.tsx']]]);
  assert.deepEqual(essence!.setAside.map(entry => [entry.id, entry.what]), [['x-1', 'Weather widget'], ['x-2', 'Client portal']]);
  assert.deepEqual(unread.map(({ path }) => path), ['src/pages/Lost.tsx'], 'what gets no place is named');
  const asked = model.asked.filter(entry => entry.name === 'pages').map(({ text }) => text.split('The pages without a place:\n')[1].split('\n').length);
  assert.deepEqual(asked, [5, 1]);
});

test('a reading does not stop when the question about its pages fails', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.pages = () => 'no answer';
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf({ ...planner, 'planner/src/pages/Invoices.tsx': 'export default 1' }));
  await call('POST', `/${id}/read`);
  const { failure, essence, unread } = await rested(id);
  assert.deepEqual([failure, essence!.screens.length, unread.map(({ path }) => path)], [null, 1, ['src/pages/Invoices.tsx']]);
});

test('a letter of another script that slipped into the essence does not make that script known', async t => {
  const { operator: { call, rested }, model, id } = await written(t);
  model.answers.wish = async asked => ({ ...await plannerAnswers.wish(asked) as object, title: 'Visits on a 地図' });
  model.answers.spelling = () => ({ texts: [{ number: '1', text: 'Visits on a map' }] });
  await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer: 'The new one' });
  await call('POST', `/${id}/wishes`, { ask: 'A map' });
  assert.equal((await rested(id)).wishes![0].title, 'Visits on a map');
  await call('POST', `/${id}/wishes`, { ask: 'Een 地図 van vandaag' });
  assert.equal((await rested(id)).wishes![1].title, 'Visits on a 地図', 'a person who types it knows it');
});

test('a point from a table without the words it rests on is asked about once, and named when there are none', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.facts = () => ({ facts: [
    { point: 'One invoice a month', kind: 'decided', quote: '' }, { point: 'The old package leaves in May', kind: 'fact', quote: 'the old package leaves in may, he said' },
    { point: 'Hours go to the ledger', kind: 'decided', quote: 'hours go to the ledger' }, { point: 'They like blue', kind: 'fact', quote: '' },
  ] });
  model.answers.quotes = () => ({ quotes: [{ number: '1', quote: 'one invoice each month' }, { number: '2', quote: 'old package goes on 1 May' }, { number: '3', quote: 'blue is nice' }, { number: '7', quote: 'hours' }] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'answers.csv', 'who,what\nAnna,one invoice each month. The old package goes on 1 May. The hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  const { facts, unread } = await rested(id);
  assert.deepEqual(facts.map(({ says, evidence }) => [says, evidence[0].quote]), [['One invoice a month', 'one invoice each month'], ['The old package leaves in May', 'old package goes on 1 May'], ['Hours go to the ledger', 'hours go to the ledger']]);
  assert.deepEqual(unread, [{ path: 'answers.csv', why: 'The model wrote this down but found no words for it here, so it is not used: They like blue' }]);
  assert.doesNotMatch(model.asked.find(({ name }) => name === 'quotes')!.text.split('The piece:')[0], /ledger/);
});

test('a screen that was set aside in more words asks for no Story, and a part of one does not take the screen along', () => {
  const essence = (...aside: string[]) => ({ core: [], screens: [{ id: 's-1', name: 'Busvoorraad' }, { id: 's-2', name: 'Planbord' }], hidden: [], setAside: aside.map((what, index) => ({ id: `x-${index}`, what, keep: false })) });
  assert.deepEqual(pointsToDeliver(essence('Het scherm Busvoorraad met de voorraad per bus')).map(({ id }: { id: string }) => id), ['s-2']);
  assert.deepEqual(pointsToDeliver(essence('Busvoorraad (inventaris van drie monteurs)')).map(({ id }: { id: string }) => id), ['s-2']);
  assert.deepEqual(pointsToDeliver(essence('Slepen op het planbord', 'Planbord met kleuren per monteur')).map(({ id }: { id: string }) => id), ['s-1', 's-2']);
});

test('a division that stops too early is asked for once more, and a point no epic is about gets a new one', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const hidden = ['Hours to the ledger', 'Certificate as a file', 'Work without a connection', 'Surcharge at night', 'Mail to the client', 'Stock per bus'];
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: hidden.map(what => ({ what, why: 'It was said', evidence: [] })) });
  const part = (title: string, covers: string[]) => ({ title, kind: 'crud', worth: 'must', covers, files: [] });
  const short = { epics: [{ title: 'Basis', outcome: 'It runs', stories: [part('Project: setup', []), part('Rights: roles', ['h-3'])] }] };
  const whole = { epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: [part('Visits: list of today', ['c-1', 's-1']), part('Visits: rules', ['h-2', 'h-3', 'h-4'])] }] };
  model.answers.outline = ({ text }) => text.includes('stopped too early') ? whole : short;
  model.answers.placing = () => ({ points: ['h-1', 'h-5', 'h-6'].map((point, index) => ({ point, story: '', epic: 'new', epicTitle: index < 2 ? 'What leaves the office' : 'Buses', epicOutcome: 'Nobody types it twice', title: `New ${point}`, kind: 'crud', worth: 'must' })) });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id);
  assert.equal(refinement.failure, null);
  assert.deepEqual(refinement.epics.map(epic => [epic.id, epic.title]), [['e-1', 'Planning'], ['e-2', 'What leaves the office'], ['e-3', 'Buses']]);
  assert.deepEqual(refinement.stories.map(story => [story.epicId, story.covers]), [['e-1', ['c-1', 's-1']], ['e-1', ['h-2', 'h-3', 'h-4']], ['e-2', ['h-1']], ['e-2', ['h-5']], ['e-3', ['h-6']]]);
  const outlines = model.asked.filter(({ name }) => name === 'outline');
  assert.equal(outlines.length, 2);
  assert.match(outlines[1].text, /only these Stories:\n- Project: setup\n- Rights: roles\nThese points were in no Story:\n- c-1/);
});

test('a division with everything under one epic is asked for once more, and stays when nothing better comes', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const hidden = ['Hours to the ledger', 'Certificate as a file', 'Work without a connection', 'Surcharge at night', 'Mail to the client', 'Stock per bus', 'Prices per client', 'Rights per role'];
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: hidden.map(what => ({ what, why: 'It was said', evidence: [] })) });
  const part = (title: string, covers: string[]) => ({ title, kind: 'crud', worth: 'must', covers, files: [] });
  const parts = [part('Visits: list of today', ['c-1', 's-1']), ...hidden.map((what, index) => part(`${what}: first version`, [`h-${index + 1}`]))];
  const under = (...epics: [string, typeof parts][]) => ({ epics: epics.map(([title, stories]) => ({ title, outcome: `${title} works`, stories })) });
  const heap = under(['Everything', parts]);
  const epicsAfter = async (first: ReturnType<typeof under>, second: ReturnType<typeof under>) => {
    model.asked.length = 0;
    model.answers.outline = ({ text }) => text.includes('under one Epic') ? second : first;
    const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
    await drop(id, 'planner.zip', zipOf(planner));
    await call('POST', `/${id}/read`);
    await rested(id);
    await call('POST', `/${id}/write`, {});
    const { failure, epics, stories } = await rested(id);
    assert.equal(failure, null);
    return { asked: model.asked.filter(({ name }) => name === 'outline'), epics: epics.map(({ title }) => title), stories: stories.length };
  };
  const better = await epicsAfter(heap, under(['Planning', parts.slice(0, 4)], ['The office', parts.slice(4)]));
  assert.deepEqual([better.asked.length, better.epics, better.stories], [2, ['Planning', 'The office'], 9]);
  assert.match(better.asked[1].text, /It had these Stories:\n- Visits: list of today\n- Hours to the ledger: first version\n/);
  const same = await epicsAfter(heap, heap);
  assert.deepEqual([same.asked.length, same.epics, same.stories], [2, ['Everything'], 9]);
  const shorter = await epicsAfter(heap, under(['Planning', parts.slice(0, 1)], ['The office', parts.slice(1, 3)]));
  assert.deepEqual([shorter.asked.length, shorter.epics, shorter.stories], [2, ['Everything'], 9]);
  const small = await epicsAfter(under(['Everything', [...parts.slice(0, 5), part('The office: all of it', ['h-5', 'h-6', 'h-7', 'h-8'])]]), heap);
  assert.deepEqual([small.asked.length, small.epics, small.stories], [1, ['Everything'], 6]);
});

const talkAsks = (model: { asked: { name: string; text: string }[] }) => model.asked.filter(({ name }) => name === 'lines');

test('every sentence of a conversation gets an answer, and one that was passed over is asked for once more', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const says: Record<string, string> = { quarters: 'Work is written down in quarters', draft: 'The invoice starts as a draft' };
  const pointsFor = ({ sentence }: { sentence: string }) => Object.keys(says).filter(word => sentence.includes(word)).map(word => ({ point: says[word], kind: 'decided' }));
  model.answers.lines = ({ text }) => {
    const answer = sentencesSaying(text, pointsFor) as { sentences: { number: number }[] };
    return text.includes('no entry yet') ? answer : { sentences: [...answer.sentences.filter(({ number }) => number !== 2), { number: 99, points: [{ point: 'They sell flowers', kind: 'fact' }] }] };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', 'Anna: we write our work down in quarters. The invoice always starts as a draft. That is fine with me.\nBen: See you on Monday then, Anna.');
  await drop(id, 'prices.csv', 'zone,price\nThe whole north of the country,25\n');
  await call('POST', `/${id}/read`);
  const { facts, unread } = await rested(id);
  assert.deepEqual(facts.map(({ says, evidence }) => [says, evidence[0].quote]), [['Work is written down in quarters', 'Anna: we write our work down in quarters.'], ['The invoice starts as a draft', 'The invoice always starts as a draft.']]);
  assert.deepEqual(unread, []);
  const asked = talkAsks(model);
  assert.equal(asked.length, 2, 'a table has no sentences');
  assert.match(asked[0].text, /\n1\. Anna: we write our work down in quarters\. \n2\. The invoice/);
  assert.match(asked[1].text, /no entry yet: 2\. .*\n\nThe points so far:\n- Work is written down in quarters$/);
});

test('sentences the model never answers about are named, and what it did say stays', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.lines = asked => asked.text.includes('no entry yet') ? 'no idea' : { sentences: (sentencesSaying(asked.text, ({ sentence }) => sentence.includes('ledger') ? [{ point: 'Hours go to the ledger', kind: 'decided' }] : []) as { sentences: object[] }).sentences.slice(0, 1) };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', 'Anna: hours go to the ledger every night. The invoice always starts as a draft.');
  await call('POST', `/${id}/read`);
  const { facts, unread, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(facts.map(({ says }) => says), ['Hours go to the ledger']);
  assert.deepEqual(unread, [{ path: 'talk.txt', why: 'The model gave no answer about these sentences, so look at them yourself: The invoice always starts as a draft.' }]);
});

test('a long conversation is read forty sentences at a time, and one stretch that fails does not lose the others', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.lines = ({ text }) => text.includes('The numbers: 41 to 80') ? 'no idea' : sentencesSaying(text, ({ number }) => [{ point: `Rule ${number}`, kind: 'decided' }]);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', Array.from({ length: 90 }, (_, index) => `This is what rule number ${index + 1} says.`).join('\n'));
  await call('POST', `/${id}/read`);
  const { facts, unread } = await rested(id);
  assert.deepEqual(facts.map(({ says }) => says), Array.from({ length: 90 }, (_, index) => `Rule ${index + 1}`));
  assert.deepEqual(unread, []);
  assert.deepEqual(talkAsks(model).map(({ text }) => text.match(/The numbers: \d+ to \d+|no entry yet: \d+/)![0]), ['The numbers: 1 to 40', 'The numbers: 41 to 80', 'The numbers: 41 to 80', 'The numbers: 81 to 90', 'no entry yet: 41']);
});

test('sentences are numbered in their place, and a short one joins its neighbour on the line', () => {
  const { places, shown } = numberedSentences('Travel costs € 25 per zone. "Is that so?" Yes, that is how it is.\nOK.\n\n- a minimum of one hour');
  assert.equal(shown, '1. Travel costs € 25 per zone. "Is that so?" \n2. Yes, that is how it is.\n3. OK.\n\n4. - a minimum of one hour');
  assert.equal(places.length, 4);
});

test('answers to numbered texts are taken in their order when a model writes nonsense for the number', () => {
  const places = (numbers: unknown[], count: number) => byNumber(numbers.map(number => ({ number })), count).map(([place, { number }]) => [place, number]);
  assert.deepEqual(places([2, 1], 2), [[1, 2], [0, 1]]);
  assert.deepEqual(places(['quote', ',', 3], 3), [[0, 'quote'], [1, ','], [2, 3]]);
  assert.deepEqual(places([1, 1], 2), [[0, 1], [1, 1]]);
  assert.deepEqual(places(['[1]', 2], 3), [[1, 2]], 'with one missing nobody knows which');
});

test('quotation marks that a model puts around a text it wrote again are taken off', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, purpose: 'Every visit in one 목록' });
  model.answers.spelling = () => ({ texts: [{ number: ';', text: '"Every visit in one list"' }] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  assert.equal((await rested(id)).essence!.purpose, 'Every visit in one list');
});

test('a reader sees words where a text names a question or point by its number', () => {
  const story = { id: 'st-1', title: 'Visits', role: '', want: '', soThat: '', value: { outcome: '' }, acceptance: ['Rounds up to a quarter (q-1)', 'After st-2, see q-1 (st-2)', 'Fits a bus (q-9) and s-1', 'Two sources (q-1, h-1)'], outOfScope: [] };
  const refinement = { epics: [], stories: [story, { ...story, id: 'st-2', title: 'Hours', acceptance: [] }], questions: [{ id: 'q-1', ask: 'How to round?' }], facts: [], essence: { core: [], screens: [{ id: 's-1', name: 'Stock' }], hidden: [{ id: 'h-1', what: 'Mail' }], setAside: [] } };
  assert.deepEqual(titled(refinement).stories[0].acceptance, ['Rounds up to a quarter', 'After “Hours”, see “How to round?” (“Hours”)', 'Fits a bus (q-9) and “Stock”', 'Two sources']);
});

test('Dutch words that do not exist are found, and those of the client and compounds are not', async () => {
  const material = ['De monteur opent de werkbon. Monteur, monteur, monteur en monteur. We zeggen Flexbus tegen de wagen.'];
  const texts = ['De montuur zoekt het bonummer', 'De monteur ziet de werkbonregels in de Flexbus', 'Een klant ziet de factuur van € 25', 'Telefoonootjes inplasssen'];
  assert.deepEqual(await wrongWords(material, texts), [['montuur', 'bonummer'], [], [], ['Telefoonootjes', 'inplasssen']]);
  const joined = ['Een voorbrie voor diensthebben, een perklant en de materiaaallijst', 'Een hoofdletterongevoelig zoekveld met klantenlijsten, responstijden en een wachtwoordherstel, en doorschuiven naar de monteursagenda'];
  assert.deepEqual(await wrongWords(material, joined), [['voorbrie', 'diensthebben', 'perklant', 'materiaaallijst'], []], 'two known words written as one are not a compound by that alone');
  assert.deepEqual(await wrongWords(material, ['Een webapp met een service worker, een apikoppeling en een webhook in de sidebar']), [[]], 'words that people who make software use as they are');
  const dictionary = (...words: string[]) => { const holds = (word: string) => words.includes(word); return { correct: holds, isNoun: holds, isVerb: () => false }; };
  const plain = wrongDutch(dictionary('de', 'werk', 'bon', 'klant', 'lijst'), []);
  assert.deepEqual(plain('De klantenlijst, werklijst en KVK'), []);
  assert.deepEqual(plain('De werkbonn'), ['werkbonn']);
  const often = ['Ter controle ter plekke, ter info, ter hoogte van de bon en ter inzage. De bon, een bon, elke bon en die bon.'];
  assert.deepEqual(wrongDutch(dictionary('het', 'werk', 'ros', 'ter', 'bon'), often)('Het werkbon, het roster'), ['roster'], 'a small word ends no compound, however often the client says it');
});

test('a Dutch text with a word that does not exist is written again, and only taken when it is right', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, people: [], purpose: 'De klant krijgt 25 inplasssen', core: ['Een telefoonootjes per dag', 'De wagen heeft een glimpfert', 'Het bonummer 12 staat erop'], questions: [], hidden: [], setAside: [], screens: [{ name: 'Planbord', does: 'De klant ziet de dag', evidence: [] }] });
  model.answers.mending = () => ({ texts: [
    { number: 1, text: '"De klant krijgt 25 afspraken"' }, { number: 2, text: 'Een telefoonootjes op een dag' }, { number: 3, text: 'De wagen heeft een glimpfert' }, { number: 4, text: 'Het bonnummer 13 staat erop' },
  ] });
  const { id } = (await call('POST', '', { name: 'Planner', language: 'nl' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const { essence, failure } = await rested(id);
  assert.equal(failure, null);
  assert.equal(essence!.purpose, 'De klant krijgt 25 afspraken');
  assert.deepEqual(essence!.core, ['Een telefoonootjes per dag', 'De wagen heeft een glimpfert', 'Het bonummer 12 staat erop']);
  const asked = model.asked.filter(({ name }) => name === 'mending');
  assert.equal(asked.length, 1);
  assert.match(asked[0].text, /1\. \(inplasssen\) "De klant krijgt 25 inplasssen"/);
});

test('a word that is still wrong after the text was written again is asked for on its own', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, people: [], purpose: 'De klant krijgt 25 inplasssen', core: ['Een montuuur per dag', 'De wagen heeft een glimpfert', 'Merk Zwoefke staat erop'], questions: [], hidden: [], setAside: [], screens: [{ name: 'Planbord', does: 'De klant ziet de dag', evidence: [] }] });
  model.answers.words = ({ text }) => ({ words: Object.entries({ inplasssen: 'afspraken', montuuur: '**monteur**', glimpfert: 'glimpferd', Zwoefke: 'Zwoefke' }).map(([word, right]) => ({ number: Number(new RegExp(`^(\\d+)\\. .*\\*\\*${word}\\*\\*`, 'm').exec(text)![1]), right })) });
  const { id } = (await call('POST', '', { name: 'Planner', language: 'nl' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const { essence } = await rested(id);
  assert.equal(essence!.purpose, 'De klant krijgt 25 afspraken');
  assert.deepEqual(essence!.core, ['Een monteur per dag', 'De wagen heeft een glimpfert', 'Merk Zwoefke staat erop'], 'a word that does not exist either is not taken');
  assert.equal(model.asked.filter(({ name }) => name === 'words').length, 1);
});

test('written Stories are checked against what the client said, and only what was wrong changes', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const acceptance = ['The hours go at eight. A planner sees that they went.', 'A visit without a technician is red', 'The list shows today'];
  const right = 'The hours go every night. A planner sees that they went and when.';
  model.answers.proofreading = writtenAgain({ 'Planning by itself': 'Planning all by itself', 'The list shows today': 'The list show today', [right.replace('night', 'nights')]: right });
  model.answers.choosing = versionsIn(['Planning all by itself', 'The list shows today', right]);
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: object[] }; return { stories: stories.map(entry => ({ ...entry, acceptance })) }; };
  checker.answers.checking = ({ text }) => {
    if (!text.includes('The Stories:')) return { wrong: [] };
    const at = (words: string) => Number(new RegExp(`^(\\d+)\\. ${words}`, 'm').exec(text)![1]);
    return { wrong: [
      { number: at('The hours go'), by: 'client', words: 'go to the ledger every night', because: 'Anna said every night', right: 'The hours go every nights.' },
      { number: at('The hours go'), by: 'client', words: 'the hours go to the ledger', because: 'Anna wants to see when', right: 'A planner sees that they went and when.' },
      { number: at('A visit without'), by: 'client', words: 'every night', because: 'It is about something else', right: 'Nobody may change the ledger' },
      { number: at('The list shows'), by: 'client', words: 'every night', because: 'Anna misses that list', right: 'The list shows today, but it is not yet there' },
      { number: at('The list shows'), by: 'client', words: 'The one they use now', because: 'Only a proposal says so', right: 'The list shows no hours today' },
      { number: at('The list shows'), by: 'client', words: '', because: 'Nobody said this', right: 'The list shows' },
      { number: at('As a planner'), by: 'sentence', words: 'A planner sees that they went.', because: `Sentence ${at('The hours go')} and stories ${at('A visit without')} to ${at('The list shows')} are about hours, and so is sentence 98`, right: 'As a planner I want to see every visit with its hours, so that nobody waits for a technician' },
      { number: 99, because: 'There is no such number', right: 'The list shows tomorrow' },
    ] };
  };
  const wrote = async () => {
    const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
    await drop(id, 'planner.zip', zipOf(planner));
    await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
    await call('POST', `/${id}/read`);
    await rested(id);
    await call('POST', `/${id}/write`, {});
    return rested(id);
  };
  const { stories, failure } = await wrote();
  assert.equal(failure, null);
  assert.deepEqual(stories[0].acceptance, [right, ...acceptance.slice(1)], 'and the language of what changed is read over after that');
  assert.deepEqual(stories[0].outOfScope, ['Planning all by itself'], 'the language of every sentence is read over');
  assert.deepEqual(stories.map(({ version }) => version), [2, 1], 'whoever has the Story open hears that it changed');
  assert.deepEqual([stories[0].want, stories[0].soThat], ['to see every visit with its hours', 'nobody waits for a technician']);
  assert.deepEqual(stories[0].check, { failed: false, changed: [
    { was: acceptance[0], now: right, because: 'Anna said every night. Anna wants to see when' },
    { was: 'As a planner I want to see every visit of today, so that nobody waits for a technician', now: 'As a planner I want to see every visit with its hours, so that nobody waits for a technician', because: '“The hours go every nights. A planner sees that they went…” and “A visit without a technician is red” to “The list shows today” are about hours, and so is sentence 98' },
  ] });
  const asked = checker.asked.filter(({ name, text }) => name === 'checking' && text.includes('The Stories:'));
  assert.equal(asked.length, 1, 'one question for the Stories of both Epics');
  assert.match(asked[0].text, /the hours go to the ledger every night[\s\S]*nobody confirmed\.[^\n]*\n- q-1 Which ledger is it\?/);
  checker.answers.joining = () => ({ missing: [{ data: 'Used parts', takes: 'screen', usedBy: 'st-1', words: 'The list shows today', story: '', epic: 'e-1', title: 'Parts: choose what was used', kind: 'crud', check: 'The technician finds a part by its name' }] });
  assert.deepEqual((await wrote()).stories.map(({ check }) => Boolean(check)), [true, false, true], 'a Story that comes in after that is not checked');
  checker.answers.joining = plannerAnswers.joining;
  checker.answers.checking = () => 'no answer at all';
  const again = await wrote();
  assert.deepEqual([again.failure, again.stories[0].acceptance], [null, acceptance], 'a check that fails changes nothing');
  assert.deepEqual(again.stories[0].check, { failed: true, changed: [] }, 'and the page can say so');
});

test('the check runs while the Stories are read for what they need, on many Stories at once, and leaves alone what a person changes meanwhile', async t => {
  const checker = await modelStandIn(), asked: string[] = [];
  t.after(() => checker.close());
  let met = () => {};
  const both = new Promise<void>(resolve => { met = resolve; });
  const { operator: { call, drop, rested }, model } = await agency(t, { parallel: 3, checker: { ...settings(checker.url), model: 'thinks' } });
  const epics = ['Planning', 'Ledger', 'Parts'].map((title, epic) => ({ title, outcome: 'It works', stories: Array.from({ length: 8 }, (_, index) => ({ title: `${title}: part ${index + 1}`, kind: 'crud', worth: 'must', covers: epic || index ? [] : ['c-1', 's-1', 'h-1'], files: [] })) }));
  model.answers.outline = () => ({ epics });
  const things = ['bus', 'map', 'key', 'roof', 'pump', 'tank', 'door', 'wall', 'lamp', 'sink', 'fan', 'pipe', 'rack', 'desk', 'gate', 'sign', 'seat', 'step', 'tray', 'vent', 'wire', 'tool', 'tyre', 'belt'];
  model.answers.stories = async given => { const { stories } = await plannerAnswers.stories(given) as { stories: { id: string }[] }; return { stories: stories.map(({ id }) => ({ id, title: '', want: `a ${things[Number(id.slice(3)) - 1]}`, soThat: '', acceptance: ['The hours go at eight', 'The list shows today'] })) }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const meets = (name: string) => { asked.push(name); if (new Set(asked).size === 2) met(); return both; };
  let step = '';
  checker.answers.joining = async () => { await meets('joining'); return { missing: [] }; };
  checker.answers.checking = async ({ text }) => {
    await meets('checking');
    step = (await call('GET', `/${id}`)).body.refinement.work.step;
    if (text.includes('## Planning: part 1\n')) assert.equal((await call('PATCH', `/${id}/stories/st-1`, { acceptance: ['The hours go at nine', 'The list shows today'] })).status, 200);
    if (text.includes('## Planning: part 2\n')) assert.equal((await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'approved' })).status, 200);
    return { wrong: [...text.matchAll(/^(\d+)\. The (hours go at eight|list shows today)$/gm)].slice(0, 6).map(([, number, what]) => ({ number: Number(number), by: 'client', words: 'the hours go to the ledger every night', because: 'Anna said so', right: what.startsWith('hours') ? 'The hours go every night' : 'The list shows tonight' })) };
  };
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.deepEqual([failure, step], [null, 'check']);
  const parts = checker.asked.filter(({ name }) => name === 'checking').map(({ text }) => [...text.matchAll(/^## (.*)$/gm)].map(([, title]) => title));
  assert.deepEqual(parts.map(titles => titles.length).sort(), [16, 8], 'an Epic is never cut in two');
  assert.deepEqual(parts.flat().sort(), stories.map(({ title }) => title).sort(), 'and every Story is in one question');
  const [one, two, three, ...others] = stories;
  assert.deepEqual([one.acceptance, one.check!.changed.map(({ was }) => was)], [['The hours go at nine', 'The list shows tonight'], ['The list shows today']]);
  assert.deepEqual([two.state, two.acceptance, two.check], ['approved', ['The hours go at eight', 'The list shows today'], undefined]);
  assert.deepEqual([three.acceptance, three.check!.changed.length, three.version], [['The hours go every night', 'The list shows tonight'], 2, 2]);
  assert(others.every(({ check }) => check && !check.failed), 'nobody has to look at one again');
});

test('a check changes a Story only with words that show it, and never takes out what the prototype holds', () => {
  const grounds = { said: 'Anna: a photo of the visit may be 20 MB.\nEvery planner may change a visit', given: 'kind;most\nindexation;4%\nphotos;32', prototype: "if (size > 25 * mb) refuse('This photo is too large')" };
  const was = 'A photo of more than 25 MB is refused with "This photo is too large"', others = ['A visit closes after 30 days'];
  const holds = (by: string, words: string, right: string, from = was) => isGrounded({ by, words, was: from, right }, grounds, others);
  assert.equal(holds('client', 'may be 20 MB', was.replace('25', '20')), true);
  assert.equal(holds('client', 'Anna says that the photo of a visit may be 20 MB', was.replace('25', '20')), true, 'also when a few words differ');
  assert.equal(holds('client', 'indexation;4%', 'Hours rise with 4% at most', 'Hours rise with 5% at most'), true, 'a table that came along counts too');
  assert.equal(holds('client', 'photos;32', was.replace('25', '32')), false, 'but not against the prototype');
  assert.equal(holds('client', 'may be 15 MB', was.replace('25', '15')), false, 'nobody said this');
  assert.equal(holds('client', '', 'A photo is refused'), false);
  assert.equal(holds('client', 'Every planner may change a visit', 'A photo is refused with "This photo is too large"'), false, 'these words say nothing about the number in the code');
  assert.equal(holds('client', 'Every planner may change a visit', 'Every planner may change a visit', 'Only 1 planner may change a visit'), true, 'a number that is in no file may go');
  assert.equal(holds('sentence', 'closes after 30 days', 'A visit closes after 30 days', 'A visit closes after 14 days'), true);
  const room = 'The report holds a photo of every room', floor = 'The report holds a photo of every floor';
  const said = (words: string, right: string, from: string) => isGrounded({ by: 'client', words, was: from, right }, { ...grounds, said: 'We want a photo of every room. The weather comes later' }, []);
  assert.deepEqual([said('a photo of every room', floor, room), said('a photo of every room', room, floor)], [false, true], 'the words of the client have to speak for the change');
  assert.equal(said('The weather comes later', 'The page shows the visits', 'The page shows the visits and the weather'), true, 'what comes later may go');
  assert.equal(holds('language', '', 'A photo is refused with "This photo is too large"'), false);
  assert.equal(holds('language', '', was.replace('is refused', 'gets refused')), true);
  assert.deepEqual([holds('sum', '', 'That makes 208.20', 'That makes 207'), holds('sum', '', 'That makes a total', 'That makes 207')], [true, false]);
});

test('the page shows what the check put right word for word, and which Stories nobody checked', () => {
  assert.equal(corrected({ was: 'More than <500> metres a day', now: 'At least <500> metres a day' }), '<del>More than</del> <ins>At least</ins> &lt;500&gt; metres a day');
  assert.equal(corrected({ was: 'The list shows today', now: 'The list also shows today' }), 'The list <ins>also</ins> shows today');
  assert.equal(corrected({ was: 'It is is red', now: 'It is red' }), 'It is <del>is</del> red');
  assert.equal(corrected({ was: 'As a planner I want can see every visit, so that nobody waits', now: 'As a planner I want to see every visit, so that nobody waits.' }), 'As a planner I want <del>can</del> <ins>to</ins> see every visit, so that nobody waits.', 'a full stop is no change');
  assert.equal(corrected({ was: 'It is red at eight and the list says so', now: 'It is green at nine and the list says so' }), 'It is <del>red at eight</del> <ins>green at nine</ins> and the list says so', 'a word between two changes goes along');
  const story = (id: string, title: string, check?: object) => ({ ...blankStory(id, 'e-1'), title, written: true, check });
  const refinement = { id: 'r-1', language: 'en', stage: 'stories', essence: { purpose: 'x', core: [], people: [], screens: [], hidden: [], setAside: [] }, questions: [], facts: [], materials: [], epics: [{ id: 'e-1', title: 'All', outcome: '' }], joined: true,
    stories: [story('st-1', 'Visits', { failed: false, changed: [{ was: 'It is red', now: 'It is green', because: 'Anna said green' }] }), story('st-2', 'Hours', { failed: true, changed: [] }), story('st-3', 'Rights')] } as unknown as Refinement;
  const page = (more = {}) => storiesPage({ refinement: { ...refinement, ...more }, mayEdit: true, filter: 'all', reads: true, open: new Set(['refine-checked', 'st-1']) });
  assert.match(page(), /1 sentence put right after a check[^]*Visits[^]*It is <del>red<\/del> <ins>green<\/ins>[^]*Anna said green/);
  assert.match(page(), /1 story was not checked against what was said[^]*<li>Hours<\/li><\/ul>/);
  assert.match(page(), /1 sentence put right after a check against what was said/);
  assert.doesNotMatch(page({ work: { kind: 'write' } }), /after a check/);
});

test('a question stands on its own, and what the model told behind it goes with why it is asked', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => { const essence = await plannerAnswers.essence(asked) as { questions: Record<string, unknown>[] }; return { ...essence, questions: [{ ...essence.questions[0], ask: 'Which ledger is it? Anna does not know. She asks Tom.' }, { ...essence.questions[1], ask: 'There are two planners. Who may change a visit?' }] }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const { questions } = await rested(id);
  assert.deepEqual(questions.map(({ ask, why }) => [ask, why]), [['Which ledger is it?', 'Anna does not know. She asks Tom. The link depends on it'], ['There are two planners. Who may change a visit?', 'It decides the rights']]);
});

test('the language of the essence and the questions is read over before anybody sees them, and what they say stays', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const [wrong, right] = ['sees', 'see'].map(form => `Anna has two planners. They ${form} at once which visit has no technician.`);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, purpose: wrong });
  model.answers.proofreading = writtenAgain({
    [wrong]: right, 'It was said and no screen shows it': '6. It was said and no screen ever shows it', 'Which ledger is it?': 'Which ledger are it?',
    'Shows the visits of today': 'Shows the 12 visits of today', 'The one they use now': 'Is it the one they use now?', 'It decides the rights': 'Anna said that every planner may change it',
  });
  model.answers.choosing = versionsIn([right, 'It was said and no screen ever shows it', 'Which ledger is it?']);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  const { essence, questions, failure } = await rested(id);
  assert.deepEqual([failure, essence!.purpose, essence!.hidden[0].why], [null, right, 'It was said and no screen ever shows it']);
  assert.equal(questions[0].ask, 'Which ledger is it?', 'the old text is the correct one');
  assert.deepEqual([essence!.screens[0].does, questions[0].proposal, questions[1].why], ['Shows the visits of today', 'The one they use now', 'It decides the rights']);
  const picked = model.asked.filter(({ name }) => name === 'choosing').map(({ text }) => text).join('\n');
  assert.equal([...picked.matchAll(/^a: /gm)].length, 3, 'a figure, a question or other words are no matter of language');
  const asked = model.asked.filter(({ name }) => name === 'proofreading');
  assert.deepEqual(asked.flatMap(({ text }) => [...text.matchAll(/^## (.+)$/gm)].map(([, title]) => title)), ['What it is for', 'What has to work first', 'Planner', 'Screen: Visits', 'No screen shows', 'Not in the first version: Weather widget', 'Question 1', 'Question 2']);
  assert.equal(checker.asked.length, 0, 'the checker does not see the prototype');
});

test('a text written again keeps its names and most of its words', () => {
  const was = 'Anna Planners heeft 7 collega’s en 60 klanten, en houdt het bezoeklogboeek bij op papier. Niemand anders kan daar bij.';
  assert.equal(isRewrite(was.replace('bezoeklogboeek', 'bezoekenlogboek'), was, ['bezoeklogboeek'], ['Planners']), true);
  assert.equal(isRewrite(was.replace('het bezoeklogboeek', 'de bezoeken'), was, ['bezoeklogboeek'], ['Planners']), true);
  assert.equal(isRewrite(was.replace('bezoeklogboeek', 'bezoekenlogboek').replace('Anna Planners', 'Het bezoekenlogboek'), was, ['bezoeklogboeek'], ['Planners']), false);
  assert.equal(isRewrite('Anna Planners heeft 7 collega’s en 60 klanten, en houdt een bezoekenlogboek bij.', was, ['bezoeklogboeek'], ['Planners']), false);
  assert.equal(isRewrite('De lijst toont vandaag', was, ['bezoeklogboeek']), false);
});

test('a text that a check writes again takes the place of what it is about', () => {
  const rule = 'The new amount is the old one times the index, in whole euros.', example = 'Example: 200 with 4% becomes 207.', last = 'Nobody is told.';
  assert.equal(putRight(`${rule} ${example} ${last}`, `The new amount is the old one times the index, in cents. Example: 200 with 4% becomes 208.20.`), `The new amount is the old one times the index, in cents. Example: 200 with 4% becomes 208.20. ${last}`);
  assert.equal(putRight(`${last} ${rule}`, `Anna is told. ${rule}`), `Anna is told. ${rule}`, 'also what became of a sentence next to one that stayed');
  assert.equal(putRight('A visit shows its hours. The planner types them in.', 'A visit shows its hours, and the planner types them in.'), 'A visit shows its hours, and the planner types them in.');
  assert.equal(putRight(`${rule} ${example}`, 'Example: 200 with 4% becomes 208.'), `${rule} Example: 200 with 4% becomes 208.`);
  assert.equal(putRight('A visit without a technician turns green', 'A visit without a technician turns red'), 'A visit without a technician turns red');
  assert.equal(putRight(example, 'A planner opens the list'), undefined);
});

test('a Story is one sentence in the language of the client, and its parts come back out of it', () => {
  const story = { role: 'planner', want: 'de lijst van vandaag, met de monteurs, zien', soThat: 'niemand wacht' };
  assert.equal(storySentence(story, 'nl'), 'Als planner wil ik de lijst van vandaag, met de monteurs, zien, zodat niemand wacht');
  assert.deepEqual(partsOfSentence(storySentence(story, 'nl'), 'nl'), story);
  assert.deepEqual(partsOfSentence('As a planner, I want to see today so that nobody waits', 'en'), { role: 'planner', want: 'to see today', soThat: 'nobody waits' });
  assert.equal(partsOfSentence('The list shows today', 'en'), undefined);
  assert.match(storiesText([{ ...blankStory('st-1', 'e-1'), title: 'Visits', want: 'to see today', acceptance: ['Today is on top'], outOfScope: ['Making a visit'] }]), /- Today is on top\n {2}- Not here: Making a visit/);
});

test('a part of the sentence that runs on into the next one stops where that one starts', () => {
  const planner = { role: 'planner', want: 'de lijst van vandaag zien', soThat: 'niemand wacht' };
  for (const said of [
    { Als: 'planner', wil_ik: 'de lijst van vandaag zien', zodat: 'niemand wacht' },
    { Als: 'planner', wil_ik: 'de lijst van vandaag zien, zodat', zodat: 'niemand wacht' },
    { Als: 'planner', wil_ik: 'de lijst van vandaag zien, zodat ik weet wie er is.', zodat: 'niemand wacht' },
    { Als: 'planner wil ik de lijst van vandaag zien, zodat niemand wacht.', wil_ik: 'de lijst van vandaag zien, zodat niemand wacht', zodat: 'niemand wacht' },
    { Als: 'planner', wil_ik: 'de lijst van vandaag zien, zodat niemand wacht', zodat: '' },
  ]) assert.deepEqual(placesIn(said), planner, JSON.stringify(said));
  assert.deepEqual(placesIn({ As_a: 'planner', I_want: 'to sort the list so that the newest comes first', so_that: 'I see what is new' }), { role: 'planner', want: 'to sort the list so that the newest comes first', soThat: 'I see what is new' });
  assert.deepEqual(placesIn({ role: 'planner', want: 'to see today', soThat: 'nobody waits' }), { role: 'planner', want: 'to see today', soThat: 'nobody waits' });
});

test('the sentences of a Story call another one by its title, and hold no other ids', () => {
  const titles = new Map([['st-2', 'Ledger: hours every night'], ['e-1', 'Planning']]);
  assert.deepEqual(['The list (s-1) shows today', 'As in the answers (q-1, q-2) and (screen s-3)', 'That is st-2.', 'That is st-2 Ledger', 'Part of e-1', 'See st-9'].map(text => withoutIds(text, titles)),
    ['The list shows today', 'As in the answers and', 'That is “Ledger: hours every night”.', 'That is Ledger', 'Part of “Planning”', 'See st-9']);
});

test('findings of a long page share the room, lose their quotes first, and are named when they do not fit', () => {
  const finding = (index: number, kind = 'rule') => ({ path: 'index.html', kind, what: `Finding ${index} about the work`, quote: 'words from the page '.repeat(5) });
  const small = [finding(1)], large = Array.from({ length: 20 }, (_, index) => finding(index + 2, index === 19 ? 'screen' : 'rule'));
  const whole = partsText([small, large], 100_000);
  assert.deepEqual([whole.left, whole.text.split('\n').filter(line => line.includes('words from the page')).length], [[], 21]);
  const tight = partsText([small, large], 2_000);
  assert.deepEqual(tight.left, [], 'the room the small part does not need goes to the large one');
  assert.match(tight.text, /Finding 21 about the work \([^)]*words from the page/, 'a screen keeps its words longest');
  assert.doesNotMatch(tight.text, /Finding 5 about the work \([^)]*words from/);
  const short = partsText([small, large], 700);
  assert(short.left.length > 0 && short.left.length < 15);
  assert(short.text.includes('Finding 1 ') && short.text.includes('Finding 21 '));
  assert(short.text.length < 850);
});

test('a checker answers only the questions that look over what was written', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  assert.equal((await rested(id)).failure, null);
  assert.deepEqual([...new Set(checker.asked.map(({ name }) => name))], ['keeping', 'joining', 'answering', 'ordering', 'comparing']);
  assert.equal(model.asked.some(({ name }) => name === 'joining'), false);
});

test('a checker shares the endpoint, key and limits of the model that writes, but not its sampling', () => {
  const name = 'UNFOLD_REFINER_CHECKER_X';
  process.env[name] = 'sk-check';
  try {
    const one = { baseUrl: 'https://litellm.example/v1', keyEnv: name, model: 'writes', effort: 'low', temperature: 0.7, topP: 0.8, timeoutSeconds: 700 };
    const { checker } = refinerSettings({ ...one, checker: { model: 'thinks', outputTokens: 64_000 } }, 'live')!;
    assert.deepEqual([checker!.model, checker!.baseUrl, checker!.keyEnv, checker!.outputTokens, checker!.timeoutSeconds, checker!.effort, checker!.temperature, checker!.topP], ['thinks', one.baseUrl, name, 64_000, 700, undefined, undefined, undefined]);
    assert.equal(refinerSettings({ ...one, others: [{ ...one, name: 'Two', checker: { model: 'three' } }] }, 'live')!.others![0].checker!.model, 'three');
    assert.throws(() => refinerSettings({ ...one, checker: { model: 'thinks', baseUrl: 'https://elsewhere.example' } }, 'live'), /refiner\.checker\.baseUrl is not a setting/);
    assert.throws(() => refinerSettings({ ...one, checker: 'thinks' }, 'live'), /refiner\.checker must be an object/);
    assert.throws(() => refinerSettings({ ...one, checker: {} }, 'live'), /refiner\.checker\.model must name/);
  } finally { delete process.env[name]; }
});

test('the page for a wrong address is no screen, and a customer who does not exist is something else', () => {
  assert.deepEqual(['Pagina niet gevonden', 'Page not found', '404', 'Not found page', 'Klant niet gevonden', 'Pagina Klanten'].map(name => isWrongAddress(name)), [true, true, true, true, false, false]);
  assert.deepEqual([isWrongAddress('Not found'), isWrongAddress('Lost', ['src/pages/not-found.tsx']), isWrongAddress('Lost', ['src/pages/not-found.tsx', 'src/App.tsx'])], [true, true, false]);
});

test('the sampling that is set goes along with every question, but not with those that list the points of a whole piece, and cooler with those about language', async () => {
  const sent: Record<string, unknown>[] = [];
  const answer = async (_: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init!.body))); return Response.json({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] }); };
  const ask = (more: object, name: string) => new StructuredModel({ ...settings('http://127.0.0.1:1/v1'), ...more }, { fetch: answer as typeof fetch }).ask({ name, system: 'x', parts: [{ text: 'x' }], schema: {} });
  for (const name of ['facts', 'quotes', 'lines', 'heard', 'stories']) await ask({ temperature: 0.7, topP: 0.8 }, name);
  await ask({ temperature: 0.7, topP: 0.8 }, 'proofreading');
  await ask({}, 'proofreading');
  await ask({}, 'stories');
  assert.deepEqual(sent.map(({ temperature, top_p }) => [temperature, top_p]), [[undefined, undefined], [undefined, undefined], [0.7, 0.8], [0.7, 0.8], [0.7, 0.8], [0.2, 0.8], [undefined, undefined], [undefined, undefined]]);
  assert.ok(sent.slice(-2).every(body => !('temperature' in body)), 'a model that takes no temperature gets none');
});

test('a model writes the parts of a Story under the words in front of them, and they are read in any language', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: Record<string, unknown>[] }; return { stories: stories.map(({ role, want, soThat, ...entry }) => ({ ...entry, Als: 'planner', wil_ik: 'de lijst van vandaag zien', zodat: 'niemand wacht' })) }; };
  const { id } = (await call('POST', '', { name: 'Planner', language: 'nl' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories } = await rested(id);
  assert.deepEqual([stories[0].role, stories[0].want, stories[0].soThat], ['planner', 'de lijst van vandaag zien', 'niemand wacht']);
  assert.match(model.asked.find(({ name }) => name === 'stories')!.system, /- Als, wil_ik and zodat are the three parts of one sentence, "Als \.\.\. wil ik \.\.\., zodat \.\.\."/);
});

test('a Story whose sentence the model left empty is asked for again', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  let times = 0;
  model.answers.stories = async asked => {
    const { stories } = await plannerAnswers.stories(asked) as { stories: Record<string, unknown>[] };
    times += 1;
    return times > 1 ? { stories } : { stories: stories.map((entry, index) => index ? entry : { ...entry, role: '>', want: '>', soThat: '>' }) };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.filter(({ role, want, soThat }) => [role, want, soThat].includes('>')), []);
  assert(stories.every(({ written, want }) => written && want));
});

test('a Story reads as one sentence when the model repeats its own words', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: object[] }; return { stories: stories.map((entry, index) => ({ ...entry, role: 'Als planner', want: index ? 'wil ik graag de lijst zien' : 'ik de lijst zie', soThat: 'zodat niemand wacht' })) }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories } = await rested(id);
  assert.deepEqual([stories[0].role, stories[0].want, stories[0].soThat], ['planner', 'dat ik de lijst zie', 'niemand wacht']);
  assert.equal(stories[1].want, 'de lijst zien');
});
