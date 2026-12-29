import type { BoundList } from './agent-placements.ts';
import type { ProjectDesk, PublicProject } from './client-projects.ts';
import type { ChecklistLine } from './onboarding.ts';
import { connectedTools, type ScreenTool, type ToolState } from './connected-tools.ts';
import type { TeamSpendCap } from './hand-off-spend.ts';
import type { ClientProject, ClientProjects, WaitingList } from './integration-store.ts';
import { connectedRepositories, type PloegWorkTarget, type RegisteredTargets } from './ploeg-connection-api.ts';
import { PloegError, type PloegConnectionRepository, type PloegConnections, type PloegTeam } from './ploeg.ts';
import type { ReadyProject } from './notify/project-notices.ts';
import type { ListChoices } from './ploeg-role-choices.ts';
import type { PrepareRecord } from './readiness-prepare.ts';
import { LinkError } from './links.ts';
import { maintainersOnly } from './onboarding.ts';
import type { MaintainedForge, OwnStanding, RepositoryMaintainers } from './repository-maintainers.ts';
import { TaskError } from './task-providers/shared.ts';
import { defaultTenant, repositoryKey } from './tenancy.ts';
import { buildersOf } from './start-agents.ts';
import type { Repository, User } from './types.ts';

/** An account a project can take repositories or Lists from: its id, the name it goes by, and the repository it was made for when it reaches only that one. */
export type SetupAccount = { id: string; account: string; repository?: string };
/** A forge or tracker the New project page offers, with the page that connects it, the accounts that work now and those that need a repair next to them. `you` is there only for someone who may add their own repositories of it. */
export type SetupTool = { kind: string; name: string; href: string | null; state: ToolState; accounts: SetupAccount[]; lost: string[]; you?: OwnStanding };
/** A repository Ploeg already knows: `ready` when agents can work in it, the projects that name it, and whether the reader may send the work of a List to it. */
export type SetupRepository = { key: string; name: string; forge: string; ready: boolean; projects: string[]; yours: boolean };
/** A Team a project can name, with its spend cap; null when it has none, left out when Ploeg does not say. */
export type SetupTeam = { id: string; spendCap?: TeamSpendCap | null };
/** A Team a new project can name: how many Lists it takes tasks from now, and the projects of the reader that name it. */
export type OfferedTeam = SetupTeam & { lists: number; projects: string[] };
/** What the New project page offers `user`. `manage` says whether they may connect accounts and add any repository and List; `tenants` are those they may add a project to; `lists` are those that belong to a project already. */
export type SetupOptions = { demo: boolean; manage: boolean; tenants: string[]; home: string; forges: SetupTool[]; trackers: SetupTool[]; repositories: SetupRepository[]; lists: { connection: string; id: string; project: string }[]; teams: OfferedTeam[] };

/**
 * Where one repository of a project stands: `ready`, `needs_guide` when only AGENTS.md is missing, `preparing` while an
 * agent writes it, `review` while its pull request waits for a person, `stopped` when that agent needs one, `not_ready`
 * for anything Ploeg offers no repair for, `unread` while its `forge` does not say how it is, `disconnected` when the
 * account behind it no longer works, or `unknown` when Ploeg does not list it. `sessionLinks` says whether the commits
 * of Linked Sessions there name their page, null where the project page cannot change that.
 */
export type RepositoryStanding = { key: string; name: string; forge: string; state: 'ready' | 'needs_guide' | 'preparing' | 'review' | 'stopped' | 'not_ready' | 'unread' | 'disconnected' | 'unknown'; reason: string; pullRequestUrl: string; workItemId: string; sessionLinks: boolean | null };
/** One List of a project: `waiting` until its repository is ready and a person links it, else how its binding fares. */
export type ListStanding = { id: string; list: string; connection: string; name: string; member: string; repository: string; agent?: string; versions?: string[]; state: 'waiting' | 'works' | 'attention' | 'stopped' | 'paused'; text: string; action: ChecklistLine['action'] | null };
/** What a project is connected to, read from Ploeg now. `manage` says whether the reader may change that: an administrator, or a Maintainer of every repository of the project; `own` is how a reader who may not stands at the forge of those repositories, where its Maintainers may change it. `guideUsd` is the most an agent of the Team may spend on writing a repository's AGENTS.md. */
export type ProjectLinks = { manage: boolean; own: OwnStanding | null; repositories: RepositoryStanding[]; lists: ListStanding[]; team: SetupTeam & { guideUsd?: number } | null; unread: boolean };
/** A project after a step of its setup. `problem` says why a step after the project itself did not go through; the project keeps what did. */
export type SetupOutcome = { project: PublicProject; links: ProjectLinks; problem: { code: string; message: string } | null };

/** A forge people connect from the screen, as far as a project needs it. */
export type SetupForge = Omit<MaintainedForge, 'usableConnections'> & {
  kind: string; tool(user: User): Promise<ScreenTool>; usableConnections(user: User): Promise<SetupAccount[]>;
  register(user: User, input: unknown): Promise<{ outcome: 'accepted' | 'refused'; message: string; reason: string | null; checks: { result: string; text: string }[]; target: { key: string } | null }>;
};
/** A tracker people connect from the screen, as far as a project needs it. */
export type SetupTracker = {
  kind: string; tool(user: User): Promise<ScreenTool>; usableConnections(user: User): Promise<SetupAccount[]>;
  bind(user: User, input: Record<string, unknown>, choices?: ListChoices): Promise<{ checks: { status: string; text: string }[]; source?: { id: string } }>;
  unbind(user: User, sourceId: string): Promise<unknown>;
  listsNameAgents(user: User): Promise<boolean>;
  listsWithAgents(user: User): Promise<BoundList[]>;
  assign(user: User, sourceId: string, choices: ListChoices): Promise<void>;
  projectLists(user: User, project: string): Promise<{ id: string; list: string; connection: string; name: string; member: string; repository: string; agent: string; versions: string[]; paused: boolean; line: ChecklistLine }[]>;
};
type Sources = {
  projects: ClientProjects;
  repositoriesOf(tenant: string): Pick<Repository, 'url' | 'baseBranch'>[];
  sources(): { id: string; name: string; connection: string; project: string; clientProject?: string; binding?: { team: string; state: string } }[];
  placeSource(user: User, sourceId: string, project: ClientProject): unknown;
  repositories: { repositories(): { id: string; key: string; tenant: string; name: string; ploeg?: { target: string }; sessionLinks?: true }[]; linkSessions(user: User, id: string, on: boolean): void; grant(user: User, id: string, project: ClientProject): void; revoke(user: User, project: ClientProject, id?: string): void };
};
type Ploeg = { isDemo: boolean; connections(user: User, fresh?: boolean): Promise<PloegConnections>; routing(user: User, fresh?: boolean): Promise<{ all: PloegTeam[] }>; teams(user: User): Promise<PloegTeam[]> };
/** A project somebody set going that has had no work yet, with what its page needs to name the next step. */
export type UnfinishedProject = { project: PublicProject; mayEdit: boolean; started: number; links: ProjectLinks };
type Guide = { cap(team: PloegTeam | undefined): number | null; standing(user: User, target: string): Promise<PrepareRecord | undefined>; remembered(target: string): PrepareRecord | undefined; writes(workItemId: string): string | undefined; start(user: User, input: unknown, keys?: readonly string[]): Promise<{ prepare: PrepareRecord }> };
type Steps = { manages(user: User): boolean; connects(user: User, keys: readonly string[]): boolean; confirmCap(user: User, input: unknown, keys?: readonly string[]): Promise<unknown> };
type Maintainers = Pick<RepositoryMaintainers, 'standing' | 'on' | 'among' | 'withinReach'>;
type Options = { desk: ProjectDesk; links: Sources; ploeg: Ploeg; targets: RegisteredTargets; steps: Steps; maintainers: Maintainers; guide: Guide; forges: SetupForge[]; trackers: SetupTracker[]; standing: (user: User, project: ClientProject, team: string, versions: string[]) => Promise<ListChoices>; joinRepositories: () => void; now?: () => Date };

type ChosenRepository = { key: string } | { forge: string; connection: string; repository: string };
type ChosenGuide = { usd: number; period: string; guideUsd?: number };

const listLimit = 10;
/** How long Now reminds somebody of a project they set going and did not finish. */
export const unfinishedDays = 14;
const unfinishedLimit = 3;
const keyPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const invalid = (message: string): never => { throw new TaskError(400, 'project_invalid', message); };
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const short = (value: unknown): string => typeof value === 'string' && value.trim().length <= 300 ? value.trim() : '';
const named = (repository: PloegConnectionRepository) => `${repository.owner}/${repository.repo}`;

function repositoryChoice(value: unknown): ChosenRepository | null {
  if (value === undefined || value === null) return null;
  const data = object(value);
  const key = short(data.key);
  if (key) return keyPattern.test(key) ? { key } : invalid('Choose the repository from the list.');
  const chosen = { forge: short(data.forge), connection: short(data.connection), repository: short(data.repository) };
  return chosen.forge && chosen.connection && chosen.repository ? chosen : invalid('Choose the repository from the list.');
}

function listChoice(value: unknown): WaitingList | null {
  if (value === undefined || value === null) return null;
  const data = object(value);
  const chosen = { tracker: short(data.tracker), connection: short(data.connection), id: short(data.id), name: short(data.name).slice(0, 100) };
  if (!chosen.tracker || !chosen.connection || !chosen.id) return invalid('Choose the List from your tracker.');
  return { ...chosen, name: chosen.name || `List ${chosen.id}` };
}

const guideInput = 'Send the spend cap the page showed, and the cost of the guide when it showed one: {usd, period, guideUsd}.';
function guideChoice(value: unknown): ChosenGuide | null {
  if (value === undefined || value === null) return null;
  const data = object(value);
  if (typeof data.usd !== 'number' || typeof data.period !== 'string') return invalid(guideInput);
  if (data.guideUsd === undefined) return { usd: data.usd, period: data.period };
  return typeof data.guideUsd === 'number' ? { usd: data.usd, period: data.period, guideUsd: data.guideUsd } : invalid(guideInput);
}

/** The key a repository gets in Ploeg: its whole path in lower case with hyphens, and a number behind it when another repository has that key. */
export function repositoryKeyFor(repository: string, taken: ReadonlySet<string>): string {
  const key = repository.toLowerCase().replace(/[^a-z0-9_.:-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '').slice(0, 120) || 'repository';
  if (!taken.has(key)) return key;
  for (let number = 2; ; number += 1) if (!taken.has(`${key}-${number}`)) return `${key}-${number}`;
}

const onlyThese = (keys: unknown[]): ChosenRepository[] => keys.filter((key): key is string => typeof key === 'string').map(key => ({ key }));
const sameList = (one: { connection: string; id: string }, other: { connection: string; id: string }) => one.connection === other.connection && one.id === other.id;

const unusable: Record<string, string> = {
  installation_suspended: 'Unfold is suspended on the forge. Allow it there again.',
  grant_revoked: 'The account agents use may no longer push to it. Give that account access again on the forge.',
  repository_gone: 'The forge no longer has this repository. Take it off this project and choose another.',
  excluded: 'The person who installed Unfold keeps agents out of this repository now. Take it off this project and choose another.',
  repository_moved: 'The repository has another name or place on the forge now. Take it off this project and add it again.',
};

const listState = (line: ChecklistLine, paused: boolean): ListStanding['state'] => paused ? 'paused' : line.status === 'ok' ? 'works' : line.status === 'problem' || line.status === 'pending' ? 'stopped' : 'attention';

/**
 * Makes a Client Project and connects it in one go (system ADR-0069): the repository is registered in Ploeg when it
 * is new, the List is bound to the project's Team, and a List whose repository is not ready yet waits on the project
 * until a person links it. Every step runs through the same admission as on its own page, as the person who asked. A
 * Maintainer of the repositories a step touches may take it as an administrator may: this is the one
 * place that asks the forge whether they are, and each step checks the answer itself.
 */
export class ProjectSetup {
  private readonly options: Options;
  constructor(options: Options) { this.options = options; }

  private get projects(): ClientProjects { return this.options.links.projects; }

  private async repositories(user: User, targets: RegisteredTargets = this.options.targets): Promise<PloegConnectionRepository[]> {
    const { connections, registered } = await connectedRepositories(user, this.options.ploeg.connections(user, true), targets);
    return [...connections.repositories, ...registered];
  }

  private async tools(user: User, manage: boolean, offered: { tool: SetupForge | SetupTracker; open: boolean; you?: OwnStanding }[]): Promise<SetupTool[]> {
    const [screens, accounts] = await Promise.all([
      Promise.all(offered.map(({ tool }) => tool.tool(user))),
      Promise.all(offered.map(({ tool, open }) => open ? tool.usableConnections(user) : [])),
    ]);
    const own = new Map(offered.map(({ tool, you }, index) => [tool.kind, { accounts: accounts[index], ...(you ? { you } : {}) }]));
    return connectedTools(screens, null).map(({ kind, name, href, state, lost }) => ({ kind, name, href: manage ? href : null, state, lost, ...own.get(kind)! }));
  }

  private async ownRepositories(user: User): Promise<User> {
    try { return await this.options.maintainers.withinReach(user, this.options.links.repositoriesOf(defaultTenant).map(repository => repository.url)); }
    catch (error) { if (error instanceof LinkError || error instanceof PloegError) return user; throw error; }
  }

  private urlOf(target: PloegConnectionRepository): string | undefined {
    const forge = this.options.forges.find(entry => entry.kind === target.forge);
    const url = forge && `${forge.origin}/${named(target)}`;
    return url && this.options.links.repositoriesOf(defaultTenant).some(held => held.baseBranch === target.baseBranch && repositoryKey(held.url) === repositoryKey(url)) ? url : undefined;
  }

  private keysOf(urls: (string | undefined)[]): string[] { return urls.map(url => url ? repositoryKey(url) : ''); }

  /** `user` with everything they maintain on the forge `kind`, for reading what a connection an administrator made reaches. */
  async ownOn(user: User, kind: string): Promise<User> {
    const forge = this.options.forges.find(entry => entry.kind === kind);
    return forge && !this.options.steps.manages(user) ? this.options.maintainers.on(user, forge) : user;
  }

  /** `user` with the repositories they maintain among those this installation works with, for choosing a List. */
  async ownForLists(user: User): Promise<User> { return this.options.steps.manages(user) ? user : this.ownRepositories(user); }

  /** Everything the New project page can offer `user` before a forge or tracker is asked for its repositories or Lists. */
  async offered(user: User): Promise<SetupOptions> {
    const { ploeg, desk, trackers, steps, forges } = this.options;
    const manage = steps.manages(user);
    const asked = this.asked(user, forges);
    const [{ person, connecting }, repositories, teams, offeredForges, offeredTrackers] = await Promise.all([
      asked, this.repositories(user), manage ? ploeg.routing(user).then(answer => answer.all) : ploeg.teams(user),
      asked.then(({ standings }) => this.tools(user, manage, forges.map((tool, index) => ({ tool, open: manage || standings[index]?.state === 'linked', you: standings[index] })))),
      asked.then(({ connecting: open }) => this.tools(user, manage, trackers.map(tool => ({ tool, open })))),
    ]);
    const tenants = desk.list(user).filter(entry => entry.mayEdit);
    const projects = tenants.flatMap(entry => entry.projects);
    const naming = (key: string) => projects.filter(project => project.targets.includes(key)).map(project => project.name);
    const active = this.options.links.sources().flatMap(source => source.binding?.state === 'active' ? [source.binding.team] : []);
    return {
      demo: ploeg.isDemo, manage, tenants: tenants.map(entry => entry.tenant), home: defaultTenant, forges: offeredForges, trackers: offeredTrackers,
      repositories: repositories.map(repository => ({ key: repository.key, name: named(repository), forge: repository.forge, ready: repository.readiness === 'ready', projects: naming(repository.key), yours: steps.connects(person, this.keysOf([this.urlOf(repository)])) })),
      lists: connecting ? this.listsInProjects(new Set(tenants.flatMap(entry => entry.projects).map(project => project.id))) : [],
      teams: teams.map(team => ({ id: team.id, ...(team.spendCap === undefined ? {} : { spendCap: team.spendCap }), lists: active.filter(id => id === team.id).length, projects: projects.filter(project => project.team === team.id).map(project => project.name) })),
    };
  }

  /** What each of `forges` says of `user`, the person with the repositories they maintain there, and whether that lets them connect anything. */
  private async asked(user: User, forges: SetupForge[]): Promise<{ standings: (OwnStanding | undefined)[]; person: User; connecting: boolean }> {
    if (this.options.steps.manages(user)) return { standings: [], person: user, connecting: true };
    const standings = await Promise.all(forges.map(forge => this.options.maintainers.standing(user, forge)));
    const person = standings.some(you => you?.state === 'linked') ? await this.ownRepositories(user) : user;
    return { standings, person, connecting: Boolean(person.maintains?.size) };
  }

  private listsInProjects(shown: ReadonlySet<string>): SetupOptions['lists'] {
    return this.options.links.sources().flatMap(source => {
      const project = source.clientProject ? this.projects.project(source.clientProject) : undefined;
      return project && !project.isDefault ? [{ connection: source.connection, id: source.project, project: shown.has(project.id) ? project.name : 'another project' }] : [];
    });
  }

  /**
   * Makes a project and takes it as far as it can go now. Nothing is made while the name, the repository or the List is
   * refused; once the project exists, a later step that fails is answered as `problem` and stays open on the project.
   */
  async create(user: User, input: Record<string, unknown>): Promise<SetupOutcome> {
    const chosen = repositoryChoice(input.repository);
    const list = listChoice(input.list);
    this.options.desk.admitNew(user, input);
    const adds = chosen && !('key' in chosen) || list;
    const person = adds ? await this.admitHome(user, input.tenant, chosen ? [chosen] : []) : user;
    if (list && !chosen) return invalid('Choose the repository the work of this List goes to.');
    if (list && !short(input.team)) return invalid('Choose the Team that does the work of this List.');
    if (list) this.admitList(list);
    if (list) await this.admitTeam(user, short(input.team));
    const key = chosen && await this.register(person, chosen);
    const made = this.options.desk.create(user, { ...input, targets: key ? [key] : [] });
    const project = this.projects.project(made.id)!;
    if (key) this.grant(person, project, key);
    if (list) this.projects.save({ ...project, waiting: [list] });
    return this.outcome(user, project.id, () => this.linkWaiting(person, project.id));
  }

  /** Changes what people wrote or chose on a project. A new Team, other agents or other repositories reach the Lists that are linked already, so with Lists only an administrator, or a Maintainer of all of them, changes those. */
  async change(user: User, id: string, input: Record<string, unknown>): Promise<Pick<SetupOutcome, 'project' | 'problem'>> {
    const before = this.options.desk.editableProject(user, id);
    const team = input.team === undefined ? before.team ?? '' : short(input.team);
    const targets = input.targets === undefined ? before.targets ?? [] : input.targets;
    const reroutes = team !== (before.team ?? '') || JSON.stringify(targets) !== JSON.stringify(before.targets ?? []);
    const builders = { agent: input.agent === undefined ? before.agent : short(input.agent), versions: Array.isArray(input.versions) ? input.versions.map(short) : before.versions };
    const reassigns = JSON.stringify(buildersOf(builders)) !== JSON.stringify(buildersOf(before));
    const linked = reroutes || reassigns ? await this.linkedLists(user, id) : [];
    const lists = reroutes || linked.length && await this.agentsReach(user, linked) ? linked : [];
    let person = user;
    if (lists.length) {
      if (!team) throw new TaskError(409, 'project_without_team', 'The Lists of this project need a Team. Take the Lists off first.');
      if (Array.isArray(targets) && !targets.length) throw new TaskError(409, 'project_without_repository', 'The Lists of this project need a repository. Take the Lists off first.');
      person = await this.maintaining(user, onlyThese([...before.targets ?? [], ...Array.isArray(targets) ? targets : []]), 'The Lists of this project send their work to its Team, agent and repositories, so only an administrator, or a Maintainer of all of them, changes those.');
      await this.admitTeam(user, team);
    }
    this.options.desk.change(user, id, input);
    const problem = lists.length ? await this.attempt(() => this.linkAgain(person, id, lists)) : null;
    return { project: this.options.desk.shown(user, id), problem };
  }

  /** What `project` is connected to now, as `user` may see it. */
  async standing(user: User, id: string): Promise<ProjectLinks> {
    const project = this.options.desk.held(user, id);
    const registered = this.options.targets(user).catch((): PloegWorkTarget[] => []);
    const [repositories, targets, teams, linked, asked] = await Promise.all([
      this.repositories(user, () => registered).catch(() => null), registered, this.options.ploeg.teams(user).catch(() => null),
      Promise.all(this.options.trackers.map(tracker => tracker.projectLists(user, id))).then(answers => answers.flat()),
      this.ownStandings(user, project),
    ]);
    const lost = (key: string) => targets.find(target => target.key === key && target.state === 'invalid');
    const [standings, { person, own }] = await Promise.all([Promise.all((project.targets ?? []).map(key => this.repositoryStanding(user, key, repositories, lost(key)))), this.reader(user, project, repositories ?? [], asked)]);
    const manage = project.tenant === defaultTenant && this.options.steps.connects(person, this.keysOf((project.targets ?? []).map(key => this.knownUrl(key, repositories ?? []))));
    const waiting = await this.waitingLists(user, project, standings[0]);
    const team = project.team ? teams?.find(entry => entry.id === project.team) : undefined;
    const guideUsd = this.options.guide.cap(team);
    return {
      manage, own: manage ? null : own, unread: repositories === null, repositories: standings,
      team: project.team ? { id: project.team, ...(team?.spendCap === undefined ? {} : { spendCap: team.spendCap }), ...(guideUsd === null ? {} : { guideUsd }) } : null,
      lists: [...linked.map(({ line, paused, ...list }) => ({ ...list, state: listState(line, paused), text: line.status === 'ok' ? '' : [line.text, line.fix].filter(Boolean).join(' '), action: line.action ?? null })), ...waiting],
    };
  }

  /**
   * The projects `user` set going in the last {@link unfinishedDays} days that have had no work yet, newest first, at
   * most {@link unfinishedLimit}: those they made, and those whose guide they let an agent write.
   */
  async unfinished(user: User): Promise<UnfinishedProject[]> {
    if (this.options.ploeg.isDemo) return [];
    const since = new Date((this.options.now?.() ?? new Date()).getTime() - unfinishedDays * 86_400_000).toISOString();
    const setGoing = ({ createdBy, createdAt, targets }: PublicProject) => createdBy === user.name && createdAt >= since || targets.some(key => { const guide = this.options.guide.remembered(key); return guide?.by.id === user.id && guide.at >= since; });
    const projects = this.options.desk.list(user).flatMap(({ mayEdit, projects }) => mayEdit ? projects : [])
      .filter(project => !project.isDefault && setGoing(project) && this.hasNoWork(project))
      .toSorted((one, other) => other.createdAt.localeCompare(one.createdAt)).slice(0, unfinishedLimit);
    return Promise.all(projects.map(async project => ({ project, mayEdit: true, started: 0, links: await this.standing(user, project.id) })));
  }

  /** The project that waits for a person now that the Work Item `workItemId` put the guide in its repository, or null when that Work Item wrote no guide or every project with the repository has work. */
  readyAfter(workItemId: string): ReadyProject | null {
    const target = this.options.guide.writes(workItemId);
    if (!target) return null;
    const projects = this.projects.list(defaultTenant).filter(project => !project.isDefault && project.targets?.[0] === target);
    const project = projects.find(entry => entry.waiting?.length) ?? projects.find(entry => this.hasNoWork(entry));
    return project ? { id: project.id, name: project.name, lists: (project.waiting ?? []).map(list => list.name) } : null;
  }

  /** Whether the project `id` still waits for a person to start its Lists or its first work. */
  waits(id: string): boolean {
    const project = this.projects.project(id);
    return Boolean(project && (project.waiting?.length || this.hasNoWork(project)));
  }

  private hasNoWork({ id }: { id: string }): boolean { return !this.projects.work(id, 1).total; }

  /** What each forge says of `user`, for a project they may change without being an administrator; asked before Ploeg says where the repositories are, so the page waits for the slowest of the two and not for both. */
  private async ownStandings(user: User, project: ClientProject): Promise<{ origin: string; you: OwnStanding }[]> {
    if (project.tenant !== defaultTenant || !project.targets?.length || this.options.steps.manages(user)) return [];
    const asked = await Promise.all(this.options.forges.map(async forge => ({ origin: forge.origin, you: await this.options.maintainers.standing(user, forge) })));
    return asked.flatMap(({ origin, you }) => you ? [{ origin, you }] : []);
  }

  private async reader(user: User, project: ClientProject, known: PloegConnectionRepository[], asked: { origin: string; you: OwnStanding }[]): Promise<{ person: User; own: OwnStanding | null }> {
    const urls = (project.targets ?? []).flatMap(key => this.knownUrl(key, known) ?? []);
    const standings = asked.filter(({ origin }) => urls.some(url => url.startsWith(`${origin}/`))).map(({ you }) => you);
    const own = standings.find(standing => standing.state !== 'linked') ?? standings[0] ?? null;
    if (own?.state !== 'linked') return { person: user, own };
    try { return { person: await this.options.maintainers.among(user, urls), own }; }
    catch (error) { if (error instanceof LinkError) return { person: user, own }; throw error; }
  }

  private async waitingLists(user: User, project: ClientProject, first: RepositoryStanding | undefined): Promise<ListStanding[]> {
    if (!project.waiting?.length) return [];
    const members = new Map((await Promise.all(this.options.trackers.map(tracker => tracker.usableConnections(user).catch(() => [])))).flat().map(entry => [entry.id, entry.account]));
    return project.waiting.map(list => ({ id: `waiting:${list.id}`, list: list.id, connection: list.connection, name: list.name, member: members.get(list.connection) ?? '', repository: first?.name ?? '', state: 'waiting' as const, text: '', action: null }));
  }

  private async repositoryStanding(user: User, key: string, repositories: PloegConnectionRepository[] | null, invalid?: PloegWorkTarget): Promise<RepositoryStanding> {
    const found = repositories?.find(entry => entry.key === key);
    const at = (state: RepositoryStanding['state'], more: Partial<RepositoryStanding> = {}): RepositoryStanding => ({ key, name: found ? named(found) : key, forge: found?.forge ?? '', state, reason: '', pullRequestUrl: '', workItemId: '', sessionLinks: this.sessionLinks(key), ...more });
    if (!found && invalid?.invalidReason === 'connection_unusable') return at('disconnected', { name: invalid.repository });
    if (!found && invalid) return at('not_ready', { name: invalid.repository, reason: unusable[invalid.invalidReason ?? ''] ?? '' });
    if (!found) return at('unknown', { reason: repositories ? 'Ploeg does not list this repository any more.' : 'Ploeg did not answer.' });
    if (found.readiness === 'ready') return at('ready');
    const record = await this.options.guide.standing(user, key).catch(() => undefined);
    const open = record?.pullRequest && record.pullRequest.state !== 'closed' ? record.pullRequest.url : '';
    const workItemId = record?.workItemId ?? '';
    if (open) return at('review', { pullRequestUrl: open, workItemId });
    if (record?.state === 'admitted') return at(record.ploegState === 'needs_human' ? 'stopped' : 'preparing', { workItemId });
    if (found.readiness === 'unknown') return at('unread');
    return at(found.prepareAvailable === true ? 'needs_guide' : 'not_ready', { reason: found.reason });
  }

  /** Adds a repository to a project, registering it in Ploeg first when it is new. Lists already linked are linked again, so their tasks may go there too. */
  async addRepository(user: User, id: string, input: Record<string, unknown>): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    const chosen = repositoryChoice(input) ?? invalid('Choose the repository from the list.');
    const lists = await this.linkedLists(user, id);
    const person = !('key' in chosen) || lists.length ? await this.admitHome(user, project.tenant, [chosen, ...lists.length ? onlyThese(project.targets ?? []) : []]) : user;
    const key = await this.register(person, chosen);
    const targets = project.targets ?? [];
    if (!targets.includes(key)) this.options.desk.change(user, id, { targets: [...targets, key] });
    this.grant(person, this.projects.project(id)!, key);
    return this.outcome(user, id, () => this.linkAgain(person, id, lists));
  }

  /** Takes a repository off a project. It stays connected to Unfold. Refused while the project's Lists send their work there by default. */
  async removeRepository(user: User, id: string, key: string): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    const targets = project.targets ?? [];
    if (!targets.includes(key)) throw new TaskError(404, 'repository_not_found', 'This project does not name that repository. Reload the page.');
    const lists = await this.linkedLists(user, id);
    if (targets[0] === key && (lists.length || project.waiting?.length)) throw new TaskError(409, 'repository_in_use', 'The Lists of this project send their work to this repository. Take the Lists off first.');
    const person = lists.length ? await this.admitHome(user, project.tenant, onlyThese(targets)) : user;
    this.options.desk.change(user, id, { targets: targets.filter(entry => entry !== key) });
    for (const stored of this.stored(key)) this.options.links.repositories.revoke(user, project, stored.id);
    return this.outcome(user, id, () => this.linkAgain(person, id, lists));
  }

  /** Lets the commits of Linked Sessions on a repository of the project name their page in Unfold, or keeps that address out. Everybody who reads the repository then sees it, so only an administrator or a Maintainer of the repository chooses this. */
  async linkSessions(user: User, id: string, key: string, input: Record<string, unknown>): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    const { sessionLinks } = input;
    if (typeof sessionLinks !== 'boolean') return invalid('Send {sessionLinks: true} or {sessionLinks: false}.');
    if (!project.targets?.includes(key)) throw new TaskError(404, 'repository_not_found', 'This project does not name that repository. Reload the page.');
    const person = await this.admitHome(user, project.tenant, [{ key }]);
    if (this.sessionLinks(key) === null) throw new TaskError(409, 'repository_read_only', 'This repository is in the server configuration, so this is chosen there with sessionLinks.');
    for (const stored of this.stored(key)) this.options.links.repositories.linkSessions(person, stored.id, sessionLinks);
    this.options.joinRepositories();
    return this.outcome(user, id, async () => {});
  }

  /** Links a List to a project, or the Lists that wait on it when the input names none. */
  async addList(user: User, id: string, input: Record<string, unknown>): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    const list = Object.keys(input).length ? listChoice(input) : null;
    if (list && !project.targets?.length) throw new TaskError(409, 'project_without_repository', 'Choose the repository of this project first; the work of the List goes there.');
    const person = await this.admitHome(user, project.tenant, onlyThese(project.targets ?? []));
    if (list) {
      this.admitList(list, id);
      if (!project.team) throw new TaskError(409, 'project_without_team', 'Choose the Team of this project first; it does the work of the List.');
      this.projects.save({ ...project, waiting: [...(project.waiting ?? []).filter(entry => !sameList(entry, list)), list] });
    }
    return this.outcome(user, id, () => this.linkWaiting(person, id));
  }

  /** Takes a List off a project: Ploeg stops taking its tasks. A List that still waits is only forgotten. */
  async removeList(user: User, id: string, listId: string): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    const person = await this.admitHome(user, project.tenant, onlyThese(project.targets ?? []));
    const waiting = project.waiting?.find(entry => `waiting:${entry.id}` === listId);
    if (waiting) this.projects.save({ ...project, waiting: project.waiting!.filter(entry => entry !== waiting) });
    else {
      const linked = (await this.linkedLists(user, id)).find(entry => entry.source === listId);
      if (!linked) throw new TaskError(404, 'source_not_found', 'This project has no such List. Reload the page.');
      await linked.tracker.unbind(person, linked.source);
    }
    return this.outcome(user, id, async () => {});
  }

  /** Lets an agent write the AGENTS.md of a repository of the project, once the person confirmed the Team's spend cap and the most the guide may cost. */
  async writeGuide(user: User, id: string, input: Record<string, unknown>): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    const key = short(input.repository);
    const person = await this.admitHome(user, project.tenant, [{ key }]);
    const guide = guideChoice(input) ?? invalid(guideInput);
    if (!project.targets?.includes(key)) throw new TaskError(404, 'repository_not_found', 'This project does not name that repository. Reload the page.');
    await this.write(person, id, key, guide);
    return this.outcome(user, id, async () => {});
  }

  private async attempt(step: () => Promise<void>): Promise<SetupOutcome['problem']> {
    try { await step(); return null; }
    catch (error) {
      if (!(error instanceof PloegError || error instanceof TaskError)) throw error;
      return { code: error.code, message: error.message };
    }
  }

  private async outcome(user: User, id: string, step: () => Promise<void>): Promise<SetupOutcome> {
    const problem = await this.attempt(step);
    return { project: this.options.desk.shown(user, id), links: await this.standing(user, id), problem };
  }

  private async admitHome(user: User, tenant: unknown, chosen: ChosenRepository[]): Promise<User> {
    const person = await this.maintaining(user, chosen, `${maintainersOnly} You can use the repositories that are there.`);
    if (tenant !== undefined && tenant !== '' && tenant !== null && tenant !== defaultTenant) throw new TaskError(409, 'project_tenant', 'Repositories and Lists added from the screen belong to the installation’s own Tenant. For this Tenant the person who installed Unfold adds them.');
    return person;
  }

  /** Admits an administrator, or a Maintainer of every one of `chosen`, and answers the person with what their forge said of them, for the steps that follow. */
  private async maintaining(user: User, chosen: ChosenRepository[], refusal: string): Promise<User> {
    if (this.options.steps.manages(user)) return user;
    const known = chosen.some(one => 'key' in one) ? await this.repositories(user) : [];
    const urls = chosen.map(one => 'key' in one ? this.knownUrl(one.key, known) : this.newUrl(one));
    const person = await this.options.maintainers.among(user, urls.filter(url => url !== undefined));
    if (!this.options.steps.connects(person, this.keysOf(urls))) throw new TaskError(403, 'forbidden', refusal);
    return person;
  }

  private knownUrl(key: string, known: PloegConnectionRepository[]): string | undefined {
    const target = known.find(entry => entry.key === key);
    return target && this.urlOf(target);
  }

  private newUrl({ forge: kind, repository }: { forge: string; repository: string }): string | undefined {
    const forge = this.options.forges.find(entry => entry.kind === kind);
    return forge && `${forge.origin}/${repository}`;
  }

  /** Refuses a Team that is not one of the person's: with a List or a guide its agents spend money. */
  private async admitTeam(user: User, team: string): Promise<void> {
    if (this.options.steps.manages(user) || (await this.options.ploeg.teams(user)).some(entry => entry.id === team)) return;
    throw new TaskError(403, 'team_forbidden', 'Choose one of your Teams for this project; its agents do the work.');
  }

  private admitList(list: WaitingList, project = ''): void {
    if (!this.options.trackers.some(tracker => tracker.kind === list.tracker)) invalid('Choose the List from your tracker.');
    const held = this.options.links.sources().find(source => source.connection === list.connection && source.project === list.id);
    const owner = held?.clientProject && held.clientProject !== project ? this.projects.project(held.clientProject) : undefined;
    if (owner && !owner.isDefault) throw new TaskError(409, 'list_in_project', `${held!.name} already belongs to ${owner.name}. A List belongs to one project.`);
  }

  private async register(user: User, chosen: ChosenRepository): Promise<string> {
    const known = await this.repositories(user);
    if ('key' in chosen) return known.some(entry => entry.key === chosen.key) ? chosen.key : invalid('Ploeg does not list that repository any more. Choose another one.');
    const there = known.find(entry => entry.forge === chosen.forge && named(entry).toLowerCase() === chosen.repository.toLowerCase());
    if (there) return there.key;
    const forge = this.options.forges.find(entry => entry.kind === chosen.forge) ?? invalid('Choose the repository from the list.');
    const key = repositoryKeyFor(chosen.repository, new Set(known.map(entry => entry.key)));
    const answer = await forge.register(user, { connection: chosen.connection, repository: chosen.repository, key, dryRun: false });
    if (answer.outcome === 'refused' || !answer.target) throw new TaskError(422, 'target_refused', [answer.message, ...answer.checks.filter(check => check.result === 'fail').map(check => check.text)].filter(Boolean).join(' '));
    this.options.joinRepositories();
    return answer.target.key;
  }

  private stored(key: string) { return this.options.links.repositories.repositories().filter(entry => entry.tenant === defaultTenant && entry.ploeg?.target === key); }

  private sessionLinks(key: string): boolean | null {
    const stored = this.stored(key);
    return stored.length ? stored.every(entry => entry.sessionLinks === true) : null;
  }

  private grant(user: User, project: ClientProject, key: string): void {
    if (project.tenant !== defaultTenant) return;
    for (const stored of this.stored(key)) if (this.options.steps.connects(user, [stored.key])) this.options.links.repositories.grant(user, stored.id, project);
  }

  private async linkedLists(user: User, id: string): Promise<{ tracker: SetupTracker; source: string; waiting: WaitingList }[]> {
    const answers = await Promise.all(this.options.trackers.map(async tracker => (await tracker.projectLists(user, id)).map(list => ({ tracker, source: list.id, waiting: { tracker: tracker.kind, connection: list.connection, id: list.list, name: list.name } }))));
    return answers.flat();
  }

  /** Every List of every tracker that is bound in Ploeg, with the agents on the steps of its tasks. */
  async boundLists(user: User): Promise<BoundList[]> { return (await Promise.all(this.options.trackers.map(tracker => tracker.listsWithAgents(user)))).flat(); }

  /** Puts agents on the steps of the tasks of a List, as an administrator or a Maintainer of every repository of its project. */
  async assignList(user: User, list: BoundList, choices: ListChoices): Promise<void> {
    const targets = list.project ? this.projects.project(list.project)?.targets ?? [] : [];
    const person = await this.maintaining(user, onlyThese(targets), 'Only an administrator, or a Maintainer of every repository its work goes to, changes the agents of this List.');
    await this.options.trackers.find(tracker => tracker.kind === list.tracker)?.assign(person, list.id, choices);
  }

  private async agentsReach(user: User, lists: { tracker: SetupTracker }[]): Promise<boolean> {
    return (await Promise.all([...new Set(lists.map(list => list.tracker))].map(tracker => tracker.listsNameAgents(user)))).some(Boolean);
  }

  private async linkAgain(user: User, id: string, lists: { tracker: SetupTracker; source: string; waiting: WaitingList }[]): Promise<void> {
    for (const { tracker, source, waiting } of lists) {
      const project = this.projects.project(id)!;
      this.projects.save({ ...project, waiting: [...project.waiting ?? [], waiting] });
      await tracker.unbind(user, source);
    }
    if (lists.length) await this.linkWaiting(user, id);
  }

  private async linkWaiting(user: User, id: string): Promise<void> {
    const project = this.projects.project(id)!;
    const [target, ...others] = project.targets ?? [];
    if (!project.waiting?.length || !target || !project.team) return;
    if (project.waiting.length > listLimit) throw new TaskError(409, 'project_lists_full', `A project takes at most ${listLimit} Lists.`);
    const known = await this.repositories(user);
    const ready = (key: string) => known.find(entry => entry.key === key)?.readiness === 'ready';
    if (!ready(target)) return;
    await this.admitTeam(user, project.team);
    const versions = buildersOf(project).slice(1);
    const choices = await this.options.standing(user, project, project.team, versions);
    for (const list of project.waiting) {
      const tracker = this.options.trackers.find(entry => entry.kind === list.tracker);
      const answer = await tracker?.bind(user, { connection: list.connection, list: { id: list.id, name: list.name }, team: project.team, default: target, allow: others.filter(ready), agent: project.agent ?? '', versions, dryRun: false }, choices);
      if (!answer?.source) throw new TaskError(422, 'list_refused', answer?.checks.filter(check => check.status === 'problem').map(check => check.text).filter(Boolean).join(' ') || `${list.name} could not be linked.`);
      this.options.links.placeSource(user, answer.source.id, project);
      const current = this.projects.project(id)!;
      this.projects.save({ ...current, waiting: (current.waiting ?? []).filter(entry => !sameList(entry, list)) });
    }
  }

  private async write(user: User, id: string, target: string, { usd, period, guideUsd }: ChosenGuide): Promise<void> {
    const team = this.projects.project(id)?.team;
    if (!team) throw new TaskError(409, 'project_without_team', 'Choose the Team of this project first; it writes the guide.');
    await this.admitTeam(user, team);
    const proven = [...user.maintains ?? []];
    await this.options.steps.confirmCap(user, { team, usd, period }, proven);
    await this.options.guide.start(user, { target, team, usd: guideUsd ?? await this.guideCap(user, team) ?? usd }, proven);
  }

  private async guideCap(user: User, id: string): Promise<number | null> {
    return this.options.guide.cap((await this.options.ploeg.teams(user)).find(team => team.id === id));
  }
}

const projectRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})$/;
const listsRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/lists$/;
const listRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/lists\/((?:waiting:)?[A-Za-z0-9_-]{1,64})$/;
const repositoriesRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/repositories$/;
const repositoryRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/repositories\/([A-Za-z0-9][A-Za-z0-9_.:-]{0,127})$/;
const linksRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/links$/;
const guideRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/guide$/;

/** One request to the project setup routes, as `http.ts` hands it over. */
export type ProjectSetupRequest = { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> };

/** Serves the routes that connect a project, or answers undefined for a path that is not one of them. A refusal is thrown with its status and code. */
export async function projectSetupRoute(setup: ProjectSetup, { method, path, user, body }: ProjectSetupRequest): Promise<{ status: number; body: unknown; location?: string } | undefined> {
  const only = (allowed: string, message: string) => { if (method !== allowed) throw new TaskError(405, 'method', message); };
  if (path === '/api/client-projects/options') { only('GET', 'Read what a project can be made of with GET.'); return { status: 200, body: await setup.offered(user) }; }
  if (path === '/api/client-projects/unfinished') { only('GET', 'Read the projects you did not finish with GET.'); return { status: 200, body: { projects: await setup.unfinished(user) } }; }
  if (path === '/api/client-projects/setup') {
    only('POST', 'Make a project and connect it with POST.');
    const made = await setup.create(user, await body());
    return { status: 201, body: made, location: `/api/client-projects/${made.project.id}` };
  }
  const project = projectRoute.exec(path);
  if (project && method === 'PATCH') return { status: 200, body: await setup.change(user, project[1], await body()) };
  const links = linksRoute.exec(path);
  if (links) { only('GET', 'Read what a project is connected to with GET.'); return { status: 200, body: await setup.standing(user, links[1]) }; }
  const guide = guideRoute.exec(path);
  if (guide) { only('POST', 'Let an agent write the guide of a repository with POST.'); return { status: 200, body: await setup.writeGuide(user, guide[1], await body()) }; }
  const repositories = repositoriesRoute.exec(path);
  if (repositories) { only('POST', 'Add a repository to a project with POST.'); return { status: 200, body: await setup.addRepository(user, repositories[1], await body()) }; }
  const repository = repositoryRoute.exec(path);
  if (repository && method === 'PATCH') return { status: 200, body: await setup.linkSessions(user, repository[1], repository[2], await body()) };
  if (repository) { only('DELETE', 'Take a repository off a project with DELETE, or change it with PATCH.'); return { status: 200, body: await setup.removeRepository(user, repository[1], repository[2]) }; }
  const lists = listsRoute.exec(path);
  if (lists) { only('POST', 'Add a List to a project with POST.'); return { status: 200, body: await setup.addList(user, lists[1], await body()) }; }
  const list = listRoute.exec(path);
  if (list) { only('DELETE', 'Take a List off a project with DELETE.'); return { status: 200, body: await setup.removeList(user, list[1], list[2]) }; }
  return undefined;
}
