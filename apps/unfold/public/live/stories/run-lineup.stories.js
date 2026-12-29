import { setKnownModels } from '../../core/run-profile.js';
import { fixtureModels, scenarios } from '../fixtures.js';
import { liveModel } from '../model.js';
import { runLineup } from '../run-lineup.js';
import { meta } from './shared.js';

function lineupOf({ scenario, change = {}, models = fixtureModels }) {
  setKnownModels(models);
  const input = scenarios[scenario].input();
  return runLineup(liveModel({ ...input, detail: { ...input.detail, runs: input.detail.runs.map(run => ({ ...run, ...change })) } }));
}

export default meta({ title: 'Live/Who is at work', scenario: 'mixedAgents', render: lineupOf });

export const TwoAgents = {};
export const OneAgent = { args: { scenario: 'firstTry', change: { harness: 'acp', harnessProfile: 'openhands', harnessVersion: '1.36.0', configuredModel: 'local-medium' } } };
export const AgentPeopleMade = { args: { scenario: 'firstTry', change: { harness: 'acp', harnessProfile: 'opencode', harnessVersion: '2.6.7', configuredModel: 'local-medium', agent: { id: 'ag-000000000001', version: 2, name: 'Careful builder' } } } };
export const OwnClaudePlan = { args: { scenario: 'firstTry', change: { harness: 'claude-environment', configuredModel: 'local-medium' } } };
export const ModelWithoutAName = { args: { scenario: 'firstTry', change: { harness: 'openhands', configuredModel: 'litellm_proxy/some-model' }, models: [] } };
export const AnotherModelSteppedIn = { args: { scenario: 'review', change: { harness: 'acp', harnessProfile: 'openhands', configuredModel: 'local-medium', insteadOf: 'local-medium', usage: { inputTokens: 600000, outputTokens: 9000, costUsd: 0.04, models: ['claude-sonnet-5-6'] } } } };
