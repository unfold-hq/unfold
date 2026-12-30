import { escape } from './dom.js';
import { money } from './format.js';
import { versionsCost } from './agents.js';
import { ownComputer } from './own-computer-rules.js';

/**
 * @typedef {{ own: string[], choices: { key: string, name: string, keeps: { role: string, name: string }[] }[], most?: number }} OfferedAgents
 */

const several = agents => (agents?.most ?? 1) > 1;

/**
 * The chosen agents that the Team offers, its own (`''`) first and no more than can build one task. Without any of them
 * it is the Team's own.
 * @param {OfferedAgents | undefined} agents
 * @param {string[]} chosen
 * @returns {string[]}
 */
export function offeredBuilders(agents, chosen) {
  const offered = agents ? ['', ...agents.choices.map(({ key }) => key)].filter(key => chosen.includes(key)).slice(0, agents.most ?? 1) : [];
  return offered.length ? offered : [''];
}

/** The agents of a form as they are sent: the first one, and the others that each make a version of the same task. */
export function buildersBody([agent = '', ...versions]) { return { agent, versions }; }

function keeps(agents, builders) {
  const kept = agents.choices.filter(({ key }) => builders.includes(key)).flatMap(choice => choice.keeps.map(({ role, name }) => `The ${role} keeps ${name}.`));
  return [...new Set(kept)].join(' ');
}

/** What a choice is called in a list a person picks from, where their own computer is theirs. */
export const choiceName = ({ key, name }) => key === ownComputer ? 'You, on your own computer' : name;
const oneIsYours = 'One version waits for you: you do it with your own agent and subscription, and Ploeg opens its pull request when you hand it in.';
const yourTurn = 'The step that changes code waits for you: you do it with your own agent and subscription, and Ploeg opens the pull request when you hand it in.';

function hintOf({ agents, builders, budgetUsd, hint, scope }) {
  const full = several(agents) && builders.length === agents.most && agents.most <= agents.choices.length ? `At most ${agents.most} harnesses can build one task.` : '';
  if (builders.length > 1) return [builders.includes(ownComputer) ? oneIsYours : '', versionsCost(builders.length, budgetUsd, money, builders.includes(ownComputer) ? 1 : 0), scope, 'You merge the one you want, and Ploeg closes the others.', keeps(agents, builders), full].filter(Boolean).join(' ');
  const own = builders.includes(ownComputer);
  return [own ? yourTurn : '', keeps(agents, builders) || (own ? '' : hint), several(agents) ? 'Tick more than one to compare them: each builds the whole task.' : ''].filter(Boolean).join(' ');
}

/**
 * The choice of the agents that do the work: a list to pick one from, or a box for each when several can build one
 * task, with what that costs. '' where the Team leaves no choice.
 * @param {{ id: string, agents: OfferedAgents | undefined, chosen: string[], budgetUsd: number | null, hint: string, scope?: string }} model
 */
export function agentPicker({ id, agents, chosen, budgetUsd, hint, scope = '' }) {
  if (!agents) return '';
  const builders = offeredBuilders(agents, chosen);
  const choices = [['', `The Team’s own: ${agents.own.join(' and ')}`], ...agents.choices.map(choice => [choice.key, choiceName(choice)])];
  const said = `<p class="field-hint" id="${id}-hint">${escape(hintOf({ agents, builders, budgetUsd, hint, scope }))}</p>`;
  if (!several(agents)) return `<label class="field-label" for="${id}">Harness</label><select id="${id}" name="agent" data-agents="${id}" aria-describedby="${id}-hint">${choices.map(([key, name]) => `<option value="${escape(key)}"${builders.includes(key) ? ' selected' : ''}>${escape(name)}</option>`).join('')}</select>${said}`;
  const closed = builders.length >= agents.most;
  const boxes = choices.map(([key, name], at) => `<label class="project-check"><input type="checkbox" id="${id}-${at}" name="agent" value="${escape(key)}" data-agents="${id}"${builders.includes(key) ? ' checked' : closed ? ' disabled' : ''}><span>${escape(name)}</span></label>`).join('');
  return `<fieldset class="agent-choice" id="${id}" aria-describedby="${id}-hint"><legend class="field-label">Harnesses</legend>${boxes}${said}</fieldset>`;
}

/** The agents a form has chosen now, or `''` for the Team's own when every box is empty. */
export function pickedAgents(form) {
  const picked = new FormData(form).getAll('agent').map(String);
  return picked.length ? picked : [''];
}
