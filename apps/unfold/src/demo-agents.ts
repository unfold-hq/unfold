import type { AgentResults } from './agent-results.ts';
import type { Agent, AgentSettings, AgentStore } from './agent-store.ts';
import type { LineStore } from './agent-lines.ts';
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

const examples: ({ name: string; next?: string } & Partial<AgentSettings>)[] = [
  { name: 'House builder', harness: 'openhands', model: 'glm-5.3-flash', instructions: 'Keep changes small. Follow the style that is there.', skills: ['house-style', 'money'], next: 'Strong builder' },
  { name: 'Strong builder', harness: 'claude-code', model: 'claude-sonnet-5-6', maxMinutes: 100 },
  { name: 'Careful reviewer', harness: 'claude-code', model: 'kimi-k3', instructions: 'Look at amounts, rounding and currencies first.', skills: ['money'], maxBudgetUsd: 1 },
];

const exampleResults: [role: string, harness: string, model: string, right: number, tasks: number, minutes: number][] = [
  ['implementer', 'acp/opencode', 'glm-5.3-flash', 8, 11, 14], ['implementer', 'acp/opencode', 'kimi-k3', 8, 10, 17], ['implementer', 'acp/opencode', 'qwen3.8-27b', 6, 11, 24],
  ['implementer', 'claude-code', 'claude-sonnet-5-6', 9, 10, 16], ['implementer', 'claude-code', 'qwen3.8-27b', 3, 4, 28],
  ['implementer', 'openhands', 'glm-5.3-flash', 9, 14, 19], ['implementer', 'openhands', 'kimi-k3', 7, 9, 22],
  ['reviewer', 'acp/opencode', 'glm-5.3-flash', 8, 12, 4], ['reviewer', 'acp/opencode', 'qwen3.8-27b', 2, 3, 7],
  ['reviewer', 'claude-code', 'claude-sonnet-5-6', 7, 8, 6], ['reviewer', 'claude-code', 'kimi-k3', 12, 13, 5],
];

/** Example results for the demo's own agents and for the pairs they are made of. The demo calls no model, so no result has a cost. */
export function demoResults(agents: Agent[]): Pick<AgentResults, 'agents' | 'pairs'> {
  const pairs = exampleResults.map(([role, harness, model, right, tasks, minutes]) => ({ harness, model, role, tasks, right, waiting: 0, unjudged: 0, seconds: minutes * 60, costUsd: null }));
  const own = agents.filter(({ createdBy }) => createdBy === author).flatMap(({ id, name }) => {
    const example = examples.find(entry => entry.name === name);
    return pairs.filter(pair => pair.harness === example?.harness && pair.model === example.model).map(({ harness, model, ...score }) => ({ agent: id, version: 1, ...score }));
  });
  return { agents: own, pairs };
}

/** Gives the demo example agents, puts the last one on the step that reviews and gives payments a stronger builder, unless somebody made or removed one already. */
export function seedDemoAgents(agents: AgentStore, placements: PlacementStore, lines: LineStore, at: string): void {
  if (agents.used(defaultTenant)) return;
  const ids = new Map<string, string>();
  examples.toReversed().forEach(({ next, ...example }, before) => {
    const index = examples.length - 1 - before;
    const made = new Date(Date.parse(at) + index).toISOString();
    const { id } = agents.create({ harness: 'openhands', model: '', instructions: '', skills: null, tools: null, maxBudgetUsd: null, maxMinutes: null, ...example, whenStuck: ids.get(next ?? '') ?? '', tenant: defaultTenant, createdAt: made, createdBy: author, updatedAt: made, updatedBy: author });
    ids.set(example.name, id);
    if (index === examples.length - 1) placements.place(defaultTenant, { project: '', team: 'delivery', role: 'reviewer', agent: id }, author, made);
  });
  lines.save(defaultTenant, { project: '', team: 'delivery', lines: [{ label: 'payments', agents: { implementer: ids.get('Strong builder')! } }] }, author, at);
}
