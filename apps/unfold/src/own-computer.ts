import { PloegError, PloegOperatorRefusal } from './ploeg.ts';
import type { User } from './types.ts';

/** The key Ploeg gives the choice to do a writing Role's work on one's own computer (Ploeg ADR-0230). */
export const ownComputer = 'own-computer';

/** What a person needs to do a Run on their own computer: the Run, where its work goes and what to tell their agent. It holds no credential. */
export type TakenRun = {
  run: { id: string; workItemId: string; role: string; round: number }; alreadyTaken: boolean;
  work: { repository: { forge: string; owner: string; repo: string }; ref: string; branch: string; baseBranch: string; branchExists: boolean; title: string; reference: string; prompt: string; heldUntil: string };
};
/** What a hand-in led to, decided by what Ploeg found on the forge. */
export type HandedIn = { runId: string; outcome: string; summary: string | null; stuckReason: string | null; pullRequest: string | null };
/** Where a Run went that a person gave back: to waiting for them again, or to the Team's agent. */
export type GivenBack = { runId: string; toAgent: boolean };

/** Ploeg's named refusals of these routes, each with the sentence Unfold shows the person. */
export const ownComputerRefusals = {
  'no_own_computer_run': 'No step of this Work Item waits for your own computer.',
  'not_your_run': 'This step waits for another person. Only they can do it on their own computer.',
  'person_unknown': 'Ploeg does not know which person this step waits for, so nobody can take it. Give it to the agent, or ask an administrator to map the tracker user to a person.',
  'branch_held': 'Another agent is writing on the same branch. Take this step when it has finished.',
  'not_taken': 'This step is not with you now: you never took it, your time for it ran out, or the work was stopped. What you pushed stays on the branch. Take it again when it waits for you.',
  'already_handed_in': 'This was handed in already.',
  'nothing_pushed': 'The branch holds no new commit, and nothing says why no change was needed. Commit and push the work, then hand it in again.',
  'forge_unavailable': 'Ploeg could not open the pull request. The step stays with you; hand it in again in a minute.',
  'invalid_report': 'Ploeg cannot read the report. It must be the JSON file the agent wrote.',
  'no_target': 'The Work Item has no repository yet, so nobody can work on it.',
  'team_without_sponsor': 'This Team has no sponsor, the person its Runs act for, so Ploeg runs nothing for it. Ask whoever installed Ploeg to name the Team’s sponsor.',
  'prepare_unsupported_for_team': 'This Work Item only prepares its repository, and an agent of the Team does that.',
  'execution_forbidden': 'Unfold may not start Runs in this Ploeg. The person who installed Ploeg gives Unfold’s consumer execute.',
} as const;
const words: Readonly<Record<string, string>> = ownComputerRefusals;

/** The Ploeg calls this needs. */
export type OwnComputerPloeg = {
  operatorCall(user: User, path: string, options?: { method?: 'POST'; body?: unknown; slow?: boolean }): Promise<Record<string, unknown> | null>;
  detail(user: User, id: string, fresh?: boolean): Promise<unknown>;
  isDemo: boolean;
};

const fail = (status: number, code: string, message: string): never => { throw new PloegError(status, code, message); };
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown, max: number): string => typeof value === 'string' ? value.slice(0, max) : '';
const runPattern = /^[1-9][0-9]{0,18}$/;
/** The longest report file a hand-in takes, as Ploeg reads it. */
export const reportLimit = 256 * 1024;

function runIdOf(input: Record<string, unknown>): { runId?: string } {
  if (input.runId === undefined) return {};
  if (typeof input.runId !== 'string' || !runPattern.test(input.runId)) fail(400, 'run_id', 'runId is the id of the Run you took.');
  return { runId: input.runId as string };
}

function reportOf(input: Record<string, unknown>): { report?: unknown } {
  const { report } = input;
  if (report === undefined || report === null) return {};
  if (typeof report !== 'string' && (typeof report !== 'object' || Array.isArray(report))) fail(400, 'invalid_report', ownComputerRefusals.invalid_report);
  if (Buffer.byteLength(typeof report === 'string' ? report : JSON.stringify(report)) > reportLimit) fail(400, 'invalid_report', 'The report is larger than 256 KiB.');
  return { report };
}

/**
 * The work a person does on their own computer, in the cockpit or editor they use, for a Run of Ploeg's that waits for
 * them (Ploeg ADR-0230). They take it, their agent pushes the branch, and they hand it in: Ploeg opens the pull
 * request and reads from the forge what was delivered. Unfold adds the person and plain words, and keeps nothing.
 */
export class OwnComputer {
  private readonly ploeg: OwnComputerPloeg;

  constructor(ploeg: OwnComputerPloeg) { this.ploeg = ploeg; }

  private async call(user: User, id: string, step: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (user.role === 'viewer') fail(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    if (this.ploeg.isDemo) fail(409, 'ploeg_demo', 'The demo runs no work, so there is nothing to do on your own computer.');
    await this.ploeg.detail(user, id, true);
    try { return object(await this.ploeg.operatorCall(user, `work-items/${id}/${step}`, { method: 'POST', body, slow: true })); }
    catch (error) {
      if (!(error instanceof PloegOperatorRefusal)) throw error;
      if (error.status === 404 || error.status === 405) return fail(501, 'ploeg_unsupported', 'This Ploeg does not know work on your own computer yet. It comes with a newer version.');
      return fail(error.status, error.code, words[error.code] ?? error.message);
    }
  }

  /** Starts the Run that waits for the caller. Taking it again answers the same Run. */
  async take(user: User, id: string): Promise<TakenRun> {
    const answer = await this.call(user, id, 'take', {});
    const run = object(answer.run), work = object(answer.work), repository = object(work.repository);
    const taken: TakenRun = {
      run: { id: text(run.id, 20), workItemId: text(run.workItemId, 20), role: text(run.role, 100), round: typeof run.round === 'number' ? run.round : 0 },
      alreadyTaken: answer.alreadyTaken === true,
      work: {
        repository: { forge: text(repository.forge, 128), owner: text(repository.owner, 256), repo: text(repository.repo, 256) },
        ref: text(work.ref, 512), branch: text(work.branch, 512), baseBranch: text(work.baseBranch, 512), branchExists: work.branchExists === true,
        title: text(work.title, 4096), reference: text(work.reference, 512), prompt: text(work.prompt, 400_000), heldUntil: text(work.heldUntil, 64),
      },
    };
    if (!runPattern.test(taken.run.id) || !taken.work.branch || !taken.work.ref || !taken.work.prompt) fail(502, 'ploeg_response', 'Ploeg answered in a form this Unfold cannot read.');
    return taken;
  }

  /** Ends the Run the caller did. `report` is what their agent wrote, as JSON or as the text of its file. */
  async handIn(user: User, id: string, input: Record<string, unknown>): Promise<HandedIn> {
    const answer = await this.call(user, id, 'hand-in', { ...runIdOf(input), ...reportOf(input) });
    const link = text(answer.pullRequest, 4096);
    return { runId: text(answer.runId, 20), outcome: text(answer.outcome, 64), summary: text(answer.summary, 4096) || null, stuckReason: text(answer.stuckReason, 4096) || null, pullRequest: /^https?:\/\//.test(link) ? link : null };
  }

  /** Puts the Run back to waiting for its person, or with `toAgent` gives it to the agent the step normally has. */
  async giveBack(user: User, id: string, input: Record<string, unknown>): Promise<GivenBack> {
    const answer = await this.call(user, id, 'hand-back', { ...runIdOf(input), ...(input.toAgent === true ? { toAgent: true } : {}) });
    return { runId: text(answer.runId, 20), toAgent: answer.toAgent === true };
  }
}

/** One request to these routes, as `http.ts` hands it over. */
export type OwnComputerRequest = { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> };

const route = /^\/api\/ploeg\/work-items\/([1-9][0-9]{0,18})\/(take|hand-in|give-back)$/;

/** Whether `path` is one of these routes. */
export function isOwnComputerRoute(path: string): boolean { return route.test(path); }

/** Serves `POST /api/ploeg/work-items/:id/take`, `/hand-in` and `/give-back`; refusals throw {@link PloegError}. */
export async function ownComputerRoute(service: OwnComputer, { method, path, user, body }: OwnComputerRequest): Promise<unknown> {
  const [, id, step] = route.exec(path) ?? [];
  if (method !== 'POST') fail(405, 'method', 'Take work, hand it in or give it back with POST.');
  if (step === 'take') return service.take(user, id);
  return step === 'hand-in' ? service.handIn(user, id, await body()) : service.giveBack(user, id, await body());
}
