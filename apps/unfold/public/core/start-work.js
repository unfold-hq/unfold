import { escape } from './dom.js';
import { button, callout, demoNote, disclosure, iconButton, skeleton } from './ui.js';
import { money, plural } from './format.js';
import { icon } from './icons.js';
import { spendCapLine } from './spend-cap.js';
import { preparedStartNote } from './prepared-start.js';
import { briefCheck } from './linked-handoff.js';
import { agentPicker, buildersBody, offeredBuilders } from './agent-picker.js';
import { buildersOf } from './agents.js';
import { ownComputer, ownComputerStep } from './own-computer-rules.js';
import { buildsAlone, chosenSteps, startSteps } from './start-steps.js';
import { contextAccept, contextSize } from '../ploeg.js';

const titleMax = 100;

/** The title a brief suggests: its first line without Markdown marks or a final full stop, cut between words at 100 characters. */
export function titleFrom(brief) {
  const line = String(brief ?? '').split('\n').map(entry => entry.replace(/^\s*(?:#+|[-*>]|\d+[.)])\s+/, '').trim()).find(Boolean) ?? '';
  const plain = line.replace(/[.:]+$/, '');
  if (plain.length <= titleMax) return plain;
  const cut = plain.slice(0, titleMax + 1);
  const space = cut.lastIndexOf(' ');
  return cut.slice(0, space > 0 ? space : titleMax).trim();
}

/** The project the draft starts from, or null: the person chose none, or it is gone. Until they choose, that is the only project there is. */
export function chosenProject(options, draft = {}) {
  const projects = options?.projects ?? [];
  if (draft.project === null) return projects.length === 1 ? projects[0] : null;
  return projects.find(project => project.id === draft.project) ?? null;
}

const offeredTargets = (options, project) => (options?.targets ?? []).filter(target => !project || project.targets.includes(target.key));

const aboutRepository = (targets, { repository, baseBranch }) => {
  const same = targets.filter(target => target.repository === repository);
  return same.find(target => target.baseBranch === baseBranch) ?? same[0];
};

const holdsUnfold = target => /(?:^|\/)unfold$/i.test(target.repository);

/**
 * The Team and repository the form shows: the ones picked, else the project's Team, else the ones used last, else the
 * first; empty when there is none. A project leaves only its own repositories. Work on a page of Unfold itself
 * (`ofUnfold`) takes the repository named after it, and work about one repository (`repository`, with its `baseBranch`)
 * takes that one, and none when it is not offered: another one would send an agent into code that has nothing to do
 * with it.
 */
export function chosenWhere(options, draft = {}, remembered = {}) {
  const wanted = (ids, ...choices) => choices.find(id => id && ids.includes(id)) ?? '';
  const project = chosenProject(options, draft);
  const teams = (options?.teams ?? []).map(team => team.id);
  const targets = offeredTargets(options, project);
  const usual = draft.repository ? aboutRepository(targets, draft) : draft.ofUnfold ? targets.find(holdsUnfold) : targets[0];
  return {
    team: wanted(teams, draft.team, project?.team, remembered.team, teams[0]),
    target: wanted(targets.map(target => target.key), draft.target, draft.repository ? '' : remembered.target, usual?.key),
  };
}

/**
 * The agents that build the work, by key: the ones the person chose, or while `draft.agents` is null the ones the project
 * names for its own Team. `''` stands for the Team's own, and is what is left when the Team does not offer the chosen one, or when one of the
 * person's own agents builds it (`steps`).
 */
export function chosenBuilders(team, draft = {}, project = null, steps = []) {
  if (buildsAlone(team, steps)) return [''];
  return offeredBuilders(team?.agents, draft.agents ?? (project && team?.id === project.team ? buildersOf(project) : ['']));
}

/**
 * Which harnesses build a draft and which agents do its steps: the ones the person chose, or else the ones that stand
 * there for the project. An agent on a step that changes code goes before other harnesses, unless several of them build
 * the task. `overrules` says that agents stand on the steps, so that a start also says when nobody does one.
 * `computerStep` is the step that may run on the person's own computer, and `runsOn` whether they chose that.
 */
export function chosenWorkers(options, draft, where, project) {
  const team = options?.teams.find(entry => entry.id === where.team);
  const standing = (project ?? options)?.standing?.[where.team] ?? [];
  const picked = chosenBuilders(team, draft, project), several = picked.length > 1;
  const writes = role => team?.steps?.some(step => step.role === role && step.writes);
  const usual = standing.filter(({ role }) => !(several && writes(role)));
  const chosen = { steps: { ...Object.fromEntries(usual.map(({ role, agent }) => [role, agent])), ...draft.steps } };
  const steps = chosenSteps(team, options?.agents, chosen, where.target, (draft.agents?.length ?? 0) > 1);
  const builders = chosenBuilders(team, draft, project, steps);
  const step = ownComputerStep(team, { builders, steps, agents: options?.agents });
  return { builders, steps: builders.length > 1 ? chosenSteps(team, options?.agents, chosen, where.target, true) : steps, overrules: standing.length > 0, computerStep: step, runsOn: step && draft.runsOn === ownComputer ? ownComputer : '' };
}

/** What a draft is sent as. Work without a project says nothing about one, and neither does work that leaves the agent to the Team. With `overrules` it names the steps nobody does too, so that no agent that stands there comes along. Work an AI client prepared names what it was prepared as. */
export function startBody(draft, where, project, builders = [''], steps = [], overrules = false, runsOn = '') {
  const { agent, versions } = buildersBody(builders);
  return { team: where.team, target: where.target, ...(agent ? { agent } : {}), ...(versions.length ? { versions } : {}), ...(steps.length || overrules ? { steps } : {}), ...(runsOn ? { runsOn } : {}), title: draft.title.trim(), brief: draft.brief.trim(), ...(project ? { project: project.id, projectRevision: project.revision } : {}), ...(draft.prepared ? { prepared: draft.prepared.id } : {}) };
}

/** The request a draft is sent as: the same id while nothing in it changed, so a retry never starts the work twice, and a new one after an edit. */
export function requestFor(previous, body, make) {
  const signature = JSON.stringify([body.team, body.target, body.title, body.brief, body.project, body.projectRevision, body.agent, body.versions, body.steps, body.runsOn]);
  return previous?.signature === signature ? previous : { signature, id: make() };
}

/** The names of the files Ploeg stored after the first Run had started, which that Run therefore does not have. */
export function lateFiles(stored, runs) {
  const started = (runs ?? []).map(run => Date.parse(run.startedAt ?? '')).filter(Number.isFinite);
  if (!started.length) return [];
  const first = Math.min(...started);
  return stored.filter(file => Date.parse(file.addedAt) > first).map(file => file.name);
}

/** What a person reads after starting work: that Ploeg queued it or that it waits for their computer (`yours`), each other agent that builds it too or could not start, and each file the first Run does not have, with why. */
export function startedNotice({ id, team, yours = false, versions = [], failed = [], late = [] }) {
  const begun = versions.filter(version => version.workItem), refused = versions.filter(version => !version.workItem);
  const parts = [yours ? `Work Item ${id} waits for your computer.` : `Ploeg queued Work Item ${id} for ${team}.`];
  if (begun.length) parts.push(`${begun.map(version => `${version.name} builds it too, as Work Item ${version.workItem.id}`).join('. ')}.`);
  parts.push(...refused.map(version => `${version.name} did not start: ${version.error}`));
  if (failed.length) parts.push(`${failed.map(file => `${file.name} was not added: ${file.message}`).join(' ')} Add it again under Context.`);
  if (late.length) parts.push(`A Run had already started before ${late.join(', ')} arrived. The next Run gets ${late.length === 1 ? 'it' : 'them'}.`);
  return { text: parts.join(' '), problem: failed.length > 0 || refused.length > 0 };
}

function whereMarkup(options, chosen, team, project) {
  const teams = options.teams.map(team => `<option value="${escape(team.id)}"${team.id === chosen.team ? ' selected' : ''}>${escape(team.id)}</option>`).join('');
  const none = chosen.target ? '' : '<option value="" selected disabled>Choose a repository</option>';
  const hint = chosen.target ? '' : '<p class="field-hint" id="start-work-target-hint">You marked a page of Unfold itself. Choose the repository that holds its code.</p><p class="field-error" data-error-for="start-work-target" hidden></p>';
  const targets = offeredTargets(options, project).map(target => `<option value="${escape(target.key)}"${target.key === chosen.target ? ' selected' : ''}>${escape(target.repository)}</option>`).join('');
  return `<div class="linked-start-where"><div class="field"><label class="field-label" for="start-work-team">Team</label><select id="start-work-team" name="team" required aria-describedby="start-work-team-facts">${teams}</select></div><div class="field"><label class="field-label" for="start-work-target">Repository</label><select id="start-work-target" name="target" required${hint && ' aria-describedby="start-work-target-hint"'}>${none}${targets}</select>${hint}</div></div><p class="field-hint" id="start-work-team-facts">${escape(`${team.roles.length ? `${team.id}: ${team.roles.join(', ')}. ` : ''}${spendCapLine(team.spendCap, { demo: options.demo })}.`)}</p>`;
}

function agentMarkup({ agents }, builders, project) {
  const picker = agentPicker({ id: 'start-work-agent', agents, chosen: builders, budgetUsd: project?.budgetUsd ?? null, hint: 'The program that does the work. The model, the budget and the rules stay the same.' });
  return picker && `<div class="field">${picker}</div>`;
}

function computerMarkup(step, runsOn) {
  if (!step) return '';
  return `<div class="field"><label class="project-check"><input type="checkbox" id="start-work-computer" aria-describedby="start-work-computer-hint"${runsOn ? ' checked' : ''}><span>${escape(`Run ${step.name} on my own computer`)}</span></label><p class="field-hint" id="start-work-computer-hint">The same agent and model, in closed containers in Docker. It can do nothing there that it cannot do on the cluster. You start it in your cockpit.</p></div>`;
}

function given(brief, target, files, project) {
  const facts = [
    String(brief).trim() ? { ok: true, text: 'Your text and its title' } : { ok: null, text: 'Your text, once you write it' },
    ...(project?.gives ? [{ ok: true, text: `What ${project.name} says, after your text` }] : []),
    ...(project?.files.length ? [{ ok: true, text: `From ${project.name}: ${project.files.map(file => file.name).join(', ')}` }] : []),
    { ok: true, text: `${target.repository}${target.baseBranch ? ` at ${target.baseBranch}` : ''}, with its own AGENTS.md` },
    files.length ? { ok: true, text: `${plural(files.length, 'file')} you added, as evidence and not as instructions` } : { ok: null, text: project?.files.length ? 'No files of your own' : 'No files' },
  ];
  return `<ul class="sheet-facts">${facts.map(fact => `<li data-ok="${fact.ok === null ? 'unknown' : fact.ok}"><span class="sheet-fact-mark" aria-hidden="true">${icon(fact.ok ? 'check' : 'help-circle')}</span><span>${escape(fact.text)}</span></li>`).join('')}</ul>${project?.gives ? disclosure({ summary: `What ${project.name} adds, word for word`, body: `<pre data-private class="project-exact">${escape(project.gives)}</pre>`, plain: true }) : ''}<p class="field-hint">${escape('Nothing else: not your other work, and not what you discussed elsewhere.')}</p>`;
}

const next = {
  one: 'Ploeg queues it and starts a Run when a worker is free. It ends in a pull request for your review. Nothing merges without you.',
  several: 'Ploeg queues it for every harness and starts each when a worker is free. Each ends in a pull request of its own for your review, and one page shows them side by side. Nothing merges without you.',
  yours: 'It waits until you press Run here in your cockpit, or type /unfold:work in Claude Code. The other steps run on the cluster. It ends in a pull request for your review. Nothing merges without you.',
};

function terms(files, project, builders, runsOn) {
  const count = builders.length;
  const rows = [
    ...(project && project.budgetUsd !== null ? [['Budget', `At most ${money(project.budgetUsd)} for one attempt${count > 1 ? ' of each harness' : ''}, as ${project.name} sets it.`]] : []),
    ['Next', next[count > 1 ? 'several' : runsOn ? 'yours' : 'one']],
    ...(files.length || project?.files.length ? [['Files', 'Unfold sends them right after Ploeg queues the work. A Run that starts sooner works without them, and Unfold tells you.']] : []),
  ];
  return `<dl class="sheet-terms">${rows.map(([term, value]) => `<dt>${escape(term)}</dt><dd>${escape(value)}</dd>`).join('')}</dl>`;
}

/** Whether the person still has to say in which repository the work starts: only work about a page of Unfold or about one repository asks, and only when there is one to choose. */
export function asksRepository(options, draft, remembered = {}) {
  return Boolean(options && (draft.ofUnfold || draft.repository) && !chosenWhere(options, draft, remembered).target && offeredTargets(options, chosenProject(options, draft)).length);
}

/** The part of the form that depends on the Teams, the repositories and the draft: where it runs, what the agents get and what happens next. */
export function startWorkFacts({ options, error = '', draft, remembered = {} }) {
  if (error) return callout({ tone: 'danger', title: 'Could not ask Ploeg', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'start-work-retry' }) });
  if (!options) return skeleton({ rows: 3 });
  const project = chosenProject(options, draft);
  if (project && options.targets.length && !project.targets.length) return callout({ tone: 'neutral', title: 'No ready repository', body: `<p>${escape(`No repository of ${project.name} is ready for agents yet.`)} <a href="#projects/${escape(project.id)}">See what is missing</a></p>` });
  const chosen = chosenWhere(options, draft, remembered);
  const team = options.teams.find(entry => entry.id === chosen.team);
  const target = options.targets.find(entry => entry.key === chosen.target);
  const asks = asksRepository(options, draft, remembered);
  if (!team || (!target && !asks)) return callout({ tone: 'neutral', title: 'Nothing to start work in', body: `<p>${escape(options.message)} <a href="#projects/new">Make a project</a></p>` });
  const { builders, steps, computerStep, runsOn } = chosenWorkers(options, draft, chosen, project);
  const usual = project ?? options;
  const where = `<div class="field">${whereMarkup(options, chosen, team, project)}</div>${startSteps({ team, agents: options.agents, chosen: steps, target: chosen.target, builders, standing: usual?.standing?.[team?.id], trying: usual?.trying?.[team?.id] })}${buildsAlone(team, steps) ? '' : agentMarkup(team, builders, project)}${computerMarkup(computerStep, runsOn)}`;
  if (asks) return where;
  return `${where}<section class="sheet-section" aria-labelledby="start-work-gets"><h3 class="sheet-label" id="start-work-gets">What the agents get</h3>${given(draft.brief, target, draft.files, project)}</section><section class="sheet-section" aria-labelledby="start-work-next"><h3 class="sheet-label" id="start-work-next">What happens</h3>${terms(draft.files, project, builders, runsOn)}</section>`;
}

/** The choice of a project the work starts from. Until the projects are read it shows only that it reads them. */
export function startWorkProject({ options, draft }) {
  const projects = options?.projects ?? [];
  const choices = options ? [['', 'No project'], ...projects.map(project => [project.id, project.name])] : [['', 'Reading projects…']];
  const chosen = chosenProject(options, draft)?.id ?? '';
  const hint = options && !projects.length ? 'You have no project yet. <a href="#projects/new">Make one</a>' : 'Its brief, files and budget go along with your text.';
  return `<div class="field"><label class="field-label" for="start-work-project-choice">Project</label><select id="start-work-project-choice" name="project" aria-describedby="start-work-project-hint"${options ? '' : ' disabled'}>${choices.map(([id, name]) => `<option value="${escape(id)}"${id === chosen ? ' selected' : ''}>${escape(name)}</option>`).join('')}</select><p class="field-hint" id="start-work-project-hint">${hint}</p></div>`;
}

/** Whether a file is a picture the sheet can show, so the person sees which one goes along. */
export const isPicture = file => /^image\/(png|jpeg|webp|gif)$/.test(file.type ?? '');

/** The files added to the draft, each with a button that takes it out again. A picture has a canvas that names its place in the list, for the view to draw. */
export function startWorkFiles(files) {
  if (!files.length) return '';
  return `<ul class="start-work-files">${files.map((file, index) => `<li>${isPicture(file) ? `<div class="start-work-picture"><canvas role="img" aria-label="${escape(file.name)}" data-picture="${index}" hidden></canvas></div>` : ''}${icon('file')}<span class="start-work-file-name">${escape(file.name)}</span><span class="meta">${escape(contextSize(file.size))}</span>${iconButton({ icon: 'x', label: `Remove ${file.name}`, size: 'xs', action: 'start-work-file-remove', data: { index: String(index) } })}</li>`).join('')}</ul>`;
}

/** The live check under the text: its length and whether it says when the work is done. */
export function startWorkCheck(brief) { return briefCheck(brief, { action: 'start-work-done-when' }); }

/**
 * The Start work sheet: one text field, a title taken from it, files, then the Team, the repository, what the agents
 * get and what happens. `model` is `{ options, error, draft, remembered, demo }`.
 */
export function startWorkMarkup(model) {
  const { draft, demo = false } = model;
  return `<form data-form="start-work" class="sheet start-work" novalidate><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">Start work</h2></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body">${demo ? demoNote('No agents run in the demo, so nothing starts and nothing is spent') : ''}${draft.prepared ? preparedStartNote(draft.prepared) : ''}<div id="start-work-project">${startWorkProject(model)}</div>
    <div class="field"><label class="field-label" for="start-work-brief">What should be done?</label><textarea id="start-work-brief" name="brief" rows="7" maxlength="20000" required aria-describedby="start-work-brief-check start-work-brief-error" placeholder="${escape('Show customers when their order arrives.\n\nDone when:\n- the order page names the day and the time')}">${escape(draft.brief)}</textarea><div class="linked-start-check" id="start-work-brief-check" aria-live="polite">${startWorkCheck(draft.brief)}</div><p class="field-error" id="start-work-brief-error" data-error-for="start-work-brief" hidden></p></div>
    <div class="field"><label class="field-label" for="start-work-title">Title</label><input id="start-work-title" name="title" maxlength="200" required autocomplete="off" value="${escape(draft.title)}" aria-describedby="start-work-title-hint start-work-title-error"><p class="field-hint" id="start-work-title-hint">Follows your first line until you change it.</p><p class="field-error" id="start-work-title-error" data-error-for="start-work-title" hidden></p></div>
    <div class="field"><label class="field-label" for="start-work-file">Files</label><input id="start-work-file" type="file" multiple accept="${escape(contextAccept)}" aria-describedby="start-work-file-hint start-work-file-error"><p class="field-hint" id="start-work-file-hint">Optional: a specification, a log, a screenshot. At most 20 MiB each.</p><p class="field-error" id="start-work-file-error" data-error-for="start-work-file" hidden></p><div id="start-work-files">${startWorkFiles(draft.files)}</div></div>
    <div class="start-work-facts" id="start-work-facts">${startWorkFacts(model)}</div></div>
    <div id="start-work-failure" role="alert"></div>
    <footer class="dialog-footer">${demo || draft.prepared ? '' : button({ label: 'I’ll do this myself', icon: 'user', variant: 'ghost', action: 'start-work-own', id: 'start-work-own' })}${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: 'Start work', icon: 'send', type: 'submit', variant: 'primary', id: 'start-work-submit' })}</footer></form>`;
}

/** Why Ploeg did not take the work, above the buttons. */
export function startWorkFailure(message) { return callout({ tone: 'danger', title: 'Ploeg did not take the work', body: `<p>${escape(message)} Your text is still here.</p>` }); }
