import test from 'node:test';
import assert from 'node:assert/strict';
import { RefinementStore } from '../src/refinement/store.ts';
import type { Refinement } from '../src/refinement/types.ts';
import { summaryForm } from '../public/screens/refine/dialogs.js';
import { questionsPage } from '../public/screens/refine/questions.js';
import { wordsOn } from './words-support.mjs';
import { corePoints } from '../public/core/refine-scope.js';
import { plannerAnswers } from './refiner-stand-in.ts';
import { zipOf, planner, agency, written } from './refinement-support.ts';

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
