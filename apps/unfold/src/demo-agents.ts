import type { AgentSettings, AgentStore } from './agent-store.ts';
import type { PlacementStore } from './agent-placements.ts';
import type { RoleFacts } from './ploeg-role-choices.ts';
import { defaultTenant } from './tenancy.ts';
import type { KnownModel } from './types.ts';

const author = 'Unfold demo';

/** What the demo calls the models its Teams can choose from. No model is called in the demo. */
export const demoModels: KnownModel[] = [
  { names: ['glm-5.3-flash'], label: 'GLM-5.3 Flash', runsOn: 'Z.ai', ownHardware: false },
  { names: ['kimi-k3'], label: 'Kimi K3', runsOn: 'Moonshot AI', ownHardware: false },
  { names: ['qwen3.8-27b'], label: 'Qwen3.8 27B', runsOn: 'your own server', ownHardware: true },
  { names: ['claude-sonnet-5-6'], label: 'Claude Sonnet 5.6', runsOn: 'Anthropic', ownHardware: false },
  { names: ['gpt-6.1-sol'], label: 'GPT-6.1 Sol', runsOn: 'OpenAI', ownHardware: false },
];

const models = demoModels.map(({ names }) => names[0]);
const skills = [
  { id: 'house-style', key: 'house-style', name: 'House style', contents: ['naming', 'code-layout'] },
  { id: 'money', key: 'money', name: 'Money and rounding', contents: ['whole-cents', 'tax-per-line'] },
  { id: 'test-first', key: 'test-first', name: 'Test first', contents: ['write-a-failing-test'] },
];
const tools = [
  { id: 'issue-tracker', key: 'issue-tracker', name: 'Issue tracker', contents: ['read_ticket', 'read_comments'] },
  { id: 'documentation', key: 'documentation', name: 'Documentation search', contents: ['search_docs'] },
];

/** What the demo's delivery Team leaves to choose on the step at `round`. */
export function demoStep(round: number, writes: boolean): RoleFacts { return { round, writes, maxBudgetUsd: writes ? 3 : 1, model: 'glm-5.3-flash', models, skills, tools }; }

const examples: ({ name: string } & Partial<AgentSettings>)[] = [
  { name: 'House builder', harness: 'openhands', model: 'glm-5.3-flash', instructions: 'Keep changes small. Follow the style that is there.', skills: ['house-style', 'money'] },
  { name: 'Strong builder', harness: 'claude-code', model: 'claude-sonnet-5-6', maxMinutes: 100 },
  { name: 'Careful reviewer', harness: 'claude-code', model: 'kimi-k3', instructions: 'Look at amounts, rounding and currencies first.', skills: ['money'], maxBudgetUsd: 1 },
];

/** Gives the demo example agents and puts the last one on the step that reviews, unless somebody made or removed one already. */
export function seedDemoAgents(agents: AgentStore, placements: PlacementStore, at: string): void {
  if (agents.used(defaultTenant)) return;
  examples.forEach((example, index) => {
    const made = new Date(Date.parse(at) + index).toISOString();
    const { id } = agents.create({ harness: 'openhands', model: '', instructions: '', skills: null, tools: null, maxBudgetUsd: null, maxMinutes: null, ...example, tenant: defaultTenant, createdAt: made, createdBy: author, updatedAt: made, updatedBy: author });
    if (index === examples.length - 1) placements.place(defaultTenant, { project: '', team: 'delivery', role: 'reviewer', agent: id }, author, made);
  });
}
