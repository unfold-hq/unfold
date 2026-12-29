import { escape } from './dom.js';
import { compactDuration, money, plural } from './format.js';
import { harnessFacts, modelFacts } from './harnesses.js';

/**
 * @typedef {{ tasks: number, right: number, waiting: number, seconds: number | null, costUsd: number | null }} Score
 * @typedef {'right' | 'time' | 'cost'} Look What the squares show.
 */

/** What a result can be looked at for, and how each of them is told, drawn and put in order. */
export const looks = {
  right: { name: 'Right first time', best: 'Best', text: score => `${score.right} of ${score.tasks}`, size: score => score.right / score.tasks, order: score => -score.right / score.tasks },
  time: { name: 'Time', best: 'Fastest', text: score => compactDuration(score.seconds) || 'Not reported', size: score => score.seconds, order: score => score.seconds },
  cost: { name: 'Cost', best: 'Cheapest', text: score => money(score.costUsd), size: score => score.costUsd, order: score => score.costUsd },
};
/** Whether a figure is there. */
export const known = value => typeof value === 'number';
const none = { tasks: 0, right: 0, waiting: 0, seconds: null, costUsd: null };

/** The address of the results of a place. */
export function resultsPath({ tenant, project, team }) { return `/api/agent-results?${new URLSearchParams({ tenant: tenant.tenant, project: project?.id ?? '', team })}`; }

/** How an agent did on a step with the version it has now, and with the newest earlier version that did any task there. */
export function agentScore({ agents }, agent, role) {
  const own = agents.filter(entry => entry.agent === agent.id && entry.role === role).sort((a, b) => b.version - a.version);
  return { score: own.find(entry => entry.version === agent.version) ?? none, before: own.find(entry => entry.version < agent.version && entry.tasks > 0) ?? null };
}

/** How a harness with a model did on a step, whoever chose them. */
export const pairScore = ({ pairs }, { harness, model }, role) => pairs.find(entry => entry.role === role && entry.harness === harness && entry.model === model) ?? none;

/** What a result says in full sentences. */
export function scoreWords(score, { before = null, fewest }) {
  const more = score.tasks ? 'more ' : '', waits = score.waiting ? ` ${plural(score.waiting, `${more}task`)} ${score.waiting === 1 ? 'waits' : 'wait'} for the next step or the merge.` : '';
  if (!score.tasks) return `${before ? `No task was judged with this version yet. Version ${before.version} was right first time in ${looks.right.text(before)} tasks.` : score.waiting ? 'No task was judged yet.' : 'Nobody tried this here yet.'}${waits}`;
  const few = score.tasks < fewest ? ` That is too few to say much: wait for ${fewest}.` : '', cost = known(score.costUsd) ? ` and ${money(score.costUsd)}` : '';
  const typical = known(score.seconds) ? ` A task typically takes ${compactDuration(score.seconds)}${cost} here.` : '';
  return `Right first time in ${score.right} of ${plural(score.tasks, 'task')}.${few}${typical}${waits}`;
}

/**
 * How an agent does on a step by its own tasks, or by those of its harness and model, whoever used them, while it has
 * too few. Undefined while nothing can be said.
 * @param {{ harness: string, model: string }} pair
 */
export const resultFor = (results, agent, pair, role) => [agent ? agentScore(results, agent, role).score : none, pairScore(results, pair, role)].find(score => score.tasks >= results.fewest);

/** How the work on a step goes with who does it now, or '' while nothing can be said. */
export function standingScore(results, agent, pair, role) {
  const enough = results && resultFor(results, agent, pair, role), borrowed = enough && enough === pairScore(results, pair, role);
  if (!enough) return '';
  const facts = Object.entries(looks).filter(([key]) => key === 'right' || known(looks[key].size(enough))).map(([, look]) => `<div><dt>${look.name}</dt><dd>${escape(look.text(enough))}</dd></div>`).join('');
  return `<dl class="team-seat-score">${facts}</dl>${agent && borrowed ? `<p class="meta">${escape(`This is ${harnessFacts(pair.harness).name} with ${modelFacts(pair.model).name}, whoever used them: ${agent.name} has too few tasks yet.`)}</p>` : ''}`;
}
