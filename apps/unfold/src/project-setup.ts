import type { ProjectDesk, PublicProject } from './client-projects.ts';
import type { ChecklistLine } from './onboarding.ts';
import { connectedTools, type ScreenTool, type ToolState } from './connected-tools.ts';
import type { TeamSpendCap } from './hand-off-spend.ts';
import type { ClientProject, ClientProjects, WaitingList } from './integration-store.ts';
import { registeredRepositories, type PloegWorkTarget, type RegisteredTargets } from './ploeg-connection-api.ts';
import { PloegError, type PloegConnectionRepository, type PloegConnections, type PloegTeam } from './ploeg.ts';
import type { PrepareRecord } from './readiness-prepare.ts';
import { TaskError } from './task-providers/shared.ts';
import { defaultTenant } from './tenancy.ts';
import type { User } from './types.ts';

/** An account a project can take repositories or Lists from: its id and the name it goes by. */
export type SetupAccount = { id: string; account: string };
/** A forge or tracker the New project page offers, with the page that connects it, the accounts that work now and those that need a repair next to them. */
export type SetupTool = { kind: string; name: string; href: string | null; state: ToolState; accounts: SetupAccount[]; lost: string[] };
/** A repository Ploeg already knows: `ready` when agents can work in it, and the projects that name it. */
export type SetupRepository = { key: string; name: string; forge: string; ready: boolean; projects: string[] };
/** A Team a project can name, with its spend cap; null when it has none, left out when Ploeg does not say. */
export type SetupTeam = { id: string; spendCap?: TeamSpendCap | null };
/** What the New project page offers `user`. `manage` says whether they may add repositories and Lists; `tenants` are those they may add a project to; `lists` are those that belong to a project already. */
export type SetupOptions = { demo: boolean; manage: boolean; tenants: string[]; home: string; forges: SetupTool[]; trackers: SetupTool[]; repositories: SetupRepository[]; lists: { connection: string; id: string; project: string }[]; teams: SetupTeam[] };

/**
 * Where one repository of a project stands: `ready`, `needs_guide` when only AGENTS.md is missing, `preparing` while an
 * agent writes it, `review` while its pull request waits for a person, `stopped` when that agent needs one, `not_ready`
 * for anything Ploeg offers no repair for, `disconnected` when the account behind it no longer works, or `unknown` when
 * Ploeg does not list it.
 */
export type RepositoryStanding = { key: string; name: string; state: 'ready' | 'needs_guide' | 'preparing' | 'review' | 'stopped' | 'not_ready' | 'disconnected' | 'unknown'; reason: string; pullRequestUrl: string; workItemId: string };
/** One List of a project: `waiting` until its repository is ready and a person links it, else how its binding fares. */
export type ListStanding = { id: string; list: string; connection: string; name: string; member: string; repository: string; state: 'waiting' | 'works' | 'attention' | 'stopped' | 'paused'; text: string; action: ChecklistLine['action'] | null };
/** What a project is connected to, read from Ploeg now. `guideUsd` is the most an agent of the Team may spend on writing a repository's AGENTS.md. */
export type ProjectLinks = { manage: boolean; repositories: RepositoryStanding[]; lists: ListStanding[]; team: SetupTeam & { guideUsd?: number } | null; unread: boolean };
/** A project after a step of its setup. `problem` says why a step after the project itself did not go through; the project keeps what did. */
export type SetupOutcome = { project: PublicProject; links: ProjectLinks; problem: { code: string; message: string } | null };

/** A forge people connect from the screen, as far as a project needs it. */
export type SetupForge = {
  kind: string; tool(user: User): Promise<ScreenTool>; usableConnections(user: User): Promise<SetupAccount[]>;
  register(user: User, input: unknown): Promise<{ outcome: 'accepted' | 'refused'; message: string; reason: string | null; checks: { result: string; text: string }[]; target: { key: string } | null }>;
};
/** A tracker people connect from the screen, as far as a project needs it. */
export type SetupTracker = {
  kind: string; tool(user: User): Promise<ScreenTool>; usableConnections(user: User): Promise<SetupAccount[]>;
  bind(user: User, input: Record<string, unknown>): Promise<{ checks: { status: string; text: string }[]; source?: { id: string } }>;
  unbind(user: User, sourceId: string): Promise<unknown>;
  projectLists(user: User, project: string): Promise<{ id: string; list: string; connection: string; name: string; member: string; repository: string; paused: boolean; line: ChecklistLine }[]>;
};
type Sources = {
  projects: ClientProjects;
  sources(): { id: string; name: string; connection: string; project: string; clientProject?: string }[];
  placeSource(user: User, sourceId: string, project: ClientProject): unknown;
  repositories: { repositories(): { id: string; tenant: string; name: string; ploeg?: { target: string } }[]; grant(user: User, id: string, project: ClientProject): void; revoke(user: User, project: ClientProject, id?: string): void };
};
type Ploeg = { isDemo: boolean; connections(user: User, fresh?: boolean): Promise<PloegConnections>; routing(user: User, fresh?: boolean): Promise<{ all: PloegTeam[] }>; teams(user: User): Promise<PloegTeam[]> };
type Guide = { cap(team: PloegTeam | undefined): number | null; standing(user: User, target: string): Promise<PrepareRecord | undefined>; start(user: User, input: unknown): Promise<unknown> };
type Steps = { manages(user: User): boolean; confirmCap(user: User, input: unknown): Promise<unknown> };
type Options = { desk: ProjectDesk; links: Sources; ploeg: Ploeg; targets: RegisteredTargets; steps: Steps; guide: Guide; forges: SetupForge[]; trackers: SetupTracker[]; joinRepositories: () => Promise<void>; addsRepositories: () => Promise<boolean> };

type ChosenRepository = { key: string } | { forge: string; connection: string; repository: string };
type ChosenGuide = { usd: number; period: string; guideUsd?: number };

const listLimit = 10;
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

const sameList = (one: { connection: string; id: string }, other: { connection: string; id: string }) => one.connection === other.connection && one.id === other.id;

const unusable: Record<string, string> = {
  installation_suspended: 'Unfold is suspended on the forge. Allow it there again.',
  grant_revoked: 'The account agents use may no longer push to it. Give that account access again on the forge.',
  repository_gone: 'The forge no longer has this repository. Take it off this project and choose another.',
  repository_moved: 'The repository has another name or place on the forge now. Take it off this project and add it again.',
};

const listState = (line: ChecklistLine, paused: boolean): ListStanding['state'] => paused ? 'paused' : line.status === 'ok' ? 'works' : line.status === 'problem' || line.status === 'pending' ? 'stopped' : 'attention';

/**
 * Makes a Client Project and connects it in one go (system ADR-0069): the repository is registered in Ploeg when it
 * is new, the List is bound to the project's Team, and a List whose repository is not ready yet waits on the project
 * until a person links it. Every step runs through the same admission as on its own page, as the person who asked, so
 * the project adds no authority of its own.
 */
export class ProjectSetup {
  private readonly options: Options;
  constructor(options: Options) { this.options = options; }

  private get projects(): ClientProjects { return this.options.links.projects; }

  private async repositories(user: User, targets: RegisteredTargets = this.options.targets): Promise<PloegConnectionRepository[]> {
    const { repositories } = await this.options.ploeg.connections(user, true);
    return [...repositories, ...await registeredRepositories(user, repositories, targets)];
  }

  private async tools(user: User, manage: boolean, tools: (SetupForge | SetupTracker)[]): Promise<SetupTool[]> {
    const screens = await Promise.all(tools.map(tool => tool.tool(user)));
    const accounts = await Promise.all(tools.map(tool => manage ? tool.usableConnections(user) : []));
    return connectedTools(screens, null).map((tool, index) => ({ kind: tool.kind, name: tool.name, href: manage ? tool.href : null, state: tool.state, accounts: accounts[index], lost: tool.lost }));
  }

  /** Everything the New project page can offer `user` before a forge or tracker is asked for its repositories or Lists. */
  async offered(user: User): Promise<SetupOptions> {
    const { ploeg, desk, trackers, steps, addsRepositories } = this.options;
    const forges = await addsRepositories() ? this.options.forges : [];
    const manage = steps.manages(user);
    const [repositories, teams, offeredForges, offeredTrackers] = await Promise.all([this.repositories(user), manage ? ploeg.routing(user).then(answer => answer.all) : ploeg.teams(user), this.tools(user, manage, forges), this.tools(user, manage, trackers)]);
    const tenants = desk.list(user).filter(entry => entry.mayEdit);
    const naming = (key: string) => tenants.flatMap(entry => entry.projects).filter(project => project.targets.includes(key)).map(project => project.name);
    return {
      demo: ploeg.isDemo, manage, tenants: tenants.map(entry => entry.tenant), home: defaultTenant, forges: offeredForges, trackers: offeredTrackers,
      repositories: repositories.map(repository => ({ key: repository.key, name: named(repository), forge: repository.forge, ready: repository.readiness === 'ready', projects: naming(repository.key) })),
      lists: manage ? this.listsInProjects() : [],
      teams: teams.map(team => ({ id: team.id, ...(team.spendCap === undefined ? {} : { spendCap: team.spendCap }) })),
    };
  }

  private listsInProjects(): SetupOptions['lists'] {
    return this.options.links.sources().flatMap(source => {
      const project = source.clientProject ? this.projects.project(source.clientProject) : undefined;
      return project && !project.isDefault ? [{ connection: source.connection, id: source.project, project: project.name }] : [];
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
    if (chosen && !('key' in chosen) || list) this.admitHome(user, input.tenant);
    if (list && !chosen) return invalid('Choose the repository the work of this List goes to.');
    if (list && !short(input.team)) return invalid('Choose the Team that does the work of this List.');
    if (list) this.admitList(list);
    const key = chosen && await this.register(user, chosen);
    const made = this.options.desk.create(user, { ...input, targets: key ? [key] : [] });
    const project = this.projects.project(made.id)!;
    if (key) this.grant(user, project, key);
    if (list) this.projects.save({ ...project, waiting: [list] });
    return this.outcome(user, project.id, () => this.linkWaiting(user, project.id));
  }

  /** Changes what people wrote or chose on a project. A new Team or other repositories reach the Lists that are linked already, so with Lists only an administrator changes those. */
  async change(user: User, id: string, input: Record<string, unknown>): Promise<Pick<SetupOutcome, 'project' | 'problem'>> {
    const before = this.options.desk.editableProject(user, id);
    const team = input.team === undefined ? before.team ?? '' : short(input.team);
    const targets = input.targets === undefined ? before.targets ?? [] : input.targets;
    const reroutes = team !== (before.team ?? '') || JSON.stringify(targets) !== JSON.stringify(before.targets ?? []);
    const lists = reroutes ? await this.linkedLists(user, id) : [];
    if (lists.length) {
      if (!team) throw new TaskError(409, 'project_without_team', 'The Lists of this project need a Team. Take the Lists off first.');
      if (Array.isArray(targets) && !targets.length) throw new TaskError(409, 'project_without_repository', 'The Lists of this project need a repository. Take the Lists off first.');
      if (!this.options.steps.manages(user)) throw new TaskError(403, 'forbidden', 'The Lists of this project send their work to its Team and repositories, so only an administrator changes those.');
    }
    this.options.desk.change(user, id, input);
    const problem = lists.length ? await this.attempt(() => this.linkAgain(user, id, lists)) : null;
    return { project: this.options.desk.shown(user, id), problem };
  }

  /** What `project` is connected to now, as `user` may see it. */
  async standing(user: User, id: string): Promise<ProjectLinks> {
    const project = this.options.desk.held(user, id);
    const manage = this.options.steps.manages(user) && project.tenant === defaultTenant;
    const registered = this.options.targets(user).catch((): PloegWorkTarget[] => []);
    const [repositories, targets, teams, linked] = await Promise.all([
      this.repositories(user, () => registered).catch(() => null), registered, this.options.ploeg.teams(user).catch(() => null),
      Promise.all(this.options.trackers.map(tracker => tracker.projectLists(user, id))).then(answers => answers.flat()),
    ]);
    const standings = await Promise.all((project.targets ?? []).map(key => this.repositoryStanding(user, key, repositories, targets.find(target => target.key === key && target.state === 'invalid'))));
    const waiting = await this.waitingLists(user, project, standings[0]);
    const team = project.team ? teams?.find(entry => entry.id === project.team) : undefined;
    const guideUsd = this.options.guide.cap(team);
    return {
      manage, unread: repositories === null, repositories: standings,
      team: project.team ? { id: project.team, ...(team?.spendCap === undefined ? {} : { spendCap: team.spendCap }), ...(guideUsd === null ? {} : { guideUsd }) } : null,
      lists: [...linked.map(({ line, paused, ...list }) => ({ ...list, state: listState(line, paused), text: line.status === 'ok' ? '' : [line.text, line.fix].filter(Boolean).join(' '), action: line.action ?? null })), ...waiting],
    };
  }

  private async waitingLists(user: User, project: ClientProject, first: RepositoryStanding | undefined): Promise<ListStanding[]> {
    if (!project.waiting?.length) return [];
    const members = new Map((await Promise.all(this.options.trackers.map(tracker => tracker.usableConnections(user).catch(() => [])))).flat().map(entry => [entry.id, entry.account]));
    return project.waiting.map(list => ({ id: `waiting:${list.id}`, list: list.id, connection: list.connection, name: list.name, member: members.get(list.connection) ?? '', repository: first?.name ?? '', state: 'waiting' as const, text: '', action: null }));
  }

  private async repositoryStanding(user: User, key: string, repositories: PloegConnectionRepository[] | null, invalid?: PloegWorkTarget): Promise<RepositoryStanding> {
    const found = repositories?.find(entry => entry.key === key);
    const at = (state: RepositoryStanding['state'], more: Partial<RepositoryStanding> = {}): RepositoryStanding => ({ key, name: found ? named(found) : key, state, reason: '', pullRequestUrl: '', workItemId: '', ...more });
    if (!found && invalid?.invalidReason === 'connection_unusable') return at('disconnected', { name: invalid.repository });
    if (!found && invalid) return at('not_ready', { name: invalid.repository, reason: unusable[invalid.invalidReason ?? ''] ?? '' });
    if (!found) return at('unknown', { reason: repositories ? 'Ploeg does not list this repository any more.' : 'Ploeg did not answer.' });
    if (found.readiness === 'ready') return at('ready');
    const record = await this.options.guide.standing(user, key).catch(() => undefined);
    const open = record?.pullRequest && record.pullRequest.state !== 'closed' ? record.pullRequest.url : '';
    const workItemId = record?.workItemId ?? '';
    if (open) return at('review', { pullRequestUrl: open, workItemId });
    if (record?.state === 'admitted') return at(record.ploegState === 'needs_human' ? 'stopped' : 'preparing', { workItemId });
    return at(found.prepareAvailable === true ? 'needs_guide' : 'not_ready', { reason: found.reason });
  }

  /** Adds a repository to a project, registering it in Ploeg first when it is new. Lists already linked are linked again, so their tasks may go there too. */
  async addRepository(user: User, id: string, input: Record<string, unknown>): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    const chosen = repositoryChoice(input) ?? invalid('Choose the repository from the list.');
    const lists = await this.linkedLists(user, id);
    if (!('key' in chosen) || lists.length) this.admitHome(user, project.tenant);
    const key = await this.register(user, chosen);
    const targets = project.targets ?? [];
    if (!targets.includes(key)) this.options.desk.change(user, id, { targets: [...targets, key] });
    this.grant(user, this.projects.project(id)!, key);
    return this.outcome(user, id, () => this.linkAgain(user, id, lists));
  }

  /** Takes a repository off a project. It stays connected to Unfold. Refused while the project's Lists send their work there by default. */
  async removeRepository(user: User, id: string, key: string): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    const targets = project.targets ?? [];
    if (!targets.includes(key)) throw new TaskError(404, 'repository_not_found', 'This project does not name that repository. Reload the page.');
    const lists = await this.linkedLists(user, id);
    if (targets[0] === key && (lists.length || project.waiting?.length)) throw new TaskError(409, 'repository_in_use', 'The Lists of this project send their work to this repository. Take the Lists off first.');
    if (lists.length) this.admitHome(user, project.tenant);
    this.options.desk.change(user, id, { targets: targets.filter(entry => entry !== key) });
    for (const stored of this.stored(key)) this.options.links.repositories.revoke(user, project, stored.id);
    return this.outcome(user, id, () => this.linkAgain(user, id, lists));
  }

  /** Links a List to a project, or the Lists that wait on it when the input names none. */
  async addList(user: User, id: string, input: Record<string, unknown>): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    this.admitHome(user, project.tenant);
    const list = Object.keys(input).length ? listChoice(input) : null;
    if (list) {
      this.admitList(list, id);
      if (!project.targets?.length) throw new TaskError(409, 'project_without_repository', 'Choose the repository of this project first; the work of the List goes there.');
      if (!project.team) throw new TaskError(409, 'project_without_team', 'Choose the Team of this project first; it does the work of the List.');
      this.projects.save({ ...project, waiting: [...(project.waiting ?? []).filter(entry => !sameList(entry, list)), list] });
    }
    return this.outcome(user, id, () => this.linkWaiting(user, id));
  }

  /** Takes a List off a project: Ploeg stops taking its tasks. A List that still waits is only forgotten. */
  async removeList(user: User, id: string, listId: string): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    this.admitHome(user, project.tenant);
    const waiting = project.waiting?.find(entry => `waiting:${entry.id}` === listId);
    if (waiting) this.projects.save({ ...project, waiting: project.waiting!.filter(entry => entry !== waiting) });
    else {
      const linked = (await this.linkedLists(user, id)).find(entry => entry.source === listId);
      if (!linked) throw new TaskError(404, 'source_not_found', 'This project has no such List. Reload the page.');
      await linked.tracker.unbind(user, linked.source);
    }
    return this.outcome(user, id, async () => {});
  }

  /** Lets an agent write the AGENTS.md of a repository of the project, once the person confirmed the Team's spend cap and the most the guide may cost. */
  async writeGuide(user: User, id: string, input: Record<string, unknown>): Promise<SetupOutcome> {
    const project = this.options.desk.editableProject(user, id);
    this.admitHome(user, project.tenant);
    const guide = guideChoice(input) ?? invalid(guideInput);
    const key = short(input.repository);
    if (!project.targets?.includes(key)) throw new TaskError(404, 'repository_not_found', 'This project does not name that repository. Reload the page.');
    await this.write(user, id, key, guide);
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

  private admitHome(user: User, tenant: unknown): void {
    if (!this.options.steps.manages(user)) throw new TaskError(403, 'forbidden', 'Only an administrator adds repositories and Lists. You can use the repositories that are there.');
    if (tenant !== undefined && tenant !== '' && tenant !== null && tenant !== defaultTenant) throw new TaskError(409, 'project_tenant', 'Repositories and Lists added from the screen belong to the installation’s own Tenant. For this Tenant the person who installed Unfold adds them.');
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
    await this.options.joinRepositories();
    return answer.target.key;
  }

  private stored(key: string) { return this.options.links.repositories.repositories().filter(entry => entry.tenant === defaultTenant && entry.ploeg?.target === key); }

  private grant(user: User, project: ClientProject, key: string): void {
    if (project.tenant !== defaultTenant || !this.options.steps.manages(user)) return;
    for (const stored of this.stored(key)) this.options.links.repositories.grant(user, stored.id, project);
  }

  private async linkedLists(user: User, id: string): Promise<{ tracker: SetupTracker; source: string; waiting: WaitingList }[]> {
    const answers = await Promise.all(this.options.trackers.map(async tracker => (await tracker.projectLists(user, id)).map(list => ({ tracker, source: list.id, waiting: { tracker: tracker.kind, connection: list.connection, id: list.list, name: list.name } }))));
    return answers.flat();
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
    for (const list of project.waiting) {
      const tracker = this.options.trackers.find(entry => entry.kind === list.tracker);
      const answer = await tracker?.bind(user, { connection: list.connection, list: { id: list.id, name: list.name }, team: project.team, default: target, allow: others.filter(ready), dryRun: false });
      if (!answer?.source) throw new TaskError(422, 'list_refused', answer?.checks.filter(check => check.status === 'problem').map(check => check.text).filter(Boolean).join(' ') || `${list.name} could not be linked.`);
      this.options.links.placeSource(user, answer.source.id, project);
      const current = this.projects.project(id)!;
      this.projects.save({ ...current, waiting: (current.waiting ?? []).filter(entry => !sameList(entry, list)) });
    }
  }

  private async write(user: User, id: string, target: string, { usd, period, guideUsd }: ChosenGuide): Promise<void> {
    const team = this.projects.project(id)?.team;
    if (!team) throw new TaskError(409, 'project_without_team', 'Choose the Team of this project first; it writes the guide.');
    await this.options.steps.confirmCap(user, { team, usd, period });
    await this.options.guide.start(user, { target, team, usd: guideUsd ?? await this.guideCap(user, team) ?? usd });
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
  if (repository) { only('DELETE', 'Take a repository off a project with DELETE.'); return { status: 200, body: await setup.removeRepository(user, repository[1], repository[2]) }; }
  const lists = listsRoute.exec(path);
  if (lists) { only('POST', 'Add a List to a project with POST.'); return { status: 200, body: await setup.addList(user, lists[1], await body()) }; }
  const list = listRoute.exec(path);
  if (list) { only('DELETE', 'Take a List off a project with DELETE.'); return { status: 200, body: await setup.removeList(user, list[1], list[2]) }; }
  return undefined;
}
