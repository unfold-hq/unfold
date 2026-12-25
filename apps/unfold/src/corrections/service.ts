import type { User } from '../types.ts';
import type { Store } from '../store.ts';
import { PloegError, type PloegDetail } from '../ploeg.ts';
import type { TakeOver } from '../take-over.ts';
import { cleanText } from '../ask/service.ts';
import { runningRuns } from '../../public/core/take-over.js';
import { correctionProblem } from '../../public/core/correction.js';
import { CorrectionStore, type Correction } from './store.ts';

/** A correction as the Work Item page shows it. */
export type CorrectionView = Pick<Correction, 'note' | 'state' | 'reason' | 'requestedAt' | 'settledAt' | 'round' | 'runId'> & { by: string; name: string };
export type CorrectionSource = { detail(user: User, id: string, fresh?: boolean): Promise<PloegDetail> };
export type CorrectionOptions = {
  demo: boolean;
  /** The account behind a user id, or undefined when it is gone or disabled. */
  user: (id: string) => User | undefined;
  /** The name people know that account by. */
  name: (id: string) => string;
  /** Hears that a person corrected a Run, which says its off-course alerts were right. */
  corrected?: (user: User, workItemId: string, runId: string) => Promise<void> | void;
  secrets?: readonly string[];
  now?: () => Date;
  log?: (line: string) => void;
};

/** How often open corrections are looked at, how long an agent may take to stop, and how often Ploeg may refuse the hand-back before the person hears it. */
export const correctionLimits = Object.freeze({ intervalMs: 5_000, stopMs: 30 * 60_000, refusals: 6 });
/** What Unfold adds to a person's words, because the fresh agent finds the work they object to on its branch. */
export const correctionBriefing = 'A person stopped the Run before you to say this. Its work is on the branch: keep what fits these words, and undo what goes against them, also when it was committed.';
const passing = (error: unknown) => !(error instanceof PloegError) || error.status >= 500 || error.status === 429;

/**
 * Corrects a running agent with one sentence (Unfold ADR 0083). It takes the Run over for the person, which stops the
 * agent at its next safe point with its work on the branch, and hands it straight back with their words, so a fresh
 * agent goes on from there. Both are Ploeg's own commands (Ploeg ADR-0142), sent as that person. The second waits for
 * the first in a loop on the server, so the person can close the page.
 */
export class Corrections {
  readonly store: CorrectionStore;
  private readonly source: CorrectionSource;
  private readonly commands: Pick<TakeOver, 'takeControl' | 'handBack'>;
  private readonly options: CorrectionOptions;
  private readonly refusals = new Map<string, number>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private ticking: Promise<void> | null = null;

  constructor(store: Store, source: CorrectionSource, commands: Pick<TakeOver, 'takeControl' | 'handBack'>, options: CorrectionOptions) {
    this.store = new CorrectionStore(store);
    this.source = source;
    this.commands = commands;
    this.options = options;
  }

  /** Starts the loop; does nothing in the demo, which runs no agents. */
  start(): void {
    if (this.options.demo || this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, correctionLimits.intervalMs);
    this.timer.unref?.();
  }

  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = undefined; }

  /** One look at every open correction, never two at once. Throws nothing. Public so a test can drive it. */
  tick(): Promise<void> {
    this.ticking ??= (async () => { for (const correction of this.store.open()) await this.advance(correction); })().finally(() => { this.ticking = null; });
    return this.ticking;
  }

  /** The newest correction of a Work Item the caller may see, or null. */
  of(workItemId: string): CorrectionView | null {
    const latest = this.store.latest(workItemId);
    return latest ? this.view(latest) : null;
  }

  /** The Work Items whose agent is being corrected now: they wait for Unfold, not for a person. */
  underway(): Set<string> { return new Set(this.store.open().map(correction => correction.workItemId)); }

  /** Asks the running agent to stop so that a fresh one goes on with `note`. Refused at once when Ploeg would refuse the take-over. The demo changes nothing. */
  async correct(user: User, workItemId: string, input: Record<string, unknown>): Promise<{ correction: CorrectionView | null; demo: boolean }> {
    if (user.role === 'viewer') throw new PloegError(403, 'forbidden', 'Viewers cannot change Ploeg work.');
    const note = typeof input.note === 'string' ? input.note.trim() : '';
    const problem = correctionProblem(note);
    if (problem) throw new PloegError(400, 'correction_note', problem);
    const detail = await this.source.detail(user, workItemId, true);
    if (this.options.demo || detail.demo === true) return { correction: null, demo: true };
    if (this.store.open().some(open => open.workItemId === workItemId)) throw new PloegError(409, 'correction_pending', 'A correction is already on its way to this agent. Wait until it goes on, then correct it again.');
    const running = runningRuns(detail) as PloegDetail['runs'];
    const run = running.find(entry => entry.id === input.runId) ?? running[0];
    const correction = this.store.add({ workItemId, team: detail.item.team, shiftId: run?.shiftId ?? '', runId: run?.id ?? '', userId: user.id, note, requestedAt: this.at() });
    try { await this.ask(user, correction); }
    catch (error) { if (!passing(error)) { this.store.drop(correction.id); throw error; } this.log('correction.ask_later', correction, error); }
    if (run) await Promise.resolve(this.options.corrected?.(user, workItemId, run.id)).catch(error => this.log('correction.verdict_lost', correction, error));
    return { correction: this.of(workItemId), demo: false };
  }

  private async ask(user: User, correction: Correction): Promise<void> {
    await this.commands.takeControl(user, correction.workItemId, { commandId: `unfold-correct-${correction.id}`, ...(correction.shiftId ? { expectedShiftId: correction.shiftId } : {}) });
    this.store.stopping(correction.id);
  }

  private async advance(correction: Correction): Promise<void> {
    const user = this.options.user(correction.userId);
    if (!user) return this.fail(correction, 'The account that sent it no longer has access.');
    try {
      const detail = await this.source.detail(user, correction.workItemId, true);
      const held = detail.takeOver?.shiftId === correction.shiftId ? detail.takeOver : null;
      if (!held && correction.state === 'asking') return await this.ask(user, correction);
      if (held?.state === 'handed_back') return this.sent(correction, held.round);
      if (held?.state === 'taken_over') return this.sent(correction, (await this.commands.handBack(user, correction.workItemId, { commandId: `unfold-correct-back-${correction.id}`, note: `${correction.note}\n\n${correctionBriefing}` })).fromRound);
      if (held?.state === 'ended') return this.fail(correction, 'The attempt ended another way before the agent stopped.');
      if (this.overdue(correction)) this.fail(correction, 'The agent did not stop within half an hour.');
    } catch (error) {
      const refused = passing(error) ? 0 : (this.refusals.get(correction.id) ?? 0) + 1;
      this.refusals.set(correction.id, refused);
      if (refused >= correctionLimits.refusals || this.overdue(correction)) return this.fail(correction, this.clean(error));
      this.log('correction.try_again', correction, error);
    }
  }

  private sent(correction: Correction, round: number | null): void { this.refusals.delete(correction.id); this.store.sent(correction.id, round, this.at()); }
  private fail(correction: Correction, reason: string): void { this.refusals.delete(correction.id); this.store.failed(correction.id, reason, this.at()); }
  private overdue(correction: Correction): boolean { return Date.parse(this.at()) - Date.parse(correction.requestedAt) > correctionLimits.stopMs; }
  private at(): string { return (this.options.now?.() ?? new Date()).toISOString(); }
  private clean(error: unknown): string { return cleanText(String((error as Error)?.message ?? error), 300, this.options.secrets ?? []); }
  private view({ note, state, reason, requestedAt, settledAt, round, runId, userId }: Correction): CorrectionView { return { note, state, reason, requestedAt, settledAt, round, runId, by: userId, name: this.options.name(userId) }; }
  private log(event: string, correction: Correction, error: unknown): void {
    (this.options.log ?? (line => console.error(line)))(JSON.stringify({ level: 'warn', event, workItem: correction.workItemId, correction: correction.id, message: this.clean(error) }));
  }
}
