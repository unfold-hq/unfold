import { escape } from '../../core/dom.js';
import { listed, money } from '../../core/format.js';
import { versionsCost } from '../../core/agents.js';
import { unfitFor } from '../../core/agent-steps.js';
import { offeredBuilders, takesSeveral } from '../../core/agent-picker.js';
import { choiceName, ownComputer } from '../../core/own-computer-rules.js';
import { madeOf, pairOf, sameModel } from '../../core/start-steps.js';
import { choices, field, fieldset, note, stack } from '../../components/index.js';

function keeps(agents, builders) {
  const kept = agents.choices.filter(({ key }) => builders.includes(key)).flatMap(choice => choice.keeps.map(({ role, name }) => `The ${role} keeps ${name}.`));
  return [...new Set(kept)].join(' ');
}

const oneIsYours = 'One version waits for you: you do it with your own agent and subscription, and Ploeg opens its pull request when you hand it in.';
const yourTurn = 'The step that changes code waits for you: you do it with your own agent and subscription, and Ploeg opens the pull request when you hand it in.';

function hintOf({ agents, builders, budgetUsd, hint, scope }) {
  const several = takesSeveral(agents);
  const own = builders.includes(ownComputer);
  if (builders.length > 1) return [
    own ? oneIsYours : '', versionsCost(builders.length, budgetUsd, money, own ? 1 : 0), scope, 'You merge the one you want, and Ploeg closes the others.', keeps(agents, builders),
    several && builders.length === agents.most && agents.most <= agents.choices.length ? `At most ${agents.most} harnesses can build one task.` : '',
  ].filter(Boolean).join(' ');
  return [own ? yourTurn : '', keeps(agents, builders) || (own ? '' : hint), several ? 'Tick more than one to compare them: each builds the whole task.' : ''].filter(Boolean).join(' ');
}

/**
 * The choice of the harnesses that do the work: a list to pick one from, or a box for each when several can build one
 * task, with what that costs. '' where the Team leaves no choice.
 * @param {{ id: string, agents: import('../../core/agent-picker.js').OfferedAgents | undefined, chosen: string[], budgetUsd: number | null, hint: string, scope?: string }} model
 */
export function harnessPicker({ id, agents, chosen, budgetUsd, hint, scope = '' }) {
  if (!agents) return '';
  const builders = offeredBuilders(agents, chosen);
  const several = takesSeveral(agents);
  const full = several && builders.length >= agents.most;
  const options = [{ value: '', label: `The Team’s own: ${agents.own.join(' and ')}` }, ...agents.choices.map(choice => ({ value: choice.key, label: choiceName(choice) }))];
  const common = { id, name: 'agent', data: { agents: id }, value: builders, hint: hintOf({ agents, builders, budgetUsd, hint, scope }) };
  if (!several) return field({ ...common, label: 'Harness', type: 'select', value: builders[0], options });
  return choices({ ...common, legend: 'Harnesses', multiple: true, options: options.map(option => ({ ...option, disabled: full && !builders.includes(option.value) })) });
}

function trialNote({ step, agents, picked, usual, tried, harness, own }) {
  const agent = agents.find(({ id }) => id === tried?.agent);
  if (!agent || own || picked !== usual || step.writes && harness) return '';
  return `${agent.name} is on trial here. Until it had its ${tried.tasks} tasks, it does this step of yours too, ${step.writes ? 'as a second version with its own cost' : 'and its verdict does not count'}.`;
}

function stepField(model) {
  const { step, agents, picked, harness, shared, own } = model;
  if (shared && step.writes) return note({ text: `${step.name}: each harness you ticked does this step itself.` });
  const able = agents.filter(agent => !unfitFor(agent, step));
  const unfit = agents.filter(agent => unfitFor(agent, step));
  return field({
    id: `start-step-${step.role.replaceAll(/[^A-Za-z0-9-]/g, '-')}`, label: step.name, type: 'select', value: own ? ownComputer : picked, data: { startStep: step.role, writes: step.writes },
    hint: [step.writes ? 'Changes code.' : 'Only reads.', trialNote(model)].filter(Boolean).join(' '),
    options: [
      { value: '', label: `Default: ${madeOf(pairOf(step, null, harness))}` },
      ...(own === undefined ? [] : [{ value: ownComputer, label: 'You, on your own computer' }]),
      ...able.map(agent => ({ value: agent.id, label: `${agent.name}: ${madeOf(pairOf(step, agent))}` })),
      ...(unfit.length ? [{ group: 'Cannot do this step', options: unfit.map(({ id, name }) => ({ value: id, label: name, disabled: true })) }] : []),
    ],
  });
}

/**
 * The choice of an agent for each step of the work: a list per step with the agents that can do it, or a way to make
 * the first one. '' where the Team takes no agent on a step. `builders` are the harnesses the person chose for the task,
 * `standing` the agents that do the steps when nobody chooses and `trying` the ones that are tried next to them. With
 * `offersOwn`, a step that changes code can also be the person's own.
 */
export function stepPickers({ team, agents = [], chosen, target, builders = [''], standing = [], trying = [], offersOwn = false }) {
  if (!team?.steps?.length) return '';
  const here = agents.filter(agent => agent.targets.includes(target));
  const legend = 'Who does each step';
  if (!here.length) return fieldset({ id: 'start-steps', legend, hintHtml: 'Every step works as the Team has it. <a href="#agents/new">Make an agent</a> to choose the harness and the model of a step yourself.' });
  const shared = builders.length > 1;
  const harnessOf = step => builders[0] && step.harnesses.some(({ key }) => key === builders[0]) ? builders[0] : undefined;
  const pick = role => chosen.find(step => step.role === role)?.agent ?? '';
  const mine = step => offersOwn && step.writes && builders[0] === ownComputer;
  const pairs = new Map(team.steps.map(step => [step.role, mine(step) ? { harness: ownComputer, model: '' } : pairOf(step, here.find(agent => agent.id === pick(step.role)), harnessOf(step))]));
  const fields = team.steps.map(step => stepField({
    step, agents: here, picked: pick(step.role), shared, harness: mine(step) ? undefined : harnessOf(step), own: offersOwn && step.writes ? mine(step) : undefined,
    usual: standing.find(({ role }) => role === step.role)?.agent ?? '', tried: trying.find(({ role }) => role === step.role),
  }));
  const names = chosen.map(({ role, agent }) => `${here.find(entry => entry.id === agent)?.name} does ${team.steps.find(step => step.role === role)?.name}`);
  const said = chosen.length ? [`${listed(names)}.`, shared ? '' : sameModel(team.steps, pairs)].filter(Boolean).join(' ') : 'Put one of your agents on a step, or leave it as the Team has it.';
  return fieldset({ id: 'start-steps', legend, body: stack([...fields, note({ html: `${escape(said)} <a href="#agents">Your agents</a>` })], { gap: 'sm' }) });
}
