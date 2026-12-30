import { escape } from './dom.js';
import { button } from './ui.js';
import { listed } from './format.js';
import { unfitFor } from './agent-steps.js';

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

function whoDoes({ agents: chosen }, steps, agents) {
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

function who(line, index, step, { agents, busy }) {
  const chosen = line.agents[step.role] ?? '', id = `line-${index}-${step.role.replaceAll(/[^A-Za-z0-9-]/g, '-')}`;
  const option = agent => `<option value="${escape(agent.id)}"${agent.id === chosen ? ' selected' : unfitFor(agent, step) ? ' disabled' : ''}>${escape(agent.name)}</option>`;
  const able = agents.filter(agent => !unfitFor(agent, step)), others = agents.filter(agent => unfitFor(agent, step));
  return `<div class="team-line-field"><label for="${id}">${escape(step.name)}</label><select id="${id}" data-team-line="${index}" data-role="${escape(step.role)}"${busy ? ' disabled' : ''}><option value="">As above</option>${able.map(option).join('')}${others.length ? `<optgroup label="Cannot do this step">${others.map(option).join('')}</optgroup>` : ''}</select></div>`;
}

function misfits(line, steps, agents) {
  return steps.flatMap(step => {
    const agent = agents.find(({ id }) => id === line.agents[step.role]), why = agent ? unfitFor(agent, step) : '';
    return why ? [`<p class="team-seat-why" role="note">${escape(`${why} Until you choose another agent, ${step.name} goes to the agent above.`)}</p>`] : [];
  }).join('');
}

function lineRow(line, index, context, draft = false) {
  const { steps, agents, busy } = context, id = `line-${index}-label`, name = line.label || 'the new line';
  const earlier = !draft && index > 0 ? button({ label: 'Try earlier', size: 'sm', variant: 'ghost', action: 'team-line-earlier', data: { index }, disabled: busy, ariaLabel: `Try the line for ${name} earlier` }) : '';
  return `<li class="team-line"><div class="team-line-field"><label for="${id}">Label</label><input id="${id}" type="text" maxlength="200" autocomplete="off" spellcheck="false" value="${escape(line.label)}" data-team-line="${index}"${busy ? ' disabled' : ''}></div>${steps.map(step => who(line, index, step, context)).join('')}<div class="team-line-actions">${earlier}${
    button({ label: 'Remove', size: 'sm', variant: 'ghost', action: 'team-line-remove', data: { index }, disabled: busy, ariaLabel: `Remove ${line.label ? `the line for ${name}` : name}` })}</div>${misfits(line, steps, agents)}${draft ? '<p class="meta">Unfold saves the line once it has a label and an agent.</p>' : ''}</li>`;
}

const readRow = (line, { steps, agents }) => `<li class="team-line"><p><strong>${escape(line.label)}</strong> ${escape(whoDoes(line, steps, agents))}</p></li>`;

function reachNote(lists, { project, demo }) {
  if (demo || !lists || lists.some(list => !project || list.project === project.id)) return '';
  return `<p class="meta">Only tickets of a List carry labels, and ${project ? `<a href="#projects/${escape(project.id)}/settings">${escape(project.name)}</a> has no List yet` : 'no <a href="#projects">project</a> has a List yet'}.</p>`;
}

/**
 * Other agents for the tickets with a label, below the steps of a Team. It is not there while Ploeg cannot tell such
 * tickets apart, or while nobody made an agent. `draft` is a line that says too little to be saved, or null, and `told`
 * the markup that says what a change did.
 */
export function linesSection({ at, steps, agents, lists, draft = null, told = '', mayEdit, busy, demo }) {
  const open = steps.filter(step => step.team === at.team && step.byLabel && !(at.project?.shared && step.writes));
  const { own, above } = linesOf(at), context = { steps: open, agents, busy };
  if (!open.length || !agents.length || !mayEdit && !own.length && !above.length) return '';
  const rows = mayEdit ? [...own.map((line, index) => lineRow(line, index, context)), ...draft ? [lineRow(draft, own.length, context, true)] : []] : own.map(line => readRow(line, context));
  const add = mayEdit && !draft ? button({ label: 'Add a line', icon: 'plus', size: 'sm', action: 'team-line-add', disabled: busy }) : '';
  return `<section class="team-lines" aria-labelledby="team-lines-name"><div class="team-lines-head"><div><h2 class="team-bank-name" id="team-lines-name">Other agents for some work</h2><p class="meta">The first line whose label a ticket carries decides. All other work goes to the agents above.</p></div>${add}</div>${
    rows.length ? `<ol class="team-line-list">${rows.join('')}</ol>` : ''}${rows.length && mayEdit ? '<p class="meta">Write a label as it is in your tracker. Capitals do not matter.</p>' : ''}${told}${
    above.length ? `<p class="meta">${own.length ? 'After these come' : 'Here hold'} the lines of <a href="#agents/team">every project</a>: ${escape(listed(above.map(({ label }) => label)))}.</p>` : ''}${reachNote(lists, { project: at.project, demo })}</section>`;
}
