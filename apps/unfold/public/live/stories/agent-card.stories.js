import { stepsMarkup } from '../../core/work-steps-view.js';
import { workSteps } from '../../core/work-steps.js';
import { openAgent, workAgents } from '../../core/work-agents.js';
import { setKnownModels } from '../../core/run-profile.js';
import { agentCard } from '../agent-card.js';
import { fixtureEquipment, fixtureModels, scenarios } from '../fixtures.js';
import { meta } from './shared.js';

const local = { harness: 'acp', harnessProfile: 'openhands', harnessVersion: '1.36.0', configuredModel: 'local-medium', keyAlias: 'run-builder' };

function courseOf({ scenario, change = {}, models = fixtureModels, open = null, roles = [] }) {
  setKnownModels(models);
  const { detail, now } = scenarios[scenario].input();
  const changed = { ...detail, runs: detail.runs.map(run => ({ ...run, ...change })) };
  const work = workSteps(changed, null, now);
  const agents = workAgents(work.steps, changed, roles);
  const agent = openAgent(agents, open);
  return `<div class="work-course">${stepsMarkup(work, now, { agents, open: agent?.runId ?? null })}${agent ? agentCard(agent, { now }) : ''}</div>`;
}

export default meta({ title: 'Live/Steps and their agents', scenario: 'mixedAgents', render: courseOf });

export const AtWork = {};
export const EarlierAgentOpen = { args: { open: '2' } };
export const NoAgentOpen = { args: { open: 'none' } };
export const AgentPeopleMade = { args: { scenario: 'firstTry', change: { ...local, harnessProfile: 'opencode', harnessVersion: '2.6.7', equipment: fixtureEquipment, agent: { id: 'ag-000000000001', version: 2, name: 'Careful builder' } } } };
export const WaitsForAMachine = { args: { scenario: 'timeoutRetry', roles: [{ id: 'builder', harness: 'claude-code', model: 'local-medium', agents: [] }] } };
export const GivenNothing = { args: { scenario: 'firstTry', change: { ...local, equipment: { skills: [], tools: [], plugins: [], instructions: [], omitted: 0 } } } };
export const OwnClaudePlan = { args: { scenario: 'firstTry', change: { harness: 'claude-environment', configuredModel: 'local-medium' } } };
export const ModelWithoutAName = { args: { scenario: 'firstTry', change: { harness: 'openhands', configuredModel: 'litellm_proxy/some-model', keyAlias: 'run-builder' }, models: [] } };
export const AnotherModelSteppedIn = { args: { scenario: 'review', change: { ...local, insteadOf: 'local-medium', usage: { inputTokens: 600000, outputTokens: 9000, costUsd: 0.04, models: ['claude-sonnet-5-6'] } } } };
