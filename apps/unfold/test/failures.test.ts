import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFailure, executionFailure, RuntimeFailure } from '../src/failures.ts';

test('a Run whose agent tool does not answer while starting says so, and says nothing was spent before the prompt', () => {
  const starting = executionFailure('timeout', 'runtime', 'not_submitted');
  assert.equal(starting.message, 'The agent tool in the workspace did not answer in time while the Run was starting.');
  assert.match(starting.remediation, /^Nothing reached the model, so nothing was spent\. Try again;/);
  assert.equal(executionFailure('timeout', 'workspace', 'not_submitted').message, 'The operation exceeded its configured time limit.');
});

test('a workspace that is gone sends the reader to the machine, and a service that is gone does not', () => {
  assert.match(executionFailure('connectivity', 'execution', 'accepted').remediation, /^Ask an administrator whether the machine it ran on is gone/);
  assert.equal(executionFailure('connectivity', 'credentials', 'not_submitted').message, 'The required service could not be reached or its response was interrupted.');
});

test('a refused model call names the cause the gateway gave, and stays general without one', () => {
  const refused = (cause?: 'model_unavailable' | 'provider_quota' | 'bad_request') => classifyFailure(new RuntimeFailure('gateway_rejected', 'execution', 'accepted', undefined, undefined, cause), 'execution');
  assert.equal(refused('model_unavailable').message, 'The model gateway does not offer the model this session asked for.');
  assert.equal(refused('provider_quota').message, 'The quota or credit at the model provider is used up.');
  assert.equal(refused('bad_request').message, 'The model gateway rejected a request.');
  assert.deepEqual(refused(), refused('bad_request'));
  assert.equal(executionFailure('harness_rejected', 'execution', 'accepted', undefined, 'model_unavailable').message, 'The agent runtime rejected a request or reported a failure.');
  assert.equal(executionFailure('gateway_rejected', 'execution', 'accepted', undefined, 'constructor' as never).message, 'The model gateway rejected a request.');
});
