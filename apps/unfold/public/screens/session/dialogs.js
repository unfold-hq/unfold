import { escape } from '../../core/dom.js';
import { money } from '../../core/format.js';
import { budgetInput, button, columns, demoNote, demoSessionsText, dialogFrame, disclosure, dl, field, note, stack, toggle } from '../../core/ui.js';

const demoBrief = {
  title: 'Fix order total rounding',
  objective: 'Reproduce the rounding regression in the order service. Apply a minimal fix, keep the tests intact, and have an independent reviewer inspect the patch and rerun the checks.',
};
const cancel = button({ label: 'Cancel', action: 'close-dialog' });
const number = text => `<span class="num">${escape(text)}</span>`;
const paragraph = text => `<p>${escape(text)}</p>`;
const named = items => items.map(item => ({ value: item.id, label: item.name }));
const round = value => Math.round(value * 100) / 100;

const amountField = ({ id, name, value, data = '', ...rest }) => field({ id, ...rest, width: 'md', control: ({ describedBy }) => budgetInput({ id, name, value, attrs: `${describedBy ? `aria-describedby="${escape(describedBy)}"` : ''}${data}` }) });

function routerWords({ tiers }, models) {
  return Object.entries(tiers).map(([tier, target]) => {
    const { provider } = models.find(item => item.modelId === target) ?? {};
    return `${tier.toLowerCase()} → ${target}${provider ? ` (${provider})` : ''}`;
  }).join(' · ');
}

/** What a model choice means: the model behind it, who serves it and, for a router, where each tier goes. `models` is null until the gateway answered. */
export function modelWords(models, chosen, first) {
  if (!models) return 'Checking routes at the gateway…';
  const model = models.find(item => item.id === (chosen || first));
  if (!model) return 'The team’s own model.';
  const parts = model.tiers
    ? [`router: ${routerWords(model, models)}`, model.providers?.length ? `providers: ${model.providers.join(', ')}` : '']
    : [model.provider ? `served by ${model.provider}` : ''];
  return [`${chosen ? '' : 'Team default: '}${model.modelId}`, ...parts].filter(Boolean).join(' · ');
}

/** The inside of the new-session dialog. The demo fills in a brief that its sample repository can carry out. */
export function newSessionDialog({ bootstrap, models, budget }) {
  const demo = bootstrap.mode === 'demo';
  const brief = demo ? demoBrief : { title: '', objective: '' };
  const { placements = [], repositories, teams, runtimes } = bootstrap;
  const placement = placements.length > 1 ? field({ id: 'new-placement', label: 'Workspace placement', name: 'placement', type: 'select', options: named(placements), value: (placements.find(item => item.default) ?? placements[0]).id, hint: 'Where the team’s workspace runs.' }) : '';
  const advanced = stack([
    columns([
      field({ id: 'new-runtime', label: 'Runtime', name: 'runtime', type: 'select', options: named(runtimes), value: runtimes[0]?.id }),
      placement,
      field({ id: 'new-model', label: 'Model', name: 'model', type: 'select', options: [{ value: '', label: 'Team default' }, ...named(bootstrap.models)], data: { 'model-select': true }, hintHtml: `<span data-model-hint>${escape(modelWords(models, '', bootstrap.models[0]?.id))}</span>` }),
    ], { min: 'sm' }),
    toggle({ id: 'new-approval', name: 'approval', value: 'auto', label: 'Approve tool use automatically', hint: 'Only in a container or pod. Questions from the team still reach you.' }),
  ]);
  return dialogFrame({
    form: 'new', title: 'New session', titleId: 'new-title',
    subtitle: 'Give a team an objective it can finish and evidence you can check. You review the result before anything leaves the workbench.',
    body: [
      demo ? demoNote(demoSessionsText) : '',
      field({ id: 'new-title-input', label: 'Title', name: 'title', maxlength: 160, autocomplete: 'off', placeholder: 'Fix the order total rounding regression', value: brief.title, required: true }),
      field({ id: 'new-objective', label: 'Objective and acceptance criteria', name: 'objective', type: 'textarea', rows: 5, maxlength: 16000, placeholder: 'What should change? What evidence will show it works?', value: brief.objective, required: true, hint: 'Name the change and the evidence that proves it. A few words is not a brief: the team would spend your budget guessing.' }),
      columns([
        field({ id: 'new-repository', label: 'Repository', name: 'repositoryId', type: 'select', options: named(repositories), value: repositories[0]?.id }),
        field({ id: 'new-team', label: 'Team', name: 'teamId', type: 'select', options: named(teams), value: teams[0]?.id }),
      ], { min: 'sm' }),
      amountField({ id: 'new-budget', label: 'Session budget', name: 'budgetUsd', value: budget, hint: `Across every role; at most ${money(bootstrap.maxBudgetUsd)}. Only an administrator can add more later.` }),
      disclosure({ id: 'new-advanced', summary: 'Runtime, model and approval', body: advanced }),
    ],
    actions: [cancel, button({ label: 'Create session', icon: 'arrow', variant: 'primary', type: 'submit' })],
  });
}

const reviews = {
  accepted: {
    title: 'Accept this outcome?', says: 'You reviewed the changes and checks, and the work is fit to take further. The workbench records your decision in the session history; it does not push or merge anything.',
    ask: { label: 'Note', optional: true, placeholder: 'Anything the next person should know', hint: 'Shown in the session history.' },
    action: { label: 'Accept', icon: 'check', variant: 'primary' },
  },
  rejected: {
    title: 'Reject this outcome?', says: 'Say what is wrong so a new attempt can use it. The workbench records your reason in the session history; nothing is deleted.',
    ask: { label: 'Reason', required: true, placeholder: 'What is wrong, and what should a new attempt do differently?', hint: 'For example: “The fix also changes negative totals; keep those as they are.”' },
    action: { label: 'Reject', icon: 'x', variant: 'danger' },
  },
};

/** The inside of the dialog that records `decision` (accepted or rejected) with a note. */
export function reviewDialog(decision) {
  const { title, says, ask, action } = reviews[decision] ?? reviews.rejected;
  return dialogFrame({
    form: 'review', data: { decision }, title,
    body: [paragraph(says), field({ id: 'review-note', name: 'note', type: 'textarea', rows: 4, maxlength: 2000, ...ask })],
    actions: [cancel, button({ ...action, type: 'submit' })],
  });
}

function spentWords({ costStatus, observedUsd, spentUsd }) {
  if (costStatus === 'demo') return 'Demo · no model calls';
  if (costStatus === 'unknown') return 'Not reported';
  return money(Math.max(spentUsd, typeof observedUsd === 'number' ? observedUsd : spentUsd));
}

/** The inside of the dialog that authorizes more budget for `session`: spent, authorized now, the new total and the ceiling. */
export function budgetDialog(session, ceiling) {
  const current = session.budgetUsd;
  const room = Math.max(0, round(ceiling - current));
  const amount = room > 0
    ? amountField({ id: 'budget-amount', label: 'Additional amount', name: 'amountUsd', value: '', data: ` data-current="${escape(current)}" data-ceiling="${escape(ceiling)}"`, hint: `Up to ${money(room)} more before this session reaches the ceiling.` })
    : note({ text: 'This session already has the highest authorization a session can have.' });
  return dialogFrame({
    form: 'budget', title: 'Authorize more budget', subtitle: 'This raises what the session may spend. Earlier spend stays recorded.',
    body: [dl([
      ['Spent so far', number(spentWords(session))],
      ['Authorized now', number(money(current))],
      ['New total', `<strong class="num" data-budget-total>${escape(money(current))}</strong>`],
      ['Ceiling per session', number(money(ceiling))],
    ]), amount],
    actions: [cancel, button({ label: 'Authorize', icon: 'coins', variant: 'primary', type: 'submit', disabled: room <= 0 })],
  });
}
