import { actionContext } from './action-records.ts';
import type { TeamSpendCap } from './hand-off-spend.ts';
import { LinkedSessionError } from './linked-sessions.ts';
import { admissionTargets, startInput } from './linked-handoff.ts';
import { PloegError, type PloegAdmitted, type PloegClient } from './ploeg.ts';
import type { TenantScope } from './tenant-scope.ts';
import type { User } from './types.ts';

/** The Ploeg calls starting work without a tracker task needs. */
export type StartPloeg = Pick<PloegClient, 'teams' | 'connections' | 'admitWorkItem' | 'isDemo'>;
/** A Team a person can start work with: its Roles in Ploeg's order and its `spendCap` as Ploeg reports it, left out when Ploeg reports none of that. */
export type StartTeam = { id: string; roles: string[]; spendCap?: TeamSpendCap | null };
/** What the Start work form offers. `message` says in plain words why there is nothing to choose, or is empty. */
export type StartOptions = { demo: boolean; teams: StartTeam[]; targets: { key: string; repository: string; baseBranch: string }[]; message: string };

/** One request to the Start work routes, as `http.ts` hands it over. */
export type StartWorkRequest = { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> };

/**
 * Starts a Work Item from what a person writes in Unfold, with no tracker task and no session behind it. Ploeg admits
 * it as them (Ploeg ADR-0102) and only queues it: the Team's budget pays when a Run starts.
 */
export class StartWork {
  private readonly ploeg: StartPloeg;
  private readonly tenants: Pick<TenantScope, 'reachesWorkItem'>;
  constructor(ploeg: StartPloeg, tenants: Pick<TenantScope, 'reachesWorkItem'>) { this.ploeg = ploeg; this.tenants = tenants; }

  private refuseViewer(user: User): void {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot start work.');
  }

  /** The Teams the person may use and the ready repositories they reach. */
  async options(user: User): Promise<StartOptions> {
    this.refuseViewer(user);
    const [teams, connections] = await Promise.all([this.ploeg.teams(user), this.ploeg.connections(user)]);
    const reached = connections.repositories.filter(repository => this.tenants.reachesWorkItem(user, repository));
    const { targets } = admissionTargets(reached, '');
    const message = !teams.length ? 'You have no Team to start work with. An administrator gives you one.'
      : !connections.supported ? 'This Ploeg cannot list its repositories, so none can be offered.'
      : !targets.length ? 'Ploeg has no ready repository to start work in. Connections shows what each one still needs.' : '';
    return { demo: this.ploeg.isDemo, teams: teams.map(team => ({ id: team.id, roles: team.roles.map(role => role.id), ...(team.spendCap === undefined ? {} : { spendCap: team.spendCap }) })), targets, message };
  }

  /** Admits the Work Item, only from a browser: an editor or an agent has no person confirming what it starts (system ADR-0037). */
  async start(user: User, input: Record<string, unknown>): Promise<PloegAdmitted> {
    this.refuseViewer(user);
    const scope = actionContext.getStore()?.scope;
    if (scope && scope !== 'browser') throw new PloegError(403, 'browser_only', 'Start work from Unfold in your browser.');
    const { brief, ...admission } = startInput(input, 'unfold-start');
    const { targets } = await this.options(user);
    if (!targets.some(target => target.key === admission.target)) throw new PloegError(404, 'unknown_target', 'Choose a repository from the list. This one is not ready in Ploeg, or you do not reach it.');
    return this.ploeg.admitWorkItem(user, { ...admission, description: brief });
  }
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
    const workItem = await service.start(user, await body());
    return { status: workItem.replayed ? 200 : 201, body: { workItem } };
  } catch (error) {
    if (error instanceof PloegError || error instanceof LinkedSessionError) return { status: error.status, body: { error: { code: error.code, message: error.message } } };
    throw error;
  }
}
