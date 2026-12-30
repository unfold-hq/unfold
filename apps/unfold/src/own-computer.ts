import { actionContext } from './action-records.ts';
import { PloegError, PloegOperatorRefusal } from './ploeg.ts';
import type { User } from './types.ts';

/** Where a step runs that a person's own computer runs, as Ploeg names it (Ploeg ADR-0232). */
export const ownComputer = 'own-computer';
/** The path of the relay on Unfold's own address, for the tunnel of a Run's sandbox. */
export const relayPath = '/api/ploeg/computer';
/** Where Unfold passes requests on to the credential gateway of the Ploeg at `place`; the first one has the path from before Unfold knew several. */
export const relayPathOf = (place: number): string => place ? `${relayPath}/ploeg-${place}` : relayPath;

/**
 * What a person's computer needs to run a Run: the pod the cluster would start, as Ploeg wrote it, and a `ticket` that
 * opens the credential gateway for this one Run. `relay` is the path on Unfold its tunnel sends requests to.
 */
export type ComputerRun = {
  run: { id: string; workItemId: string; role: string; round: number }; harness: string; model: string;
  session: { id: string; ticket: string; claimBy: string }; pod: Record<string, unknown>; relay: string;
};

/** Ploeg's named refusals of these routes, each with the sentence Unfold shows the person. */
export const ownComputerRefusals = {
  'own_computer_not_offered': 'This step cannot run on your computer: the Team, the step or its harness does not allow it. Run it on the cluster.',
  'no_computer_run': 'No step of this Work Item waits for your own computer.',
  'already_running': 'This step runs on your computer already. Stop it there before you start it again.',
  'team_full': 'This Team runs as many agents as it may. Start this one when another has finished.',
  'not_your_run': 'This step waits for another person. Only their computer can run it.',
  'person_unknown': 'Ploeg does not know which person this step waits for. Run it on the cluster, or ask an administrator to map the tracker user to a person.',
  'execution_forbidden': 'Unfold may not start Runs in this Ploeg. The person who installed Ploeg gives Unfold’s consumer execute.',
} as const;
const words: Readonly<Record<string, string>> = ownComputerRefusals;

/** The Ploeg calls this needs. */
export type OwnComputerPloeg = {
  operatorCall(user: User, path: string, options?: { method?: 'POST'; body?: unknown; slow?: boolean }): Promise<Record<string, unknown> | null>;
  detail(user: User, id: string, fresh?: boolean): Promise<unknown>;
  isDemo: boolean;
  computerRelayFor(workItemId: string): string | undefined;
};

const fail = (status: number, code: string, message: string): never => { throw new PloegError(status, code, message); };
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown, max: number): string => typeof value === 'string' ? value.slice(0, max) : '';
const runPattern = /^[1-9][0-9]{0,18}$/;

/**
 * The Runs a person's own computer runs (Ploeg ADR-0232): the agent of the cluster, in containers that reach only the
 * credential gateway. Unfold passes Ploeg's answer to the person's plugin, which builds the sandbox, and keeps nothing.
 */
export class OwnComputer {
  private readonly ploeg: OwnComputerPloeg;

  constructor(ploeg: OwnComputerPloeg) { this.ploeg = ploeg; }

  private async call(user: User, id: string, step: string): Promise<Record<string, unknown>> {
    if (user.role === 'viewer') fail(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    if (this.ploeg.isDemo) fail(409, 'ploeg_demo', 'The demo runs no work, so there is nothing to run on your own computer.');
    await this.ploeg.detail(user, id, true);
    try { return object(await this.ploeg.operatorCall(user, `work-items/${id}/${step}`, { method: 'POST', body: {}, slow: true })); }
    catch (error) {
      if (!(error instanceof PloegOperatorRefusal)) throw error;
      if (error.status === 404 || error.status === 405) return fail(501, 'ploeg_unsupported', 'This Ploeg cannot run a step on your own computer yet. It comes with a newer version.');
      return fail(error.status, error.code, words[error.code] ?? error.message);
    }
  }

  /** Hands the Run that waits for the caller to their computer. Asking again ends the ticket of the time before. */
  async start(user: User, id: string): Promise<ComputerRun> {
    if (actionContext.getStore()?.scope === 'mcp') fail(403, 'own_computer_only', 'A step on your own computer is started there: in the Unfold panel of your cockpit, or with /unfold:work.');
    const relay = this.ploeg.computerRelayFor(id);
    if (!relay) return fail(409, 'own_computer_off', 'This Unfold has no way from your computer to Ploeg’s credential gateway. The person who runs Unfold sets ploeg.computerGateway.');
    const answer = await this.call(user, id, 'computer-run'), run = object(answer.run), session = object(answer.session);
    const started: ComputerRun = {
      run: { id: text(run.id, 20), workItemId: text(run.workItemId, 20), role: text(run.role, 100), round: typeof run.round === 'number' ? run.round : 0 },
      harness: text(answer.harness, 128), model: text(answer.model, 256),
      session: { id: text(session.id, 128), ticket: text(session.ticket, 128), claimBy: text(session.claimBy, 64) }, pod: object(answer.pod), relay,
    };
    if (!runPattern.test(started.run.id) || !started.session.id || !ticketForm.test(started.session.ticket) || !started.pod.spec) fail(502, 'ploeg_response', 'Ploeg answered in a form this Unfold cannot read.');
    return started;
  }

  /** Gives the Run that waits to the cluster, now and in later Rounds. */
  async toCluster(user: User, id: string): Promise<{ runId: string }> {
    return { runId: text((await this.call(user, id, 'computer-run/to-cluster')).runId, 20) };
  }
}

/** What a ticket of the credential gateway looks like. */
export const ticketForm = /^[0-9a-f]{64}$/;

/** One request to these routes, as `http.ts` hands it over. */
export type OwnComputerRequest = { method: string; path: string; user: User };

const route = /^\/api\/ploeg\/work-items\/([1-9][0-9]{0,18})\/computer-run(\/to-cluster)?$/;

/** Whether `path` is one of these routes. */
export function isOwnComputerRoute(path: string): boolean { return route.test(path); }

/** Serves `POST /api/ploeg/work-items/:id/computer-run` and `/computer-run/to-cluster`; refusals throw {@link PloegError}. */
export async function ownComputerRoute(service: OwnComputer, { method, path, user }: OwnComputerRequest): Promise<ComputerRun | { runId: string }> {
  const [, id, toCluster] = route.exec(path) ?? [];
  if (method !== 'POST') fail(405, 'method', 'Start a step on your own computer, or give it to the cluster, with POST.');
  return toCluster ? service.toCluster(user, id) : service.start(user, id);
}
