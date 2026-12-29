import { escape } from './dom.js';
import { button } from './ui.js';
import { plural } from './format.js';
import { unfitFor, untriedFor } from './agent-steps.js';

/**
 * @typedef {{ id: string, project: string, team: string, role: string, agent: string, tasks: number }} Trial Another
 *   agent that does a step as well, for so many tasks. `project` is '' for every project.
 * @typedef {{ trial: string, tasks: number, compared: number, same: number, merged: number }} TrialCount
 */

const does = { Plan: ['plans', 'planned'], Build: ['builds', 'built'], Test: ['tests', 'tested'], Review: ['reviews', 'reviewed'] };
const doing = ({ name }) => does[name]?.[0] ?? `does ${name} for`;
const did = ({ name }) => does[name]?.[1] ?? `did ${name} for`;

/**
 * The trial that holds for a step in a place, with the agent it is about, or null: the one of the project, or the one of
 * every project where the project chose nobody itself. An agent is not tried next to itself (`stands` is who does the step).
 */
export function trialOf(tenant, agents, { project, team, role, own, stands }) {
  const at = scope => (tenant.trials ?? []).find(trial => trial.project === scope && trial.team === team && trial.role === role);
  const trial = at(project?.id ?? '') ?? (project && own === undefined ? at('') : undefined), agent = agents.find(({ id }) => id === trial?.agent);
  return trial && agent && agent.id !== stands ? { ...trial, agent, here: trial.project === (project?.id ?? '') } : null;
}

/** What came of a trial so far, or null while the results are not there. */
export const countOf = (results, trial) => trial && results ? results.trials?.find(entry => entry.trial === trial.id) ?? { trial: trial.id, tasks: 0, compared: 0, same: 0, merged: 0 } : null;

function outcome({ compared, same, merged }, step) {
  if (step.writes) return merged ? `You merged its version ${merged === 1 ? 'once' : `${merged} times`}.` : '';
  return compared ? `Its verdict was the same in ${same} of ${compared}.` : '';
}

/** Whether a trial had all its tasks. */
export const trialDone = (trial, count) => (count?.tasks ?? 0) >= trial.tasks;

/** What a trial does or did, in full sentences. `count` is null while nobody knows how far it is. */
export function trialWords(trial, step, count) {
  const { agent: { name }, tasks } = trial, said = count ? outcome(count, step) : '';
  if (trialDone(trial, count)) return [`${name} ${did(step)} ${plural(tasks, 'task')} too.`, said].filter(Boolean).join(' ');
  const far = count?.tasks ? `${name} also ${doing(step)} ${tasks} tasks, ${count.tasks} so far.` : `${name} also ${doing(step)} the next ${tasks} tasks.`;
  return [far, step.writes ? 'You merge the best one.' : 'Its verdict is kept, and does not count.', said].filter(Boolean).join(' ');
}

const price = step => step.writes ? 'Each of them is a second version, with its own cost.' : 'Each of them costs this step twice.';

/** The trial on a step, with a way to stop it, or to put the agent there once it had its tasks. '' where nobody is tried. */
export function trialPart({ step, trial }, { results, project, mayEdit, busy }) {
  if (!trial) return '';
  const count = countOf(results, trial), done = trialDone(trial, count), { agent } = trial, why = unfitFor(agent, step), data = { role: step.role };
  const place = done && !why && mayEdit ? button({ label: `Put ${agent.name} here`, size: 'sm', action: 'team-put', data: { ...data, agent: agent.id }, disabled: busy }) : '';
  const stop = mayEdit && trial.here ? button({ label: done ? 'Close' : 'Stop', size: 'sm', action: 'team-trial-stop', data, disabled: busy, ariaLabel: `${done ? 'Close' : 'Stop'} the trial of ${agent.name}` }) : '';
  const from = trial.here || !project ? '' : '<p class="meta">Tried in <a href="#agents/team">every project</a>.</p>';
  return `<div class="team-trial"><p><strong>On trial:</strong> ${escape(why ? `${agent.name} is not tried now. ${why}` : trialWords(trial, step, count))}</p>${done || why ? '' : `<p class="meta">${price(step)}</p>`}${from}${place || stop ? `<div class="team-trial-actions">${place}${stop}</div>` : ''}</div>`;
}

/**
 * The button that tries the agent a person picked next to who does the step, or why that cannot be. '' where Ploeg cannot
 * do it, or somebody is on trial there. `action` is what the screen calls it.
 */
export function tryButton({ step, agent, trial }, picked, { action, busy }) {
  if (!step.trials || trial) return '';
  const why = untriedFor(picked, step);
  return why ? `<p class="meta">${escape(why)}</p>` : button({ label: `Try it next to ${agent?.name ?? 'the Team’s own'}`, size: 'sm', variant: 'secondary', action, data: { role: step.role, agent: picked.id }, disabled: busy });
}

/** What the page says once a trial starts, stops or goes on. */
export const triedWords = {
  start: (agent, step, project) => `${agent.name} is on trial on ${step.name}${project ? ` in ${project.name}` : ' in every project'}, from the next task.`,
  stop: agent => `${agent.name} is no longer on trial. Work that started goes on.`,
  goOn: agent => `${agent.name} is on trial again, with the tasks it already had.`,
};
