import { listed } from './format.js';

/**
 * @typedef {{ label: string, agents: Record<string, string> }} LabelLine Other agents for the tickets with `label`, by
 *   Role. A step that is not named keeps who stands there.
 */

const linesAt = (tenant, project, team) => (tenant?.lines ?? []).find(entry => entry.project === project && entry.team === team)?.lines ?? [];
const same = (one, other) => one.trim().toLowerCase() === other.trim().toLowerCase();

/** The lines of a place, and `above` the ones of every project that hold after them. */
export function linesOf({ tenant, project, team }) {
  const own = linesAt(tenant, project?.id ?? '', team);
  return { own, above: project ? linesAt(tenant, '', team).filter(line => !own.some(({ label }) => same(label, line.label))) : [] };
}

/** Whether a new line says enough to be saved: a label and somebody on a step. */
export const lineReady = ({ label, agents }) => Boolean(label.trim()) && Object.values(agents).some(Boolean);

/** A line after somebody chose who does one step of it. '' leaves the step to who stands there. */
export const lineWith = (line, role, agent) => ({ ...line, agents: Object.fromEntries(Object.entries({ ...line.agents, [role]: agent }).filter(([, id]) => id)) });

/** The lines with the one at `index` tried one place earlier. */
export const lineEarlier = (lines, index) => lines.map((line, at) => at === index - 1 ? lines[index] : at === index ? lines[index - 1] : line);

/** Who does which steps of a line, such as `Strong builder does Build and Review`. */
export function whoDoes({ agents: chosen }, steps, agents) {
  const by = new Map();
  for (const { role, name } of steps) {
    const agent = agents.find(({ id }) => id === chosen[role]);
    if (agent) by.set(agent.name, [...by.get(agent.name) ?? [], name]);
  }
  return listed([...by].map(([name, does]) => `${name} does ${listed(does)}`));
}

/** What a changed line says once it is saved. */
export const lineWords = (line, steps, agents) => `Tickets with the label ${line.label}: ${whoDoes(line, steps, agents)}, from the next one.`;

/** What the page says once a line is gone. */
export const lineGoneWords = ({ label }) => `Tickets with the label ${label} go to the agents above, from the next one.`;

/** What the page says once a line is tried earlier. */
export const lineEarlierWords = ({ label }) => `The line for ${label} is tried earlier, from the next ticket.`;
