import { escape } from './dom.js';
import { listed } from './format.js';
import { unfitFor } from './agent-steps.js';
import { harnessFacts, modelFacts } from './harnesses.js';
import { ownComputer } from './own-computer-rules.js';

/**
 * @typedef {{ id: string, version: number, name: string, harness: string, model: string, targets: string[] }} StartableAgent
 * @typedef {{ role: string, name: string, writes: boolean, harness: string, model: string, harnesses: { key: string }[], models: string[] }} StartStep
 */

const made = ({ harness, model }) => `${harnessFacts(harness).name} with ${modelFacts(model).name}`;
const pairOf = (step, agent, harness) => ({ harness: agent?.harness ?? harness ?? step.harness, model: agent?.model || step.model });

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

/** What to know about an agent that is tried on a step: it works on this task too while the usual agent does the step. */
function trialHint({ step, agents, picked, usual, tried, harness, own }) {
  const agent = agents.find(({ id }) => id === tried?.agent);
  if (!agent || own || picked !== usual || step.writes && harness) return '';
  return `<p class="field-hint start-step-trial">${escape(`${agent.name} is on trial here. Until it had its ${tried.tasks} tasks, it does this step of yours too, ${step.writes ? 'as a second version with its own cost' : 'and its verdict does not count'}.`)}</p>`;
}

function stepRow({ step, agents, picked, usual, tried, harness, shared, own }) {
  const id = `start-step-${step.role.replaceAll(/[^A-Za-z0-9-]/g, '-')}`;
  if (shared && step.writes) return `<div class="start-step"><span class="field-label">${escape(step.name)}</span><p class="field-hint">Each harness you ticked builds the task itself.</p></div>`;
  const able = agents.map(agent => ({ agent, why: unfitFor(agent, step) })), others = able.filter(({ why }) => why);
  const option = ({ agent }) => `<option value="${escape(agent.id)}"${agent.id === picked ? ' selected' : ''}>${escape(`${agent.name}: ${made(pairOf(step, agent))}`)}</option>`;
  const unfit = others.length ? `<optgroup label="Cannot do this step">${others.map(({ agent }) => `<option value="${escape(agent.id)}" disabled>${escape(agent.name)}</option>`).join('')}</optgroup>` : '';
  return `<div class="start-step"><label class="field-label" for="${id}">${escape(step.name)}<span class="start-step-does">${step.writes ? 'changes code' : 'only reads'}</span></label><select id="${id}" data-start-step="${escape(step.role)}" data-writes="${step.writes}"><option value="">${escape(`Default: ${made(pairOf(step, null, harness))}`)}</option>${own === undefined ? '' : `<option value="${ownComputer}"${own ? ' selected' : ''}>You, on your own computer</option>`}${able.filter(({ why }) => !why).map(option).join('')}${unfit}</select>${trialHint({ step, agents, picked, usual, tried, harness, own })}</div>`;
}

/**
 * The choice of an agent for each step of the work: a list per step with the agents that can do it, or a way to make
 * the first one. '' where the Team takes no agent on a step. `builders` are the harnesses the person chose for the task,
 * `standing` the agents that do the steps when nobody chooses and `trying` the ones that are tried next to them. With
 * `ownComputer` offered, a step that changes code can also be the person's own.
 */
export function startSteps({ team, agents = [], chosen, target, builders = [''], standing = [], trying = [], offersOwn = false }) {
  if (!team?.steps?.length) return '';
  const here = agents.filter(agent => agent.targets.includes(target)), shared = builders.length > 1;
  if (!here.length) return '<div class="field"><span class="field-label">Who does each step</span><p class="field-hint">Every step works as the Team has it. <a href="#agents/new">Make an agent</a> to choose the harness and the model of a step yourself.</p></div>';
  const offers = (step, key) => key && step.harnesses.some(harness => harness.key === key) ? key : undefined;
  const pick = role => chosen.find(step => step.role === role)?.agent ?? '';
  const mine = step => offersOwn && step.writes && builders[0] === ownComputer;
  const pairs = new Map(team.steps.map(step => [step.role, mine(step) ? { harness: ownComputer, model: '' } : pairOf(step, here.find(agent => agent.id === pick(step.role)), offers(step, builders[0]))]));
  const rows = team.steps.map(step => stepRow({ step, agents: here, picked: pick(step.role), usual: standing.find(({ role }) => role === step.role)?.agent ?? '', tried: trying.find(({ role }) => role === step.role), harness: mine(step) ? undefined : offers(step, builders[0]), shared, own: offersOwn && step.writes ? mine(step) : undefined })).join('');
  const names = chosen.map(({ role, agent }) => `${here.find(entry => entry.id === agent)?.name} does ${team.steps.find(step => step.role === role)?.name}`);
  const said = chosen.length ? [`${listed(names)}.`, shared ? '' : sameModel(team.steps, pairs)].filter(Boolean).join(' ') : 'Put one of your agents on a step, or leave it as the Team has it.';
  return `<fieldset class="start-steps" aria-describedby="start-steps-hint"><legend class="field-label">Who does each step</legend>${rows}<p class="field-hint" id="start-steps-hint">${escape(said)} <a href="#agents">Your agents</a></p></fieldset>`;
}
