import { DeciderError, type Decider, type DeciderAnswer, type DeciderIdentity } from './decider.ts';

/** What the last hours say about the model that reads along: it works, it misses some, or it does not answer. */
export type ReadingState = 'ok' | 'degraded' | 'down';
/** The model that reads along, as the Status page shows it. `next` and `detail` are for administrators. */
export type ReadingCheck = { state: ReadingState; asked: number; missed: number; summary: string; next?: string; detail?: string; checkedAt: string };

type Attempt = { at: number; failure: string };

/** How many attempts are kept, for how long they count, and how many failures in a row mean that nothing answers. */
export const watchedAttempts = Object.freeze({ kept: 20, forMs: 24 * 3_600_000, silent: 3, shaky: 0.25 });

/** Why a decider gave no answer, as a short code that is safe to log. */
export function deciderFailure(error: unknown): string {
  if (error instanceof DeciderError) return error.reason;
  return (error as Error)?.name === 'TimeoutError' ? 'timeout' : 'unreachable';
}

const advice: readonly [RegExp, string][] = [
  [/^timeout$/, 'It takes longer than 30 seconds to answer. Choose a faster model, or give this one more room.'],
  [/^unreachable$/, 'Unfold cannot reach it. Check that its address is right and that it runs.'],
  [/^(no_key|master_key|gateway_401|gateway_403)$/, 'Its key is missing or refused. Check the key that the decider settings name.'],
  [/^gateway_404$/, 'The gateway does not know this model. Check its name in the decider settings.'],
  [/^gateway_429$/, 'The gateway limits it. Lower requestsPerMinute in the decider settings, or raise the limit.'],
  [/^gateway_\d+$/, 'The gateway answers with an error. Its log says why.'],
];
const adviceFor = (failure: string) => advice.find(([pattern]) => pattern.test(failure))?.[1] ?? 'It does not answer in the form Unfold asks for. Measure it with scripts/decider-check.ts, or choose another model.';

/**
 * What a list of attempts says, the oldest first; null while nothing was asked in the last day, because then nobody
 * knows. Three failures in a row mean that it does not answer, and a quarter missed means that it misses too much.
 */
export function readingCheck(attempts: readonly Attempt[], model: string, admin: boolean, now: number): ReadingCheck | null {
  const recent = attempts.filter(attempt => now - attempt.at < watchedAttempts.forMs);
  const last = recent.at(-1);
  if (!last) return null;
  const missed = recent.filter(attempt => attempt.failure);
  const silent = recent.length >= watchedAttempts.silent && recent.slice(-watchedAttempts.silent).every(attempt => attempt.failure);
  const state: ReadingState = silent ? 'down' : missed.length >= recent.length * watchedAttempts.shaky && missed.length > 1 ? 'degraded' : 'ok';
  const counted = `${recent.length - missed.length} of the last ${recent.length}`;
  const summary = {
    ok: `It read ${counted} things that agents did and wrote.`,
    degraded: `It read only ${counted} things that agents did and wrote, so a notice can come late or not at all.`,
    down: 'The model that reads along does not answer. When an agent works on something else, thinks the work is done or gets stuck, nobody hears it. What Unfold measures by itself goes on.',
  }[state];
  const repair = state === 'ok' || !admin ? {} : { next: adviceFor(missed.at(-1)!.failure), detail: `${model}: ${missed.at(-1)!.failure}` };
  return { state, asked: recent.length, missed: missed.length, summary, ...repair, checkedAt: new Date(last.at).toISOString() };
}

/** A decider that remembers whether its last calls were answered, so that Status can say when nobody reads along any more. */
export class WatchedDecider implements Decider {
  readonly identity: DeciderIdentity;
  private readonly decider: Decider;
  private readonly clock: () => number;
  private readonly attempts: Attempt[] = [];

  constructor(decider: Decider, clock: () => number = Date.now) { this.decider = decider; this.identity = decider.identity; this.clock = clock; }

  async ask(...asked: Parameters<Decider['ask']>): Promise<DeciderAnswer> {
    try {
      const answer = await this.decider.ask(...asked);
      this.remember('');
      return answer;
    } catch (error) {
      this.remember(deciderFailure(error));
      throw error;
    }
  }

  /** The check the Status page shows, or null while nothing was asked in the last day. */
  check(admin: boolean): ReadingCheck | null { return readingCheck(this.attempts, this.identity.model, admin, this.clock()); }

  private remember(failure: string): void {
    this.attempts.push({ at: this.clock(), failure });
    if (this.attempts.length > watchedAttempts.kept) this.attempts.shift();
  }
}
