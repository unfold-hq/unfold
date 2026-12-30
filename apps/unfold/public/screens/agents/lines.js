import { linesOf, whoDoes } from '../../core/agent-lines.js';
import { unfitFor } from '../../core/agent-steps.js';
import { escape } from '../../core/dom.js';
import { listed } from '../../core/format.js';
import { button, field, fieldRow, note, row, rows, section, stack, statusLine } from '../../core/ui.js';

const lineId = (index, name) => `line-${index}-${name.replaceAll(/[^A-Za-z0-9-]/g, '-')}`;

function whoField(line, index, step, { agents, busy }) {
  const chosen = line.agents[step.role] ?? '', others = agents.filter(agent => unfitFor(agent, step));
  const option = agent => ({ value: agent.id, label: agent.name, disabled: agent.id !== chosen && Boolean(unfitFor(agent, step)) });
  const options = [{ value: '', label: 'As above' }, ...agents.filter(agent => !unfitFor(agent, step)).map(option), ...others.length ? [{ group: 'Cannot do this step', options: others.map(option) }] : []];
  return field({ id: lineId(index, step.role), label: step.name, type: 'select', value: chosen, options, disabled: busy, data: { teamLine: index, role: step.role } });
}

function misfits(line, steps, agents) {
  return steps.map(step => {
    const agent = agents.find(({ id }) => id === line.agents[step.role]), why = agent ? unfitFor(agent, step) : '';
    return why ? statusLine({ tone: 'attention', text: `${why} Until you choose another agent, ${step.name} goes to the agent above.` }) : '';
  });
}

function lineRow(line, index, context, draft = false) {
  const { steps, agents, busy } = context, name = line.label || 'the new line';
  return fieldRow({
    fields: [field({ id: lineId(index, 'label'), label: 'Label', value: line.label, maxlength: 200, autocomplete: 'off', spellcheck: false, disabled: busy, data: { teamLine: index } }), ...steps.map(step => whoField(line, index, step, context))],
    actions: [
      !draft && index > 0 ? button({ label: 'Try earlier', size: 'sm', variant: 'ghost', action: 'team-line-earlier', data: { index }, disabled: busy, ariaLabel: `Try the line for ${name} earlier` }) : '',
      button({ label: 'Remove', size: 'sm', variant: 'ghost', action: 'team-line-remove', data: { index }, disabled: busy, ariaLabel: `Remove ${line.label ? `the line for ${name}` : name}` }),
    ],
    notes: [...misfits(line, steps, agents), draft ? note({ text: 'Unfold saves the line once it has a label and an agent.' }) : ''],
  });
}

function reachNote(lists, { project, demo }) {
  if (demo || !lists || lists.some(list => !project || list.project === project.id)) return '';
  return note({ html: `Only tickets of a List carry labels, and ${project ? `<a href="#projects/${escape(project.id)}/settings">${escape(project.name)}</a> has no List yet` : 'no <a href="#projects">project</a> has a List yet'}.` });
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
  const items = mayEdit ? [...own.map((line, index) => lineRow(line, index, context)), draft ? lineRow(draft, own.length, context, true) : ''] : own.map(line => row({ title: line.label, text: whoDoes(line, open, agents) }));
  const list = rows(items, { ordered: true, framed: true });
  return section({
    id: 'team-lines', title: 'Other agents for some work', description: 'The first line whose label a ticket carries decides. All other work goes to the agents above.',
    actions: mayEdit && !draft ? button({ label: 'Add a line', icon: 'plus', size: 'sm', action: 'team-line-add', disabled: busy }) : '',
    body: stack([
      list, list && mayEdit ? note({ text: 'Write a label as it is in your tracker. Capitals do not matter.' }) : '', told,
      above.length ? note({ html: `${own.length ? 'After these come' : 'Here hold'} the lines of <a href="#agents/team">every project</a>: ${escape(listed(above.map(({ label }) => label)))}.` }) : '', reachNote(lists, { project: at.project, demo }),
    ]),
  });
}
