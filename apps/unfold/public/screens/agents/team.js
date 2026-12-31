import { goals } from '../../core/agent-fill.js';
import { known, looks, pairScore, resultFor } from '../../core/agent-scores.js';
import { goesOnAfter, unfitFor } from '../../core/agent-steps.js';
import { placeOf, seatsOf, teamWords, works } from '../../core/agent-team.js';
import { escape } from '../../core/dom.js';
import { listed } from '../../core/format.js';
import { harnessFacts, modelFacts } from '../../core/harnesses.js';
import { sameModel } from '../../core/start-steps.js';
import { agentPair, button, callout, cluster, dl, emptyState, field, note, page, pickTile, pickTiles, section, skeleton, standing, statusLine, stepFlow, toolbar } from '../../core/ui.js';
import { linesSection } from './lines.js';
import { agentPages, placeBar, saidLine } from './places.js';
import { trialPart, tryButton } from './trial.js';

const teamsOwn = 'As the Team has it';
const seatId = role => `seat-${role.replaceAll(/[^A-Za-z0-9-]/g, '-')}`;

function afterStuck({ step, agent, why }, agents) {
  const next = agent && !why && step.handOver ? agents.find(({ id }) => id === agent.whenStuck) : null;
  if (!next) return '';
  return note({ text: goesOnAfter(agent, step, agents) ? `When it gets stuck, ${next.name} goes on.` : `When it gets stuck, the task waits for you: ${next.name} cannot do this step.` });
}

/** How the work on a step goes with who does it now, or '' while nothing can be said. */
export function standingScore(results, agent, pair, role) {
  const enough = results && resultFor(results, agent, pair, role), borrowed = enough && enough === pairScore(results, pair, role);
  if (!enough) return '';
  const facts = Object.values(looks).filter(look => known(look.size(enough))).map(look => [look.name, escape(look.text(enough))]);
  return `${dl(facts)}${agent && borrowed ? note({ text: `This is ${harnessFacts(pair.harness).name} with ${modelFacts(pair.model).name}, whoever used them: ${agent.name} has too few tasks yet.` }) : ''}`;
}

function origin({ own, above, agent }, project) {
  if (!project) return agent ? 'In every project, unless a project has its own' : 'Nobody chose an agent for this step';
  if (own === '') return `${project.name} leaves this step to the Team`;
  if (own) return `Only in ${project.name}`;
  return above ? 'The same as in every project' : 'Nobody chose an agent for this step';
}

function whoField({ step, own, above, named }, { agents, project, busy }) {
  const able = agents.filter(agent => !unfitFor(agent, step)), others = agents.filter(agent => unfitFor(agent, step));
  const options = [
    { value: 'follow', label: project && above ? `As every project: ${named(above)}` : teamsOwn },
    ...project && (above || own === '') ? [{ value: 'team', label: teamsOwn }] : [],
    ...able.map(({ id, name }) => ({ value: id, label: name })),
    ...others.length ? [{ group: 'Cannot do this step', options: others.map(({ id, name }) => ({ value: id, label: name, disabled: id !== own })) }] : [],
  ];
  return field({ id: seatId(step.role), label: `Who does ${step.name}`, labelHidden: true, type: 'select', value: own === undefined ? 'follow' : own || 'team', options, disabled: busy, data: { teamSeat: step.role } });
}

function putHere(seat, { picked, mayEdit, busy }) {
  const { step, agent } = seat;
  if (!mayEdit || !picked || picked.id === agent?.id) return '';
  const why = unfitFor(picked, step);
  if (why) return note({ text: `${picked.name} cannot do this. ${why}` });
  return cluster([button({ label: `Put ${picked.name} here`, size: 'sm', action: 'team-put', data: { role: step.role, agent: picked.id }, disabled: busy }), tryButton(seat, picked, { action: 'team-try', busy })]);
}

function seatStep(seat, context) {
  const { step, agent, shared, why, own, above } = seat, { agents, project, mayEdit, busy, results } = context;
  const head = { title: step.name, note: step.writes ? 'Changes code' : 'Only reads' };
  if (shared) return { ...head, body: [note({ text: `Every harness of ${project.name} builds each task, and you choose the best one. So nobody else stands on this step.` }), cluster(button({ label: 'See the project', size: 'sm', href: `#projects/${project.id}` }))] };
  const reset = mayEdit && project && own !== undefined ? button({ label: above ? 'Use what every project has' : 'Use no agent of its own', size: 'sm', variant: 'ghost', action: 'team-reset', data: { role: step.role }, disabled: busy }) : '';
  return {
    ...head, data: mayEdit ? { seat: step.role } : undefined,
    body: [
      mayEdit ? whoField(seat, context) : `<strong>${escape(agent?.name ?? teamsOwn)}</strong>`, agentPair(works(seat)),
      why ? statusLine({ tone: 'attention', text: `${why} Until you choose another agent, the step works as the Team has it.` }) : '',
      putHere(seat, context), standingScore(results, why ? null : agent, works(seat), step.role), afterStuck(seat, agents),
      cluster([note({ text: origin(seat, project) }), reset], { align: 'between' }), trialPart(seat, context),
    ],
  };
}

function bank({ agents, picked, mayEdit }) {
  if (!mayEdit) return '';
  if (!agents.length) return emptyState({ icon: 'bot', title: 'Make an agent first', body: '<p>Every step works as the Team has it. An agent is a harness and a model of your own choice.</p>', actions: button({ label: 'New agent', icon: 'plus', href: '#agents/new' }) });
  const tile = agent => pickTile({ id: `team-agent-${agent.id}`, title: agent.name, body: agentPair(agent), pressed: agent.id === picked?.id, draggable: true, action: 'team-pick', data: { id: agent.id } });
  return section({ id: 'team-bank', title: 'Your agents', description: 'Drag one to a step, or press it and choose the step.', body: pickTiles(agents.map(tile), { label: 'Your agents', toDrag: true }) });
}

/** The list that lets Unfold put agents on the steps by what matters to the person. It waits for the results. */
function fillField({ agents, seats, results, mayEdit, busy }) {
  if (!mayEdit || !agents.length || !seats.some(seat => !seat.shared)) return '';
  const options = [{ value: '', label: 'Choose what matters' }, ...Object.entries(goals).map(([value, { name }]) => ({ value, label: name }))];
  return field({ id: 'team-fill', label: 'Fill it in for me', inline: true, type: 'select', value: '', options, disabled: busy || !results, data: { teamFill: true } });
}

/** Whether the tasks of the Lists get the agents that stand here, with a way on for the ones that do not. */
export function listsNote(lists, { project, busy = false } = {}) {
  if (!lists) return callout({ tone: 'attention', title: 'Ploeg does not answer', body: '<p>Unfold cannot see which agents the tasks of your Lists get.</p>', actions: button({ label: 'Look again', size: 'sm', action: 'team-reload' }) });
  const here = lists.filter(list => !project || list.project === project.id), behind = here.filter(list => !list.follows);
  const names = entries => listed([...new Set(entries.map(list => list.name))]);
  if (!behind.length) return here.length ? note({ text: `Tasks of ${names(here)} get these agents too.` }) : '';
  const reasons = [...new Set(behind.map(list => list.text))].map(text => `<p>${escape(text)}</p>`).join('');
  return callout({ tone: 'attention', title: `Tasks of ${names(behind)} do not get these agents yet`, body: reasons, actions: button({ label: 'Give them these agents', size: 'sm', action: 'team-lists', disabled: busy }) });
}

const modelNote = (seats, project) => project?.shared ? '' : sameModel(seats.map(({ step }) => step), new Map(seats.map(seat => [seat.step.role, works(seat)])));

function body({ answer, placed, results, error, place, picked: pickedId, draft, said, about = 'steps', undo, busy }) {
  if (error) return emptyState({ icon: 'alert', tone: 'danger', title: 'Could not read who does each step', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', action: 'team-reload' }) });
  if (!answer || !placed) return skeleton({ rows: 4 });
  const at = placeOf(answer, placed, place), { tenant, project } = at;
  if (place.project && !project) return emptyState({ icon: 'folder', title: 'This project is gone', body: '<p>Its agents went with it.</p>', actions: button({ label: 'Every project', href: '#agents/team' }) });
  if (answer.message || !at.team) return callout({ tone: 'attention', title: 'No step can take an agent yet', body: `<p>${escape(answer.message || 'You are in no Team with steps.')}</p>` });
  const agents = answer.tenants.find(entry => entry.tenant === tenant.tenant)?.agents ?? [], picked = agents.find(agent => agent.id === pickedId) ?? null;
  const seats = seatsOf(answer, at), context = { agents, picked, project, mayEdit: tenant.mayEdit, busy, results };
  const toldAt = part => saidLine({ said: about === part ? said : '', undo, busy }, 'team-undo');
  return [
    toolbar([...placeBar({ tenants: placed.tenants, ...at }, 'team'), fillField({ ...context, seats })]),
    standing({ head: teamWords(seats, project), sub: modelNote(seats, project) }),
    stepFlow(seats.map(seat => seatStep(seat, context)), { label: `Steps of ${at.team}` }), toldAt('steps'), bank(context),
    linesSection({ at, steps: answer.steps, agents, lists: placed.lists, draft, told: toldAt('lines'), mayEdit: tenant.mayEdit, busy, demo: answer.demo }), listsNote(placed.lists, { project, busy }),
  ];
}

/**
 * The Team screen: who does each step of the work when nobody chooses for one task. `model` is `{ answer, placed,
 * results, error, place, picked, draft, said, undo, busy }`, with `answer` as `GET /api/agents` gives it, `placed` as
 * `GET /api/agent-placements` does and `results` as `GET /api/agent-results` does, or null while they are not read.
 * `draft` is a line for a label that nobody finished yet. `said` stands below the part it is `about`: 'steps' or 'lines'.
 */
export const teamPage = model => page([agentPages('agent-team'), body(model)], { id: 'agent-team' });
