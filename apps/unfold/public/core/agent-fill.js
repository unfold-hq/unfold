import { unfitFor } from './agent-steps.js';
import { known, resultFor } from './agent-scores.js';
import { listed } from './format.js';

/** Of the agents that are right this often the cheapest one is good for its price. */
const goodEnough = 0.7;
const rate = ({ right, tasks }) => right / tasks;
const byRate = (a, b) => rate(b) - rate(a) || (a.seconds ?? 0) - (b.seconds ?? 0);
const byCost = (a, b) => a.costUsd - b.costUsd || byRate(a, b);

/** What can matter most when Unfold puts agents on the steps: what it needs to know of a result, and which result it takes. */
export const goals = {
  safe: { name: 'Fewest mistakes', needs: () => true, best: scores => scores.toSorted(byRate) },
  fair: { name: 'Good for its price', needs: ({ costUsd }) => known(costUsd), best: scores => [...scores.filter(score => rate(score) >= goodEnough).sort(byCost), ...scores.toSorted(byRate)] },
  fast: { name: 'Fastest', needs: ({ seconds }) => known(seconds), best: scores => scores.toSorted((a, b) => a.seconds - b.seconds || byRate(a, b)) },
  cheap: { name: 'Cheapest', needs: ({ costUsd }) => known(costUsd), best: scores => scores.toSorted(byCost) },
};

/**
 * Who goes on each step for a goal, going by how the work went: `chosen` as `{ seat, agent }`, and the seats that stay as
 * they are because no agent has enough judged tasks there. A step that only reads gets an agent with another model than
 * the step that writes, when there is one.
 */
export function fillIn({ seats, agents, results }, goal) {
  const { needs, best } = goals[goal], open = seats.filter(seat => !seat.shared).sort((a, b) => Number(b.step.writes) - Number(a.step.writes));
  const chosen = [], kept = [];
  let writer = '';
  for (const seat of open) {
    const { step } = seat, modelOf = agent => agent.model || step.model;
    const able = agents.filter(agent => !unfitFor(agent, step)).flatMap(agent => { const score = resultFor(results, agent, { harness: agent.harness, model: modelOf(agent) }, step.role); return score && needs(score) ? [{ ...score, agent }] : []; });
    const order = best(able).map(({ agent }) => agent), agent = (step.writes ? undefined : order.find(each => modelOf(each) !== writer)) ?? order[0];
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
