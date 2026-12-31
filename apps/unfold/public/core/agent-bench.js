import { amountText, listed, parseAmount } from './format.js';
import { goesOnAfter, unfitFor } from './agent-steps.js';

/** What a person can give an agent, in the order they choose it. */
export const parts = Object.freeze([['harness', 'Harness'], ['model', 'Model'], ['skills', 'Skills'], ['tools', 'Tools'], ['rules', 'Rules']]);
export const limits = Object.freeze({ instructions: 4000, leastUsd: 0.1, leastMinutes: 5, mostMinutes: 1440 });
const uniqueBy = (list, key) => [...new Map(list.map(entry => [key(entry), entry])).values()];

/** Everything the steps of the Teams give an agent to choose from, each once. */
export function offeredParts(steps) {
  const offers = kind => uniqueBy(steps.flatMap(step => step[kind] ?? []), offer => offer.id);
  return { harness: [...new Set(steps.flatMap(step => step.harnesses.map(({ key }) => key)))], model: ['', ...new Set(steps.flatMap(step => step.models))], skills: offers('skills'), tools: offers('tools') };
}

/** What the form of an agent starts with: what it has, or for a new one the harness of the first step that changes code. */
export function agentDraft(agent, steps, tenant = '') {
  if (!agent) {
    const step = steps.find(entry => entry.writes) ?? steps[0];
    return { id: '', tenant, name: '', harness: step?.harness ?? '', model: '', skills: null, tools: null, instructions: '', maxBudgetUsd: '', maxMinutes: '', whenStuck: '' };
  }
  const { id, name, harness, model, skills, tools, instructions, maxBudgetUsd, maxMinutes, whenStuck = '' } = agent;
  return { id, tenant: agent.tenant, name, harness, model, skills, tools, instructions, maxBudgetUsd: maxBudgetUsd === null ? '' : amountText(maxBudgetUsd), maxMinutes: maxMinutes === null ? '' : String(maxMinutes), whenStuck };
}

/** A new draft with everything of another one, under a name of its own. */
export const copiedDraft = draft => ({ ...draft, id: '', name: `${draft.name} copy`.trim() });

/** Whether a draft says something else than what was saved. */
export const isChanged = (draft, saved) => JSON.stringify(draft) !== JSON.stringify(saved);

/** What a draft is sent as. */
export function agentBody(draft, agent) {
  const { name, harness, model, skills, tools, instructions, whenStuck } = draft;
  const number = (text, read) => String(text).trim() ? read(text) : null;
  return {
    ...(agent ? { updatedAt: agent.updatedAt } : draft.tenant ? { tenant: draft.tenant } : {}), name: name.trim(), harness, model, skills, tools, instructions: instructions.trim(),
    maxBudgetUsd: number(draft.maxBudgetUsd, parseAmount), maxMinutes: number(draft.maxMinutes, Number), whenStuck,
  };
}

/** What is wrong with a draft, by the id of its field. */
export function agentProblems(draft) {
  const usd = String(draft.maxBudgetUsd).trim(), minutes = String(draft.maxMinutes).trim();
  return {
    'agent-name': draft.name.trim() ? '' : 'Give the agent a name.',
    'agent-usd': !usd || parseAmount(usd) >= limits.leastUsd ? '' : 'Write an amount of at least 0.10, or leave it empty.',
    'agent-minutes': !minutes || (Number.isInteger(Number(minutes)) && Number(minutes) >= limits.leastMinutes && Number(minutes) <= limits.mostMinutes) ? '' : `Write whole minutes from ${limits.leastMinutes} to ${limits.mostMinutes}, or leave it empty.`,
  };
}

/** A draft after a person used one part in it. A harness and a model replace the one there is; a skill or a tool goes in, or out when it was in. */
export function withPart(draft, kind, key, { keep = false } = {}) {
  if (kind === 'harness' || kind === 'model') return { ...draft, [kind]: key };
  const chosen = draft[kind] ?? [];
  if (!chosen.includes(key)) return { ...draft, [kind]: [...chosen, key] };
  return keep ? draft : { ...draft, [kind]: chosen.filter(entry => entry !== key) };
}

/** Where an agent can work: the steps that take its harness and model, by Team, or why none does. */
export function agentFits(draft, steps) {
  if (!steps.length) return { fits: false, text: '' };
  const able = steps.filter(step => !unfitFor(draft, step));
  if (!able.length) return { fits: false, text: `No step takes this agent. ${[...new Set(steps.map(step => unfitFor(draft, step)))].slice(0, 1).join('')}` };
  const teams = [...new Set(able.map(step => step.team))];
  const names = team => listed([...new Set(able.filter(step => step.team === team).map(step => step.name))]);
  return { fits: true, text: `It can do ${listed(teams.map(team => `${names(team)} in ${team}`))}.` };
}

/** What happens when an agent gets stuck, in full sentences: who goes on, and on which of its steps a person is asked all the same. */
export function stuckWords(draft, steps, agents) {
  const next = agents.find(agent => agent.id === draft.whenStuck);
  if (!next) return 'The task stops and waits for you.';
  const alone = [...new Set(steps.filter(step => !unfitFor(draft, step) && !goesOnAfter(draft, step, agents)).map(step => step.name))];
  return `${next.name} goes on once, on the same branch, and that costs another step. When that one gets stuck too, the task waits for you.${alone.length ? ` ${next.name} cannot do ${listed(alone)}, so there the task waits for you at once.` : ''}`;
}
