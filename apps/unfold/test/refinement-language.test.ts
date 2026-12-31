import test from 'node:test';
import assert from 'node:assert/strict';
import { pointsToDeliver } from '../public/core/refine-scope.js';
import { plannerAnswers } from './refiner-stand-in.ts';
import { zipOf, planner, agency, written } from './refinement-support.ts';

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
