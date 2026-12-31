import { listed } from './format.js';
import { stepName, unfitFor } from './agent-steps.js';
import { trialOf } from './agent-trials.js';

/**
 * @typedef {{ project: string, team: string, role: string, agent: string }} Placement
 * @typedef {{ tenant: string, project: string, team: string }} Place Where the person looks: `project` is '' for every project.
 */

/** What the screen shows for a place: its Tenant, its project or null, the Teams to choose from and the one that is shown. */
export function placeOf({ steps }, { tenants }, place) {
  const tenant = tenants.find(entry => entry.projects.some(project => project.id === place.project)) ?? tenants.find(entry => entry.tenant === place.tenant) ?? tenants[0];
  const project = tenant?.projects.find(entry => entry.id === place.project) ?? null;
  const all = [...new Set(steps.map(step => step.team))], teams = all.includes(project?.team) ? [project.team] : all;
  return { tenant, project, teams, team: teams.includes(place.team) ? place.team : teams[0] ?? '' };
}

/**
 * The steps of a Team with who does them in a place: `own` is what was chosen for this place, `above` what holds for
 * every project when this is one project, `agent` who stands there and `why` the reason that agent cannot do the step.
 * `trial` is the trial next to them, or null.
 */
export function seatsOf(answer, { tenant, project, team }) {
  const agents = answer.tenants.find(entry => entry.tenant === tenant.tenant)?.agents ?? [];
  return answer.steps.filter(step => step.team === team).map(step => {
    const at = scope => tenant.placements.find(entry => entry.project === scope && entry.team === team && entry.role === step.role)?.agent;
    const own = at(project?.id ?? ''), above = project ? at('') : undefined;
    const agent = agents.find(entry => entry.id === (own ?? above)) ?? null, shared = Boolean(project?.shared && step.writes);
    return { step, own, above, agent, shared, trial: shared ? null : trialOf(tenant, agents, { project, team, role: step.role, own, stands: own ?? above }), why: agent && !shared ? unfitFor(agent, step) : '', named: id => agents.find(entry => entry.id === id)?.name ?? '' };
  });
}

/** The harness and the model a step works with. */
export const works = ({ step, agent, why }) => ({ harness: agent && !why ? agent.harness : step.harness, model: agent && !why && agent.model || step.model });

/** The place a list of `placeBar` leads to: the address of a project, or what `place` becomes. */
export function placeAfter(place, name, value, page) {
  if (name === 'project') return { address: `agents/${page}/${value}`, place };
  return { address: name === 'tenant' && place.project ? `agents/${page}` : '', place: { ...place, [name]: value } };
}

/** What a change to a step says once it is saved. */
export function placedWords({ role, agent, project }) {
  const step = stepName(role), where = project ? ` in ${project.name}` : ' in every project';
  return `${agent ? `${agent.name} does ${step}` : `${step} works as the Team has it`}${where}, from the next task. Work that started keeps its agents.`;
}

/** What the page is called: every project, or the one that is shown. */
export const teamTitle = project => project ? `Team for ${project.name}` : 'Team for every project';

/** Whether an agent changes anything on a step: it can do it and does not stand there by the choice of this place already. */
export const fitsSeat = (seat, agent) => Boolean(seat && agent) && !seat.shared && !unfitFor(agent, seat.step) && seat.own !== agent.id;

/** Who does each step of a Team, as one sentence without a full stop. */
export function teamWords(seats, project) {
  const by = new Map(), own = 'the Team’s own agent';
  for (const { step, agent, shared, why } of seats) {
    const who = shared ? `every harness of ${project.name}` : agent && !why ? agent.name : own;
    by.set(who, [...by.get(who) ?? [], step.name]);
  }
  if (by.size === 1 && by.has(own)) return 'Every step works as the Team has it';
  const words = listed([...by].map(([who, steps]) => `${who} does ${listed(steps)}`));
  return words.charAt(0).toUpperCase() + words.slice(1);
}
