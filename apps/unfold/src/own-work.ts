import { randomUUID } from 'node:crypto';
import { startedWorkItem } from './action-records.ts';
import type { RegisteredTargets } from './ploeg-connection-api.ts';
import { connectedRepositories } from './ploeg-connection-api.ts';
import type { OwnWorkAnswer, OwnWorkCommand, OwnWorkStart } from './ploeg-own-work.ts';
import { PloegError, type PloegClient, type PloegConnectionBoard, type PloegConnectionRepository } from './ploeg.ts';
import type { ProjectDesk } from './client-projects.ts';
import type { TaskSourceConfig } from './tasks.ts';
import type { TenantScope } from './tenant-scope.ts';
import type { User } from './types.ts';

/** The Ploeg calls doing work yourself needs. */
export type OwnWorkPloeg = Pick<PloegClient, 'teams' | 'connections' | 'startOwnWork' | 'ownWorkCommand' | 'isDemo'>;
/** A repository a person can work in themselves. */
export type OwnWorkTarget = { key: string; repository: string; baseBranch: string };
/** What the "I do this myself" form offers, with the Team and repository it starts on; `target` is empty when Unfold cannot tell which one. `message` says in plain words why there is nothing to choose, or is empty. */
export type OwnWorkOptions = { demo: boolean; teams: string[]; targets: OwnWorkTarget[]; team: string; target: string; message: string };
/** What a person gets when they said they do the work: the Work Item with its page, and the branch to work on. */
export type OwnWorkStarted = { workItem: { id: string; url: string }; team: string; branch: string; repository: string; baseBranch: string; created: boolean; replayed: boolean };
/** Where own work stands after a command. */
export type OwnWorkStanding = Pick<OwnWorkAnswer, 'workItemId' | 'team' | 'state' | 'branch' | 'pullRequest' | 'reviewRequestedAt' | 'handedOverAt' | 'canReview' | 'replayed'>;

const namePattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const workItemPattern = /^[1-9][0-9]{0,17}$/;
const taskPattern = /^[A-Za-z0-9_-]{1,128}$/;
const limits = { title: 200, brief: 20_000, branch: 200 };
const fail = (status: number, code: string, message: string): never => { throw new PloegError(status, code, message); };

function words(value: unknown, label: string, most: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length > most) fail(400, 'own_work_input', `${label} is at most ${most} characters.`);
  return text;
}

function flag(value: unknown): boolean {
  if (value !== undefined && typeof value !== 'boolean') fail(400, 'own_work_input', 'reviewWhenOpened is true or false.');
  return value === true;
}

/** The connection of Ploeg that reads a task source: the one Ploeg holds for it, or else the one named after its tracker. */
const connectionOf = (source: TaskSourceConfig) => source.held?.connection ?? source.provider;

/**
 * A person does work themselves and Ploeg keeps it on a Work Item (Ploeg ADR-0227, Unfold ADR 0106): with an agent in
 * their own app or by hand, from a tracker task, from what they wrote, or on a Work Item agents stopped on. No agent
 * of Ploeg starts and nothing is spent until they ask for a review or hand it over.
 */
export class OwnWorkDesk {
  private readonly ploeg: OwnWorkPloeg;
  private readonly tenants: Pick<TenantScope, 'reachesWorkItem' | 'source' | 'mayAct'>;
  private readonly registered: RegisteredTargets;
  private readonly projects: Pick<ProjectDesk, 'keeping'>;
  constructor({ ploeg, tenants, registered, projects }: { ploeg: OwnWorkPloeg; tenants: Pick<TenantScope, 'reachesWorkItem' | 'source' | 'mayAct'>; registered: RegisteredTargets; projects: Pick<ProjectDesk, 'keeping'> }) { this.ploeg = ploeg; this.tenants = tenants; this.registered = registered; this.projects = projects; }

  /** The Teams of the person and the repositories they reach. A repository need not be ready for agents. With `sourceId` the Team and repository of that board come first. */
  async options(user: User, sourceId = ''): Promise<OwnWorkOptions> {
    this.refuseViewer(user);
    const source = sourceId ? this.source(user, sourceId) : undefined;
    const [teams, { connections, registered }] = await Promise.all([this.ploeg.teams(user), connectedRepositories(user, this.ploeg.connections(user), this.registered)]);
    const repositories = [...connections.repositories, ...registered].filter(repository => namePattern.test(repository.key) && this.tenants.reachesWorkItem(user, repository));
    const board = source && connections.boards.find(entry => entry.sources.some(({ id }) => id === source.id));
    const names = teams.map(team => team.id);
    const targets = offered(repositories, board);
    const team = [board?.team, source?.held?.binding?.team].find(name => name && names.includes(name)) ?? names[0] ?? '';
    const usual = [board?.repository, board?.default].find(key => key && targets.some(target => target.key === key));
    const message = !names.length ? 'You have no Team yet. An administrator gives you one.' : !targets.length ? 'Ploeg knows no repository you can reach. Connections shows what is connected.' : '';
    return { demo: this.ploeg.isDemo, teams: names, targets, team, target: usual ?? (targets.length === 1 ? targets[0].key : ''), message };
  }

  /**
   * Records that the person does it themselves. The body names a Work Item (`workItemId`), a tracker task (`task`, its
   * source and id) or new work (`title` and `brief`). Without a `team` or `target` it takes the one `options` starts on.
   * With a `project` the work stands there too.
   */
  async start(user: User, input: Record<string, unknown>, base: string): Promise<OwnWorkStarted> {
    this.refuseViewer(user);
    const requestId = input.requestId === undefined ? `own-work-${randomUUID()}` : String(input.requestId);
    if (!namePattern.test(requestId)) fail(400, 'own_work_input', 'A request id is 1 to 128 identifier characters.');
    const branch = words(input.branch, 'The branch name', limits.branch);
    const asked = { requestId, ...(branch ? { branch } : {}), ...(flag(input.reviewWhenOpened) ? { reviewWhenOpened: true } : {}) };
    const project = words(input.project, 'The project', 128), keep = project ? this.projects.keeping(user, project) : () => {};
    const what = await this.what(user, input, asked);
    const answer = await this.ploeg.startOwnWork(user, what);
    startedWorkItem(answer.workItemId);
    keep([answer.workItemId], 'task' in what && what.task ? this.task(user, input.task).source.name : '');
    const { target } = answer;
    return { workItem: { id: answer.workItemId, url: `${base}/#work/${answer.workItemId}` }, team: answer.team, branch: answer.branch, repository: target ? `${target.owner}/${target.repo}` : '', baseBranch: target?.baseBranch ?? '', created: answer.created, replayed: answer.replayed };
  }

  /** Sends one command about the person's own work and says where it stands then. */
  async command(user: User, id: string, command: OwnWorkCommand, input: Record<string, unknown>): Promise<OwnWorkStanding> {
    this.refuseViewer(user);
    const { workItemId, team, state, branch, pullRequest, reviewRequestedAt, handedOverAt, canReview, replayed } = await this.ploeg.ownWorkCommand(user, id, command, commandBody(command, input));
    return { workItemId, team, state, branch, pullRequest, reviewRequestedAt, handedOverAt, canReview, replayed };
  }

  private async what(user: User, input: Record<string, unknown>, asked: Pick<OwnWorkStart, 'requestId' | 'branch' | 'reviewWhenOpened'>): Promise<OwnWorkStart> {
    if (input.workItemId !== undefined) {
      const workItemId = String(input.workItemId);
      if (!workItemPattern.test(workItemId)) fail(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
      return { ...asked, workItemId };
    }
    const task = input.task === undefined || input.task === null ? null : this.task(user, input.task);
    const title = words(input.title, 'The title', limits.title);
    if (!task && !title) fail(400, 'own_work_input', 'Give the work a title, or name the task or the Work Item it is.');
    const where = await this.where(user, input, task?.source.id);
    const description = words(input.brief, 'The brief', limits.brief);
    if (task) return { ...asked, ...where, task: { connection: connectionOf(task.source), externalId: task.id } };
    return { ...asked, ...where, title, ...(description ? { description } : {}) };
  }

  private task(user: User, value: unknown): { source: TaskSourceConfig; id: string } {
    const { source, id } = (value && typeof value === 'object' ? value : {}) as { source?: unknown; id?: unknown };
    if (typeof source !== 'string' || typeof id !== 'string' || !taskPattern.test(id)) return fail(400, 'own_work_input', 'Name the task by its connection in Unfold (source) and its own id.');
    const found = this.source(user, source);
    if (!this.tenants.mayAct(user, found)) fail(403, 'forbidden', 'Taking on a task needs a Developer or Admin membership of the Tenant that owns this connection.');
    return { source: found, id };
  }

  private async where(user: User, input: Record<string, unknown>, sourceId?: string): Promise<{ team: string; target: string }> {
    const options = await this.options(user, sourceId);
    if (options.message) fail(409, 'own_work_nowhere', options.message);
    const team = words(input.team, 'The Team', 128) || options.team;
    const target = words(input.target, 'The repository', 128) || options.target;
    if (!options.teams.includes(team)) fail(403, 'team_forbidden', 'Choose one of your Teams.');
    if (!target) fail(400, 'own_work_target', 'Say in which repository you work. Unfold cannot tell from this task.');
    if (!options.targets.some(entry => entry.key === target)) fail(404, 'unknown_target', 'Choose a repository from the list. Ploeg does not know this one, or you do not reach it.');
    return { team, target };
  }

  private source(user: User, id: string): TaskSourceConfig {
    return this.tenants.source(user, id) ?? fail(404, 'source_not_found', 'There is no such task connection. Choose one from the Tasks page.');
  }

  private refuseViewer(user: User): void { if (user.role === 'viewer') fail(403, 'forbidden', 'Viewers cannot take on work.'); }
}

function offered(repositories: PloegConnectionRepository[], board: PloegConnectionBoard | undefined): OwnWorkTarget[] {
  const reached = board ? new Set([board.repository, board.default, ...board.allow].filter(Boolean)) : null;
  const known = repositories.filter(entry => !reached?.size || reached.has(entry.key));
  return known.map(entry => ({ key: entry.key, repository: `${entry.owner}/${entry.repo}`, baseBranch: entry.baseBranch }));
}

function commandBody(command: OwnWorkCommand, input: Record<string, unknown>): { number?: number; budgetUsd?: number } {
  if (command === 'pull-request') {
    const number = Number(input.number);
    if (!Number.isSafeInteger(number) || number < 1) fail(400, 'invalid_pull_request', 'Give the number of the pull request, such as 57.');
    return { number };
  }
  if (command === 'finish' || input.budgetUsd === undefined) return {};
  const budgetUsd = Number(input.budgetUsd);
  if (!Number.isFinite(budgetUsd) || budgetUsd <= 0) fail(400, 'invalid_budget', 'The budget is an amount above zero.');
  return { budgetUsd };
}

/** One request to the own-work routes, as `http.ts` hands it over; `base` is Unfold's own address without a final slash. */
export type OwnWorkRequest = { method: string; path: string; query: URLSearchParams; user: User; base: string; body: () => Promise<Record<string, unknown>> };

const commandRoute = /^\/api\/ploeg\/work-items\/([1-9][0-9]{0,17})\/own-work\/(pull-request|review|hand-over|finish)$/;

/** Whether `path` is an own-work route, so `http.ts` sends it here before its other Ploeg routes. */
export function isOwnWorkRoute(path: string): boolean { return path === '/api/ploeg/own-work' || path === '/api/ploeg/own-work/options' || commandRoute.test(path); }

/** Serves `GET /api/ploeg/own-work/options`, `POST /api/ploeg/own-work` and the commands under `/api/ploeg/work-items/:id/own-work/`; refusals throw {@link PloegError}. */
export async function ownWorkRoute(desk: OwnWorkDesk, { method, path, query, user, base, body }: OwnWorkRequest): Promise<{ status: number; body: unknown }> {
  if (path === '/api/ploeg/own-work/options') {
    if (method !== 'GET') fail(405, 'method', 'Read what you can take on with GET.');
    return { status: 200, body: await desk.options(user, query.get('source') ?? '') };
  }
  if (method !== 'POST') fail(405, 'method', 'Say what you do yourself with POST.');
  if (path === '/api/ploeg/own-work') {
    const started = await desk.start(user, await body(), base);
    return { status: started.created ? 201 : 200, body: started };
  }
  const [, id, command] = commandRoute.exec(path)!;
  return { status: 200, body: { ownWork: await desk.command(user, id, command as OwnWorkCommand, await body()) } };
}
