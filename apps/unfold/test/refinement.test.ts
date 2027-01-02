import test from 'node:test';
import assert from 'node:assert/strict';
import { unpackMaterial } from '../src/refinement/files.ts';
import type { StorySheet } from '../src/refinement/types.ts';
import { storiesPage } from '../public/screens/refine/stories.js';
import { zipOf, written, mends } from './refinement-support.ts';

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

test('a zip leaves out installed packages, generated code and files that may hold a key, and says so', () => {
  const { files, skipped } = unpackMaterial('app.zip', 'prototype', zipOf({ 'app/src/App.tsx': 'export default 1', 'app/node_modules/x/index.js': 'x', 'app/.env': 'KEY=secret', 'app/dist/index.js': 'x', 'app/docs/plan.md': '# Plan', 'app/package-lock.json': '{}' }));
  assert.deepEqual(files.map(({ path, origin }) => [path, origin]), [['src/App.tsx', 'prototype'], ['docs/plan.md', 'context']]);
  assert.deepEqual(skipped.map(({ path }) => path).sort(), ['.env', 'dist/', 'node_modules/', 'package-lock.json']);
  assert.deepEqual(unpackMaterial('app.zip', 'prototype', Buffer.from('not a zip')).files, []);
});
