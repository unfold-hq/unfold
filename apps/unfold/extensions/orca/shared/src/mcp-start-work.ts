// @ts-nocheck
import { dollars } from './hand-off-spend.ts';
import type { StartProject } from './client-projects.ts';
import type { StandingPermission } from './start-permissions.ts';
import { agentName, builderNames, buildersOf, keptAgents, versionsCost, type StartAgent } from './start-agents.ts';
import type { OfferedProject, StartOptions, StartTeam } from './start-work.ts';

/** What `unfold_start_work` was asked to start. `project` is an id or a name and `repository` a name or a key; an empty repository or Team is filled in when there is only one it can be. `agents` are names or keys, each building a version of its own; none takes the agents of the project, and else leaves the choice to the Team. */
export type StartRequest = { project: string; repository: string; team: string; agents: string[] };
/** The one start a request comes down to. `project` is null for work outside any project, `agent` when each Role uses its own. `versions` are the agents that build the same task too, and `steps` the agents people made that stand on single steps. `named` says whether the request itself names who builds, which goes before the agent on that step. With `runsOn` the step that changes code runs on the person's own computer. */
export type StartChoice = { project: OfferedProject | null; target: { key: string; repository: string }; team: StartTeam; agent: StartAgent | null; versions: StartAgent[]; named: boolean; steps: StepAgent[]; runsOn?: 'own-computer' };
/** An agent people made on one step of a start. */
export type StepAgent = { role: string; step: string; writes: boolean; agent: string };
/** A project as `unfold_projects` lists it, with its repositories by the name people know them by, the agents a start there can name, how many of them can build one task and what the person lets this client start there without asking. */
export type ListedProject = { id: string; name: string; repositories: string[]; team: string; agents: string[]; buildWith: string[]; mostAgents: number; budgetUsd: number | null; files: string[]; gives: string; withoutAsking: { perDay: number; leftToday: number; budgetUsd: number; until: string } | null };

const givesShown = 2000;
const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
const listed = (names: string[]) => names.join(', ') || 'none';

function chosenProject(options: StartOptions, wanted: string): OfferedProject | null | string {
  if (!wanted) return null;
  const byId = options.projects.filter(project => project.id === wanted);
  const found = byId.length ? byId : options.projects.filter(project => same(project.name, wanted));
  if (found.length > 1) return `More than one project is called ${found[0].name}. Name one by its id: ${listed(found.map(project => project.id))}.`;
  return found[0] ?? `There is no project ${wanted} you can start work in. Choose one of: ${listed(options.projects.map(project => project.name))}.`;
}

/** The project, repository and Team a request names, or one sentence that says what to choose from. */
export function startChoice(options: StartOptions, request: StartRequest): StartChoice | string {
  if (options.message) return options.message;
  const project = chosenProject(options, request.project);
  if (typeof project === 'string') return project;
  const where = project ? project.name : 'Unfold';
  const targets = project ? options.targets.filter(target => project.targets.includes(target.key)) : options.targets;
  if (!targets.length) return `No repository of ${where} is ready for agents. Its page in Unfold shows what each one still needs.`;
  const target = request.repository ? targets.find(entry => same(entry.repository, request.repository) || entry.key === request.repository) : targets.length === 1 ? targets[0] : undefined;
  if (!target) return `${request.repository ? `${request.repository} is not a ready repository of ${where}` : `${where} has more than one repository`}. Name one of: ${listed(targets.map(entry => entry.repository))}.`;
  const preferred = request.team || project?.team || '';
  const team = preferred ? options.teams.find(entry => same(entry.id, preferred)) : options.teams.length === 1 ? options.teams[0] : undefined;
  if (!team) return `${preferred ? `Team ${preferred} is not one of yours` : 'You have more than one Team'}. Name one of: ${listed(options.teams.map(entry => entry.id))}.`;
  const named = request.agents.length > 0;
  const standing = standingAgents(options, project, team, target.key);
  const builders = named ? namedBuilders(team, request.agents) : usualBuilders(team, project);
  if (typeof builders === 'string') return builders;
  const steps = standing.filter(step => !(step.writes && (named || builders.length > 1)));
  const [agent, ...versions] = steps.some(step => step.writes) ? [null] : builders;
  return { project, target: { key: target.key, repository: target.repository }, team, agent, versions, named, steps };
}

function standingAgents(options: StartOptions, project: OfferedProject | null, team: StartTeam, target: string): StepAgent[] {
  return ((project ?? options).standing[team.id] ?? []).flatMap(({ role, agent: id }) => {
    const step = team.steps?.find(entry => entry.role === role), agent = options.agents.find(entry => entry.id === id && entry.targets.includes(target));
    return step && agent ? [{ role, step: step.name, writes: step.writes, agent: agent.name }] : [];
  });
}

/** The agents of a start as people read them: what builds it, which Roles keep their own agent, who does single steps, and what several agents cost. */
export function buildersSay({ project, team, agent, versions, steps }: StartChoice): { by: string; kept: string; cost: string } {
  const chosen = [agent, ...versions];
  const others = chosen.flatMap(builder => builder ? keptAgents({ ...builder, keeps: builder.keeps.filter(({ role }) => !steps.some(step => step.role === role)) }) : []);
  const kept = [...new Set(others), ...steps.map(step => ` ${step.agent} does ${step.step}.`)].join('');
  const by = builderNames(chosen.map(builder => builder?.key ?? ''), team.agents?.own);
  return { by: versions.length ? `, built by ${by}` : agent ? ` and ${by}` : '', kept, cost: versions.length ? ` ${versionsCost(chosen.length, project?.budgetUsd ?? null, dollars)}` : '' };
}

type ChosenBuilders = [StartAgent | null, ...StartAgent[]];

/** The Team's own agents first, because only the first version can be theirs, and each agent once. */
function ownFirst(chosen: (StartAgent | null)[]): ChosenBuilders {
  const [first, ...others] = [...new Set(chosen)].sort((one, other) => Number(other === null) - Number(one === null));
  return [first ?? null, ...others.filter(agent => agent !== null)];
}

function usualBuilders({ id, agents }: StartTeam, project: StartProject | null): ChosenBuilders {
  if (!project || project.team !== id) return [null];
  const offered = buildersOf(project).flatMap(key => key ? agents?.choices.filter(choice => choice.key === key) ?? [] : [null]);
  return ownFirst(offered.slice(0, agents?.most ?? 1));
}

function namedBuilders(team: StartTeam, wanted: string[]): ChosenBuilders | string {
  const chosen = wanted.map(name => chosenAgent(team, name));
  const refusal = chosen.find(agent => typeof agent === 'string');
  if (typeof refusal === 'string') return refusal;
  const builders = ownFirst(chosen as (StartAgent | null)[]);
  const most = team.agents?.most ?? 1;
  return builders.length > most && builders.length > 1 ? most === 1 ? 'This Ploeg lets one agent build a task. Name one.' : `At most ${most} agents can build one task. Name fewer.` : builders;
}

function chosenAgent({ id, agents }: StartTeam, wanted: string): StartAgent | null | string {
  if (!wanted || agents?.own.length === 1 && same(agents.own[0], wanted)) return null;
  const choices = agents?.choices ?? [];
  return choices.find(choice => same(choice.name, wanted) || choice.key === wanted) ?? (choices.length
    ? `Team ${id} does not offer the agent ${wanted}. Name one of: ${listed(choices.map(choice => choice.name))}, or leave it out for the Team's own (${listed(agents!.own)}).`
    : `Team ${id} leaves no choice of agent, so leave agents out to start with the Team's own.`);
}

/** The permission that covers a start, or null when the person has to confirm it: none was given, today has too few starts left for every agent, or the repository or Team is another one. */
export function coveringPermission({ project, target, team, versions }: StartChoice): StandingPermission | null {
  const permission = project?.permission;
  return permission && permission.leftToday > versions.length && permission.team === team.id && permission.targets.includes(target.key) ? permission : null;
}

/** What the agents get besides the brief, as the confirmation says it, or '' when that is nothing. */
export function startExtras(project: StartProject | null): string {
  const parts = [project?.gives ? 'what the project tells every agent' : '', project?.files.length ? `its files (${project.files.map(file => file.name).join(', ')})` : ''].filter(Boolean);
  return parts.length ? ` The agents also get ${parts.join(' and ')}.` : '';
}

/** The projects a person can start work in, for an AI client to choose from. */
export function listedProjects(options: StartOptions): ListedProject[] {
  const names = new Map(options.targets.map(target => [target.key, target.repository]));
  const agentsOf = (id: string) => (options.teams.length === 1 && !id ? options.teams[0] : options.teams.find(team => team.id === id))?.agents;
  return options.projects.map(project => ({
    id: project.id, name: project.name, repositories: project.targets.map(key => names.get(key) ?? key), team: project.team, agents: agentsOf(project.team)?.choices.map(choice => choice.name) ?? [], buildWith: buildersOf(project).filter(Boolean).map(agentName), mostAgents: agentsOf(project.team)?.most ?? 1, budgetUsd: project.budgetUsd, files: project.files.map(file => file.name),
    gives: project.gives.length > givesShown ? `${project.gives.slice(0, givesShown)}…` : project.gives,
    withoutAsking: project.permission ? { perDay: project.permission.perDay, leftToday: project.permission.leftToday, budgetUsd: project.permission.budgetUsd, until: project.permission.until } : null,
  }));
}
