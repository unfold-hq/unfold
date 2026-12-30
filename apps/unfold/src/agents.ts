import { actionContext } from './action-records.ts';
import type { Agent, AgentSettings, AgentStore } from './agent-store.ts';
import type { Trial } from './agent-trials.ts';
import { agentPattern, type ProjectReach } from './client-projects.ts';
import { PloegError, type PloegClient, type PloegConnectionRepository, type PloegTeam } from './ploeg.ts';
import { ownComputer } from './own-computer.ts';
import { modelPattern, offerPattern, type Brought, type RoleChoice, type RoleOffer } from './ploeg-role-choices.ts';
import { agentName } from './start-agents.ts';
import { TaskError } from './task-providers/shared.ts';
import type { TenantScope } from './tenant-scope.ts';
import { defaultTenant, validTenancyId } from './tenancy.ts';
import type { User } from './types.ts';

const rules = await import(new URL('../public/core/agent-steps.js', import.meta.url).href) as { stepName(role: string): string; unfitFor(agent: Pick<Agent, 'harness' | 'model'>, step: Pick<AgentStep, 'harnesses' | 'models'>): string; goesOnAfter(agent: Agent, step: AgentStep, agents: Agent[]): Agent | null; untriedFor(agent: Pick<Agent, 'harness' | 'model'>, step: AgentStep): string };
export const { stepName, unfitFor, goesOnAfter, untriedFor } = rules;

/** The most a person can give an agent. Ploeg takes no more than this for one Role (Ploeg ADR-0218). */
export const agentLimits = { perTenant: 100, name: 80, instructions: 4000, offers: 50, leastUsd: 0.1, mostUsd: 10_000, leastMinutes: 5, mostMinutes: 1440 } as const;

/** One step of a Team's work and what an agent can be there. `harness` and `model` are what the step works with when nobody puts an agent on it. `skills` and `tools` are null where the installation has none. `handOver` says whether another agent can go on when one gets stuck there, `byLabel` whether tickets with a label can get another agent there, and `trials` whether an agent can be tried there next to who does it. */
export type AgentStep = { team: string; role: string; name: string; round: number; writes: boolean; maxBudgetUsd: number | null; harness: string; model: string; harnesses: { key: string; name: string }[]; models: string[]; skills: RoleOffer[] | null; tools: RoleOffer[] | null; handOver: boolean; byLabel: boolean; trials: boolean };
/** The agents of one Tenant. `mayEdit` says whether the person may make and change agents there. */
export type TenantAgents = { tenant: string; mayEdit: boolean; agents: Agent[] };
/** What the Agents screen shows. `message` says in plain words why there is no step to put an agent on, or is empty. */
export type AgentsAnswer = { demo: boolean; tenants: TenantAgents[]; steps: AgentStep[]; message: string };
/** An agent a person can put on a step of work they start. `targets` are the ready repositories it may work in. */
export type StartableAgent = Pick<Agent, 'id' | 'version' | 'name' | 'harness' | 'model'> & { targets: string[] };
/** An agent on a step, as a person chose it: the version they saw. */
export type PlacedAgent = { role: string; agent: string; version: number };

/** An agent that is tried on a step next to who does it, for `tasks` tasks. */
export type TriedAgent = { role: string; agent: string; tasks: number };
/** A trial with the step it is on and the agent it is about. */
export type StepTrial = { step: AgentStep; agent: Agent; trial: Pick<Trial, 'id' | 'tasks'> };

/** The Ploeg calls the agents need. */
export type AgentPloeg = Pick<PloegClient, 'teams' | 'isDemo'>;
/** Who reaches and changes which Tenant's agents. */
export type AgentReach = ProjectReach & { mayEdit(user: User, tenant: string): boolean };

const invalid = (message: string): never => { throw new TaskError(400, 'agent_invalid', message); };
const notFound = (): never => { throw new TaskError(404, 'agent_not_found', 'There is no such agent, or it is outside what your account may see.'); };

function written(value: unknown, label: string, max: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return invalid(`${label} must be text.`);
  const text = value.replace(/\r\n/g, '\n').trim();
  if (text.length > max) return invalid(`${label} must be at most ${max.toLocaleString('en-US')} characters.`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return invalid(`${label} holds characters that are not text.`);
  return text;
}

function kept(value: unknown, label: string): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.some(entry => typeof entry !== 'string' || !offerPattern.test(entry))) return invalid(`Choose the ${label} from the list.`);
  const ids = [...new Set(value as string[])];
  return ids.length > agentLimits.offers ? invalid(`An agent keeps at most ${agentLimits.offers} ${label} by name. Leave the choice open to keep all of them.`) : ids;
}

function spend(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < agentLimits.leastUsd || value > agentLimits.mostUsd) return invalid(`The most one step may cost must be between $${agentLimits.leastUsd.toFixed(2)} and $${agentLimits.mostUsd.toLocaleString('en-US')}.`);
  return Math.round(value * 100) / 100;
}

function minutes(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (!Number.isSafeInteger(value) || Number(value) < agentLimits.leastMinutes || Number(value) > agentLimits.mostMinutes) return invalid(`The most time for one step must be a whole number of minutes between ${agentLimits.leastMinutes} and ${agentLimits.mostMinutes.toLocaleString('en-US')}.`);
  return Number(value);
}

const readers: { [Key in keyof AgentSettings]: (value: unknown) => AgentSettings[Key] } = {
  harness: value => typeof value === 'string' && agentPattern.test(value) ? value : invalid('Choose the harness that does the work.'),
  model: value => value === undefined || value === null || value === '' ? '' : typeof value === 'string' && modelPattern.test(value) ? value : invalid('Choose a model from the list.'),
  instructions: value => written(value, 'What it must watch for', agentLimits.instructions),
  skills: value => kept(value, 'skills'),
  tools: value => kept(value, 'tools'),
  maxBudgetUsd: spend,
  maxMinutes: minutes,
};
const settingNames = Object.keys(readers) as (keyof AgentSettings)[];

/** Reads the settings `input` names over the ones an agent has. */
function settings(input: Record<string, unknown>, before: Partial<AgentSettings> = {}): AgentSettings {
  return Object.fromEntries(settingNames.map(name => [name, readers[name](Object.hasOwn(input, name) ? input[name] : before[name])])) as AgentSettings;
}

const sameSettings = (one: AgentSettings, other: AgentSettings) => settingNames.every(name => JSON.stringify(one[name]) === JSON.stringify(other[name]));

function agentTitle(value: unknown): string { return written(value, 'Name', agentLimits.name).replace(/\s+/g, ' ') || invalid('Give the agent a name.'); }

/** The steps of a Team in the order they happen, or none for a Ploeg that takes no agent on a step (Ploeg ADR-0218). A harness Ploeg calls unqualified is left out, except where the step already works with it, and so is a person's own computer, which is no agent. */
export function agentSteps(team: Pick<PloegTeam, 'id' | 'roles' | 'roleChoices' | 'handOver' | 'rolesByLabel' | 'trials'>): AgentStep[] {
  if (!team.roleChoices) return [];
  return team.roles.flatMap(role => role.round && role.skills !== undefined ? [{
    team: team.id, role: role.id, name: stepName(role.id), round: role.round, writes: role.writes ?? false, maxBudgetUsd: role.maxBudgetUsd ?? null,
    harness: role.agents?.find(agent => agent.standard)?.key ?? '', model: role.model ?? '',
    harnesses: (role.agents ?? []).filter(({ key, standard, qualified }) => key !== ownComputer && (standard || qualified)).map(({ key }) => ({ key, name: agentName(key) })),
    models: role.models ?? [], skills: role.skills, tools: role.tools ?? null, handOver: team.handOver ?? false, byLabel: team.rolesByLabel ?? false, trials: team.trials ?? false,
  }] : []).sort((a, b) => a.round - b.round);
}

function brought(agent: Agent, step: AgentStep): Brought {
  const offered = (ids: string[] | null, offers: RoleOffer[] | null) => ids && offers ? ids.filter(id => offers.some(offer => offer.id === id)) : undefined;
  const skills = offered(agent.skills, step.skills), tools = offered(agent.tools, step.tools);
  return {
    harness: agent.harness, ...(agent.model ? { model: agent.model } : {}), agent: { ref: `${agent.id}@${agent.version}`, name: agent.name },
    ...(agent.instructions ? { instructions: agent.instructions } : {}), ...(skills ? { skills } : {}), ...(tools ? { tools } : {}),
    ...(agent.maxBudgetUsd !== null && agent.maxBudgetUsd < (step.maxBudgetUsd ?? Infinity) ? { maxBudgetUsd: agent.maxBudgetUsd } : {}),
    ...(agent.maxMinutes === null ? {} : { maxMinutes: agent.maxMinutes }),
  };
}

/**
 * What Ploeg gets for an agent on a step, and for the one of `agents` that goes on when it gets stuck: only what the
 * Team gives that step, and never a higher limit than it has.
 */
export function roleChoice(agent: Agent, step: AgentStep, agents: Agent[]): RoleChoice {
  const next = goesOnAfter(agent, step, agents);
  return { role: step.role, ...brought(agent, step), ...(next ? { whenStuck: brought(next, step) } : {}) };
}

/** The choices with the agents that are tried next to them. A step nobody chose an agent for has only the one that is tried. */
export function withTrials(choices: RoleChoice[], trials: StepTrial[]): RoleChoice[] {
  const tried = new Map(trials.map(({ step, agent, trial }) => [step.role, { ref: trial.id, tasks: trial.tasks, ...brought(agent, step) }]));
  const alone = [...tried.keys()].filter(role => !choices.some(choice => choice.role === role));
  return [...choices, ...alone.map((role): RoleChoice => ({ role }))].map(choice => tried.has(choice.role) ? { ...choice, trial: tried.get(choice.role) } : choice);
}

function placed(value: unknown): PlacedAgent[] {
  const wrong = () => invalid('Name for each step the agent that does it and its version.');
  if (!Array.isArray(value) || value.length > 50) return wrong();
  const steps = value.map(entry => {
    const { role, agent, version } = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    return typeof role === 'string' && typeof agent === 'string' && Number.isSafeInteger(version) ? { role, agent, version: Number(version) } : wrong();
  });
  return new Set(steps.map(step => step.role)).size === steps.length ? steps : invalid('A step has one agent. Choose one for each step.');
}

/**
 * The agents people make: a harness and a model, with instructions, skills, tools and limits, that do one step of a task.
 * Unfold keeps them. Ploeg gets what an agent brings with each Work Item, so a later change never alters work that runs.
 */
export class AgentDesk {
  private readonly store: AgentStore;
  private readonly reach: AgentReach;
  private readonly tenants: Pick<TenantScope, 'workItemOwner'>;
  private readonly ploeg: AgentPloeg;
  private readonly removed: (id: string) => void;
  private readonly now: () => string;
  constructor({ store, reach, tenants, ploeg, removed = () => {}, now = () => new Date().toISOString() }: { store: AgentStore; reach: AgentReach; tenants: Pick<TenantScope, 'workItemOwner'>; ploeg: AgentPloeg; removed?: (id: string) => void; now?: () => string }) { this.store = store; this.reach = reach; this.tenants = tenants; this.ploeg = ploeg; this.removed = removed; this.now = now; }

  private confirmEditor(user: User, tenant: string): void {
    if (!this.reach.mayEdit(user, tenant)) throw new TaskError(403, 'forbidden', 'Viewers cannot change agents.');
    const scope = actionContext.getStore()?.scope;
    if (scope && scope !== 'browser') throw new TaskError(403, 'browser_only', 'Change agents from Unfold in your browser: they do what these settings say.');
  }

  private found(user: User, id: string): Agent {
    const agent = this.store.agent(id);
    return agent && this.reach.reachedTenants(user).includes(agent.tenant) ? agent : notFound();
  }

  private editable(user: User, id: string): Agent {
    const agent = this.found(user, id);
    this.confirmEditor(user, agent.tenant);
    return agent;
  }

  private freeName(tenant: string, name: string, except = ''): void {
    if (this.store.list(tenant).some(agent => agent.id !== except && agent.name.toLowerCase() === name.toLowerCase())) throw new TaskError(409, 'agent_name_taken', `There is already an agent called ${name}.`);
  }

  private next(tenant: string, value: unknown, self = ''): string {
    if (value === undefined || value === null || value === '') return '';
    if (value === self) return invalid('An agent cannot take over from itself. Choose another one, or let it ask you.');
    return this.store.list(tenant).some(({ id }) => id === value) ? String(value) : invalid('Choose from the list which agent goes on when this one gets stuck.');
  }

  /** The name of an agent, or undefined when it is gone or the person may not read it. */
  nameFor(user: User, id: string): string | undefined {
    const agent = this.store.agent(id);
    return agent && this.reach.reachedTenants(user).includes(agent.tenant) ? agent.name : undefined;
  }

  private async steps(user: User): Promise<Pick<AgentsAnswer, 'steps' | 'message'>> {
    try {
      const teams = await this.ploeg.teams(user);
      const steps = teams.flatMap(agentSteps);
      return { steps, message: steps.length ? '' : teams.length ? 'This Ploeg cannot put an agent on a step yet. It needs version 0.2.0-rc.277 or later.' : 'You have no Team to put agents to work in. An administrator gives you one.' };
    } catch (error) {
      if (error instanceof PloegError) return { steps: [], message: error.message };
      throw error;
    }
  }

  /** The agents of every Tenant the person reaches, and the steps they can work on. */
  async list(user: User): Promise<AgentsAnswer> {
    return { demo: this.ploeg.isDemo, tenants: this.reach.reachedTenants(user).map(tenant => ({ tenant, mayEdit: this.reach.mayEdit(user, tenant), agents: this.store.list(tenant) })), ...await this.steps(user) };
  }

  /** Makes an agent in the Tenant the input names, or in the default one. */
  create(user: User, input: Record<string, unknown>): Agent {
    const tenant = input.tenant === undefined || input.tenant === null || input.tenant === '' ? defaultTenant : String(input.tenant);
    if (!validTenancyId(tenant) || !this.reach.reachedTenants(user).includes(tenant)) return invalid('Choose a Tenant from the list.');
    this.confirmEditor(user, tenant);
    const name = agentTitle(input.name), chosen = settings(input), whenStuck = this.next(tenant, input.whenStuck), at = this.now();
    this.freeName(tenant, name);
    if (this.store.list(tenant).length >= agentLimits.perTenant) throw new TaskError(409, 'agents_full', `There are at most ${agentLimits.perTenant} agents. Remove one first.`);
    return this.store.create({ ...chosen, whenStuck, tenant, name, createdAt: at, createdBy: user.name, updatedAt: at, updatedBy: user.name });
  }

  /** Changes what the input names. Other settings make a new version; another name, or another agent that goes on, does not. `updatedAt`, when sent, must be the one the person read, so nobody overwrites a colleague unseen. */
  change(user: User, id: string, input: Record<string, unknown>): Agent {
    const agent = this.editable(user, id);
    if (input.updatedAt !== undefined && input.updatedAt !== agent.updatedAt) throw new TaskError(409, 'agent_changed', `${agent.updatedBy} changed this agent while you were editing. Reload it, then make your change again.`);
    const name = input.name === undefined ? agent.name : agentTitle(input.name);
    if (name !== agent.name) this.freeName(agent.tenant, name, id);
    const chosen = settings(input, agent), same = sameSettings(chosen, agent), whenStuck = input.whenStuck === undefined ? agent.whenStuck : this.next(agent.tenant, input.whenStuck, id);
    if (same && name === agent.name && whenStuck === agent.whenStuck) return agent;
    const changed: Agent = { ...agent, ...chosen, whenStuck, name, version: same ? agent.version : agent.version + 1, updatedAt: this.now(), updatedBy: user.name };
    this.store.save(changed);
    return changed;
  }

  /** Removes an agent and takes it off every step it stands on. Work it was started with keeps running, because Ploeg has all it needs. */
  remove(user: User, id: string): void {
    this.store.remove(this.editable(user, id).id, this.now());
    this.removed(id);
  }

  /** The Tenant of an agent, for the audit chain. */
  ownerOf(path: string): string | undefined {
    const id = agentRoute.exec(path)?.[1];
    return id ? this.store.agent(id)?.tenant : undefined;
  }

  /** The agents the person can put on a step, given the ready repositories they reach. While tenancy is enforced an agent works only in the repositories of its own Tenant, so its instructions never reach another's. */
  startable(user: User, ready: { key: string; repository: PloegConnectionRepository }[]): StartableAgent[] {
    return this.reach.reachedTenants(user).filter(tenant => this.reach.mayEdit(user, tenant)).flatMap(tenant => {
      const own = this.reach.enforced ? ready.filter(({ repository }) => this.tenants.workItemOwner(repository)?.tenant === tenant) : ready;
      return this.store.list(tenant).map(({ id, version, name, harness, model }) => ({ id, version, name, harness, model, targets: own.map(({ key }) => key) }));
    });
  }

  /** What Ploeg gets for the agents a person put on the steps of one job, as the person saw them. Throws when an agent is gone, changed or cannot do its step. */
  choices(startable: StartableAgent[], steps: AgentStep[], target: string, input: unknown): RoleChoice[] {
    return placed(input).map(({ role, agent: id, version }) => {
      const step = steps.find(entry => entry.role === role) ?? invalid(`This Team has no step ${role} to put an agent on.`);
      const agent = startable.some(entry => entry.id === id && entry.targets.includes(target)) ? this.store.agent(id) ?? notFound() : notFound();
      if (agent.version !== version) throw new TaskError(409, 'agent_changed', `${agent.name} changed since you opened this. Check the agents on the steps, then start again.`);
      const reason = unfitFor(agent, step);
      if (reason) throw new TaskError(409, 'agent_unfit', `${agent.name} cannot do the step ${step.name}. ${reason}`);
      return roleChoice(agent, step, this.store.list(agent.tenant));
    });
  }
}

const agentRoute = /^\/api\/agents\/(ag-[0-9a-f]{12})$/;

/** Whether a request is one of the agent routes. */
export function isAgentRoute(path: string): boolean { return path === '/api/agents' || path.startsWith('/api/agents/'); }

/** Serves the agent routes. After a change `follow` gives the tasks of the Lists the agent as it is now, and the answer says which Lists do not follow yet. A refusal is thrown with its status and code. */
export async function agentsRoute(desk: AgentDesk, { method, path, user, body, follow }: { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>>; follow: (user: User) => Promise<unknown> }): Promise<{ status: number; body: unknown; location?: string }> {
  if (path === '/api/agents') {
    if (method === 'GET') return { status: 200, body: await desk.list(user) };
    if (method === 'POST') { const agent = desk.create(user, await body()); return { status: 201, body: { agent }, location: `/api/agents/${agent.id}` }; }
    throw new TaskError(405, 'method', 'List agents with GET and make one with POST.');
  }
  const id = agentRoute.exec(path)?.[1] ?? notFound();
  if (method === 'PATCH') { const agent = desk.change(user, id, await body()); return { status: 200, body: { agent, lists: await follow(user) } }; }
  if (method === 'DELETE') { desk.remove(user, id); return { status: 200, body: { removed: id, lists: await follow(user) } }; }
  throw new TaskError(405, 'method', 'Change an agent with PATCH or remove it with DELETE; the list has every agent.');
}
