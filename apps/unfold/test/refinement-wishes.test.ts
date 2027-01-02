import test from 'node:test';
import assert from 'node:assert/strict';
import type { Refinement, StorySheet } from '../src/refinement/types.ts';
import { storiesPage } from '../public/screens/refine/stories.js';
import { gaps } from '../public/core/refine-scope.js';
import { written, mends } from './refinement-support.ts';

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
