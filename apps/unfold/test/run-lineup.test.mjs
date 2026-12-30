import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { lineups, modelLabel, profileWords, runProfile, setKnownModels } from '../public/core/run-profile.js';
import { fixtureModels, scenarios } from '../public/live/fixtures.js';
import { liveModel } from '../public/live/model.js';
import { runLineup } from '../public/live/run-lineup.js';

const openhands = { harness: 'acp', harnessProfile: 'openhands', harnessVersion: '1.36.0', configuredModel: 'local-medium' };
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const live = (scenario, change = {}) => {
  const input = scenarios[scenario].input();
  return liveModel({ ...input, detail: { ...input.detail, runs: input.detail.runs.map(run => ({ ...run, ...change })) } });
};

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

test('Runs with the same agent, model and machine share a card and the working one comes first', () => {
  setKnownModels(fixtureModels);
  const found = lineups(live('mixedAgents').runs);
  assert.deepEqual(found.map(each => [each.harness.name, each.model.name, each.working]), [['OpenHands', 'Qwen4 35B', true], ['OpenCode', 'Claude Sonnet 5.6', false]]);
  assert.equal(found[0].roles[0].runs, 2);
});

test('two combinations also say what each used, so they compare', () => {
  setKnownModels(fixtureModels);
  const shown = text(runLineup(live('mixedAgents')));
  assert.match(shown, /^Who is at work/);
  assert.match(shown, /OpenHands Version 1\.36\.0 .*Qwen4 35B local-medium .*DGX Spark Your own hardware/);
  assert.match(shown, /Claude Sonnet 5\.6 .*Anthropic Outside your organisation Reviewer/);
  assert.match(shown, /2 runs in total/);
  assert.equal(shown.match(/tokens/g).length, 2);
});

test('the agent people made is named above its harness, and two agents with the same harness and model stay apart', () => {
  setKnownModels(fixtureModels);
  const made = (id, name) => ({ ...openhands, agent: { id: `ag-00000000000${id}`, version: 2, name } }), input = scenarios.mixedAgents.input();
  const shown = runLineup(liveModel({ ...input, detail: { ...input.detail, runs: input.detail.runs.map(run => ({ ...run, ...(run.role === 'reviewer' ? made(1, 'Careful <b>reviewer') : made(2, 'House builder')) })) } }));
  assert.equal(shown.match(/class="rl-card/g).length, 2);
  assert.match(shown, /<h3 class="rl-made"><a href="#agents\/ag-000000000001">Careful &lt;b&gt;reviewer<\/a><\/h3>/);
  assert.match(text(shown), /House builder .*Harness OpenHands Version 1\.36\.0 .*Model Qwen4 35B/);
  assert.equal(profileWords(made(2, 'House builder')), 'House builder · OpenHands · Qwen4 35B · DGX Spark');
  assert.doesNotMatch(runLineup(live('review', openhands)), /rl-made/);
});

test('one combination leaves the cost to the page and a finished task looks back', () => {
  setKnownModels(fixtureModels);
  const shown = text(runLineup(live('review', openhands)));
  assert.match(shown, /^Who did the work/);
  assert.doesNotMatch(shown, /tokens/);
});

test('nothing reported, nothing started and a demo show no lineup', () => {
  assert.equal(runLineup(live('review')), '');
  assert.equal(runLineup(live('queued', openhands)), '');
  assert.equal(runLineup(live('review', openhands), { demo: true }), '');
});

test('names from the gateway are escaped', () => {
  assert.doesNotMatch(runLineup(live('firstTry', { ...openhands, configuredModel: '<img src=x>' })), /<img/);
});
