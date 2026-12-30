import { escape } from './dom.js';
import { button, callout, demoNote, emptyState, segmented, skeleton } from './ui.js';
import { listed } from './format.js';
import { goesOnAfter, stepName, unfitFor } from './agent-steps.js';
import { standingScore } from './agent-scores.js';
import { goals } from './agent-fill.js';
import { linesSection } from './agent-lines.js';
import { trialOf, trialPart, tryButton } from './agent-trials.js';
import { agentPair } from './harnesses.js';
import { sameModel } from './start-steps.js';

/**
 * @typedef {{ project: string, team: string, role: string, agent: string }} Placement
 * @typedef {{ tenant: string, project: string, team: string }} Place Where the person looks: `project` is '' for every project.
 */

const pages = [['agents', '#agents', 'Agents'], ['agent-team', '#agents/team', 'Team'], ['agent-results', '#agents/results', 'Results']];

/** The pages of Agents, above each of them. */
export const agentPages = current => `<nav class="app-subnav" aria-label="Agents"><ul class="app-subnav-sections">${pages.map(([id, href, label]) => `<li><a href="${href}"${id === current ? ' aria-current="page"' : ''}>${label}</a></li>`).join('')}</ul></nav>`;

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
function afterStuck({ step, agent, why }, agents) {
  const next = agent && !why && step.handOver ? agents.find(({ id }) => id === agent.whenStuck) : null;
  if (!next) return '';
  return `<p class="meta">${escape(goesOnAfter(agent, step, agents) ? `When it gets stuck, ${next.name} goes on.` : `When it gets stuck, the task waits for you: ${next.name} cannot do this step.`)}</p>`;
}

const seatId = role => `seat-${role.replaceAll(/[^A-Za-z0-9-]/g, '-')}`;
const teamsOwn = 'As the Team has it';

function origin({ own, above, agent }, project) {
  if (!project) return agent ? 'In every project, unless a project has its own' : 'Nobody chose an agent for this step';
  if (own === '') return `${project.name} leaves this step to the Team`;
  if (own) return `Only in ${project.name}`;
  return above ? 'The same as in every project' : 'Nobody chose an agent for this step';
}

function choices(seat, agents, project) {
  const { step, own, above, named } = seat;
  const option = (value, text, selected) => `<option value="${escape(value)}"${selected ? ' selected' : ''}>${escape(text)}</option>`;
  const follow = option('follow', project && above ? `As every project: ${named(above)}` : teamsOwn, own === undefined);
  const team = project && (above || own === '') ? option('team', teamsOwn, own === '') : '';
  const able = agents.filter(agent => !unfitFor(agent, step)), others = agents.filter(agent => unfitFor(agent, step));
  const kept = others.map(agent => `<option value="${escape(agent.id)}"${agent.id === own ? ' selected' : ' disabled'}>${escape(agent.name)}</option>`).join('');
  return `${follow}${team}${able.map(agent => option(agent.id, agent.name, agent.id === own)).join('')}${kept ? `<optgroup label="Cannot do this step">${kept}</optgroup>` : ''}`;
}

function put(seat, picked, busy) {
  const { step, agent } = seat;
  if (!picked || picked.id === agent?.id) return '';
  const why = unfitFor(picked, step);
  return why ? `<p class="meta">${escape(`${picked.name} cannot do this. ${why}`)}</p>` : `<div class="team-trial-actions">${button({ label: `Put ${picked.name} here`, size: 'sm', action: 'team-put', data: { role: step.role, agent: picked.id }, disabled: busy })}${tryButton(seat, picked, { action: 'team-try', busy })}</div>`;
}

function seatCard(seat, { agents, picked, project, mayEdit, busy, results }) {
  const { step, agent, shared, why, own, above } = seat, id = seatId(step.role);
  const head = `<h2 class="team-seat-name">${escape(step.name)}</h2><p class="meta">${step.writes ? 'Changes code' : 'Only reads'}</p>`;
  if (shared) return `<li class="team-seat">${head}<p class="team-seat-shared">Every harness of ${escape(project.name)} builds each task, and you choose the best one. So nobody else stands on this step.</p><a href="#projects/${escape(project.id)}">See the project</a></li>`;
  const who = mayEdit ? `<label class="sr-only" for="${id}">Who does ${escape(step.name)}</label><select id="${id}" data-team-seat="${escape(step.role)}"${busy ? ' disabled' : ''}>${choices(seat, agents, project)}</select>` : `<strong>${escape(agent?.name ?? teamsOwn)}</strong>`;
  const reset = mayEdit && project && own !== undefined ? button({ label: above ? 'Use what every project has' : 'Use no agent of its own', size: 'sm', variant: 'ghost', action: 'team-reset', data: { role: step.role }, disabled: busy }) : '';
  return `<li class="team-seat"${mayEdit ? ` data-seat="${escape(step.role)}"` : ''}>${head}<div class="team-seat-who">${who}${agentPair(works(seat))}</div>${afterStuck(seat, agents)}${standingScore(results, why ? null : agent, works(seat), step.role)}${
    why ? `<p class="team-seat-why" role="note">${escape(`${why} Until you choose another agent, the step works as the Team has it.`)}</p>` : ''}${put(seat, mayEdit ? picked : null, busy)}<div class="team-seat-from"><p class="meta">${escape(origin(seat, project))}</p>${reset}</div>${trialPart(seat, { results, project, mayEdit, busy })}</li>`;
}

const bankCard = (agent, picked) => `<li><button type="button" class="team-agent" id="team-agent-${escape(agent.id)}" draggable="true" data-action="team-pick" data-id="${escape(agent.id)}" aria-pressed="${agent.id === picked?.id}"><strong class="agent-row-name">${escape(agent.name)}</strong>${agentPair(agent)}</button></li>`;

function bank({ agents, picked, mayEdit }) {
  if (!mayEdit) return '';
  if (!agents.length) return emptyState({ icon: 'bot', title: 'Make an agent first', body: '<p>Every step works as the Team has it. An agent is a harness and a model of your own choice.</p>', actions: button({ label: 'New agent', icon: 'plus', href: '#agents/new' }) });
  return `<section class="team-agents" aria-labelledby="team-bank"><h2 class="team-bank-name" id="team-bank">Your agents</h2><p class="meta">Drag one to a step, or press it and choose the step.</p><ul class="team-bank">${agents.map(agent => bankCard(agent, picked)).join('')}</ul></section>`;
}

/**
 * Where a page looks: every project or one, and the Tenant and the Team when there is more than one. `page` is its
 * address after `agents/`, and starts the ids and the `data-<page>-place` of its lists.
 */
export function placeBar({ tenants, tenant, project, teams, team }, page) {
  const { projects } = tenant;
  const field = (name, label, options) => options.length ? `<label class="team-place-field" for="${page}-${name}"><span>${label}</span><select id="${page}-${name}" data-${page}-place="${name}">${options.map(([value, text, selected]) => `<option value="${escape(value)}"${selected ? ' selected' : ''}>${escape(text)}</option>`).join('')}</select></label>` : '';
  const levels = projects.length ? segmented({ label: 'Where', items: [{ id: 'every', label: 'Every project', href: `#agents/${page}`, selected: !project }, { id: 'one', label: 'One project', href: `#agents/${page}/${(project ?? projects[0]).id}`, selected: Boolean(project) }] }) : '';
  return `<div class="team-place">${levels}${field('tenant', 'Tenant', tenants.length > 1 ? tenants.map(entry => [entry.tenant, entry.tenant, entry === tenant]) : [])}${
    field('project', 'Project', project ? projects.map(entry => [entry.id, entry.name, entry === project]) : [])}${field('team', 'Team', teams.length > 1 ? teams.map(id => [id, id, id === team]) : [])}</div>`;
}

/** The list that lets Unfold put agents on the steps by what matters to the person. It waits for the results. */
function fillField({ agents, seats, results, mayEdit, busy }) {
  if (!mayEdit || !agents.length || !seats.some(seat => !seat.shared)) return '';
  const options = Object.entries(goals).map(([id, { name }]) => `<option value="${id}">${name}</option>`).join('');
  return `<label class="team-place-field team-fill" for="team-fill"><span>Fill it in for me</span><select id="team-fill" data-team-fill${busy || !results ? ' disabled' : ''}><option value="">Choose what matters</option>${options}</select></label>`;
}

/** The place a list of `placeBar` leads to: the address of a project, or what `place` becomes. */
export function placeAfter(place, name, value, page) {
  if (name === 'project') return { address: `agents/${page}/${value}`, place };
  return { address: name === 'tenant' && place.project ? `agents/${page}` : '', place: { ...place, [name]: value } };
}

/** Whether the tasks of the Lists get the agents that stand here, with a way on for the ones that do not. */
export function listsNote(lists, { project, busy = false } = {}) {
  if (!lists) return callout({ tone: 'attention', title: 'Ploeg does not answer', body: '<p>Unfold cannot see which agents the tasks of your Lists get.</p>', actions: button({ label: 'Look again', size: 'sm', action: 'team-reload' }) });
  const here = lists.filter(list => !project || list.project === project.id), behind = here.filter(list => !list.follows);
  const names = entries => listed([...new Set(entries.map(list => list.name))]);
  if (!behind.length) return here.length ? `<p class="meta">Tasks of ${escape(names(here))} get these agents too.</p>` : '';
  const reasons = [...new Set(behind.map(list => list.text))].map(text => `<p>${escape(text)}</p>`).join('');
  return callout({ tone: 'attention', title: `Tasks of ${names(behind)} do not get these agents yet`, body: reasons, actions: button({ label: 'Give them these agents', size: 'sm', action: 'team-lists', disabled: busy }) });
}

const modelNote = (seats, { project }) => project?.shared ? '' : sameModel(seats.map(({ step }) => step), new Map(seats.map(seat => [seat.step.role, works(seat)])));

/** What a change to a step says once it is saved. */
export function placedWords({ role, agent, project }) {
  const step = stepName(role), where = project ? ` in ${project.name}` : ' in every project';
  return `${agent ? `${agent.name} does ${step}` : `${step} works as the Team has it`}${where}, from the next task. Work that started keeps its agents.`;
}

/** What the page is called: every project, or the one that is shown. */
export const teamTitle = project => project ? `Team for ${project.name}` : 'Team for every project';

const told = (said, { undo, busy }) => `<div class="team-said" role="status">${said ? `<p>${escape(said)}</p>${undo ? button({ label: 'Undo', size: 'sm', variant: 'ghost', action: 'team-undo', disabled: busy }) : ''}` : ''}</div>`;

/**
 * The Team screen: who does each step of the work when nobody chooses for one task. `model` is `{ answer, placed,
 * results, error, place, picked, draft, said, undo, busy }`, with `answer` as `GET /api/agents` gives it, `placed` as
 * `GET /api/agent-placements` does and `results` as `GET /api/agent-results` does, or null while they are not read.
 * `draft` is a line for a label that nobody finished yet. `said` stands below the part it is `about`: 'steps' or 'lines'.
 */
export function teamPage({ answer, placed, results, error, place, picked: pickedId, draft, said, about = 'steps', undo, busy }) {
  if (error) return emptyState({ icon: 'alert', tone: 'danger', title: 'Could not read who does each step', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', action: 'team-reload' }) });
  if (!answer || !placed) return skeleton({ rows: 4 });
  const at = placeOf(answer, placed, place), { tenant, project } = at;
  if (place.project && !project) return emptyState({ icon: 'folder', title: 'This project is gone', body: '<p>Its agents went with it.</p>', actions: button({ label: 'Every project', href: '#agents/team' }) });
  if (answer.message || !at.team) return callout({ tone: 'attention', title: 'No step can take an agent yet', body: `<p>${escape(answer.message || 'You are in no Team with steps.')}</p>` });
  const agents = answer.tenants.find(entry => entry.tenant === tenant.tenant)?.agents ?? [], picked = agents.find(agent => agent.id === pickedId) ?? null;
  const seats = seatsOf(answer, at), context = { agents, picked, project, mayEdit: tenant.mayEdit, busy, results }, warning = modelNote(seats, at);
  const toldAt = part => told(about === part ? said : '', { undo, busy });
  return `<div class="team">${answer.demo ? demoNote('Example agents, steps and numbers · no agent runs and no model is called') : ''}<div class="results-bars">${placeBar({ tenants: placed.tenants, ...at }, 'team')}${fillField({ ...context, seats })}</div>${bank(context)}
    <ol class="team-seats" aria-label="Steps of ${escape(at.team)}">${seats.map(seat => seatCard(seat, context)).join('')}</ol>
    ${toldAt('steps')}
    ${warning ? `<p class="team-warning">${escape(warning)}</p>` : ''}<p class="meta">For one task you choose the agents when you start it.</p>
    ${linesSection({ at, steps: answer.steps, agents, lists: placed.lists, draft, told: toldAt('lines'), mayEdit: tenant.mayEdit, busy, demo: answer.demo })}${listsNote(placed.lists, { project, busy })}</div>`;
}

/** Whether an agent changes anything on a step: it can do it and does not stand there by the choice of this place already. */
export const fitsSeat = (seat, agent) => Boolean(seat && agent) && !seat.shared && !unfitFor(agent, seat.step) && seat.own !== agent.id;
