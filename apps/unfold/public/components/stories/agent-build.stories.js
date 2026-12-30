import { openAgent, workAgents } from '../../core/work-agents.js';
import { setKnownModels } from '../../core/run-profile.js';
import { workSteps } from '../../core/work-steps.js';
import { fixtureEquipment, fixtureModels, scenarios } from '../../live/fixtures.js';
import { button } from '../button.js';
import { agentBuild } from '../agent-build.js';

const local = { harness: 'acp', harnessProfile: 'openhands', harnessVersion: '1.36.0', configuredModel: 'local-medium', keyAlias: 'run-builder' };

function buildOf({ scenario, change = {}, models = fixtureModels, open = null, roles = [] }) {
  setKnownModels(models);
  const { detail, now } = scenarios[scenario].input();
  const changed = { ...detail, runs: detail.runs.map(run => ({ ...run, ...change })) };
  const agent = openAgent(workAgents(workSteps(changed, null, now).steps, changed, roles), open);
  return agentBuild(agent, { id: 'story-agent', now, actions: agent.waiting ? '' : button({ label: 'See what it did', icon: 'eye', size: 'sm' }) });
}

export default {
  title: 'Components/Agent build',
  render: buildOf,
  args: { scenario: 'mixedAgents' },
  argTypes: {},
  parameters: { layout: 'padded', frame: 'panel' },
};

export const AtWork = {};
export const Earlier = { args: { open: '2' } };
export const MadeByPeople = { args: { scenario: 'firstTry', change: { ...local, harnessProfile: 'opencode', harnessVersion: '2.6.7', equipment: fixtureEquipment, agent: { id: 'ag-000000000001', version: 2, name: 'Careful builder' } } } };
export const WaitsForAMachine = { args: { scenario: 'timeoutRetry', roles: [{ id: 'builder', harness: 'claude-code', model: 'local-medium', agents: [] }] } };
export const GivenNothing = { args: { scenario: 'firstTry', change: { ...local, equipment: { skills: [], tools: [], plugins: [], instructions: [], omitted: 0 } } } };
export const OwnClaudePlan = { args: { scenario: 'firstTry', change: { harness: 'claude-environment', configuredModel: 'local-medium' } } };
export const ModelWithoutAName = { args: { scenario: 'firstTry', change: { harness: 'openhands', configuredModel: 'litellm_proxy/some-model', keyAlias: 'run-builder' }, models: [] } };
export const AnotherModelSteppedIn = { args: { scenario: 'review', change: { ...local, insteadOf: 'local-medium', usage: { inputTokens: 600000, outputTokens: 9000, costUsd: 0.04, models: ['claude-sonnet-5-6'] } } } };
