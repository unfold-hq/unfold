import { offeredBuilders, buildersBody } from './agent-picker.js';
import { buildersOf } from './agents.js';
import { ownComputer, ownComputerStep } from './own-computer-rules.js';
import { buildsAlone, chosenSteps } from './start-steps.js';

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

/** The repositories a start can choose from: with a project only its own, and with several Ploegs connected only what the Ploeg of the Team has. */
export function offeredTargets(options, project, team) {
  const ploeg = options?.teams.find(entry => entry.id === team)?.ploeg;
  return (options?.targets ?? []).filter(target => (!project || project.targets.includes(target.key)) && (!ploeg || !target.ploegs || target.ploegs.includes(ploeg)));
}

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
 * with it. That is also why a Team that cannot work there is not the first choice.
 */
export function chosenWhere(options, draft = {}, remembered = {}) {
  const wanted = (ids, ...choices) => choices.find(id => id && ids.includes(id)) ?? '';
  const project = chosenProject(options, draft);
  const teams = (options?.teams ?? []).map(team => team.id);
  const usualOf = targets => draft.repository ? aboutRepository(targets, draft) : draft.ofUnfold ? targets.find(holdsUnfold) : targets[0];
  const able = teams.filter(team => usualOf(offeredTargets(options, project, team)));
  const team = wanted(teams, draft.team, project?.team) || wanted(able, remembered.team, able[0]) || wanted(teams, remembered.team, teams[0]);
  const targets = offeredTargets(options, project, team);
  const usual = usualOf(targets);
  return {
    team,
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

/** Whether the person still has to say in which repository the work starts: only work about a page of Unfold or about one repository asks, and only when there is one to choose. */
export function asksRepository(options, draft, remembered = {}) {
  return Boolean(options && (draft.ofUnfold || draft.repository) && !chosenWhere(options, draft, remembered).target && offeredTargets(options, chosenProject(options, draft)).length);
}
