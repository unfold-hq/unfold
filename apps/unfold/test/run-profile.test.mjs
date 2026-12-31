import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { modelLabel, profileWords, runProfile, setKnownModels } from '../public/core/run-profile.js';
import { fixtureModels } from '../public/live/fixtures.js';

const openhands = { harness: 'acp', harnessProfile: 'openhands', harnessVersion: '1.36.0', configuredModel: 'local-medium' };

afterEach(() => setKnownModels([]));

test('a running Run names its agent, model and machine before any usage is reported', () => {
  setKnownModels(fixtureModels);
  assert.equal(profileWords({ ...openhands, usage: null }), 'OpenHands · Qwen4 35B · DGX Spark');
});

test('a model without a configured name keeps its own name and no machine is guessed', () => {
  const { model } = runProfile({ ...openhands, configuredModel: 'litellm_proxy/some-model' });
  assert.deepEqual([model.name, model.runsOn, model.ownHardware], ['some-model', '', null]);
  assert.equal(modelLabel('anthropic/claude-opus-5-5'), 'Claude Opus 5.5');
  assert.equal(modelLabel('claude-sonnet-5-20260101'), 'Claude Sonnet 5');
});

test('the served name and the gateway alias of one model are the same model', () => {
  setKnownModels(fixtureModels);
  assert.equal(modelLabel('openai/qwen4-35b-a3b'), modelLabel('litellm_proxy/local-medium'));
});

test('a Run in a person’s own Claude Code never shows the gateway model of its Role', () => {
  setKnownModels(fixtureModels);
  assert.equal(profileWords({ harness: 'claude-environment', configuredModel: 'local-medium' }), 'Claude Code · Claude · Anthropic');
});

test('a model that stepped in is named with the one it replaced', () => {
  setKnownModels(fixtureModels);
  const { model } = runProfile({ ...openhands, insteadOf: 'local-medium', usage: { inputTokens: 10, outputTokens: 2, models: ['claude-sonnet-5-6'] } });
  assert.deepEqual([model.name, model.insteadOf, model.runsOn], ['Claude Sonnet 5.6', 'Qwen4 35B', 'Anthropic']);
});

test('a refused call without tokens names no model that answered', () => {
  setKnownModels(fixtureModels);
  assert.equal(runProfile({ ...openhands, insteadOf: 'local-medium', usage: { inputTokens: 0, outputTokens: 0, models: ['claude-sonnet-5-6'] } }).model.name, 'Qwen4 35B');
});

test('an agent people made is named before its harness and its model', () => {
  setKnownModels(fixtureModels);
  assert.equal(profileWords({ ...openhands, agent: { id: 'ag-000000000002', version: 2, name: 'House builder' } }), 'House builder · OpenHands · Qwen4 35B · DGX Spark');
});
