import { createHash } from 'node:crypto';
import { actionContext, confirmedEarlier, startedWorkItem } from './action-records.ts';
import { startRequestId } from '../public/core/start-request.js';
import type { ProjectDesk, SentFiles, StartProject } from './client-projects.ts';
import type { TeamSpendCap } from './hand-off-spend.ts';
import { LinkedSessionError } from './linked-sessions.ts';
import { ownComputer, ownComputerRefusals } from './own-computer.ts';
import { ownComputerStep } from '../public/core/own-computer-rules.js';
import { admissionTargets, startInput, type AdmissionTarget } from './linked-handoff.ts';
import { connectedRepositories, type RegisteredTargets } from './ploeg-connection-api.ts';
import { PloegError, type PloegAdmitted, type PloegClient, type PloegTeam } from './ploeg.ts';
import type { PlacementDesk, StandingAgents } from './agent-placements.ts';
import { agentSteps, stepName, withTrials, type AgentDesk, type AgentStep, type PlacedAgent, type StartableAgent, type TriedAgent } from './agents.ts';
import { agentName, buildersOf, startAgents, type StartAgents } from './start-agents.ts';
import type { PreparedStarts } from './prepared-starts.ts';
import { permissionConfirmation, type StartPermission, type StartPermissions } from './start-permissions.ts';
import { TaskError } from './task-providers/shared.ts';
import type { TenantScope } from './tenant-scope.ts';
import type { User } from './types.ts';

/** The Ploeg calls starting work without a tracker task needs. */
export type StartPloeg = Pick<PloegClient, 'teams' | 'connections' | 'admitWorkItem' | 'isDemo' | 'runsOnComputers'>;
/** A Team a person can start work with: its Roles by name, which is not the order they work in, and its `spendCap` as Ploeg reports it, left out when Ploeg reports none of that. `agents` is there when the person can choose which agent does the work, and `steps` when they can put an agent people made on each step. */
export type StartTeam = { id: string; roles: string[]; spendCap?: TeamSpendCap | null; agents?: StartAgents; steps?: StartStep[]; /** With several Ploegs connected, the id of the one that has this Team: work starts only in a repository that one has too. */ ploeg?: string };
/** A step of the work of a Team, with what it works with when nobody puts an agent on it. */
export type StartStep = Pick<AgentStep, 'role' | 'name' | 'writes' | 'harness' | 'model' | 'harnesses' | 'models'>;
/** A project work can start from, with the agents that stand on the steps there. */
export type OfferedProject = StartProject & { standing: StandingAgents; trying: TriedAgents };
/** The agents that are tried next to who stands on the steps, by Team: they work on what a person starts too, while their trial takes tasks. */
export type TriedAgents = Record<string, TriedAgent[]>;
/** What the Start work form offers. `message` says in plain words why there is nothing to choose, or is empty; `projects` are the Client Projects the work can start from and `agents` the ones people made, to put on steps. `standing` names the agents that stand on the steps of work outside any project, and `trying` the ones that are tried next to them. */
export type StartOptions = { demo: boolean; teams: StartTeam[]; targets: AdmissionTarget[]; message: string; projects: OfferedProject[]; agents: StartableAgent[]; standing: StandingAgents; trying: TriedAgents };
/** The admitted Work Item, and for work started from a project which of its files went along. */
type Started = { workItem: PloegAdmitted; projectFiles?: SentFiles };
/** Another version of the started task: the agent that makes it with its Work Item, or in `error` why Ploeg did not take it. */
export type StartedVersion = { agent: string; name: string } & (Started | { error: string });
/** The admitted Work Item, with every other version of its task that another agent makes. */
export type StartedWorkItem = Started & { versions?: StartedVersion[] };
/** The Client Projects work can start from. */
export type StartProjects = Pick<ProjectDesk, 'startable' | 'started'>;
/** The agents people made, for the steps of the work. */
export type StepAgents = Pick<AgentDesk, 'startable' | 'choices'>;
/** Who stands on the steps when nobody chooses for one task. */
export type StepStanding = Pick<PlacementDesk, 'standing' | 'trying'>;

type Admission = Parameters<PloegClient['admitWorkItem']>[1];
type Chosen = { harness: string };
type First = Partial<Chosen> & Pick<Admission, 'roles'>;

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
  private readonly agents: StepAgents;
  private readonly placements: StepStanding;
  private readonly registered: RegisteredTargets;
  private readonly permissions: StartPermissions;
  private readonly prepared: Pick<PreparedStarts, 'started'>;
  constructor({ ploeg, tenants, projects, agents, placements, registered, permissions, prepared }: { ploeg: StartPloeg; tenants: Pick<TenantScope, 'reachesWorkItem'>; projects: StartProjects; agents: StepAgents; placements: StepStanding; registered: RegisteredTargets; permissions: StartPermissions; prepared: Pick<PreparedStarts, 'started'> }) { this.ploeg = ploeg; this.tenants = tenants; this.projects = projects; this.agents = agents; this.placements = placements; this.registered = registered; this.permissions = permissions; this.prepared = prepared; }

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
    const steps = teams.flatMap(agentSteps);
    const message = !teams.length ? 'You have no Team to start work with. An administrator gives you one.'
      : !connections.supported ? 'This Ploeg cannot list its repositories, so none can be offered.'
      : !targets.length ? 'Ploeg has no ready repository to start work in. Connections shows what each one still needs.' : '';
    return { demo: this.ploeg.isDemo, teams: teams.map(team => startTeam(team, this.ploeg.runsOnComputers(team.id))), targets, message, projects: this.offered(user, this.projects.startable(user, ready), steps), agents: this.agents.startable(user, ready), standing: this.placements.standing('', steps), trying: this.tried('', steps) };
  }

  private tried(project: string, steps: AgentStep[]): TriedAgents {
    const tried: TriedAgents = {};
    for (const { step, agent, trial } of this.placements.trying(project, steps)) (tried[step.team] ??= []).push({ role: step.role, agent: agent.id, tasks: trial.tasks });
    return tried;
  }

  private offered(user: User, projects: StartProject[], steps: AgentStep[]): OfferedProject[] {
    return projects.map(project => {
      const standing = this.placements.standing(project.id, steps);
      return { ...project, standing, trying: this.tried(project.id, steps), revision: revisionWith(project.revision, standing), permission: this.permissions.standing(project.id, user.id) };
    });
  }

  /**
   * Admits the Work Item. The browser's own form is the person's go-ahead; from an editor or an AI client it takes the
   * confirmation of what it starts (system ADR-0037), or for an AI client the permission the person gave in the project
   * (system ADR-0070). Work started from a project carries the project's text after what the person wrote, its budget
   * and its files; `projectRevision` must still be the project the person saw. `prepared` names the start an AI client
   * put ready for them, which is then no longer waiting. Each agent in `versions` makes another version of the task: a
   * Work Item of its own with the same text and the same budget again (Ploeg ADR-0215). One that Ploeg refuses says so
   * and leaves the others running. `steps` puts agents people made on single steps, for every version alike. With
   * `runsOn` the step that changes code runs on the computer of the person who starts the work.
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
    const options = await this.options(user);
    const { teams, targets, projects, agents } = options;
    if (!targets.some(target => target.key === admission.target)) throw new PloegError(404, 'unknown_target', 'Choose a repository from the list. This one is not ready in Ploeg, or you do not reach it.');
    const [first, ...others] = chosenBuilders(teams.find(team => team.id === admission.team), input);
    const project = input.project === undefined || input.project === null || input.project === '' ? null : this.chosen(projects, input, admission.target);
    const buildersNamed = others.length > 0 || input.agent !== undefined && input.agent !== null;
    Object.assign(first, await this.onSteps(user, agents, admission, { asked: input.steps ?? null, project: project?.id ?? '', standing: (project ?? options).standing[admission.team] ?? [], buildersNamed, shared: others.length > 0 }));
    if (input.runsOn !== undefined && input.runsOn !== null) first.roles = this.onComputer(teams.find(team => team.id === admission.team), first, agents, input.runsOn, others.length > 0);
    if (!project) {
      return this.everyVersion({ ...admission, ...first, description: brief }, others, async start => ({ workItem: await this.ploeg.admitWorkItem(user, start) }));
    }
    const description = [brief, project.gives].filter(Boolean).join('\n\n');
    const start = { ...admission, ...first, description, ...(project.budgetUsd === null ? {} : { budgetUsd: project.budgetUsd }) };
    const admitted = permission ? this.permittedStart(start, permission) : start;
    const requests = [admitted.requestId, ...others.map(({ harness }) => versionRequest(admitted.requestId, harness))];
    if (permission) this.reserve(permission, requests);
    return this.everyVersion(admitted, others, async version => {
      const workItem = await this.ploeg.admitWorkItem(user, version).catch(error => {
        if (permission && refusedByPloeg(error)) this.permissions.release(permission, version.versionOf ? [version.requestId] : requests);
        throw overBudget(error, project);
      });
      return { workItem, projectFiles: await this.projects.started(user, project.id, workItem.id) };
    });
  }

  /** What Ploeg gets for the steps: the agents a person chose for this start in `asked`, or else the ones that stand there. A builder somebody named goes before the agent that stands on a step that changes code. From the browser, whose form says so, an agent on trial comes along where the usual agent does its step. */
  private async onSteps(user: User, agents: StartableAgent[], { team, target }: Pick<Admission, 'team' | 'target'>, { asked, project, standing, buildersNamed, shared }: { asked: unknown; project: string; standing: PlacedAgent[]; buildersNamed: boolean; shared: boolean }): Promise<Pick<Admission, 'roles'>> {
    const nobody = Array.isArray(asked) ? !asked.length : asked === null && !standing.length, browser = (actionContext.getStore()?.scope ?? 'browser') === 'browser';
    if (nobody && !browser) return {};
    if (asked !== null && !browser) throw new PloegError(403, 'browser_only', 'Put agents on the steps from Unfold in your browser.');
    const steps = (await this.ploeg.teams(user)).filter(entry => entry.id === team).flatMap(agentSteps);
    const writes = (role: string) => steps.some(step => step.role === role && step.writes);
    const here = ({ role, agent }: Pick<PlacedAgent, 'role' | 'agent'>) => !(buildersNamed && writes(role)) && agents.some(entry => entry.id === agent && entry.targets.includes(target));
    const roles = nobody ? [] : this.agents.choices(agents, steps, target, asked ?? standing.filter(here));
    const taken = shared ? roles.find(({ role }) => writes(role)) : undefined;
    if (taken) throw new PloegError(409, 'step_shared', `Several agents build this, so the step ${stepName(taken.role)} cannot have one agent of its own. Choose one or the other.`);
    const usual = (role: string) => standing.find(entry => entry.role === role)?.agent, chosen = (role: string) => roles.find(entry => entry.role === role)?.agent?.ref.split('@')[0];
    const trials = browser ? this.placements.trying(project, steps).filter(({ step: { role }, agent }) => usual(role) === chosen(role) && here({ role, agent: agent.id })) : [];
    const all = withTrials(roles, trials);
    return all.length ? { roles: all } : {};
  }

  /** The choices for the steps with the one that changes code on the computer of the person who starts the work (Ploeg ADR-0232). */
  private onComputer(team: StartTeam | undefined, { harness, roles = [] }: First, agents: StartableAgent[], runsOn: unknown, shared: boolean): NonNullable<First['roles']> {
    if (runsOn !== ownComputer) throw new PloegError(400, 'start_input', `runsOn is ${ownComputer}, or left out for the cluster.`);
    if (shared) throw new PloegError(409, 'own_computer_versions', 'Several agents build this, and your own computer runs one. Choose one agent, or leave the work to the cluster.');
    const steps = roles.flatMap(({ role, agent }) => agent ? [{ role, agent: agent.ref.split('@')[0] }] : []);
    const step = team && this.ploeg.runsOnComputers(team.id) ? ownComputerStep(team, { builders: [harness ?? ''], steps, agents }) : null;
    if (!step) throw new PloegError(409, 'own_computer_not_offered', ownComputerRefusals.own_computer_not_offered);
    return roles.some(({ role }) => role === step.role) ? roles.map(choice => choice.role === step.role ? { ...choice, runsOn: ownComputer } : choice) : [...roles, { role: step.role, runsOn: ownComputer }];
  }

  private async everyVersion(first: Admission, others: Chosen[], admit: (start: Admission) => Promise<Started>): Promise<StartedWorkItem> {
    const { harness: _, ...asked } = first;
    const started = await admit(first);
    if (!others.length) return started;
    const versions: StartedVersion[] = [];
    for (const { harness } of others) {
      const version = { agent: harness, name: agentName(harness) };
      try { versions.push({ ...version, ...await admit({ ...asked, harness, requestId: versionRequest(first.requestId, harness), versionOf: started.workItem.id }) }); }
      catch (error) {
        if (!(error instanceof PloegError)) throw error;
        versions.push({ ...version, error: error.message });
      }
    }
    return { ...started, versions };
  }

  private permitted(user: User, input: Record<string, unknown>): StartPermission | undefined {
    const permission = typeof input.project === 'string' ? this.permissions.held(input.project, user.id) : undefined;
    return permission && permission.id === input.permission ? permission : undefined;
  }

  /** The start as a permission allows it: within its repositories, Team and limits, and once per day for the same words, so a client that asks again gets the Work Item it started. */
  private permittedStart(start: Admission, permission: StartPermission): Admission {
    if (start.team !== permission.team || !permission.targets.some(target => target.key === start.target)) throw new TaskError(409, 'start_permission_outside', `What you allowed in this project covers Team ${permission.team} in ${permission.targets.map(target => target.repository).join(', ')}, not this start.`);
    const budgetUsd = Math.min(start.budgetUsd ?? permission.budgetUsd, permission.budgetUsd);
    const { requestId: _, ...asked } = { ...start, budgetUsd };
    const requestId = startRequestId(asked.title, createHash('sha256').update(JSON.stringify([permission.userId, permission.projectId, this.permissions.today(), asked])).digest('hex'));
    return { ...asked, requestId };
  }

  /** Counts every version as one of the jobs a permission allows today, and refuses a start that is more than what is left. */
  private reserve(permission: StartPermission, requests: string[]): void {
    if (!this.permissions.reserve(permission, requests)) throw new TaskError(409, 'start_permission_used_up', requests.length > 1
      ? `This start is ${requests.length} jobs, one for each agent, and that is more than is left of the ${permission.perDay} jobs you allow AI clients in this project a day. The count starts again at 00:00 UTC.`
      : `AI clients already started the ${permission.perDay} jobs you allow in this project a day. The count starts again at 00:00 UTC.`);
    confirmedEarlier(permissionConfirmation(permission));
  }

  private chosen(projects: OfferedProject[], input: Record<string, unknown>, target: string): OfferedProject {
    const project = projects.find(entry => entry.id === input.project);
    if (!project) throw new TaskError(404, 'project_not_found', 'Choose a project from the list. This one is gone, or you do not reach it.');
    if (input.projectRevision !== project.revision) throw new TaskError(409, 'project_changed', `${project.name} changed since you opened this. Check what the agents get, then start again.`);
    if (!project.targets.includes(target)) throw new TaskError(409, 'project_target', `${project.name} does not name this repository. Choose one of its own, or start without the project.`);
    return project;
  }
}

function startTeam(team: PloegTeam, computers: boolean): StartTeam {
  const agents = startAgents(team);
  const steps = agentSteps(team).map(({ role, name, writes, harness, model, harnesses, models }) => ({ role, name, writes, harness, model, harnesses: computers ? harnesses : harnesses.map(({ key, name }) => ({ key, name })), models }));
  return { id: team.id, roles: team.roles.map(role => role.id), ...(team.spendCap === undefined ? {} : { spendCap: team.spendCap }), ...(agents ? { agents } : {}), ...(steps.length ? { steps } : {}), ...(team.ploeg ? { ploeg: team.ploeg.id } : {}) };
}

function chosenAgent(team: StartTeam | undefined, agent: unknown): Chosen {
  const choice = team?.agents?.choices.find(entry => entry.key === agent);
  if (!choice) throw new PloegError(404, 'unknown_agent', 'Choose an agent from the list, or leave the choice to the Team. This Team does not offer this one.');
  return { harness: choice.key };
}

/** The agents that build the task, the first one first: nothing for the Team's own, and only agents and as many as the Team offers. */
function chosenBuilders(team: StartTeam | undefined, { agent, versions = [] }: Record<string, unknown>): [First, ...Chosen[]] {
  if (!Array.isArray(versions)) throw new PloegError(400, 'start_input', 'Name the agents that make another version in a list.');
  const first: First = agent === undefined || agent === null || agent === '' ? {} : chosenAgent(team, agent);
  const others = buildersOf({ agent: first.harness, versions }).slice(1).map(key => chosenAgent(team, key));
  if (others.length >= (team?.agents?.most ?? 1) && others.length) throw new PloegError(409, 'too_many_versions', team?.agents?.most === 1 ? 'This Ploeg lets one agent build a task. Choose one.' : `At most ${team!.agents!.most} agents can build one task. Choose fewer.`);
  return [first, ...others];
}

const revisionWith = (revision: string, standing: StandingAgents) => Object.keys(standing).length ? createHash('sha256').update(JSON.stringify([revision, standing])).digest('hex').slice(0, 16) : revision;
const versionRequest = (requestId: string, harness: string) => `${requestId.slice(0, 127 - harness.length)}-${harness.replace('/', '-')}`;
const refusedByPloeg = (error: unknown) => error instanceof PloegError && error.status < 500;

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
