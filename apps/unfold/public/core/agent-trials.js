import { plural } from './format.js';

/**
 * @typedef {{ id: string, project: string, team: string, role: string, agent: string, tasks: number }} Trial Another
 *   agent that does a step as well, for so many tasks. `project` is '' for every project.
 * @typedef {{ trial: string, tasks: number, compared: number, same: number, merged: number }} TrialCount
 */

const doingWords = { Plan: 'plans', Build: 'builds', Test: 'tests', Review: 'reviews' };
const didWords = { Plan: 'planned', Build: 'built', Test: 'tested', Review: 'reviewed' };
const doing = ({ name }) => doingWords[name] ?? `does ${name} for`;
const did = ({ name }) => didWords[name] ?? `did ${name} for`;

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

/** What the page says once a trial starts, stops or goes on. */
export const triedWords = {
  start: (agent, step, project) => `${agent.name} is on trial on ${step.name}${project ? ` in ${project.name}` : ' in every project'}, from the next task.`,
  stop: agent => `${agent.name} is no longer on trial. Work that started goes on.`,
  goOn: agent => `${agent.name} is on trial again, with the tasks it already had.`,
};
