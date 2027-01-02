import { createHash, randomBytes } from 'node:crypto';
import { actionContext } from './action-records.ts';
import type { ClientProject, ClientProjects, ProjectFile, ProjectNote, ProjectSettings } from './integration-store.ts';
import type { WorkAudience } from './notify/service.ts';
import { buildersOf } from './start-agents.ts';
import type { ShownPermission, StandingPermission } from './start-permissions.ts';
import { waitingQuestion } from '../public/core/blackboard.js';
import { detailReason } from '../public/core/reasons.js';
import { displayState } from '../public/core/states.js';
import { waitsOnReader } from './ploeg-own-work.ts';
import { PloegError, contextInput, type PloegClient, type PloegConnectionRepository, type PloegDetail } from './ploeg.ts';
import { deliveryText, readDelivery, type Delivery } from './project-delivery.ts';
import { projectUpdate, updateDays, updateReads, type ProjectUpdate } from './project-update.ts';
import { TaskError } from './task-providers/shared.ts';
import { actsFor, administers, type TenantScope } from './tenant-scope.ts';
import { defaultTenant, ownership, validTenancyId } from './tenancy.ts';
import type { User } from './types.ts';

const nameLimit = 80;
const goalLimit = 500;
const briefLimit = 10_000;
const targetLimit = 20;
const budgetLimit = 10_000;
const versionLimit = 5;
export const agentPattern = /^[a-z0-9][a-z0-9._-]{0,63}(?:\/[a-z0-9][a-z0-9._-]{0,63})?$/;
/** The most files a Client Project holds, the largest one, and how much they may be together, in bytes. */
export const projectFileLimits = { files: 10, bytes: 5 * 1024 * 1024, total: 20 * 1024 * 1024 } as const;
/** The most notes a Client Project keeps, and how long one may be. */
export const projectNoteLimits = { notes: 50, characters: 500 } as const;
const workShown = 12;
const projectsAtHand = 6;
const waitsForLimit = 600;
const waitingStates: ReadonlySet<string> = new Set(['needs_human', 'awaiting_review', 'stale']);
const targetPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

/** A Client Project as people see it: every setting present, with its files. */
export type PublicProject = { id: string; tenant: string; client?: string; slug: string; name: string; isDefault: boolean; goal: string; brief: string; targets: string[]; team: string; agent: string; versions: string[]; budgetUsd: number | null; delivery: Delivery | null; files: ProjectFile[]; notes: ProjectNote[]; createdAt: string; createdBy: string; updatedAt: string; updatedBy: string };
/** The Client Projects of one Tenant. `visible` says whether the Tenant has a Client; `mayEdit` whether the person may add and change projects there. */
export type TenantProjects = { tenant: string; visible: boolean; mayEdit: boolean; projects: PublicProject[]; suggested?: { name: string; targets: string[]; lists: string[] }[] };
/** A Work Item of a project, as the person's Teams let them see it: started there by `startedBy`, or from a task in `list`. `waitsFor` is the question an agent asked or the reason it stopped, while it needs a person, and empty otherwise. `agent` is the key of the agent somebody chose for it, or empty; `versionOf` names the first version of its task when it is another one. */
export type StartedWork = { agent: string; versionOf: string; id: string; title: string; state: string; waitsFor: string; team: string; repository: string; pullRequestUrl: string; startedAt: string; startedBy: string; list: string };
/** One project with what its page shows. `gives` is the text its work starts with, word for word; `work` holds the newest started Work Items the person may see out of `started`; `permissions` holds what people let the AI clients they connected start here without asking, or null where Unfold serves none over HTTPS; `audience` says who hears that its work waits, or null for a person who may not edit it, before any work and where Unfold tells nobody anything. */
export type ProjectDetail = { project: PublicProject; mayEdit: boolean; gives: string; work: StartedWork[]; waitingShown: boolean; started: number; workError: string; permissions: ShownPermission[] | null; audience: WorkAudience | null };
/** A project a person can start work from. `targets` are the ready repositories it leaves them; `revision` changes with anything an agent would get, and an AI client reads in `permission` what its person allows it to start here without asking. */
export type StartProject = { id: string; name: string; gives: string; team: string; agent: string; versions: string[]; targets: string[]; budgetUsd: number | null; files: { name: string; bytes: number }[]; revision: string; permission?: StandingPermission | null };
/** What became of each project file after the work started: when Ploeg stored it, or why it did not. */
export type SentFiles = { stored: { name: string; addedAt: string }[]; failed: { name: string; message: string }[] };

/** The Ploeg calls a Client Project needs. */
export type ProjectPloeg = Pick<PloegClient, 'detail' | 'addContext' | 'teams' | 'items'>;
/** Who hears that work waits, for the work `teams` do in one Tenant, as `user` may read it. */
export type ProjectAudience = (user: User, tenant: string, teams: string[]) => Promise<WorkAudience | undefined>;
/** Who reaches and edits which Tenant's projects. */
export type ProjectReach = { enforced: boolean; reachedTenants(user: User): string[] };

/** One request to the Client Project routes, as `http.ts` hands it over. */
export type ClientProjectRequest = { browser?: boolean; method: string; path: string; query: URLSearchParams; user: User; body: () => Promise<Record<string, unknown>>; upload: (limit: number) => Promise<Buffer> };
/** What a Client Project route answers: JSON, or a file to download. */
export type ClientProjectAnswer = { status: number; body: unknown; location?: string } | { file: { name: string; content: Buffer } };

const invalid = (message: string): never => { throw new TaskError(400, 'project_invalid', message); };
const notFound = (): never => { throw new TaskError(404, 'project_not_found', 'There is no such project, or it is outside what your account may see.'); };

function written(value: unknown, label: string, max: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return invalid(`${label} must be text.`);
  const text = value.replace(/\r\n/g, '\n').trim();
  if (text.length > max) return invalid(`${label} must be at most ${max.toLocaleString('en-US')} characters.`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return invalid(`${label} holds characters that are not text.`);
  return text;
}

function projectName(value: unknown): string {
  const name = written(value, 'Name', nameLimit).replace(/\s+/g, ' ');
  return name || invalid('Give the project a name.');
}

function projectTargets(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some(entry => typeof entry !== 'string' || !targetPattern.test(entry))) return invalid('Choose repositories from the list.');
  const targets = [...new Set(value as string[])];
  return targets.length > targetLimit ? invalid(`A project names at most ${targetLimit} repositories. Leave the list empty to allow any.`) : targets;
}

function projectTeam(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  return typeof value === 'string' && targetPattern.test(value) ? value : invalid('Choose a Team from the list.');
}

function projectAgent(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  return typeof value === 'string' && agentPattern.test(value) ? value : invalid('Choose an agent from the list.');
}

function projectVersions(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some(entry => typeof entry !== 'string' || !agentPattern.test(entry))) return invalid('Choose agents from the list.');
  const versions = [...new Set(value as string[])];
  return versions.length > versionLimit ? invalid(`At most ${versionLimit + 1} agents can build one task.`) : versions;
}

function projectBudget(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.01 || value > budgetLimit) return invalid(`The budget must be between $0.01 and $${budgetLimit.toLocaleString('en-US')}.`);
  return Math.round(value * 100) / 100;
}

function projectDelivery(value: unknown): Delivery | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return readDelivery(value) ?? invalid('Choose a proof for every kind of work, from the list.');
}

const readers: { [Key in keyof ProjectSettings]-?: (value: unknown) => ProjectSettings[Key] } = {
  goal: value => written(value, 'Goal', goalLimit) || undefined,
  brief: value => written(value, 'Brief', briefLimit) || undefined,
  targets: value => { const targets = projectTargets(value); return targets.length ? targets : undefined; },
  team: value => projectTeam(value) || undefined,
  agent: value => projectAgent(value) || undefined,
  versions: value => { const versions = projectVersions(value); return versions.length ? versions : undefined; },
  budgetUsd: projectBudget,
  delivery: projectDelivery,
};

function settings(input: Record<string, unknown>): Partial<ProjectSettings> {
  return Object.fromEntries(Object.entries(readers).filter(([key]) => Object.hasOwn(input, key)).map(([key, read]) => [key, read(input[key])]));
}

/**
 * The text a project adds after what a person wrote, or '' when it has no goal, no brief, no notes and no delivery. It names its source and
 * says that the task wins, so an agent can tell the standing brief from the work it was asked for.
 */
export function projectText(project: Pick<ClientProject, 'name' | 'goal' | 'brief' | 'notes'> & { delivery?: Delivery | null }): string {
  if (!project.goal && !project.brief && !project.notes?.length && !project.delivery) return '';
  return [`## Project: ${project.name}`, project.goal ? `Goal: ${project.goal}` : '', project.brief ?? '', project.notes?.length ? `What people decided on the way:\n\n${project.notes.map(note => `- ${note.text}`).join('\n')}` : '', project.delivery ? deliveryText(project.delivery) : '', 'This section comes from the project in Unfold and goes with all work started there. Where it and the task above disagree, follow the task.'].filter(Boolean).join('\n\n');
}

function presented(project: ClientProject, files: ProjectFile[]): PublicProject {
  return {
    id: project.id, tenant: project.tenant, ...(project.client ? { client: project.client } : {}), slug: project.slug, name: project.name, isDefault: project.isDefault,
    goal: project.goal ?? '', brief: project.brief ?? '', targets: project.targets ?? [], team: project.team ?? '', agent: project.agent ?? '', versions: buildersOf(project).slice(1), budgetUsd: project.budgetUsd ?? null, delivery: project.delivery ?? null, files, notes: project.notes ?? [],
    createdAt: project.createdAt, createdBy: project.createdBy, updatedAt: project.updatedAt ?? project.createdAt, updatedBy: project.updatedBy ?? project.createdBy,
  };
}

function whyWaiting(detail: PloegDetail): string {
  if (!['needs_human', 'stale'].includes(displayState(detail.item))) return '';
  const reason = detailReason(detail);
  return String(waitingQuestion(detail, reason)?.text ?? reason?.sentence ?? '').slice(0, waitsForLimit);
}

/** Who started work, as its project shows it: the person, and the AI client they started it through unless that is Unfold's own chat. */
function starter(user: User): string {
  const { scope, via = '' } = actionContext.getStore() ?? {};
  if (scope !== 'mcp') return user.name;
  const client = via.replace(/^mcp:/, '').replace(/ v?\d[\w.+-]*$/, '');
  if (client === 'unfold-chat') return user.name;
  return `${user.name}, through ${client && client !== 'unnamed client' ? client : 'an AI client'}`;
}

const revisionOf = (project: PublicProject) => createHash('sha256').update(JSON.stringify([project.name, project.goal, project.brief, project.targets, project.team, project.agent, project.budgetUsd, project.files.map(file => [file.name, file.sha256]), ...(project.delivery ? [project.delivery] : []), ...(project.versions.length ? [{ versions: project.versions }] : []), ...(project.notes.length ? [{ notes: project.notes.map(note => note.text) }] : [])])).digest('hex').slice(0, 16);
const givesNothing = (project: PublicProject) => !project.goal && !project.brief && !project.targets.length && !project.team && !project.agent && !project.versions.length && project.budgetUsd === null && !project.delivery && !project.files.length && !project.notes.length;

/**
 * Client Projects as the place work starts from: what people write once, a goal, a brief, files, repositories, a default
 * Team and a budget, and what every Work Item started there gets with it. Everything stays in Unfold; Ploeg only sees
 * the text, the budget and the files of the Work Items a person starts.
 */
export class ProjectDesk {
  private readonly projects: ClientProjects;
  private readonly reach: ProjectReach;
  private readonly tenants: Pick<TenantScope, 'workItemOwner' | 'repositories' | 'sources'>;
  private readonly ploeg: ProjectPloeg;
  private readonly now: () => string;
  private readonly release: (user: User, project: ClientProject) => void;
  private readonly arrivals: (user: User, project: ClientProject) => Promise<void>;
  private readonly permissions: (user: User, projectId: string) => ShownPermission[] | null;
  private readonly audience: ProjectAudience;
  private readonly read: (user: User, detail: ProjectDetail) => void;
  /** The Work Items whose agent stopped only to go on with what a person said: they wait for Unfold, not for a person. */
  private readonly corrected: () => ReadonlySet<string>;
  constructor({ projects, reach, tenants, ploeg, release, arrivals = async () => {}, permissions = () => null, audience = async () => undefined, read = () => {}, corrected = () => new Set(), now = () => new Date().toISOString() }: { projects: ClientProjects; reach: ProjectReach; tenants: Pick<TenantScope, 'workItemOwner' | 'repositories' | 'sources'>; ploeg: ProjectPloeg; release: (user: User, project: ClientProject) => void; arrivals?: (user: User, project: ClientProject) => Promise<void>; permissions?: (user: User, projectId: string) => ShownPermission[] | null; audience?: ProjectAudience; read?: (user: User, detail: ProjectDetail) => void; corrected?: () => ReadonlySet<string>; now?: () => string }) {
    this.projects = projects;
    this.reach = reach;
    this.tenants = tenants;
    this.ploeg = ploeg;
    this.now = now;
    this.release = release;
    this.arrivals = arrivals;
    this.permissions = permissions;
    this.audience = audience;
    this.read = read;
    this.corrected = corrected;
  }

  /** Whether the person may add and change what belongs to a Tenant. */
  mayEdit(user: User, tenant: string): boolean { return user.role !== 'viewer' && (!this.reach.enforced || actsFor(user, { tenant })); }

  private found(user: User, id: string): ClientProject {
    const project = this.projects.project(id);
    return project && this.reach.reachedTenants(user).includes(project.tenant) ? project : notFound();
  }

  private confirmEditor(user: User, tenant: string): void {
    if (!this.mayEdit(user, tenant)) throw new TaskError(403, 'forbidden', 'Viewers cannot change projects.');
    const scope = actionContext.getStore()?.scope;
    if (scope && scope !== 'browser') throw new TaskError(403, 'browser_only', 'Change projects from Unfold in your browser: agents follow what they say.');
  }

  private annotated(user: User, id: string): ClientProject {
    const project = this.found(user, id);
    if (!this.mayEdit(user, project.tenant)) throw new TaskError(403, 'forbidden', 'Viewers cannot change projects.');
    if (actionContext.getStore()?.scope === 'mcp') throw new TaskError(403, 'person_only', 'Only a person writes down what every agent has to know.');
    return project;
  }

  private editable(user: User, id: string): ClientProject {
    const project = this.found(user, id);
    this.confirmEditor(user, project.tenant);
    return project;
  }

  /** The name of a project, or undefined when it is gone or the person may not read it. */
  nameFor(user: User, id: string): string | undefined {
    const project = this.projects.project(id);
    return project && this.reach.reachedTenants(user).includes(project.tenant) ? project.name : undefined;
  }

  /** A project the person may read, as Unfold stores it. */
  held(user: User, id: string): ClientProject { return this.found(user, id); }

  /** A project the person may change, as Unfold stores it. */
  editableProject(user: User, id: string): ClientProject { return this.editable(user, id); }

  /** Keeps Work Items as work of a project the person may edit, with the List their ticket stands in. Asked for before the work starts, so that a project nobody may use starts nothing. */
  keeping(user: User, id: string): (workItemIds: string[], list?: string) => void {
    const project = this.found(user, id);
    if (!this.mayEdit(user, project.tenant)) throw new TaskError(403, 'forbidden', 'Viewers cannot start work in a project.');
    return (workItemIds, list = '') => { for (const workItemId of workItemIds) this.projects.recordWork(id, workItemId, { by: starter(user), at: this.now(), list }); };
  }

  /** The other projects of the Client a project belongs to, all of the same Tenant; none when it names no Client. */
  ofSameClient({ id, tenant, client }: ClientProject): ClientProject[] { return client ? this.projects.list(tenant).filter(other => other.id !== id && other.client === client) : []; }

  /** A project the person may read, as the screens show it. */
  shown(user: User, id: string): PublicProject { return this.present(this.found(user, id)); }

  private present(project: ClientProject): PublicProject { return presented(project, this.projects.files(project.id)); }

  private freeName(tenant: string, name: string, except = ''): void {
    if (this.projects.list(tenant).some(entry => entry.id !== except && entry.name.toLowerCase() === name.toLowerCase())) throw new TaskError(409, 'project_name_taken', `There is already a project called ${name}.`);
  }

  private touched(project: ClientProject, user: User): ClientProject { return { ...project, updatedAt: this.now(), updatedBy: user.name }; }

  /** The projects of every Tenant the person reaches, Own work first. */
  list(user: User, offerLists = false): TenantProjects[] {
    return this.reach.reachedTenants(user).map(tenant => {
      const files = this.projects.filesForTenant(tenant);
      const projects = this.projects.list(tenant).map(project => presented(project, files.get(project.id) ?? []));
      const mayEdit = this.mayEdit(user, tenant);
      const suggested = offerLists && mayEdit && administers(user, { tenant }, this.reach.enforced) ? this.configured(user, tenant, projects) : [];
      return { tenant, visible: this.projects.visible(tenant), mayEdit, projects, ...(suggested.length ? { suggested } : {}) };
    });
  }

  private configured(user: User, tenant: string, projects: PublicProject[]) {
    const names = new Set(projects.map(project => project.name.toLowerCase()));
    const sources = this.tenants.sources(user);
    return this.tenants.repositories(user).flatMap(repository => {
      const owner = ownership(repository);
      if (repository.stored || owner.tenant !== tenant || owner.client || projects.some(project => project.targets.includes(repository.id))) return [];
      const lists = sources.filter(source => source.repositoryId === repository.id);
      if (!lists.length || lists.some(source => source.connection || source.held || source.executionOwner !== 'interactive' || ownership(source).tenant !== tenant || ownership(source).client)) return [];
      const name = repository.name.trim().replace(/\s+/g, ' ');
      if (!name || name.length > nameLimit || names.has(name.toLowerCase()) || !targetPattern.test(repository.id)) return [];
      names.add(name.toLowerCase());
      return [{ name, targets: [repository.id], lists: lists.map(source => source.name) }];
    });
  }

  /** The projects a person has at hand, for the menu: those with the newest work, and every one of `waiting` Work Items that belongs to a project they reach, with that project. */
  atHand<Item extends { id: string }>(user: User, waiting: Item[]): { projects: { id: string; name: string }[]; waiting: (Item & { project?: string })[] } {
    const reached = this.reach.reachedTenants(user);
    const of = this.projects.projectOf(waiting.map(item => item.id));
    const waits = [...new Set(of.values())].flatMap(id => this.projects.project(id) ?? []).filter(project => reached.includes(project.tenant));
    const newest = this.projects.atHand(reached, projectsAtHand);
    const projects = [...newest, ...waits.filter(({ id }) => !newest.some(project => project.id === id)).map(({ id, name }) => ({ id, name }))];
    return { projects, waiting: waiting.map(item => projects.some(({ id }) => id === of.get(item.id)) ? { ...item, project: of.get(item.id) } : item) };
  }

  private async waitingForAPerson(user: User): Promise<{ ids: string[]; complete: boolean }> {
    try {
      const teams = await this.ploeg.teams(user);
      const pages = await Promise.all(teams.flatMap(team => [...waitingStates].map(state => this.ploeg.items(user, team.id, state))));
      return { ids: pages.flatMap(page => page.items.filter(waitsOnReader).map(item => item.id)), complete: pages.every(page => page.nextCursor === null) };
    } catch { return { ids: [], complete: false }; }
  }

  /** One project with its work, started there or from a task in its Lists, read from Ploeg as the person: what waits for a person first, however old, then the newest. Work of Teams they are not in is left out. */
  async detail(user: User, id: string): Promise<ProjectDetail> {
    const project = this.found(user, id);
    await this.arrivals(user, project).catch(() => undefined);
    const waiting = await this.waitingForAPerson(user), corrected = this.corrected();
    const { items, total } = this.projects.work(id, workShown, waiting.ids);
    const read = await Promise.allSettled(items.map(async entry => {
      const found = await this.ploeg.detail(user, entry.workItemId);
      const { item, versions = [] } = found;
      for (const version of versions) if (version.trial) this.projects.recordWork(id, version.workItemId, { by: entry.startedBy, list: entry.list, at: entry.startedAt });
      const goesOn = item.state === 'needs_human' && corrected.has(item.id);
      return { id: item.id, title: item.title, state: goesOn ? 'active' : displayState(item) === 'own_work' ? 'own_work' : item.state, waitsFor: goesOn ? '' : whyWaiting(found), team: item.team, repository: item.target ? `${item.target.owner}/${item.target.repo}` : '', pullRequestUrl: item.pullRequest?.url ?? '', agent: item.harness ?? '', versionOf: item.versionOf ?? '', startedAt: entry.startedAt, startedBy: entry.startedBy, list: entry.list };
    }));
    const unread = read.some(entry => entry.status === 'rejected' && !(entry.reason instanceof PloegError && entry.reason.status === 404));
    const work = read.flatMap(entry => entry.status === 'fulfilled' ? [entry.value] : []);
    const detail = { project: this.present(project), mayEdit: this.mayEdit(user, project.tenant), gives: projectText(project), work: [...work.filter(entry => waitingStates.has(entry.state)), ...work.filter(entry => !waitingStates.has(entry.state))], waitingShown: waiting.complete, started: total, workError: unread ? 'Ploeg could not be read, so some work may be missing here.' : '', permissions: this.permissions(user, id), audience: await this.hears(user, project, work) };
    this.read(user, detail);
    return detail;
  }

  /** Who hears that work of `project` waits: of its own Team and of every Team whose work waits now, or of the Teams that did its work when it has none. */
  private async hears(user: User, project: ClientProject, work: StartedWork[]): Promise<WorkAudience | null> {
    if (!work.length || !this.mayEdit(user, project.tenant)) return null;
    const busy = project.team ? work.filter(entry => waitingStates.has(entry.state)) : work;
    const teams = [...new Set([project.team ?? '', ...busy.map(entry => entry.team)])].filter(Boolean);
    return await this.audience(user, project.tenant, teams).catch(() => undefined) ?? null;
  }

  /** What there is to tell about a project over the last `days`, for a client or a colleague. Throws a {@link TaskError} for a period outside {@link updateDays}. */
  async update(user: User, id: string, period: string | null): Promise<ProjectUpdate> {
    const project = this.found(user, id);
    const days = period === null ? updateDays.usual : Number(period);
    if (!Number.isInteger(days) || days < updateDays.least || days > updateDays.most) throw new TaskError(400, 'project_update_days', `Choose a period of ${updateDays.least} to ${updateDays.most} days.`);
    await this.arrivals(user, project).catch(() => undefined);
    const { items, total } = this.projects.work(id, updateReads);
    const read = await Promise.allSettled(items.map(entry => this.ploeg.detail(user, entry.workItemId)));
    const details = read.flatMap(entry => entry.status === 'fulfilled' ? [entry.value] : []);
    if (items.length && !details.length) throw read.map(entry => entry.status === 'rejected' ? entry.reason : null).find(reason => !(reason instanceof PloegError && reason.status === 404)) ?? new TaskError(404, 'project_update_unseen', 'The work of this project is done by Teams you are not in.');
    return projectUpdate(project.name, details, { days, now: this.now(), truncated: total > items.length, unread: items.length - details.length });
  }

  /** Refuses what {@link create} would refuse, and changes nothing: the Tenant, the person, a setting or a name that is taken. */
  admitNew(user: User, input: Record<string, unknown>): { tenant: string; name: string; chosen: Partial<ProjectSettings> } {
    const tenant = input.tenant === undefined || input.tenant === null || input.tenant === '' ? defaultTenant : String(input.tenant);
    if (!validTenancyId(tenant) || !this.reach.reachedTenants(user).includes(tenant)) return invalid('Choose a Tenant from the list.');
    this.confirmEditor(user, tenant);
    const name = projectName(input.name);
    const chosen = settings(input);
    this.freeName(tenant, name);
    return { tenant, name, chosen };
  }

  /** Creates a project in the Tenant the input names, or the default one. */
  create(user: User, input: Record<string, unknown>): PublicProject {
    const { tenant, name, chosen } = this.admitNew(user, input);
    return this.present(this.projects.create(tenant, name, chosen, user.name, this.now(), user.id));
  }

  /** Changes the fields the input names. `updatedAt`, when sent, must be the one the person read, so nobody overwrites a colleague unseen. */
  change(user: User, id: string, input: Record<string, unknown>): PublicProject {
    const project = this.editable(user, id);
    if (input.updatedAt !== undefined && input.updatedAt !== (project.updatedAt ?? project.createdAt)) throw new TaskError(409, 'project_changed', `${project.updatedBy ?? project.createdBy} changed this project while you were editing. Reload it, then make your change again.`);
    const name = input.name === undefined ? project.name : projectName(input.name);
    if (project.isDefault && name !== project.name) throw new TaskError(409, 'project_own_work', `${project.name} is where work without a Client belongs, so it keeps its name.`);
    if (name !== project.name) this.freeName(project.tenant, name, id);
    const changed = this.touched({ ...project, ...settings(input), name }, user);
    this.projects.save(changed);
    return this.present(changed);
  }

  /** Writes down something a person decided, for all work started here from now on. The same words are kept once. */
  remember(user: User, id: string, value: unknown): PublicProject {
    const project = this.annotated(user, id);
    const text = written(value, 'A note', projectNoteLimits.characters).replace(/\s+/g, ' ');
    if (!text) return invalid('Write what every agent has to know.');
    const notes = project.notes ?? [];
    if (notes.some(note => note.text === text)) return this.present(project);
    if (notes.length >= projectNoteLimits.notes) throw new TaskError(409, 'project_notes_full', `A project keeps at most ${projectNoteLimits.notes} notes. Remove one first, or put what belongs together in the brief.`);
    const noted = { ...project, notes: [...notes, { id: `pn-${randomBytes(6).toString('hex')}`, text, by: user.name, at: this.now() }] };
    this.projects.save(noted);
    return this.present(noted);
  }

  /** Takes a note off a project. Work that already has it keeps it. */
  forget(user: User, id: string, noteId: string): PublicProject {
    const project = this.annotated(user, id);
    const notes = (project.notes ?? []).filter(note => note.id !== noteId);
    if (notes.length === (project.notes ?? []).length) throw new TaskError(404, 'project_note_not_found', 'This project has no such note.');
    const left = { ...project, notes };
    this.projects.save(left);
    return this.present(left);
  }

  /** Removes a project that nothing else in Unfold belongs to. Work already started keeps running in Ploeg. */
  remove(user: User, id: string): void {
    const project = this.editable(user, id);
    if (project.isDefault) throw new TaskError(409, 'project_own_work', `${project.name} is where work without a Client belongs, so it cannot be removed.`);
    if (this.projects.holds(id).sources) throw new TaskError(409, 'project_in_use', 'Tasks still come in through the Lists of this project. Take the Lists off first.');
    this.release(user, project);
    this.projects.remove(id);
  }

  /** Puts a file on a project, in place of the one with the same name. */
  async addFile(user: User, id: string, name: unknown, read: () => Promise<Buffer>, onDemand = false): Promise<PublicProject> {
    const project = this.editable(user, id);
    const { name: fileName } = contextInput(name, undefined);
    const content = await read();
    if (!content.byteLength) throw new TaskError(400, 'project_file_empty', 'The file is empty.');
    const existing = this.projects.files(id);
    if (existing.some(file => file.name === fileName && (onDemand || file.onDemand))) throw new TaskError(409, 'project_file_exists', 'A file already has this name. Choose another name.');
    const others = existing.filter(file => file.name !== fileName);
    if (others.length >= projectFileLimits.files) throw new TaskError(409, 'project_files_full', `A project holds at most ${projectFileLimits.files} files. Remove one first.`);
    if (others.reduce((sum, file) => sum + file.bytes, content.byteLength) > projectFileLimits.total) throw new TaskError(413, 'project_files_full', `The files of a project are at most ${projectFileLimits.total / 1024 / 1024} MiB together.`);
    this.projects.putFile(id, fileName, content, user.name, this.now(), onDemand);
    return this.present(project);
  }

  /** One file of a project, to download. */
  file(user: User, id: string, fileId: string): { name: string; content: Buffer } {
    this.found(user, id);
    const file = this.projects.files(id).find(entry => entry.id === fileId);
    const content = file && this.projects.content(id, fileId);
    if (!file || !content) throw new TaskError(404, 'project_file_not_found', 'This project has no such file.');
    return { name: file.name, content };
  }

  /** Takes a file off a project. Work that already has it keeps it. */
  removeFile(user: User, id: string, fileId: string): PublicProject {
    const project = this.editable(user, id);
    if (!this.projects.removeFile(id, fileId)) throw new TaskError(404, 'project_file_not_found', 'This project has no such file.');
    return this.present(project);
  }

  /**
   * The projects the person can start work from, given the ready repositories they reach. A project that names none
   * leaves them all; while tenancy is enforced only the repositories of its own Tenant, so one Tenant's brief never
   * reaches another's repository.
   */
  startable(user: User, ready: { key: string; repository: PloegConnectionRepository }[]): StartProject[] {
    return this.list(user).filter(tenant => tenant.mayEdit).flatMap(({ tenant, projects }) => {
      const own = this.reach.enforced ? ready.filter(({ repository }) => this.tenants.workItemOwner(repository)?.tenant === tenant) : ready;
      return projects.filter(project => !(project.isDefault && givesNothing(project))).map(project => ({
        id: project.id, name: project.name, gives: projectText(project), team: project.team, agent: project.agent, versions: project.versions, budgetUsd: project.budgetUsd,
        targets: own.map(({ key }) => key).filter(key => !project.targets.length || project.targets.includes(key)),
        files: project.files.filter(file => !file.onDemand).map(file => ({ name: file.name, bytes: file.bytes })), revision: revisionOf(project),
      }));
    });
  }

  /** Records a Work Item Ploeg admitted from a project and sends it the project's files. A file that fails never undoes the start; the answer says why. */
  async started(user: User, projectId: string, workItemId: string): Promise<SentFiles> {
    this.projects.recordWork(projectId, workItemId, { by: starter(user), at: this.now() });
    const sent: SentFiles = { stored: [], failed: [] };
    const name = this.projects.project(projectId)?.name ?? '';
    for (const file of this.projects.files(projectId)) {
      if (file.onDemand) continue;
      try {
        const { context } = await this.ploeg.addContext(user, workItemId, file.name, `From the project ${name} in Unfold.`, this.projects.content(projectId, file.id)!);
        sent.stored.push({ name: file.name, addedAt: context.addedAt });
      } catch (error) { sent.failed.push({ name: file.name, message: error instanceof PloegError ? error.message : 'Ploeg did not store the file.' }); }
    }
    return sent;
  }
}

const projectRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})$/;
const updateRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/update$/;
const filesRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/(files|references)$/;
const fileRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/files\/(pf-[0-9a-f]{12})$/;
const notesRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/notes$/;
const noteRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/notes\/(pn-[0-9a-f]{12})$/;

/** Whether a request is one of the Client Project routes. */
export function isClientProjectRoute(path: string): boolean { return path === '/api/client-projects' || path.startsWith('/api/client-projects/'); }

export function createProjectAnswer(desk: ProjectDesk, user: User, input: Record<string, unknown>) {
  const project = desk.create(user, input);
  return { status: 201, body: { project }, location: `/api/client-projects/${project.id}` };
}

/** Serves the Client Project routes. A refusal is thrown with its status and code. */
export async function clientProjectRoute(desk: ProjectDesk, { browser, method, path, query, user, body, upload }: ClientProjectRequest): Promise<ClientProjectAnswer> {
  if (path === '/api/client-projects') {
    if (method === 'GET') return { status: 200, body: { tenants: desk.list(user, browser) } };
    if (method === 'POST') return createProjectAnswer(desk, user, await body());
    throw new TaskError(405, 'method', 'List projects with GET and add one with POST.');
  }
  const file = fileRoute.exec(path);
  if (file) {
    if (method === 'GET') return { file: desk.file(user, file[1], file[2]) };
    if (method === 'DELETE') return { status: 200, body: { project: desk.removeFile(user, file[1], file[2]) } };
    throw new TaskError(405, 'method', 'Read a project file with GET or take it off with DELETE.');
  }
  const files = filesRoute.exec(path);
  if (files) {
    if (method === 'POST') return { status: 201, body: { project: await desk.addFile(user, files[1], query.get('name'), () => upload(projectFileLimits.bytes), files[2] === 'references') } };
    throw new TaskError(405, 'method', 'Add a project file with POST; the project lists its files.');
  }
  const notes = notesRoute.exec(path);
  if (notes) {
    if (method === 'POST') return { status: 201, body: { project: desk.remember(user, notes[1], (await body()).text) } };
    throw new TaskError(405, 'method', 'Write a note for every agent with POST; the project lists its notes.');
  }
  const note = noteRoute.exec(path);
  if (note) {
    if (method === 'DELETE') return { status: 200, body: { project: desk.forget(user, note[1], note[2]) } };
    throw new TaskError(405, 'method', 'Take a note off a project with DELETE.');
  }
  const update = updateRoute.exec(path);
  if (update) {
    if (method === 'GET') return { status: 200, body: await desk.update(user, update[1], query.get('days')) };
    throw new TaskError(405, 'method', 'Read an update on a project with GET.');
  }
  const id = projectRoute.exec(path)?.[1] ?? notFound();
  if (method === 'GET') return { status: 200, body: await desk.detail(user, id) };
  if (method === 'DELETE') { desk.remove(user, id); return { status: 200, body: { removed: id } }; }
  throw new TaskError(405, 'method', 'Read a project with GET, change it with PATCH or remove it with DELETE.');
}
