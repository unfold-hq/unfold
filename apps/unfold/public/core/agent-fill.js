import { unfitFor } from './agent-steps.js';
import { agentScore, known, resultFor } from './agent-scores.js';
import { listed } from './format.js';

/** Of the agents that are right this often the cheapest one is good for its price. */
const goodEnough = 0.7;
const rate = ({ right, tasks }) => right / tasks;
const byRate = (a, b) => rate(b) - rate(a) || (a.seconds ?? 0) - (b.seconds ?? 0);
const byCost = (a, b) => a.costUsd - b.costUsd || byRate(a, b);

/** What can matter most when Unfold puts agents on the steps: what it needs to know of a result, and which result it takes. */
export const goals = {
  safe: { name: 'Fewest mistakes', needs: ({ right }) => known(right), best: scores => scores.toSorted(byRate) },
  fair: { name: 'Good for its price', needs: ({ right, costUsd }) => known(right) && known(costUsd), best: scores => [...scores.filter(score => rate(score) >= goodEnough).sort(byCost), ...scores.toSorted(byRate)] },
  fast: { name: 'Fastest', needs: ({ seconds }) => known(seconds), best: scores => scores.toSorted((a, b) => a.seconds - b.seconds || byRate(a, b)) },
  cheap: { name: 'Cheapest', needs: ({ costUsd }) => known(costUsd), best: scores => scores.toSorted(byCost) },
};

/** Whether an agent worked on a step itself. What it was told may be about other work, so results of its harness and model alone do not put it there. */
function didStep(results, agent, role) {
  const { score, before } = agentScore(results, agent, role);
  return score.tasks + score.waiting > 0 || before !== null;
}

/**
 * Who goes on each step for a goal, going by how the work went: `chosen` as `{ seat, agent }`, and the seats that stay as
 * they are because no agent has enough judged tasks there. Of equally good agents the one that stands there stays. A step
 * that checks the change gets an agent with another model than the step that made it, when there is one. The seats come
 * in the order of the work.
 */
export function fillIn({ seats, agents, results }, goal) {
  const { needs, best } = goals[goal], open = seats.filter(seat => !seat.shared), change = open.findIndex(({ step }) => step.writes);
  const chosen = [], kept = [];
  let writer = '';
  for (const seat of open) {
    const { step } = seat, modelOf = agent => agent.model || step.model, checks = change >= 0 && open.indexOf(seat) > change && !step.writes;
    const able = agents.filter(agent => !unfitFor(agent, step) && didStep(results, agent, step.role)).sort((a, b) => Number(b.id === seat.agent?.id) - Number(a.id === seat.agent?.id))
      .flatMap(agent => { const score = resultFor(results, agent, { harness: agent.harness, model: modelOf(agent) }, step.role); return score && needs(score) ? [{ ...score, agent }] : []; });
    const order = best(able).map(({ agent }) => agent), agent = (checks ? order.find(each => modelOf(each) !== writer) : undefined) ?? order[0];
    if (!agent) { kept.push(seat); continue; }
    if (step.writes) writer ||= modelOf(agent);
    chosen.push({ seat, agent });
  }
  return { chosen, kept };
}

/** What has to be saved for that: a step that would get who stands above it follows, and one that has its agent already is left out. */
export const placesOf = chosen => chosen.map(({ seat, agent }) => ({ seat, role: seat.step.role, agent: agent.id === seat.above ? null : agent.id })).filter(({ seat, agent }) => (seat.own ?? null) !== agent).map(({ role, agent }) => ({ role, agent }));

/** What filling in did, and which steps it could not say anything about. */
export function filledWords({ chosen, kept }, { changed, project, fewest, goal }) {
  const names = seats => listed(seats.map(({ step }) => step.name)), cost = goal === 'cheap' || goal === 'fair' ? ' with a known cost' : '';
  const rest = kept.length ? ` ${names(kept)} ${kept.length === 1 ? 'stays as it is' : 'stay as they are'}: no agent has ${fewest} judged tasks${cost} there yet.` : '';
  if (!chosen.length) return rest.trim();
  const who = listed([...new Set(chosen.map(({ agent }) => agent))].map(agent => `${agent.name} does ${names(chosen.filter(entry => entry.agent === agent).map(({ seat }) => seat))}`));
  return `${changed ? `${who}${project ? ` in ${project.name}` : ' in every project'}, from the next task.` : `Nothing changes: ${who} already.`}${rest}`;
}
