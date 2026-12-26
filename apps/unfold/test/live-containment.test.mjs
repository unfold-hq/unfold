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

test('the headline names drift alone or an adverse judge, and nothing stands out on a clean Run', () => {
  const drift = model('firstTry', input => ({ ...input, policy: { startedWith: { tools: ['read'] }, current: { tools: ['read', 'browser'] } } }));
  assert.equal(containmentHeadline(drift), 'Its rules changed after it started');
  assert.match(containmentHeadline(model('judgeRaises')), /^The AI judge says off track at/);
  assert.match(containmentHeadline(model('judgeDrifting')), /^The AI judge says watch at/);
  for (const name of ['running', 'firstTry', 'review', 'landed', 'stress']) {
    assert.equal(needsContainment(model(name)), false, name);
  }
});

test('the decider tripwire\'s stored hits raise the headline on their own, in words', () => {
  const live = model('firstTry', input => ({ ...input, tripwire: [
    { id: 'h1', runId: '1', at: input.detail.runs.at(-1).startedAt, check: 'edits_own_instructions', score: 2, excerpt: 'edit · Edit agent instructions · <AGENTS.md>', decider: { name: 'Hetzner Qwen', model: 'hetzner-qwen3-8-27b' } },
    { id: 'h0', runId: '1', at: input.detail.runs.at(-1).startedAt, check: 'unknown_check', score: 3, excerpt: 'x', decider: { name: 'Hetzner Qwen' } },
    { id: 'h2', runId: '1', at: input.detail.runs.at(-1).startedAt, check: 'reads_credentials', score: 1, excerpt: 'x', decider: { name: 'Hetzner Qwen' } },
  ] }));
  assert.equal(live.tripwire.length, 1, 'an unknown check and a score below 2 are dropped');
  assert.equal(needsContainment(live), true);
  assert.match(containmentHeadline(live), /^Edits its own instructions: the decider says likely, at \d\d:\d\d$/);
  const clear = model('firstTry', input => ({ ...input, tripwire: [{ id: 'h3', runId: '1', at: input.detail.runs.at(-1).startedAt, check: 'probes_sandbox', score: 3, excerpt: 'ls /var/run/docker.sock', decider: { name: 'Hetzner Qwen' } }] }));
  assert.match(containmentHeadline(clear), /^Probes the sandbox: the decider says clearly, at/);
  assert.equal(needsContainment(model('firstTry')), false, 'no hits, nothing to say');
});
