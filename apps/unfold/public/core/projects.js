import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { markdown } from './markdown.js';
import { amountText, money, parseAmount, plural } from './format.js';
import { workItemState } from './states.js';
import { badge, budgetInput, button, callout, card, demoNote, disclosure, dl, emptyState, iconButton, section, skeleton, stateBadge, timeAgo } from './ui.js';
import { agentPicker, buildersBody } from './agent-picker.js';
import { agentName, buildersOf } from './agents.js';
import { deliveryBody, deliveryFields, deliveryShown, deliveryValues } from './project-delivery.js';
import { linksCard, nextCard } from './project-links.js';
import { workAudience } from './work-audience.js';
import { coordinationSection } from './coordination-view.js';
import { taskOrderSection } from './task-order-view.js';
import { permissionCard } from './start-permission-view.js';
import { contextAccept, contextSize } from '../ploeg.js';
import { administrator } from './administrators.js';

const limits = Object.freeze({ files: 10, bytes: 5 * 1024 * 1024 });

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

function projectRow(project, repositories) {
  const waits = notReady(project, repositories);
  const goal = project.goal || (project.isDefault ? 'Work that belongs to no other project.' : '');
  const facts = projectFacts(project, repositories).map(fact => `<li>${escape(fact)}</li>`).join('');
  return `<li><a class="card project-row" id="row-${escape(project.id)}" href="#projects/${escape(project.id)}"><span class="project-row-name">${escape(project.name)}</span>${goal ? `<span class="project-row-goal">${escape(goal)}</span>` : ''}<ul class="project-row-facts">${facts}</ul>${waits ? badge({ tone: 'attention', label: waits, size: 'sm' }) : ''}</a></li>`;
}

const newProjectLink = label => button({ label, icon: 'plus', variant: 'primary', href: '#projects/new' });

const emptyProjects = mayEdit => emptyState({ icon: 'folder', title: mayEdit ? 'Make your first project' : 'There is no project yet', body: `<p>A project brings your code, your tasks and your agents together. What you write in it, every agent reads.</p>${mayEdit ? '' : '<p>An operator or administrator makes the first one.</p>'}`, actions: mayEdit ? newProjectLink('New project') : '' });

const ownWorkLast = projects => projects.toSorted((one, other) => Number(one.isDefault) - Number(other.isDefault));

/** The project list: a row per project with its goal and what it sets, Own work last, grouped by Tenant when the person reaches more than one. */
export function projectList({ tenants, repositories = null, error = '' }) {
  if (error) return callout({ tone: 'danger', title: 'Could not read the projects', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'projects-reload' }) });
  if (!tenants) return skeleton({ rows: 3 });
  const held = tenants.filter(tenant => tenant.projects.length);
  if (!held.length) return emptyProjects(tenants.some(tenant => tenant.mayEdit));
  const rows = tenant => `<ul class="project-list">${ownWorkLast(tenant.projects).map(project => projectRow(project, repositories)).join('')}</ul>`;
  return held.length === 1 ? rows(held[0]) : held.map(tenant => section({ id: `projects-${tenant.tenant}`, title: tenant.tenant, count: tenant.projects.length, body: rows(tenant) })).join('');
}

function givesSection(project, gives, mayEdit, links) {
  const lists = links?.lists.length ? '<p class="meta">Tasks from a List do not carry this yet. Put what those need in the AGENTS.md of the repository.</p>' : '';
  if (!gives) return section({ id: 'project-gives', title: 'What every agent gets', body: `<p class="meta">Nothing yet. ${mayEdit ? 'Write a brief and Unfold adds it to all work started here.' : 'An operator writes the brief.'}</p>${mayEdit ? button({ label: 'Write the brief', icon: 'plus', size: 'sm', action: 'project-edit' }) : ''}${lists}` });
  const brief = project.brief ? `<div data-private class="prose project-brief">${markdown(project.brief)}</div>` : '<p class="meta">There is no brief yet.</p>';
  return section({ id: 'project-gives', title: 'What every agent gets', description: 'Unfold adds this after the task you write. Where the two disagree, the task wins.', body: `${brief}${deliveryShown(project.delivery)}${lists}${disclosure({ summary: 'The exact text agents read', body: `<pre data-private class="project-exact">${escape(gives)}</pre>`, plain: true })}` });
}

/** The files of a project, each to download, with a button that takes it off for whoever may edit. */
export function projectFiles(project, { mayEdit = false, uploading = false } = {}) {
  const rows = project.files.map(file => `<li>${icon('file')}<a class="project-file-name" href="/api/client-projects/${escape(project.id)}/files/${escape(file.id)}" download>${escape(file.name)}</a><span class="meta">${escape(contextSize(file.bytes))} · ${escape(file.addedBy)}</span>${mayEdit ? iconButton({ icon: 'x', label: `Remove ${file.name}`, size: 'xs', action: 'project-file-remove', data: { file: file.id, name: file.name } }) : ''}</li>`).join('');
  const list = rows ? `<ul class="project-files">${rows}</ul>` : '<p class="meta">No files yet.</p>';
  const add = mayEdit ? `<div class="field"><label class="field-label" for="project-file">Add files</label><input id="project-file" type="file" multiple accept="${escape(contextAccept)}" aria-describedby="project-file-hint project-file-error"${uploading ? ' disabled' : ''}><p class="field-hint" id="project-file-hint">A domain model, terms, a design. At most ${limits.files} files of 5 MiB; the same name replaces the file.</p><p class="field-error" id="project-file-error" data-error-for="project-file" role="alert" hidden></p></div>` : '';
  return `${list}${add}`;
}

/** Why a file cannot go on a project, or '' when it can. */
export function projectFileError(file) {
  if (!file.size) return `${file.name}: The file is empty.`;
  return file.size > limits.bytes ? `${file.name}: The file is larger than 5 MiB. Keep it in the repository and name its path in the brief.` : '';
}

function workRow(entry, namesRepository) {
  const url = safeUrl(entry.pullRequestUrl);
  const repository = namesRepository && entry.repository ? `<span class="meta">${escape(entry.repository)}</span>` : '';
  return `<li class="project-work-row"><a class="project-work-title" href="#work/${escape(entry.id)}">${escape(entry.title)}</a><span class="project-work-facts">${stateBadge(workItemState(entry.state))}<span class="meta">${entry.list ? `From ${escape(entry.list)}, ${timeAgo(entry.startedAt)}` : `Started ${timeAgo(entry.startedAt)} by ${escape(entry.startedBy)}`}</span>${entry.agent ? `<span class="meta">${escape(agentName(entry.agent))}</span>` : ''}${repository}${url ? `<a class="meta" href="${escape(url)}" target="_blank" rel="noopener noreferrer">Pull request</a>` : ''}</span></li>`;
}

const waitsForAPerson = entry => ['needs_human', 'awaiting_review', 'stale'].includes(entry.state);

function workLists(work, namesRepository) {
  const rows = entries => `<ul class="project-work">${entries.map(entry => workRow(entry, namesRepository)).join('')}</ul>`;
  const waiting = work.filter(waitsForAPerson);
  const rest = work.filter(entry => !waitsForAPerson(entry));
  if (!waiting.length || !rest.length) return work.length ? rows(work) : '';
  return `<h3 class="overline">Waits for a person</h3>${rows(waiting)}<h3 class="overline">Newest</h3>${rows(rest)}`;
}

function workSection({ project, work, waitingShown = false, started, workError, audience = null }) {
  const older = started - work.length;
  const note = workError ? `<p class="meta">${escape(workError)}</p>` : older > 0 && work.length ? `<p class="meta">${escape(plural(older, 'more Work Item belongs', 'more Work Items belong'))} to this project: ${waitingShown ? 'older work that waits for nobody' : 'older work'}, or work of Teams you are not in.</p>` : '';
  const empty = started ? '' : '<p class="meta">Nothing yet.</p>';
  const hidden = started && !work.length && !workError ? '<p class="meta">The work of this project is done by Teams you are not in.</p>' : '';
  const tell = work.length ? button({ label: 'Write an update', icon: 'file', size: 'sm', action: 'project-update' }) : '';
  return section({ id: 'project-work', title: 'Work', count: started || undefined, actions: tell, body: `${workAudience(audience)}${workLists(work, project.targets.length > 1)}${empty}${hidden}${note}` });
}

function removal(links) {
  const lists = (links?.lists ?? []).filter(list => list.state !== 'waiting');
  if (!lists.length) return button({ label: 'Remove project', variant: 'danger-ghost', size: 'sm', action: 'project-remove' });
  const names = lists.map(list => list.name).join(', ');
  return `<p class="meta">${escape(links.manage ? `To remove this project, take ${names} off first: a task you assign there starts an agent here.` : `To remove this project, ask ${administrator()} to take ${names} off first: a task assigned there starts an agent here.`)}</p>`;
}

function details(project, mayEdit, links) {
  const facts = dl([
    ['Budget', escape(project.budgetUsd === null ? 'What the Team allows' : `At most ${money(project.budgetUsd)} for one attempt`)],
    ['Last changed', `${timeAgo(project.updatedAt)} by ${escape(project.updatedBy)}`],
  ], { rows: true });
  return card({ id: 'project-details', title: 'Details', body: `${facts}${mayEdit && !project.isDefault ? removal(links) : ''}` });
}

/** One project: what to do next, what every agent gets, its files and the work started from it, and beside them its code, Lists, Team and budget. */
export function projectDetail({ detail, links = null, notices = null, coordination = null, order = null, ordering = '', error = '', uploading = false, mayStart = false, busy = '', busySince = 0 }) {
  if (error) return callout({ tone: 'danger', title: 'Could not read this project', body: `<p>${escape(error)} <a href="#projects">All projects</a></p>` });
  if (!detail) return skeleton({ rows: 4, variant: 'text' });
  const { project, mayEdit, gives } = detail;
  const files = section({ id: 'project-files', title: 'Files', count: project.files.length || undefined, description: 'Every agent gets them as evidence, not as instructions.', body: `<div id="project-files-body">${projectFiles(project, { mayEdit, uploading })}</div>` });
  const goal = project.goal ? `<p data-private class="project-goal">${escape(project.goal)}</p>` : '';
  return `<div class="project"><div class="project-main">${nextCard({ detail, links, mayStart }, busy, busySince)}${goal}${givesSection(project, gives, mayEdit, links)}${files}${workSection(detail)}${taskOrderSection(order, ordering)}${coordinationSection(coordination)}</div><aside class="project-side" aria-label="Project details">${linksCard(project, links, mayEdit)}${permissionCard({ ...detail, notices })}${details(project, mayEdit, links)}</aside></div>`;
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

function projectAgent({ values, agents = null }) {
  const offered = agents?.[values.team];
  if (!offered) return agents ? '' : values.agents.map(key => `<input type="hidden" name="agent" value="${escape(key)}">`).join('');
  const amount = parseAmount(values.budget);
  return agentPicker({ id: 'project-agent', agents: offered, chosen: values.agents, budgetUsd: amount >= 0.01 ? amount : null, hint: 'Does the work of this project. When you start work, you can still choose another.', scope: 'That holds for every task of this project, also from its Lists.' });
}

/** The choice of Team on the project form, once Ploeg said which Teams the person has, and of its agents where that Team offers more than its own. */
export function projectTeams({ values, teams = null, agents = null }) {
  const known = teams ?? [];
  const names = values.team && !known.includes(values.team) ? [...known, values.team] : known;
  return `<label class="field-label" for="project-team">Team</label><select id="project-team" name="team"><option value="">Choose at each start</option>${names.map(team => `<option value="${escape(team)}"${team === values.team ? ' selected' : ''}>${escape(team)}</option>`).join('')}</select>${projectAgent({ values, agents })}`;
}

/** The sheet that changes what people wrote on a project, its Team, its agents and its budget. `model` is `{ values, project, teams, agents, restored, demo }`. */
export function projectForm(model) {
  const { values, project, restored = false, demo = false } = model;
  const own = project.isDefault;
  const kept = restored ? callout({ tone: 'neutral', icon: 'info', title: 'Your unsaved text is back', actions: button({ label: 'Start over', size: 'sm', action: 'project-discard' }) }) : '';
  return `<form data-form="project" class="sheet project-form" novalidate><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">Edit project</h2></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body">${demo ? demoNote('What you change here stays in this demo') : ''}${kept}
    <div class="field"><label class="field-label" for="project-name">Name</label><input id="project-name" name="name" maxlength="80" required autocomplete="off" value="${escape(values.name)}"${own ? ' readonly' : ''} aria-describedby="${own ? 'project-name-hint ' : ''}project-name-error">${own ? '<p class="field-hint" id="project-name-hint">Own work is where everything without a Client belongs, so it keeps its name.</p>' : ''}<p class="field-error" id="project-name-error" data-error-for="project-name" hidden></p></div>
    <div class="field"><label class="field-label" for="project-goal">Goal</label><textarea id="project-goal" name="goal" rows="2" maxlength="500" placeholder="Who is better off when this works, and how do you notice?">${escape(values.goal)}</textarea></div>
    <div class="field"><label class="field-label" for="project-brief">What should every agent know?</label><textarea id="project-brief" name="brief" rows="10" maxlength="10000" aria-describedby="project-brief-hint" placeholder="${escape('- What this is and who uses it\n- What must never happen\n- How you like changes made')}">${escape(values.brief)}</textarea><p class="field-hint" id="project-brief-hint">Agents read this with every task started here. Never write a password or key in it. What holds for one repository belongs in its AGENTS.md. Work already started keeps the text it started with.</p></div>
    ${deliveryFields(values.delivery)}
    <div class="field" id="project-teams">${projectTeams(model)}</div>
    <div class="field"><label class="field-label" for="project-budget">Budget for one attempt</label>${budgetInput({ id: 'project-budget', name: 'budget', value: values.budget, required: false, attrs: 'aria-describedby="project-budget-hint project-budget-error"' })}<p class="field-hint" id="project-budget-hint">Optional. It can only lower what the Team may spend.</p><p class="field-error" id="project-budget-error" data-error-for="project-budget" hidden></p></div></div>
    <div id="project-failure" role="alert"></div>
    <footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: 'Save', type: 'submit', variant: 'primary', id: 'project-submit' })}</footer></form>`;
}

/** Why the project was not saved, above the buttons. A colleague's change comes with what to do about it. */
export function projectFailure({ code, message }) {
  return callout({ tone: 'danger', title: 'Not saved', body: `<p>${escape(message)} Your text is still here.</p>`, actions: code === 'project_changed' ? button({ label: 'Load their version', size: 'sm', action: 'project-discard' }) : '' });
}
