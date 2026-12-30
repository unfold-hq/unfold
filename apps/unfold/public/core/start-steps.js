import { unfitFor } from './agent-steps.js';
import { harnessFacts, modelFacts } from './harnesses.js';

/**
 * @typedef {{ id: string, version: number, name: string, harness: string, model: string, targets: string[] }} StartableAgent
 * @typedef {{ role: string, name: string, writes: boolean, harness: string, model: string, harnesses: { key: string }[], models: string[] }} StartStep
 */

/** The harness and the model of a step in words. */
export const madeOf = ({ harness, model }) => `${harnessFacts(harness).name} with ${modelFacts(model).name}`;
/** The harness and the model a step works with: the agent's, else the harness chosen for the task, else the step's own. */
export const pairOf = (step, agent, harness) => ({ harness: agent?.harness ?? harness ?? step.harness, model: agent?.model || step.model });

/**
 * The agents a person put on the steps of a Team, by the version they see. A choice that no longer holds is left out:
 * the agent is gone, may not work in this repository or cannot do the step. While several harnesses build the task
 * (`shared`), a step that changes code has no agent of its own.
 * @param {{ steps?: StartStep[] } | undefined} team
 * @param {StartableAgent[] | undefined} agents
 * @param {{ steps?: Record<string, string> }} draft
 * @param {string} target
 */
export function chosenSteps(team, agents, draft, target, shared = false) {
  return (team?.steps ?? []).flatMap(step => {
    const agent = shared && step.writes ? undefined : agents?.find(entry => entry.id === draft.steps?.[step.role] && entry.targets.includes(target));
    return agent && !unfitFor(agent, step) ? [{ role: step.role, agent: agent.id, version: agent.version }] : [];
  });
}

/** Whether a step that changes code has an agent of its own, so that no other harness can build the task next to it. */
export const buildsAlone = (team, steps) => (team?.steps ?? []).some(step => step.writes && steps.some(({ role }) => role === step.role));

/** A sentence for when a step that checks the code thinks with the same model as the step before it that changed the code, or ''. A step that comes before the change checks nothing, and a model nobody named is not known to be the same. `pairs` has the harness and the model of each step by its Role. */
export function sameModel(steps, pairs) {
  const at = steps.findIndex(step => step.writes), model = pairs.get(steps[at]?.role)?.model;
  const checks = model && steps.slice(at + 1).find(step => !step.writes && pairs.get(step.role).model === model);
  return checks ? `${steps[at].name} and ${checks.name} use the same model, ${modelFacts(model).name}. A reviewer with another model can see what the builder misses.` : '';
}
