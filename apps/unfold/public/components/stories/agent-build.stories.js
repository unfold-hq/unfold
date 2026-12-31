import { openAgent, workAgents } from '../../core/work-agents.js';
import { setKnownModels } from '../../core/run-profile.js';
import { workSteps } from '../../core/work-steps.js';
import { fixtureEquipment, fixtureModels, scenarios } from '../../live/fixtures.js';
import { button } from '../button.js';
import { agentBuild } from '../agent-build.js';
import { meta } from './shared.js';

const local = { harness: 'acp', harnessProfile: 'openhands', harnessVersion: '1.36.0', configuredModel: 'local-medium', keyAlias: 'run-builder' };

function buildOf({ id, scenario, change = {}, models = fixtureModels, open = null, roles = [] }) {
  setKnownModels(models);
  const { detail, now } = scenarios[scenario].input();
  const changed = { ...detail, runs: detail.runs.map(run => ({ ...run, ...change })) };
  const agent = openAgent(workAgents(workSteps(changed, null, now).steps, changed, roles), open);
  return agentBuild(agent, { id: `agent-${id}`, now, actions: agent.waiting ? '' : button({ label: 'See what it did', icon: 'eye', size: 'sm' }) });
}

const about = 'What one agent of a piece of work is: its harness, its model, and the skills, tools and rules it was given. It stands under the step it did.';
const agentStory = args => ({ args });

export default { ...meta('Agent build', { about, uses: ['agentBuild'], render: buildOf }), args: { scenario: 'mixedAgents' } };

export const AtWork = agentStory({ id: 'at-work' });
export const Earlier = agentStory({ id: 'earlier', open: '2' });
export const MadeByPeople = agentStory({ id: 'made-by-people', scenario: 'firstTry', change: { ...local, harnessProfile: 'opencode', harnessVersion: '2.6.7', equipment: fixtureEquipment, agent: { id: 'ag-000000000001', version: 2, name: 'Careful builder' } } });
export const WaitsForAMachine = agentStory({ id: 'waits-for-a-machine', scenario: 'timeoutRetry', roles: [{ id: 'builder', harness: 'claude-code', model: 'local-medium', agents: [] }] });
export const GivenNothing = agentStory({ id: 'given-nothing', scenario: 'firstTry', change: { ...local, equipment: { skills: [], tools: [], plugins: [], instructions: [], omitted: 0 } } });
export const OwnClaudePlan = agentStory({ id: 'own-claude-plan', scenario: 'firstTry', change: { harness: 'claude-environment', configuredModel: 'local-medium' } });
export const ModelWithoutAName = agentStory({ id: 'model-without-a-name', scenario: 'firstTry', change: { harness: 'openhands', configuredModel: 'litellm_proxy/some-model', keyAlias: 'run-builder' }, models: [] });
export const AnotherModelSteppedIn = agentStory({ id: 'another-model-stepped-in', scenario: 'review', change: { ...local, insteadOf: 'local-medium', usage: { inputTokens: 600000, outputTokens: 9000, costUsd: 0.04, models: ['claude-sonnet-5-6'] } } });

export const RecordedActivity = agentStory({ id: 'recorded-activity', scenario: 'firstTry', change: { ...local, usage: { toolCalls: 43, toolCallsByKind: { read: 29, execute: 14 }, turns: 8, inputTokens: 8200, outputTokens: 350, cacheReadInputTokens: 4000, costUsd: 0 }, ploegdVersion: '0.2.0', harnessAgent: { name: 'OpenHands ACP', version: '2.1.0' } } });
