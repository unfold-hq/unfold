import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryText, readDelivery, type Delivery } from '../src/project-delivery.ts';
import { projectText } from '../src/client-projects.ts';

const usual: Delivery = { proof: { behaviour: 'film', looks: 'pictures', bug: 'tests', other: 'tests' }, choices: false };

test('a delivery is taken whole: every kind of work has a known proof and nothing else is in it', () => {
  assert.deepEqual(readDelivery(usual), usual);
  for (const wrong of [null, 'film', [], {}, { ...usual, choices: 'yes' }, { ...usual, extra: 1 }, { ...usual, proof: { behaviour: 'film' } }, { ...usual, proof: { ...usual.proof, bug: 'toString' } }, { ...usual, proof: { ...usual.proof, more: 'film' } }]) assert.equal(readDelivery(wrong), undefined, JSON.stringify(wrong));
});

test('the agents read the proof for each kind of work, that a task may replace it, and that the repository keeps its rules', () => {
  const text = deliveryText(usual);
  assert.match(text, /- New or changed behaviour on a screen: a film of at most 100 seconds/);
  assert.match(text, /- Only looks or wording: a picture of the screen before and after\./);
  assert.match(text, /- A bug: a test that failed before the fix and passes now/);
  assert.match(text, /- Anything else: one test for each criterion/);
  assert.match(text, /starts with "Proof:" or "Bewijs:" replaces this list/);
  assert.match(text, /The rules of the repository stay in force/);
});

test('choices and risks are asked for only when the project wants them', () => {
  assert.doesNotMatch(deliveryText(usual), /Choices and risks/);
  assert.match(deliveryText({ ...usual, choices: true }), /Choices and risks/);
});

test('a project that only sets its delivery gives that text, before the line that says the task wins', () => {
  const text = projectText({ name: 'Checkout', delivery: usual });
  assert.ok(text.startsWith('## Project: Checkout\n\n### How the pull request shows the work'));
  assert.ok(text.indexOf('Anything else') < text.indexOf('follow the task.'));
  assert.equal(projectText({ name: 'Checkout', delivery: null }), '');
});
