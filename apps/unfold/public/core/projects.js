import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { markdown } from './markdown.js';
import { amountText, money, parseAmount, plural } from './format.js';
import { workItemState } from './states.js';
import { budgetInput, button, callout, card, demoNote, disclosure, dl, emptyState, iconButton, section, skeleton, stateBadge, timeAgo } from './ui.js';
import { contextAccept, contextSize } from '../ploeg.js';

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

function projectRow(project, repositories) {
  const facts = projectFacts(project, repositories).map(fact => `<li>${escape(fact)}</li>`).join('');
  return `<li><a class="card project-row" href="#projects/${escape(project.id)}"><span class="project-row-name">${escape(project.name)}</span><span class="project-row-goal">${escape(project.goal || (project.isDefault ? 'Work without a Client.' : 'No goal yet.'))}</span><ul class="project-row-facts">${facts}</ul></a></li>`;
}

const emptyProjects = mayEdit => emptyState({ icon: 'folder', title: 'Write it once, for every agent', body: `<p>A project holds what you would otherwise explain each time: its goal, how you work, its repositories and its files. Work you start from it gets all of that.</p>${mayEdit ? '' : '<p>An operator or administrator adds the first one.</p>'}`, actions: mayEdit ? button({ label: 'New project', icon: 'plus', variant: 'primary', action: 'project-new' }) : '' });

/** The project list: a row per project with its goal and what it sets, grouped by Tenant when the person reaches more than one. */
export function projectList({ tenants, repositories = null, error = '' }) {
  if (error) return callout({ tone: 'danger', title: 'Could not read the projects', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'projects-reload' }) });
  if (!tenants) return skeleton({ rows: 3 });
  const held = tenants.filter(tenant => tenant.projects.length);
  if (!held.length) return emptyProjects(tenants.some(tenant => tenant.mayEdit));
  const rows = tenant => `<ul class="project-list">${tenant.projects.map(project => projectRow(project, repositories)).join('')}</ul>`;
  return held.length === 1 ? rows(held[0]) : held.map(tenant => section({ id: `projects-${tenant.tenant}`, title: tenant.tenant, count: tenant.projects.length, body: rows(tenant) })).join('');
}

function givesSection(project, gives, mayEdit) {
  if (!gives) return section({ id: 'project-gives', title: 'What every agent gets', body: `<p class="meta">Nothing yet. ${mayEdit ? 'Write a brief and Unfold adds it to all work started here.' : 'An operator writes the brief.'}</p>${mayEdit ? button({ label: 'Write the brief', icon: 'plus', size: 'sm', action: 'project-edit' }) : ''}` });
  const brief = project.brief ? `<div data-private class="prose project-brief">${markdown(project.brief)}</div>` : '<p class="meta">Only the goal: there is no brief yet.</p>';
  return section({ id: 'project-gives', title: 'What every agent gets', description: 'Unfold adds this after the task you write. Where the two disagree, the task wins.', body: `${brief}${disclosure({ summary: 'The exact text agents read', body: `<pre data-private class="project-exact">${escape(gives)}</pre>`, plain: true })}` });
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

function workRow(entry) {
  const url = safeUrl(entry.pullRequestUrl);
  return `<li class="project-work-row"><a class="project-work-title" href="#work/${escape(entry.id)}">${escape(entry.title)}</a><span class="project-work-facts">${stateBadge(workItemState(entry.state))}<span class="meta">Started ${timeAgo(entry.startedAt)} by ${escape(entry.startedBy)}</span>${url ? `<a class="meta" href="${escape(url)}" target="_blank" rel="noopener noreferrer">Pull request</a>` : ''}</span></li>`;
}

function workSection({ work, started, workError }) {
  const older = started - work.length;
  const note = workError ? `<p class="meta">${escape(workError)}</p>` : older > 0 && work.length ? `<p class="meta">${escape(plural(older, 'more Work Item was', 'more Work Items were'))} started here: older work, or work of Teams you are not in.</p>` : '';
  const empty = started ? '' : '<p class="meta">Nothing yet. Work you start from this project shows here.</p>';
  const hidden = started && !work.length && !workError ? '<p class="meta">Work was started here by Teams you are not in.</p>' : '';
  return section({ id: 'project-work', title: 'Work started here', count: started || undefined, body: `${work.length ? `<ul class="project-work">${work.map(workRow).join('')}</ul>` : ''}${empty}${hidden}${note}` });
}

function targetsMarkup(project, repositories) {
  if (!project.targets.length) return 'Any ready repository';
  return `<ul class="project-targets">${project.targets.map(key => { const facts = targetFacts(key, repositories); return `<li>${escape(facts.name)}${facts.reason ? ` <span class="meta">${escape(facts.reason)}</span>` : ''}</li>`; }).join('')}</ul>`;
}

function details(project, repositories, mayEdit) {
  const facts = dl([
    ['Repositories', targetsMarkup(project, repositories)],
    ['Team', escape(project.team || 'Chosen at each start')],
    ['Budget', escape(project.budgetUsd === null ? 'What the Team allows' : `At most ${money(project.budgetUsd)} for one attempt`)],
    ['Last changed', `${timeAgo(project.updatedAt)} by ${escape(project.updatedBy)}`],
  ], { rows: true });
  return card({ id: 'project-details', title: 'Details', body: `${facts}${mayEdit && !project.isDefault ? button({ label: 'Remove project', variant: 'danger-ghost', size: 'sm', action: 'project-remove' }) : ''}` });
}

/** One project: what every agent gets, its files, the work started from it, and beside them its repositories, Team and budget. */
export function projectDetail({ detail, repositories = null, error = '', uploading = false }) {
  if (error) return callout({ tone: 'danger', title: 'Could not read this project', body: `<p>${escape(error)} <a href="#projects">All projects</a></p>` });
  if (!detail) return skeleton({ rows: 4, variant: 'text' });
  const { project, mayEdit, gives } = detail;
  const files = section({ id: 'project-files', title: 'Files', count: project.files.length || undefined, description: 'Every agent gets them as evidence, not as instructions.', body: `<div id="project-files-body">${projectFiles(project, { mayEdit, uploading })}</div>` });
  const goal = project.goal ? `<p data-private class="project-goal">${escape(project.goal)}</p>` : '';
  return `<div class="project"><div class="project-main">${goal}${givesSection(project, gives, mayEdit)}${files}${workSection(detail)}</div><aside class="project-side" aria-label="Project details">${details(project, repositories, mayEdit)}</aside></div>`;
}

/** What the project form shows for a project, or for a new one: every field as the text a person edits. */
export function projectValues(project) {
  return { name: project?.name ?? '', goal: project?.goal ?? '', brief: project?.brief ?? '', targets: [...(project?.targets ?? [])], team: project?.team ?? '', budget: project?.budgetUsd === null || project?.budgetUsd === undefined ? '' : amountText(project.budgetUsd), tenant: project?.tenant ?? '' };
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
export function projectBody(values, { project, tenant = '' } = {}) {
  return {
    name: values.name.trim(), goal: values.goal.trim(), brief: values.brief.trim(), targets: values.targets, team: values.team, budgetUsd: values.budget.trim() ? parseAmount(values.budget) : null,
    ...(project ? { updatedAt: project.updatedAt } : tenant ? { tenant } : {}),
  };
}

function targetChoices(values, repositories) {
  if (!repositories) return '<p class="field-hint">Reading Ploeg’s repositories…</p>';
  const listed = repositories.map(repository => repository.key);
  const keys = [...listed, ...values.targets.filter(key => !listed.includes(key))];
  if (!keys.length) return '<p class="field-hint">Ploeg lists no repository yet. <a href="#settings/connections">Open Connections</a></p>';
  return `<div class="project-choices">${keys.map(key => { const facts = targetFacts(key, repositories); return `<label class="project-choice"><input type="checkbox" name="targets" value="${escape(key)}"${values.targets.includes(key) ? ' checked' : ''}><span>${escape(facts.name)}${facts.reason ? ` <span class="meta">${escape(facts.reason)}</span>` : ''}</span></label>`; }).join('')}</div>`;
}

/** The part of the project form that Ploeg fills: its repositories and the person's Teams. */
export function projectChoices({ values, repositories = null, teams = null }) {
  const known = teams ?? [];
  const names = values.team && !known.includes(values.team) ? [...known, values.team] : known;
  return `<fieldset class="field project-fieldset" aria-describedby="project-targets-hint"><legend class="field-label">Repositories</legend>${targetChoices(values, repositories)}<p class="field-hint" id="project-targets-hint">Choose none to allow any ready repository. This grants no access.</p></fieldset>
    <div class="field"><label class="field-label" for="project-team">Default Team</label><select id="project-team" name="team"><option value="">Choose at each start</option>${names.map(team => `<option value="${escape(team)}"${team === values.team ? ' selected' : ''}>${escape(team)}</option>`).join('')}</select></div>`;
}

/**
 * The sheet that makes or changes a project. `model` is `{ values, project, tenants, repositories, teams, restored }`:
 * without a `project` it makes a new one, and asks for the Tenant only when the person may add to more than one.
 */
export function projectForm(model) {
  const { values, project, tenants = [], restored = false, demo = false } = model;
  const own = Boolean(project?.isDefault);
  const tenant = !project && tenants.length > 1 ? `<div class="field"><label class="field-label" for="project-tenant">Tenant</label><select id="project-tenant" name="tenant">${tenants.map(name => `<option value="${escape(name)}"${name === values.tenant ? ' selected' : ''}>${escape(name)}</option>`).join('')}</select></div>` : '';
  const kept = restored ? callout({ tone: 'neutral', icon: 'info', title: 'Your unsaved text is back', actions: button({ label: 'Start over', size: 'sm', action: 'project-discard' }) }) : '';
  return `<form data-form="project" class="sheet project-form" novalidate><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">${project ? 'Edit project' : 'New project'}</h2></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body">${demo ? demoNote('A project you make here stays in this demo') : ''}${kept}
    <div class="field"><label class="field-label" for="project-name">Name</label><input id="project-name" name="name" maxlength="80" required autocomplete="off" value="${escape(values.name)}"${own ? ' readonly' : ''} aria-describedby="${own ? 'project-name-hint ' : ''}project-name-error">${own ? '<p class="field-hint" id="project-name-hint">Own work is where everything without a Client belongs, so it keeps its name.</p>' : ''}<p class="field-error" id="project-name-error" data-error-for="project-name" hidden></p></div>
    ${tenant}
    <div class="field"><label class="field-label" for="project-goal">Goal</label><textarea id="project-goal" name="goal" rows="2" maxlength="500" placeholder="Who is better off when this works, and how do you notice?">${escape(values.goal)}</textarea></div>
    <div class="field"><label class="field-label" for="project-brief">What should every agent know?</label><textarea id="project-brief" name="brief" rows="10" maxlength="10000" aria-describedby="project-brief-hint" placeholder="${escape('- What this is and who uses it\n- What must never happen\n- How you like changes made')}">${escape(values.brief)}</textarea><p class="field-hint" id="project-brief-hint">Agents read this with every task started here. Never write a password or key in it. What holds for one repository belongs in its AGENTS.md.${project ? ' Work already started keeps the text it started with.' : ''}</p></div>
    <div class="project-choices-body" id="project-choices">${projectChoices(model)}</div>
    <div class="field"><label class="field-label" for="project-budget">Budget for one attempt</label>${budgetInput({ id: 'project-budget', name: 'budget', value: values.budget, required: false, attrs: 'aria-describedby="project-budget-hint project-budget-error"' })}<p class="field-hint" id="project-budget-hint">Optional. It can only lower what the Team may spend.</p><p class="field-error" id="project-budget-error" data-error-for="project-budget" hidden></p></div>
    ${project ? '' : '<p class="field-hint">Add files on the project page after saving.</p>'}</div>
    <div id="project-failure" role="alert"></div>
    <footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: project ? 'Save' : 'Create project', type: 'submit', variant: 'primary', id: 'project-submit' })}</footer></form>`;
}

/** Why the project was not saved, above the buttons. A colleague's change comes with what to do about it. */
export function projectFailure({ code, message }) {
  return callout({ tone: 'danger', title: 'Not saved', body: `<p>${escape(message)} Your text is still here.</p>`, actions: code === 'project_changed' ? button({ label: 'Load their version', size: 'sm', action: 'project-discard' }) : '' });
}
