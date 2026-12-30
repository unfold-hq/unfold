import { amountText, money, parseAmount, plural } from './format.js';
import { buildersBody } from './agent-picker.js';
import { buildersOf } from './agents.js';
import { deliveryBody, deliveryValues } from './project-delivery.js';

const largestFile = 5 * 1024 * 1024;

/** The name of a Work Target as people know it, `owner/repo`, and why no Run can start there now. A key Ploeg does not list reads as itself. */
export function targetFacts(key, repositories) {
  const found = (repositories ?? []).find(repository => repository.key === key);
  if (!found) return { name: key, ready: null, reason: repositories ? 'Ploeg does not list it' : '' };
  return { name: `${found.owner}/${found.repo}`, ready: found.readiness === 'ready', reason: found.readiness === 'ready' ? '' : 'Not ready in Ploeg' };
}

const attemptBudget = project => project.budgetUsd === null ? '' : `at most ${money(project.budgetUsd)} for one attempt`;

/** What a project sets for the work started from it, in a few words for its row in the list. */
export function projectFacts(project, repositories) {
  const targets = project.targets.map(key => targetFacts(key, repositories).name);
  return [
    !targets.length ? 'Any repository' : targets.length === 1 ? targets[0] : plural(targets.length, 'repository', 'repositories'),
    project.team ? `Team ${project.team}` : '',
    attemptBudget(project),
    project.files.length ? plural(project.files.length, 'file') : '',
  ].filter(Boolean);
}

/** Says which repositories of a project agents cannot work in yet, or '' when Ploeg reports none. A repository Ploeg could not check, or does not show this person, says nothing. */
export function notReady(project, repositories) {
  const waiting = project.targets.filter(key => repositories?.some(repository => repository.key === key && repository.readiness === 'not_ready')).length;
  if (!waiting) return '';
  return project.targets.length === 1 ? 'Not ready for agents yet' : `${waiting} of ${project.targets.length} repositories not ready yet`;
}

/** Why a file cannot go on a project, or '' when it can. */
export function projectFileError(file) {
  if (!file.size) return `${file.name}: The file is empty.`;
  return file.size > largestFile ? `${file.name}: The file is larger than 5 MiB. Keep it in the repository and name its path in the brief.` : '';
}

/** What the project form shows for a project: every field as the text a person edits. */
export function projectValues({ name, goal, brief, team, agent = '', versions = [], budgetUsd, delivery }) {
  return { name, goal, brief, team, agents: buildersOf({ agent, versions }), budget: budgetUsd === null ? '' : amountText(budgetUsd), delivery: deliveryValues(delivery) };
}

/** The fields of the project form that cannot be saved, each with what is wrong. An empty budget means that the project sets none. */
export function projectProblems(values) {
  const problems = {};
  if (!values.name.trim()) problems['project-name'] = 'Give the project a name.';
  if (values.budget.trim()) {
    const amount = parseAmount(values.budget);
    if (!(amount >= 0.01)) problems['project-budget'] = 'Write an amount, such as 5.00, or leave it empty.';
    else if (amount > 10_000) problems['project-budget'] = `The most a project can set is ${money(10_000)}.`;
  }
  return problems;
}

/** The body the project form is saved with. `updatedAt` is the version the person read, so a colleague's change is never overwritten unseen. */
export function projectBody(values, { updatedAt }) {
  return { name: values.name.trim(), goal: values.goal.trim(), brief: values.brief.trim(), team: values.team, ...buildersBody(values.agents), budgetUsd: values.budget.trim() ? parseAmount(values.budget) : null, delivery: deliveryBody(values.delivery), updatedAt };
}
