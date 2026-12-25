import type { StartProject } from './client-projects.ts';
import type { StandingPermission } from './start-permissions.ts';
import type { StartOptions, StartTeam } from './start-work.ts';

/** What `unfold_start_work` was asked to start. `project` is an id or a name and `repository` a name or a key; an empty repository or Team is filled in when there is only one it can be. */
export type StartRequest = { project: string; repository: string; team: string };
/** The one start a request comes down to. `project` is null for work outside any project. */
export type StartChoice = { project: StartProject | null; target: { key: string; repository: string }; team: StartTeam };
/** A project as `unfold_projects` lists it, with its repositories by the name people know them by and what the person lets this client start there without asking. */
export type ListedProject = { id: string; name: string; repositories: string[]; team: string; budgetUsd: number | null; files: string[]; gives: string; withoutAsking: { perDay: number; leftToday: number; budgetUsd: number; until: string } | null };

const givesShown = 2000;
const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
const listed = (names: string[]) => names.join(', ') || 'none';

function chosenProject(options: StartOptions, wanted: string): StartProject | null | string {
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
  return { project, target: { key: target.key, repository: target.repository }, team };
}

/** The permission that covers a start, or null when the person has to confirm it: none was given, today's starts are used, or the repository or Team is another one. */
export function coveringPermission({ project, target, team }: StartChoice): StandingPermission | null {
  const permission = project?.permission;
  return permission && permission.leftToday > 0 && permission.team === team.id && permission.targets.includes(target.key) ? permission : null;
}

/** What the agents get besides the brief, as the confirmation says it, or '' when that is nothing. */
export function startExtras(project: StartProject | null): string {
  const parts = [project?.gives ? 'the goal and brief of the project' : '', project?.files.length ? `its files (${project.files.map(file => file.name).join(', ')})` : ''].filter(Boolean);
  return parts.length ? ` The agents also get ${parts.join(' and ')}.` : '';
}

/** The projects a person can start work in, for an AI client to choose from. */
export function listedProjects(options: StartOptions): ListedProject[] {
  const names = new Map(options.targets.map(target => [target.key, target.repository]));
  return options.projects.map(project => ({
    id: project.id, name: project.name, repositories: project.targets.map(key => names.get(key) ?? key), team: project.team, budgetUsd: project.budgetUsd, files: project.files.map(file => file.name),
    gives: project.gives.length > givesShown ? `${project.gives.slice(0, givesShown)}…` : project.gives,
    withoutAsking: project.permission ? { perDay: project.permission.perDay, leftToday: project.permission.leftToday, budgetUsd: project.permission.budgetUsd, until: project.permission.until } : null,
  }));
}
