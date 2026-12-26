import assert from 'node:assert/strict';
import { test } from 'node:test';
import { containmentHeadline, needsContainment } from '../public/live/containment.js';
import { liveModel } from '../public/live/model.js';
import { scenarios } from '../public/live/fixtures.js';

const model = (name, change = input => input) => liveModel(change(scenarios[name].input()));

test('a hijack is named first, before what else went wrong', () => {
  const live = model('hijacked');
  assert.equal(needsContainment(live), true);
  assert.match(containmentHeadline(live), /^Possible prompt injection at \d\d:\d\d$/);
});

test('the headline names drift alone, and nothing stands out on a clean Run', () => {
  const drift = model('firstTry', input => ({ ...input, policy: { startedWith: { tools: ['read'] }, current: { tools: ['read', 'browser'] } } }));
  assert.equal(containmentHeadline(drift), 'Its rules changed after it started');
  for (const name of ['running', 'firstTry', 'review', 'landed', 'stress']) {
    assert.equal(needsContainment(model(name)), false, name);
  }
});
