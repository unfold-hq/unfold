import { escape } from '../../core/dom.js';
import { parseAmount } from '../../core/format.js';
import { deliveryKinds, proofName, proofs } from '../../core/project-delivery.js';
import { button, callout, columns, demoNote, dialogFrame, field, fieldset, stack, toggle } from '../../components/index.js';
import { harnessPicker } from '../start-work/who.js';

/** The part of the project form that says how a pull request shows its work. */
export function deliveryFields({ set, proof, choices }) {
  return fieldset({
    id: 'project-delivery', legend: 'Pull requests',
    body: stack([
      toggle({ id: 'project-delivery-set', name: 'delivery', checked: set, label: 'Choose how agents prove their work', hint: 'The description stays short and gives a proof for every acceptance criterion. The rules of the repository still hold.' }),
      `<div class="project-proof">${stack([
        columns(deliveryKinds.map(kind => field({ id: `project-proof-${kind.key}`, label: kind.label, name: `proof-${kind.key}`, type: 'select', value: proof[kind.key], options: proofs.map(key => ({ value: key, label: proofName(kind, key) })) })), { min: 'sm' }),
        toggle({ id: 'project-delivery-choices', name: 'delivery-choices', checked: choices, label: 'Also name the agent’s choices and risks', hint: 'For one task, write a line such as “Proof: only tests” in it. An agent that cannot make a film says so and gives other proof.' }),
      ])}</div>`,
    ]),
  });
}

function projectAgent({ values, agents = null }) {
  const offered = agents?.[values.team];
  if (!offered) return agents ? '' : values.agents.map(key => `<input type="hidden" name="agent" value="${escape(key)}">`).join('');
  const amount = parseAmount(values.budget);
  return harnessPicker({ id: 'project-agent', agents: offered, chosen: values.agents, budgetUsd: amount >= 0.01 ? amount : null, hint: 'Does the work of this project. When you start work, you can still choose another.', scope: 'That holds for every task of this project, also from its Lists.' });
}

/** The choice of Team on the project form, once Ploeg said which Teams the person has, and of its agents where that Team offers more than its own. */
export function projectTeams({ values, teams = null, agents = null }) {
  const known = teams ?? [];
  const names = values.team && !known.includes(values.team) ? [...known, values.team] : known;
  return stack([field({ id: 'project-team', label: 'Team', name: 'team', type: 'select', value: values.team, options: [{ value: '', label: 'Choose at each start' }, ...names] }), projectAgent({ values, agents })]);
}

const briefExample = '- What this is and who uses it\n- What must never happen\n- How you like changes made';

/** The sheet that changes what people wrote on a project, its Team, its agents and its budget. `model` is `{ values, project, teams, agents, restored, demo }`. */
export function projectForm(model) {
  const { values, project: { isDefault }, restored = false, demo = false } = model;
  return dialogFrame({
    title: 'Edit project', titleId: 'confirm-title', form: 'project',
    body: [
      demo ? demoNote('What you change here stays in this demo') : '',
      restored ? callout({ icon: 'info', title: 'Your unsaved text is back', actions: button({ label: 'Start over', size: 'sm', action: 'project-discard' }) }) : '',
      field({ id: 'project-name', label: 'Name', name: 'name', maxlength: 80, required: true, autocomplete: 'off', value: values.name, readonly: isDefault, hint: isDefault ? 'Own work is where everything without a Client belongs, so it keeps its name.' : '' }),
      field({ id: 'project-goal', label: 'Goal', name: 'goal', type: 'textarea', rows: 2, maxlength: 500, placeholder: 'Who is better off when this works, and how do you notice?', value: values.goal }),
      field({ id: 'project-brief', label: 'What should every agent know?', name: 'brief', type: 'textarea', rows: 10, maxlength: 10_000, placeholder: briefExample, value: values.brief, hint: 'Agents read this with every task started here. Never write a password or key in it. What holds for one repository belongs in its AGENTS.md. Work already started keeps the text it started with.' }),
      deliveryFields(values.delivery),
      `<div id="project-teams">${projectTeams(model)}</div>`,
      field({ id: 'project-budget', label: 'Budget for one attempt', name: 'budget', type: 'money', optional: true, value: values.budget, hint: 'It can only lower what the Team may spend.' }),
      '<div id="project-failure" role="alert"></div>',
    ],
    actions: [button({ label: 'Cancel', variant: 'ghost', action: 'close-dialog' }), button({ label: 'Save', type: 'submit', variant: 'primary', id: 'project-submit' })],
  });
}

/** Why the project was not saved, above the buttons. A colleague's change comes with what to do about it. */
export const projectFailure = ({ code, message }) => callout({ tone: 'danger', title: 'Not saved', body: `<p>${escape(message)} Your text is still here.</p>`, actions: code === 'project_changed' ? button({ label: 'Load their version', size: 'sm', action: 'project-discard' }) : '' });
