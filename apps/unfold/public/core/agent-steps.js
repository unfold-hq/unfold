import { agentName } from './agents.js';

const stepNames = { planner: 'Plan', builder: 'Build', implementer: 'Build', tester: 'Test', reviewer: 'Review' };

/** What a step of the work is called on the screen: a known Role by what it does, any other by its own name. */
export function stepName(role) {
  const known = stepNames[role];
  if (known) return known;
  const words = String(role).replaceAll(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Why an agent cannot do a step, as one sentence, or '' when it can. A step takes only the harnesses and the models its
 * Team gives it, and an agent without a model of its own works with the one of the step.
 */
export function unfitFor(agent, step) {
  if (!step.harnesses.some(harness => harness.key === agent.harness)) return `The Team does not offer ${agentName(agent.harness)} for this step.`;
  if (agent.model && !step.models.includes(agent.model)) return `The Team does not offer the model ${agent.model} for this step.`;
  return '';
}

/**
 * Why an agent cannot be tried on a step next to who does it, as one sentence, or '' when it can. A step that only reads
 * needs a limit on what it may cost: without one its own agent claims the whole budget, and nobody can work next to it.
 */
export function untriedFor(agent, step) {
  if (!step.trials) return 'This Ploeg cannot try an agent next to another yet.';
  if (!step.writes && step.maxBudgetUsd === null) return 'The Team has no limit on what this step may cost, so nobody can be tried on it.';
  return unfitFor(agent, step);
}

/**
 * The agent of `agents` that goes on when `agent` gets stuck on a step, or null when a person is asked: nobody was
 * chosen, that agent cannot do the step, or Ploeg cannot hand a step over.
 */
export function goesOnAfter(agent, step, agents) {
  const next = step.handOver && agent.whenStuck ? agents.find(entry => entry.id === agent.whenStuck) : null;
  return next && !unfitFor(next, step) ? next : null;
}
