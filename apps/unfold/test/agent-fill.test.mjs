import test from 'node:test';
import assert from 'node:assert/strict';
import { fillIn, filledWords, placesOf } from '../public/core/agent-fill.js';

const offers = { harnesses: [{ key: 'openhands' }, { key: 'claude-code' }], models: ['glm', 'kimi', 'sonnet'], harness: 'openhands', model: 'glm' };
const build = { role: 'builder', name: 'Build', writes: true, ...offers }, review = { role: 'reviewer', name: 'Review', writes: false, ...offers, harnesses: [{ key: 'claude-code' }] };
const agent = (id, harness, model) => ({ id, name: id, version: 1, harness, model });
const house = agent('House', 'openhands', 'glm'), strong = agent('Strong', 'claude-code', 'sonnet'), careful = agent('Careful', 'claude-code', 'kimi');
const agents = [house, strong, careful];
const seat = (step, fields = {}) => ({ step, own: undefined, above: undefined, agent: null, shared: false, ...fields });
const did = ({ id }, role, tasks, right, minutes, costUsd = null) => ({ agent: id, version: 1, role, tasks, right, waiting: 0, seconds: minutes * 60, costUsd });
const results = (own, pairs = []) => ({ fewest: 5, agents: own, pairs });
const both = results([did(house, 'builder', 10, 7, 20, 0.2), did(strong, 'builder', 10, 9, 15, 2), did(careful, 'builder', 10, 5, 9, 0.1), did(strong, 'reviewer', 9, 9, 6, 1), did(careful, 'reviewer', 12, 10, 5, 0.4)]);
const filled = (goal, { seats = [seat(build), seat(review)], from = both, able = agents } = {}) => fillIn({ seats, agents: able, results: from }, goal);
const who = ({ chosen }) => Object.fromEntries(chosen.map(({ seat: { step }, agent: { name } }) => [step.role, name]));

test('what matters to the person decides who goes on each step', () => {
  assert.deepEqual(['safe', 'fair', 'fast', 'cheap'].map(goal => who(filled(goal)).builder), ['Strong', 'House', 'Careful', 'Careful']);
  const poor = results([did(house, 'builder', 10, 4, 20, 0.2), did(strong, 'builder', 10, 6, 15, 2)]);
  assert.equal(who(filled('fair', { from: poor })).builder, 'Strong', 'without anybody who is right often enough the one with the fewest mistakes goes');
});

test('the step that checks the change gets another model than the one that builds, when there is one', () => {
  assert.deepEqual(who(filled('safe')), { builder: 'Strong', reviewer: 'Careful' });
  assert.deepEqual(who(filled('safe', { seats: [seat(review), seat(build)] })), { builder: 'Strong', reviewer: 'Strong' }, 'a step before the change checks nothing');
  assert.deepEqual(who(filled('safe', { able: [strong] })), { builder: 'Strong', reviewer: 'Strong' });
});

test('an agent with too few tasks goes by its harness and model, and a step nobody did enough work on stays', () => {
  const few = results([did(house, 'builder', 2, 2, 9)], [{ harness: 'openhands', model: 'glm', role: 'builder', tasks: 11, right: 8, waiting: 0, seconds: 840, costUsd: null }]);
  const filling = filled('safe', { from: few });
  assert.deepEqual([who(filling), filling.kept.map(({ step }) => step.role)], [{ builder: 'House' }, ['reviewer']]);
  assert.deepEqual(who(filled('cheap', { from: few })), {}, 'an unknown cost is not a low one');
  assert.deepEqual(who(filled('safe', { seats: [seat(build, { shared: true })] })), {}, 'several harnesses build the tasks of this project');
});

test('an agent that never did a step is not put there for its harness and model, and of equals the one that stands there stays', () => {
  const twin = agent('Another', 'openhands', 'glm'), pair = { harness: 'openhands', model: 'glm', role: 'builder', tasks: 18, right: 16, waiting: 0, seconds: 60, costUsd: 0.2 };
  assert.deepEqual(who(filled('safe', { from: results([did(house, 'builder', 9, 8, 9, 0.2)], [pair]), able: [twin, house] })), { builder: 'House' });
  const equal = results([did(twin, 'builder', 9, 8, 9, 0.2), did(house, 'builder', 9, 8, 9, 0.2)]);
  assert.deepEqual(who(filled('safe', { from: equal, able: [twin, house], seats: [seat(build, { own: house.id, agent: house })] })), { builder: 'House' });
  const edited = { ...house, version: 2 };
  assert.deepEqual(who(filled('safe', { from: results([did(house, 'builder', 9, 8, 9, 0.2)], [pair]), able: [twin, edited] })), { builder: 'House' }, 'a new version goes by its harness and model until it did enough itself');
});

test('a step nothing judges is not filled for the fewest mistakes, and is for the fastest', () => {
  const from = results([did(house, 'builder', 9, null, 9, 0.2), did(strong, 'builder', 9, null, 4, 0.9)]);
  assert.deepEqual(['safe', 'fair', 'fast', 'cheap'].map(goal => who(filled(goal, { from })).builder), [undefined, undefined, 'Strong', 'House']);
});

test('only what changes is saved, and a project follows what holds for every project', () => {
  const seats = [seat(build, { own: strong.id, agent: strong }), seat(review)];
  assert.deepEqual(placesOf(filled('safe', { seats }).chosen), [{ role: 'reviewer', agent: careful.id }]);
  assert.deepEqual(placesOf(filled('safe', { seats: [seat(build, { above: strong.id }), seat(review, { own: '', above: careful.id })] }).chosen), [{ role: 'reviewer', agent: null }]);
});

test('the page says who does what now, what stays, and when nothing changes', () => {
  const words = (goal, fields, { changed = true, project = null } = {}) => filledWords(filled(goal, fields), { changed, project, fewest: 5, goal });
  assert.equal(words('safe'), 'Strong does Build and Careful does Review in every project, from the next task.');
  assert.equal(words('safe', { able: [strong] }, { project: { name: 'Shop' } }), 'Strong does Build and Review in Shop, from the next task.');
  assert.equal(words('safe', {}, { changed: false }), 'Nothing changes: Strong does Build and Careful does Review already.');
  assert.equal(words('cheap', { from: results([did(house, 'builder', 9, 8, 9, 0.2)]) }), 'House does Build in every project, from the next task. Review stays as it is: no agent has 5 judged tasks with a known cost there yet.');
  assert.equal(words('fast', { from: results([]) }), 'Build and Review stay as they are: no agent has 5 judged tasks there yet.');
});
