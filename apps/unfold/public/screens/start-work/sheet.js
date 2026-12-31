import { escape } from '../../core/dom.js';
import { money, plural } from '../../core/format.js';
import { spendCapLine } from '../../core/spend-cap.js';
import { preparedStartNote } from '../../core/prepared-start.js';
import { briefFacts } from '../../core/start-queue.js';
import { buildsAlone } from '../../core/start-steps.js';
import { asksRepository, chosenProject, chosenWhere, chosenWorkers, offeredTargets } from '../../core/start-work.js';
import { button, callout, cluster, columns, demoNote, dialogFrame, disclosure, dl, factChecks, field, iconButton, note, row, rows, section, skeleton, stack, toggle } from '../../components/index.js';
import { contextAccept, contextSize } from '../../core/context-files.js';
import { harnessPicker, stepPickers } from './who.js';

function whereFields(options, chosen, team, project) {
  const targets = offeredTargets(options, project, chosen.team).map(({ key, repository }) => ({ value: key, label: repository }));
  const open = chosen.target ? [] : [{ value: '', label: 'Choose a repository', disabled: true }];
  return columns([
    field({ id: 'start-work-team', label: 'Team', name: 'team', type: 'select', required: true, value: chosen.team, options: options.teams.map(({ id }) => id), hint: `${team.roles.length ? `${team.id}: ${team.roles.join(', ')}. ` : ''}${spendCapLine(team.spendCap, { demo: options.demo })}.` }),
    field({ id: 'start-work-target', label: 'Repository', name: 'target', type: 'select', required: true, value: chosen.target, options: [...open, ...targets], hint: chosen.target ? '' : 'You marked a page of Unfold itself. Choose the repository that holds its code.' }),
  ]);
}

function givenFacts(brief, target, files, project) {
  return [
    String(brief).trim() ? { ok: true, text: 'Your text and its title' } : { ok: null, text: 'Your text, once you write it' },
    ...(project?.gives ? [{ ok: true, text: `What ${project.name} says, after your text` }] : []),
    ...(project?.files.length ? [{ ok: true, text: `From ${project.name}: ${project.files.map(file => file.name).join(', ')}` }] : []),
    { ok: true, text: `${target.repository}${target.baseBranch ? ` at ${target.baseBranch}` : ''}, with its own AGENTS.md` },
    files.length ? { ok: true, text: `${plural(files.length, 'file')} you added, as evidence and not as instructions` } : { ok: null, text: project?.files.length ? 'No files of your own' : 'No files' },
  ];
}

const next = {
  one: 'Ploeg queues it and starts a Run when a worker is free. It ends in a pull request for your review. Nothing merges without you.',
  several: 'Ploeg queues it for every harness and starts each when a worker is free. Each ends in a pull request of its own for your review, and one page shows them side by side. Nothing merges without you.',
  yours: 'It waits until you press Run here in your cockpit, or type /unfold:work in Claude Code. The other steps run on the cluster. It ends in a pull request for your review. Nothing merges without you.',
};

function terms(files, project, builders, runsOn) {
  const count = builders.length;
  return [
    ...(project && project.budgetUsd !== null ? [['Budget', `At most ${money(project.budgetUsd)} for one attempt${count > 1 ? ' of each harness' : ''}, as ${project.name} sets it.`]] : []),
    ['Next', next[count > 1 ? 'several' : runsOn ? 'yours' : 'one']],
    ...(files.length || project?.files.length ? [['Files', 'Unfold sends them right after Ploeg queues the work. A Run that starts sooner works without them, and Unfold tells you.']] : []),
  ];
}

const exact = project => project?.gives ? disclosure({ summary: `What ${project.name} adds, word for word`, body: `<pre data-private>${escape(project.gives)}</pre>`, plain: true }) : '';

/** The part of the form that depends on the Teams, the repositories and the draft: where it runs, what the agents get and what happens next. */
export function startWorkFacts({ options, error = '', draft, remembered = {} }) {
  if (error) return callout({ tone: 'danger', title: 'Could not ask Ploeg', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', size: 'sm', action: 'start-work-retry' }) });
  if (!options) return skeleton({ rows: 3 });
  const project = chosenProject(options, draft);
  if (project && options.targets.length && !project.targets.length) return callout({ title: 'No ready repository', body: `<p>${escape(`No repository of ${project.name} is ready for agents yet.`)} <a href="#projects/${escape(project.id)}">See what is missing</a></p>` });
  const chosen = chosenWhere(options, draft, remembered);
  const team = options.teams.find(entry => entry.id === chosen.team);
  const target = options.targets.find(entry => entry.key === chosen.target);
  const asks = asksRepository(options, draft, remembered);
  if (!team || (!target && !asks)) return callout({ title: 'Nothing to start work in', body: `<p>${escape(options.message)} <a href="#projects/new">Make a project</a></p>` });
  const { builders, steps, computerStep, runsOn } = chosenWorkers(options, draft, chosen, project);
  const usual = (project ?? options)?.standing?.[team.id];
  const trying = (project ?? options)?.trying?.[team.id];
  return stack([
    whereFields(options, chosen, team, project),
    stepPickers({ team, agents: options.agents, chosen: steps, target: chosen.target, builders, standing: usual, trying }),
    buildsAlone(team, steps) ? '' : harnessPicker({ id: 'start-work-agent', agents: team.agents, chosen: builders, budgetUsd: project?.budgetUsd ?? null, hint: 'The program that does the work. The model, the budget and the rules stay the same.' }),
    computerStep ? toggle({ id: 'start-work-computer', label: `Run ${computerStep.name} on my own computer`, checked: Boolean(runsOn), hint: 'The same agent and model, in closed containers in Docker. It can do nothing there that it cannot do on the cluster. You start it in your cockpit.' }) : '',
    asks ? '' : section({ id: 'start-work-gets', title: 'What the agents get', level: 3, body: stack([factChecks(givenFacts(draft.brief, target, draft.files, project)), exact(project), note({ text: 'Nothing else: not your other work, and not what you discussed elsewhere.' })], { gap: 'sm' }) }),
    asks ? '' : section({ id: 'start-work-next', title: 'What happens', level: 3, body: dl(terms(draft.files, project, builders, runsOn).map(([term, value]) => [term, escape(value)]), { rows: true }) }),
  ]);
}

/** The choice of a project the work starts from. Until the projects are read it shows only that it reads them. */
export function startWorkProject({ options, draft }) {
  const projects = options?.projects ?? [];
  return field({
    id: 'start-work-project-choice', label: 'Project', name: 'project', type: 'select', disabled: !options, value: chosenProject(options, draft)?.id ?? '',
    options: options ? [{ value: '', label: 'No project' }, ...projects.map(({ id, name }) => ({ value: id, label: name }))] : [{ value: '', label: 'Reading projects…' }],
    hintHtml: options && !projects.length ? 'You have no project yet. <a href="#projects/new">Make one</a>' : 'Its brief, files and budget go along with your text.',
  });
}

/** Whether a file is a picture the sheet can show, so the person sees which one goes along. */
export const isPicture = file => /^image\/(png|jpeg|webp|gif)$/.test(file.type ?? '');

/** The files added to the draft, each with a button that takes it out again. A picture has a canvas that names its place in the list, for the view to draw. */
export function startWorkFiles(files) {
  if (!files.length) return '';
  return rows(files.map((file, index) => row({
    title: file.name, icon: 'file', meta: [escape(contextSize(file.size))],
    extra: isPicture(file) ? `<canvas role="img" aria-label="${escape(file.name)}" data-picture="${index}" hidden></canvas>` : '',
    controls: iconButton({ icon: 'x', label: `Remove ${file.name}`, size: 'sm', action: 'start-work-file-remove', data: { index } }),
  })), { label: 'Files you added' });
}

/** The live check under the text: its length and whether it says when the work is done. */
export function startWorkCheck(brief) {
  const facts = briefFacts(brief);
  return cluster([factChecks(facts), facts.some(({ ok }) => ok === null) ? button({ label: 'Add a Done when list', variant: 'ghost', size: 'xs', action: 'start-work-done-when' }) : ''], { align: 'between' });
}

const example = 'Show customers when their order arrives.\n\nDone when:\n- the order page names the day and the time';

/**
 * The Start work sheet: one text field, a title taken from it, files, then the Team, the repository, what the agents
 * get and what happens. `model` is `{ options, error, draft, remembered, demo }`.
 */
export function startWorkMarkup(model) {
  const { draft, demo = false } = model;
  return dialogFrame({
    title: 'Start work', titleId: 'confirm-title', form: 'start-work',
    body: [
      demo ? demoNote('No agents run in the demo, so nothing starts and nothing is spent') : '',
      draft.prepared ? preparedStartNote(draft.prepared) : '',
      `<div id="start-work-project">${startWorkProject(model)}</div>`,
      stack([
        field({ id: 'start-work-brief', label: 'What should be done?', name: 'brief', type: 'textarea', rows: 7, maxlength: 20000, required: true, value: draft.brief, placeholder: example, attrs: { 'aria-describedby': 'start-work-brief-check' } }),
        `<div id="start-work-brief-check" aria-live="polite">${startWorkCheck(draft.brief)}</div>`,
      ], { gap: 'xs' }),
      field({ id: 'start-work-title', label: 'Title', name: 'title', maxlength: 200, required: true, autocomplete: 'off', value: draft.title, hint: 'Follows your first line until you change it.' }),
      stack([
        field({ id: 'start-work-file', label: 'Files', type: 'file', optional: true, accept: contextAccept, hint: 'A specification, a log, a screenshot. At most 20 MiB each.', attrs: { multiple: true } }),
        `<div id="start-work-files">${startWorkFiles(draft.files)}</div>`,
      ], { gap: 'xs' }),
      `<div id="start-work-facts">${startWorkFacts(model)}</div>`,
      '<div id="start-work-failure" role="alert"></div>',
    ],
    actions: [
      demo || draft.prepared ? '' : button({ label: 'I’ll do this myself', variant: 'ghost', action: 'start-work-own', id: 'start-work-own' }),
      button({ label: 'Cancel', variant: 'ghost', action: 'close-dialog' }),
      button({ label: 'Start work', type: 'submit', variant: 'primary', id: 'start-work-submit' }),
    ],
  });
}

/** Why Ploeg did not take the work, above the buttons. */
export const startWorkFailure = message => callout({ tone: 'danger', title: 'Ploeg did not take the work', body: `<p>${escape(message)} Your text is still here.</p>` });
