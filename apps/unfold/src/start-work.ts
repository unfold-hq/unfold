import { createHash } from 'node:crypto';
import { actionContext, confirmedEarlier, startedWorkItem } from './action-records.ts';
import { startRequestId } from '../public/core/start-request.js';
import type { ProjectDesk, SentFiles, StartProject } from './client-projects.ts';
import type { TeamSpendCap } from './hand-off-spend.ts';
import { LinkedSessionError } from './linked-sessions.ts';
import { admissionTargets, startInput } from './linked-handoff.ts';
import { connectedRepositories, type RegisteredTargets } from './ploeg-connection-api.ts';
import { PloegError, type PloegAdmitted, type PloegClient, type PloegTeam } from './ploeg.ts';
import { startAgents, type StartAgents } from './start-agents.ts';
import type { PreparedStarts } from './prepared-starts.ts';
import { permissionConfirmation, type StartPermission, type StartPermissions } from './start-permissions.ts';
import { TaskError } from './task-providers/shared.ts';
import type { TenantScope } from './tenant-scope.ts';
import type { User } from './types.ts';

/** The Ploeg calls starting work without a tracker task needs. */
export type StartPloeg = Pick<PloegClient, 'teams' | 'connections' | 'admitWorkItem' | 'isDemo'>;
/** A Team a person can start work with: its Roles by name, which is not the order they work in, and its `spendCap` as Ploeg reports it, left out when Ploeg reports none of that. `agents` is there when the person can choose which agent does the work. */
export type StartTeam = { id: string; roles: string[]; spendCap?: TeamSpendCap | null; agents?: StartAgents };
/** What the Start work form offers. `message` says in plain words why there is nothing to choose, or is empty; `projects` are the Client Projects the work can start from. */
export type StartOptions = { demo: boolean; teams: StartTeam[]; targets: { key: string; repository: string; baseBranch: string }[]; message: string; projects: StartProject[] };
/** The admitted Work Item, and for work started from a project which of its files went along. */
export type StartedWorkItem = { workItem: PloegAdmitted; projectFiles?: SentFiles };
/** The Client Projects work can start from. */
export type StartProjects = Pick<ProjectDesk, 'startable' | 'started'>;

type Admission = Parameters<PloegClient['admitWorkItem']>[1];

/** One request to the Start work routes, as `http.ts` hands it over. */
export type StartWorkRequest = { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> };

/**
 * Starts a Work Item from what a person writes in Unfold, with no tracker task and no session behind it. Ploeg admits
 * it as them (Ploeg ADR-0102) and only queues it: the Team's budget pays when a Run starts.
 */
export class StartWork {
  private readonly ploeg: StartPloeg;
  private readonly tenants: Pick<TenantScope, 'reachesWorkItem'>;
  private readonly projects: StartProjects;
  private readonly registered: RegisteredTargets;
  private readonly permissions: StartPermissions;
  private readonly prepared: Pick<PreparedStarts, 'started'>;
  constructor({ ploeg, tenants, projects, registered, permissions, prepared }: { ploeg: StartPloeg; tenants: Pick<TenantScope, 'reachesWorkItem'>; projects: StartProjects; registered: RegisteredTargets; permissions: StartPermissions; prepared: Pick<PreparedStarts, 'started'> }) { this.ploeg = ploeg; this.tenants = tenants; this.projects = projects; this.registered = registered; this.permissions = permissions; this.prepared = prepared; }

  private refuseViewer(user: User): void {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot start work.');
  }

  /** The Teams the person may use, the ready repositories they reach and the projects they can start from, for an AI client each with what it may start there without asking. */
  async options(user: User): Promise<StartOptions> {
    this.refuseViewer(user);
    const [teams, { connections, registered }] = await Promise.all([this.ploeg.teams(user), connectedRepositories(user, this.ploeg.connections(user), this.registered)]);
    const reached = [...connections.repositories, ...registered].filter(repository => this.tenants.reachesWorkItem(user, repository));
    const { targets } = admissionTargets(reached, '');
    const ready = targets.map(target => ({ key: target.key, repository: reached.find(entry => entry.key === target.key)! }));
    const message = !teams.length ? 'You have no Team to start work with. An administrator gives you one.'
      : !connections.supported ? 'This Ploeg cannot list its repositories, so none can be offered.'
      : !targets.length ? 'Ploeg has no ready repository to start work in. Connections shows what each one still needs.' : '';
    return { demo: this.ploeg.isDemo, teams: teams.map(startTeam), targets, message, projects: this.offered(user, this.projects.startable(user, ready)) };
  }

  private offered(user: User, projects: StartProject[]): StartProject[] {
    return projects.map(project => ({ ...project, permission: this.permissions.standing(project.id, user.id) }));
  }

  /**
   * Admits the Work Item. The browser's own form is the person's go-ahead; from an editor or an AI client it takes the
   * confirmation of what it starts (system ADR-0037), or for an AI client the permission the person gave in the project
   * (system ADR-0070). Work started from a project carries the project's text after what the person wrote, its budget
   * and its files; `projectRevision` must still be the project the person saw. `prepared` names the start an AI client
   * put ready for them, which is then no longer waiting.
   */
  async start(user: User, input: Record<string, unknown>): Promise<StartedWorkItem> {
    const started = await this.admit(user, input);
    startedWorkItem(started.workItem.id);
    if (typeof input.prepared === 'string') this.prepared.started(user.id, input.prepared, started.workItem.id);
    return started;
  }

  private async admit(user: User, input: Record<string, unknown>): Promise<StartedWorkItem> {
    this.refuseViewer(user);
    const { scope = 'browser', confirmation = null } = actionContext.getStore() ?? {};
    const permission = scope === 'mcp' && !confirmation ? this.permitted(user, input) : undefined;
    if (scope !== 'browser' && !confirmation && !permission) throw new PloegError(403, 'confirmation_required', 'Starting work from an editor or an AI client needs your confirmation of what it starts.');
    const { brief, ...admission } = startInput(input, 'unfold-start');
    const { teams, targets, projects } = await this.options(user);
    if (!targets.some(target => target.key === admission.target)) throw new PloegError(404, 'unknown_target', 'Choose a repository from the list. This one is not ready in Ploeg, or you do not reach it.');
    const agent = chosenAgent(teams.find(team => team.id === admission.team), input.agent);
    if (input.project === undefined || input.project === null || input.project === '') return { workItem: await this.ploeg.admitWorkItem(user, { ...admission, ...agent, description: brief }) };
    const project = this.chosen(projects, input, admission.target);
    const description = [brief, project.gives].filter(Boolean).join('\n\n');
    const start = { ...admission, ...agent, description, ...(project.budgetUsd === null ? {} : { budgetUsd: project.budgetUsd }) };
    const workItem = await (permission ? this.startPermitted(user, start, permission) : this.ploeg.admitWorkItem(user, start)).catch(error => { throw overBudget(error, project); });
    return { workItem, projectFiles: await this.projects.started(user, project.id, workItem.id) };
  }

  private permitted(user: User, input: Record<string, unknown>): StartPermission | undefined {
    const permission = typeof input.project === 'string' ? this.permissions.held(input.project, user.id) : undefined;
    return permission && permission.id === input.permission ? permission : undefined;
  }

  /** Admits work under a permission: within its repositories, Team and limits, once per day for the same words, so a client that asks again gets the Work Item it started. */
  private async startPermitted(user: User, start: Admission, permission: StartPermission): Promise<PloegAdmitted> {
    if (start.team !== permission.team || !permission.targets.some(target => target.key === start.target)) throw new TaskError(409, 'start_permission_outside', `What you allowed in this project covers Team ${permission.team} in ${permission.targets.map(target => target.repository).join(', ')}, not this start.`);
    const budgetUsd = Math.min(start.budgetUsd ?? permission.budgetUsd, permission.budgetUsd);
    const { requestId: _, ...asked } = { ...start, budgetUsd };
    const requestId = startRequestId(asked.title, createHash('sha256').update(JSON.stringify([permission.userId, permission.projectId, this.permissions.today(), asked])).digest('hex'));
    if (!this.permissions.reserve(permission, requestId)) throw new TaskError(409, 'start_permission_used_up', `AI clients already started the ${permission.perDay} jobs you allow in this project a day. The count starts again at 00:00 UTC.`);
    confirmedEarlier(permissionConfirmation(permission));
    try { return await this.ploeg.admitWorkItem(user, { ...asked, requestId }); }
    catch (error) {
      if (error instanceof PloegError && error.status < 500) this.permissions.release(permission, requestId);
      throw error;
    }
  }

  private chosen(projects: StartProject[], input: Record<string, unknown>, target: string): StartProject {
    const project = projects.find(entry => entry.id === input.project);
    if (!project) throw new TaskError(404, 'project_not_found', 'Choose a project from the list. This one is gone, or you do not reach it.');
    if (input.projectRevision !== project.revision) throw new TaskError(409, 'project_changed', `${project.name} changed since you opened this. Check what the agents get, then start again.`);
    if (!project.targets.includes(target)) throw new TaskError(409, 'project_target', `${project.name} does not name this repository. Choose one of its own, or start without the project.`);
    return project;
  }
}

function startTeam(team: PloegTeam): StartTeam {
  const agents = startAgents(team);
  return { id: team.id, roles: team.roles.map(role => role.id), ...(team.spendCap === undefined ? {} : { spendCap: team.spendCap }), ...(agents ? { agents } : {}) };
}

function chosenAgent(team: StartTeam | undefined, agent: unknown): Pick<Admission, 'harness'> {
  if (agent === undefined || agent === null || agent === '') return {};
  const choice = team?.agents?.choices.find(entry => entry.key === agent);
  if (!choice) throw new PloegError(404, 'unknown_agent', 'Choose an agent from the list, or leave the choice to the Team. This Team does not offer this one.');
  return { harness: choice.key };
}

function overBudget(error: unknown, project: StartProject): unknown {
  if (!(error instanceof PloegError) || error.code !== 'budget_above_limit') return error;
  return new PloegError(error.status, error.code, `The budget of ${project.name}, $${project.budgetUsd} for one attempt, is above what Ploeg lets Unfold give a Work Item. Lower it on the project.`);
}

/** Whether a request is one of the Start work routes. `GET /api/ploeg/work-items` stays with the Ploeg views. */
export function isStartWorkRoute(method: string, path: string): boolean { return path === '/api/ploeg/start-options' || (path === '/api/ploeg/work-items' && method !== 'GET'); }

/** Serves the Start work routes; answers the status and JSON body, a refusal of Ploeg or of the input included. */
export async function startWorkRoute(service: StartWork, { method, path, user, body }: StartWorkRequest): Promise<{ status: number; body: unknown }> {
  try {
    if (path === '/api/ploeg/start-options') {
      if (method !== 'GET') throw new PloegError(405, 'method', 'Read the start options with GET.');
      return { status: 200, body: await service.options(user) };
    }
    if (method !== 'POST') throw new PloegError(405, 'method', 'Start work with POST; list Work Items with GET.');
    const started = await service.start(user, await body());
    return { status: started.workItem.replayed ? 200 : 201, body: started };
  } catch (error) {
    if (error instanceof PloegError || error instanceof LinkedSessionError || error instanceof TaskError) return { status: error.status, body: { error: { code: error.code, message: error.message } } };
    throw error;
  }
}
