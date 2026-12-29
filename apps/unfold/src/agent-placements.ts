import type { DatabaseSync } from 'node:sqlite';
import { actionContext } from './action-records.ts';
import { linesFor, readLines, type LabelLine, type LabelLines, type LineStore } from './agent-lines.ts';
import type { Agent, AgentStore } from './agent-store.ts';
import { trialsOn, type Trial, type TrialStore } from './agent-trials.ts';
import { agentSteps, roleChoice, unfitFor, untriedFor, withTrials, type AgentPloeg, type AgentReach, type AgentStep, type PlacedAgent, type StepTrial } from './agents.ts';
import type { ClientProject, ClientProjects } from './integration-store.ts';
import { LinkError } from './link-providers/shared.ts';
import { PloegError } from './ploeg.ts';
import type { ChosenLabel, ChosenRole, LabelChoice, ListChoices, MadeAgent, RoleChoice } from './ploeg-role-choices.ts';
import { buildersOf } from './start-agents.ts';
import { TaskError } from './task-providers/shared.ts';
import { defaultTenant } from './tenancy.ts';
import type { User } from './types.ts';

/**
 * The agent that stands on one step of the work of a Team: in one project, or in every project of the Tenant when
 * `project` is ''. An empty `agent` leaves the step as the Team has it, whoever stands there for every project.
 */
export type Placement = { project: string; team: string; role: string; agent: string };
/** The agents that stand on the steps of the work of each Team by its id, for work that starts without another choice. */
export type StandingAgents = Record<string, PlacedAgent[]>;
/** A List whose tasks become work, with the agents its tasks get now, and in `byLabel` those of the tasks with a label: null for a Ploeg whose Lists name none. */
export type BoundList = { id: string; tracker: string; name: string; tenant: string; project: string; team: string; versions: string[]; roles: ChosenRole[] | null; byLabel: ChosenLabel[] | null };
/** Whether the tasks of a List get the agents that stand on the steps now. `text` says why it does not follow yet, or is empty. */
export type FollowingList = Pick<BoundList, 'id' | 'name' | 'project'> & { follows: boolean; text: string };
/** The Lists Unfold binds, and how it puts agents on the steps of their tasks. */
export type AgentLists = { boundLists(user: User): Promise<BoundList[]>; assignList(user: User, list: BoundList, choices: ListChoices): Promise<void> };
/** Where agents stand in one Tenant, in `lines` who does the tickets with a label, and in `trials` who is tried next to who stands there. `mayEdit` says whether the person may change that. */
export type TenantPlacements = { tenant: string; mayEdit: boolean; placements: Placement[]; lines: LabelLines[]; trials: Trial[]; projects: { id: string; name: string; team: string; shared: boolean }[] };
/** What the Team screen shows. `lists` is null when Ploeg could not be read. */
export type PlacementsAnswer = { tenants: TenantPlacements[]; lists: FollowingList[] | null };

const table = `
  CREATE TABLE IF NOT EXISTS agent_placements (tenant TEXT NOT NULL, project TEXT NOT NULL, team TEXT NOT NULL, role TEXT NOT NULL, agent TEXT NOT NULL, placed_at TEXT NOT NULL, placed_by TEXT NOT NULL, PRIMARY KEY (tenant, project, team, role));
`;

/** Which agent stands where, for every Tenant in the workbench database. */
export class PlacementStore {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) { this.db = db; db.exec(table); }

  /** Everything that stands somewhere in `tenant`. */
  list(tenant: string): Placement[] { return this.db.prepare('SELECT project, team, role, agent FROM agent_placements WHERE tenant=? ORDER BY project, team, role').all(tenant).map(row => ({ ...row }) as Placement); }

  /** Puts an agent on a step, in place of who stood there. */
  place(tenant: string, { project, team, role, agent }: Placement, by: string, at: string): void {
    this.db.prepare('INSERT INTO agent_placements(tenant,project,team,role,agent,placed_at,placed_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(tenant,project,team,role) DO UPDATE SET agent=excluded.agent, placed_at=excluded.placed_at, placed_by=excluded.placed_by').run(tenant, project, team, role, agent, at, by);
  }

  /** Takes away the choice for a step, so that it follows the one above it. */
  clear(tenant: string, { project, team, role }: Omit<Placement, 'agent'>): void { this.db.prepare('DELETE FROM agent_placements WHERE tenant=? AND project=? AND team=? AND role=?').run(tenant, project, team, role); }

  /** Takes an agent off every step it stands on. */
  forgetAgent(agent: string): void { this.db.prepare('DELETE FROM agent_placements WHERE agent=?').run(agent); }

  /** Forgets who stands on the steps of a project that is gone. */
  forgetProject(project: string): void { this.db.prepare('DELETE FROM agent_placements WHERE project=?').run(project); }
}

/** Who stands on the steps of a Team's work in one project, by Role: what the project itself chose goes before what holds for every project. */
export function standsOn(placements: Placement[], project: string, team: string): Map<string, string> {
  const at = (scope: string) => placements.filter(entry => entry.project === scope && entry.team === team).map(({ role, agent }): [string, string] => [role, agent]);
  return new Map([...new Map([...at(''), ...project ? at(project) : []])].filter(([, agent]) => agent));
}

const invalid = (message: string): never => { throw new TaskError(400, 'agent_invalid', message); };
const marked = (roles: RoleChoice[]) => roles.flatMap(({ role, agent, whenStuck, trial }) => agent || trial ? [[role, agent?.ref, whenStuck?.agent?.ref, trial?.ref, trial?.agent?.ref].join(' ')] : []).sort().join('\n');
const refOf = ({ id, version, name }: MadeAgent) => ({ agent: { ref: `${id}@${version}`, name } });
const choiceOf = ({ role, agent, whenStuck, trial }: ChosenRole): RoleChoice => ({ role, ...(agent ? refOf(agent) : {}), ...(whenStuck ? { whenStuck: refOf(whenStuck) } : {}), ...(trial ? { trial: { ...refOf(trial), ref: trial.ref, tasks: 0 } } : {}) });
const labelled = (choices: { label: string; roles: RoleChoice[] }[]) => choices.map(({ label, roles }) => `${label}\n${marked(roles)}`).join('\n\n');
const follow = 'Its tasks still get the agents they had.';

/**
 * Where agents stand when nobody chooses for one task: on a step of the work of a Team, in every project or in one.
 * Work somebody starts takes them along, and so do the tasks of the Lists, whose bindings in Ploeg name them.
 */
export class PlacementDesk {
  private readonly store: PlacementStore;
  private readonly lines: LineStore;
  private readonly trials: TrialStore;
  private readonly agents: Pick<AgentStore, 'agent' | 'list'>;
  private readonly reach: AgentReach;
  private readonly projects: Pick<ClientProjects, 'project' | 'list'>;
  private readonly ploeg: AgentPloeg;
  private readonly lists: () => AgentLists;
  private readonly now: () => string;
  constructor({ store, lines, trials, agents, reach, projects, ploeg, lists, now = () => new Date().toISOString() }: { store: PlacementStore; lines: LineStore; trials: TrialStore; agents: Pick<AgentStore, 'agent' | 'list'>; reach: AgentReach; projects: Pick<ClientProjects, 'project' | 'list'>; ploeg: AgentPloeg; lists: () => AgentLists; now?: () => string }) { this.store = store; this.lines = lines; this.trials = trials; this.agents = agents; this.reach = reach; this.projects = projects; this.ploeg = ploeg; this.lists = lists; this.now = now; }

  private able(tenant: string, steps: AgentStep[], chosen: (step: AgentStep) => string | undefined): { step: AgentStep; agent: Agent }[] {
    return steps.flatMap(step => {
      const agent = this.agents.agent(chosen(step) ?? '');
      return agent && agent.tenant === tenant && !unfitFor(agent, step) ? [{ step, agent }] : [];
    });
  }

  private stands(tenant: string, project: string): (step: AgentStep) => string | undefined {
    const placements = this.store.list(tenant);
    return step => standsOn(placements, project, step.team).get(step.role);
  }

  private tenantOf(project: string): string { return project ? this.projects.project(project)?.tenant ?? '' : defaultTenant; }

  /** The agents that stand on `steps` for work that starts in a project, or outside any with ''. An agent that cannot do its step any more is left out. */
  standing(project: string, steps: AgentStep[]): StandingAgents {
    const standing: StandingAgents = {};
    for (const { step, agent } of this.able(this.tenantOf(project), steps, this.stands(this.tenantOf(project), project))) (standing[step.team] ??= []).push({ role: step.role, agent: agent.id, version: agent.version });
    return standing;
  }

  /** The agents that are tried on `steps` next to who does them, for work that starts in a project, or outside any with ''. */
  trying(project: string, steps: AgentStep[]): StepTrial[] {
    const tenant = this.tenantOf(project), placements = this.store.list(tenant), trials = this.trials.list(tenant);
    return steps.flatMap(step => {
      const own = new Set(placements.filter(entry => entry.project === project && entry.team === step.team).map(({ role }) => role));
      const trial = trialsOn(trials, { project, team: step.team }, { own, stands: standsOn(placements, project, step.team) }).get(step.role), agent = this.agents.agent(trial?.agent ?? '');
      return trial && agent && agent.tenant === tenant && !untriedFor(agent, step) ? [{ step, agent, trial }] : [];
    });
  }

  private choicesOf({ tenant, project, team, versions }: Pick<BoundList, 'tenant' | 'project' | 'team' | 'versions'>, steps: AgentStep[]): ListChoices {
    const open = steps.filter(step => step.team === team && !(versions.length && step.writes)), agents = this.agents.list(tenant);
    const roles = (chosen: (step: AgentStep) => string | undefined) => this.able(tenant, open, chosen).map(({ step, agent }) => roleChoice(agent, step, agents));
    const line = ({ label, agents: named }: LabelLine): LabelChoice => ({ label, roles: roles(step => step.byLabel ? named[step.role] : undefined) });
    return { roles: withTrials(roles(this.stands(tenant, project)), this.trying(project, open)), byLabel: linesFor(this.lines.list(tenant), project, team).map(line).filter(entry => entry.roles.length) };
  }

  /** What Ploeg gets for the tasks of a List of `project` that `team` does, besides the versions they get. */
  async choicesFor(user: User, project: ClientProject, team: string, versions: string[]): Promise<ListChoices> {
    return this.choicesOf({ tenant: project.tenant, project: project.id, team, versions }, (await this.ploeg.teams(user)).flatMap(agentSteps));
  }

  private async behind(user: User): Promise<{ list: BoundList; choices: ListChoices; follows: boolean }[]> {
    const lists = (await this.lists().boundLists(user)).filter(({ tenant }) => this.reach.reachedTenants(user).includes(tenant));
    if (!lists.length) return [];
    const steps = (await this.ploeg.teams(user)).flatMap(agentSteps);
    return lists.map(list => {
      const choices = this.choicesOf(list, steps), had = (list.byLabel ?? []).map(({ label, roles }) => ({ label, roles: roles.map(choiceOf) }));
      return { list, choices, follows: list.roles === null || marked(choices.roles) === marked(list.roles.map(choiceOf)) && (list.byLabel === null || labelled(choices.byLabel) === labelled(had)) };
    });
  }

  /** Which Lists get the agents that stand on the steps now, or null when Ploeg could not be read. */
  async following(user: User): Promise<FollowingList[] | null> {
    if (this.ploeg.isDemo) return [];
    try { return (await this.behind(user)).map(({ list: { id, name, project }, follows }) => ({ id, name, project, follows, text: follows ? '' : follow })); }
    catch (error) { if (error instanceof PloegError) return null; throw error; }
  }

  /** Gives the tasks of every List the agents that stand on the steps now, as `user`. A List the person may not change, or that Ploeg refuses, keeps what it had and says why. */
  async bringLists(user: User): Promise<FollowingList[] | null> {
    if (this.ploeg.isDemo) return [];
    try {
      const brought: FollowingList[] = [];
      for (const { list, choices, follows } of await this.behind(user)) brought.push({ id: list.id, name: list.name, project: list.project, ...follows ? { follows, text: '' } : await this.bring(user, list, choices) });
      return brought;
    } catch (error) { if (error instanceof PloegError) return null; throw error; }
  }

  private async bring(user: User, list: BoundList, choices: ListChoices): Promise<Pick<FollowingList, 'follows' | 'text'>> {
    try { await this.lists().assignList(user, list, choices); return { follows: true, text: '' }; }
    catch (error) { if (error instanceof PloegError || error instanceof TaskError || error instanceof LinkError) return { follows: false, text: `${error.message} ${follow}` }; throw error; }
  }

  private tenants(user: User): TenantPlacements[] {
    return this.reach.reachedTenants(user).map(tenant => ({ tenant, mayEdit: this.reach.mayEdit(user, tenant), placements: this.store.list(tenant), lines: this.lines.list(tenant), trials: this.trials.list(tenant), projects: this.projects.list(tenant).map(project => ({ id: project.id, name: project.name, team: project.team ?? '', shared: buildersOf(project).length > 1 })) }));
  }

  /** Where agents stand in every Tenant the person reaches, and which Lists follow. */
  async list(user: User): Promise<PlacementsAnswer> { return { tenants: this.tenants(user), lists: await this.following(user) }; }

  /**
   * Puts agents on the steps of a Team, all of `places` or none of them: an agent, the Team itself (`agent` is ''), or
   * what holds for every project (`agent` is null). An agent that was on trial on a step it now does is no longer tried
   * there, and a trial that a place names goes on again. Then brings the Lists along.
   */
  async place(user: User, input: Record<string, unknown>): Promise<PlacementsAnswer> {
    const { tenant, project, places } = await this.placement(user, input);
    for (const { step, agent, trial } of places) {
      const where = { project, team: step.team, role: step.role };
      if (agent === null || !project && !agent) this.store.clear(tenant, where);
      else this.store.place(tenant, { ...where, agent }, user.name, this.now());
      if (agent) this.trials.end(tenant, where, this.now(), agent);
      if (trial) this.trials.goOn(tenant, where, trial);
    }
    return { tenants: this.tenants(user), lists: await this.bringLists(user) };
  }

  /**
   * Tries an agent on a step next to who does it, for the next tasks; ends the trial there when `agent` is null, or goes
   * on with the one that `trial` names. Then brings the Lists along.
   */
  async tryOut(user: User, input: Record<string, unknown>): Promise<PlacementsAnswer> {
    const { tenant, project, steps } = await this.where(user, input), { step, agent: id } = this.placeable(tenant, steps, input.role, input.agent ?? null), where = { project, team: step.team, role: step.role };
    if (id) {
      const agent = this.agents.agent(id)!, reason = untriedFor(agent, step);
      if (reason) throw new TaskError(409, 'agent_unfit', `${agent.name} cannot be tried on the step ${step.name}. ${reason}`);
      if (standsOn(this.store.list(tenant), project, step.team).get(step.role) === id) return invalid(`${agent.name} does this step already.`);
      this.trials.start(tenant, { ...where, agent: id }, user.name, this.now());
    } else if (typeof input.trial === 'string') {
      if (!this.trials.goOn(tenant, where, input.trial)) throw new TaskError(409, 'trial_gone', 'This trial cannot go on. Start a new one.');
    } else this.trials.end(tenant, where, this.now());
    return { tenants: this.tenants(user), lists: await this.bringLists(user) };
  }

  /**
   * Replaces the lines of a Team in one place: other agents for the tickets with a label. Then brings the Lists along.
   * An agent that stood on a line before may stay there, also when it can no longer do its step.
   */
  async writeLines(user: User, input: Record<string, unknown>): Promise<PlacementsAnswer> {
    const { tenant, project, steps } = await this.where(user, input), lines = readLines(input.lines), team = steps[0]?.team ?? invalid('Choose one of your Teams.');
    const before = this.lines.list(tenant).find(entry => entry.project === project && entry.team === team)?.lines ?? [];
    for (const { agents } of lines) for (const [role, agent] of Object.entries(agents)) if (!before.some(line => line.agents[role] === agent)) this.placeable(tenant, steps, role, agent);
    this.lines.save(tenant, { project, team, lines }, user.name, this.now());
    return { tenants: this.tenants(user), lists: await this.bringLists(user) };
  }

  private async where(user: User, input: Record<string, unknown>): Promise<{ tenant: string; project: string; steps: AgentStep[] }> {
    const project = typeof input.project === 'string' ? input.project : '';
    const tenant = typeof input.tenant === 'string' && input.tenant ? input.tenant : defaultTenant;
    if (!this.reach.reachedTenants(user).includes(tenant) || project && this.tenantOf(project) !== tenant) return invalid('Choose a project from the list, or every project.');
    if (!this.reach.mayEdit(user, tenant)) throw new TaskError(403, 'forbidden', 'Viewers cannot put agents on the steps.');
    const scope = actionContext.getStore()?.scope;
    if (scope && scope !== 'browser') throw new TaskError(403, 'browser_only', 'Put agents on the steps from Unfold in your browser: every next task gets them.');
    return { tenant, project, steps: (await this.ploeg.teams(user)).flatMap(agentSteps).filter(entry => entry.team === input.team) };
  }

  private async placement(user: User, input: Record<string, unknown>): Promise<{ tenant: string; project: string; places: { step: AgentStep; agent: string | null; trial: string }[] }> {
    const { tenant, project, steps } = await this.where(user, input);
    const asked = Array.isArray(input.places) ? input.places.map(entry => (entry ?? {}) as Record<string, unknown>) : [input];
    if (!asked.length || asked.length > steps.length || new Set(asked.map(({ role }) => role)).size < asked.length) return invalid('Choose steps of one of your Teams, each of them once.');
    return { tenant, project, places: asked.map(({ role, agent, trial }) => ({ ...this.placeable(tenant, steps, role, agent), trial: typeof trial === 'string' ? trial : '' })) };
  }

  private placeable(tenant: string, steps: AgentStep[], role: unknown, id: unknown): { step: AgentStep; agent: string | null } {
    const step = steps.find(entry => entry.role === role) ?? invalid('Choose a step of one of your Teams.');
    if (id === null || id === '') return { step, agent: id };
    const agent = this.agents.agent(typeof id === 'string' ? id : '');
    if (!agent || agent.tenant !== tenant) throw new TaskError(404, 'agent_not_found', 'There is no such agent, or it is outside what your account may see.');
    const reason = unfitFor(agent, step);
    if (reason) throw new TaskError(409, 'agent_unfit', `${agent.name} cannot do the step ${step.name}. ${reason}`);
    return { step, agent: agent.id };
  }
}

/** Whether a request is one of the routes for where agents stand. */
export function isPlacementRoute(path: string): boolean { return path === '/api/agent-placements' || path === '/api/agent-placements/lists' || path === '/api/agent-placements/lines' || path === '/api/agent-placements/trials'; }

/** Serves the routes for where agents stand. A refusal is thrown with its status and code. */
export async function placementsRoute(desk: PlacementDesk, { method, path, user, body }: { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> }): Promise<{ status: number; body: unknown }> {
  if (path === '/api/agent-placements/lists') {
    if (method === 'POST') return { status: 200, body: { lists: await desk.bringLists(user) } };
    throw new TaskError(405, 'method', 'Bring the Lists along with POST.');
  }
  if (path === '/api/agent-placements/lines') {
    if (method === 'PUT') return { status: 200, body: await desk.writeLines(user, await body()) };
    throw new TaskError(405, 'method', 'Replace the lines of a Team with PUT.');
  }
  if (path === '/api/agent-placements/trials') {
    if (method === 'PUT') return { status: 200, body: await desk.tryOut(user, await body()) };
    throw new TaskError(405, 'method', 'Try an agent on a step, or end its trial, with PUT.');
  }
  if (method === 'GET') return { status: 200, body: await desk.list(user) };
  if (method === 'PUT') return { status: 200, body: await desk.place(user, await body()) };
  throw new TaskError(405, 'method', 'Read where agents stand with GET and put one on a step with PUT.');
}
