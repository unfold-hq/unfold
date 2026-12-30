import { UnfoldError, type Unfold } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import type { Change } from './contract.ts';

type Opening = Change & { id: string };
/** `unfold` is Unfold as the person who is signed in now, and `open` shows the work and answers the name of its workspace. */
export type OpeningsOptions = { machine: string; unfold(): Unfold | null; open(change: Change): Promise<string>; log(message: string): void; wait?(ms: number): Promise<void> };

const heldSeconds = 15;
const pauseMs = 1_000;
const retryMs = 5_000;
const slowestRetryMs = 5 * 60_000;
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const hasNoButton = (error: unknown): error is UnfoldError => error instanceof UnfoldError && [400, 403, 404].includes(error.status);
const noButton = (error: UnfoldError) => error.status === 404 ? 'This Unfold is too old to send work here with Open in Orca. The rest of the plugin works.' : `Unfold cannot send work here with Open in Orca: ${messageOf(error)}`;

/** This computer's name in the form Unfold takes, so its button says which computer it opens work on. */
export const machineName = (host: string): string => host.split('.')[0].replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+/, '').slice(0, 63) || 'this-computer';

/** Collects the work a person sends to this computer with **Open in Orca** in Unfold, and answers how opening it went. */
export class Openings {
  #options: Required<OpeningsOptions>;
  #turn = 0;
  #opening: Promise<void> = Promise.resolve();

  constructor(options: OpeningsOptions) { this.#options = { wait: ms => new Promise(resolve => setTimeout(resolve, ms).unref()), ...options }; }

  /** Listens from now on for the person who is signed in. An Unfold without the button is asked once. */
  listen(): void { void this.#listen(++this.#turn); }

  /** Stops listening. Work that was collected already still opens. */
  stop(): void { this.#turn++; }

  async #listen(turn: number): Promise<void> {
    let failures = 0;
    while (turn === this.#turn) {
      const unfold = this.#options.unfold();
      if (!unfold) return;
      try {
        const { opens } = await unfold.get(`/api/cockpits/opens?app=orca&machine=${encodeURIComponent(this.#options.machine)}&wait=${heldSeconds}`) as { opens: Opening[] };
        failures = 0;
        if (turn === this.#turn) for (const opening of opens) this.#opening = this.#opening.then(() => this.#open(unfold, opening));
        if (!opens.length) await this.#options.wait(pauseMs);
      } catch (error) {
        if (hasNoButton(error)) return this.#options.log(noButton(error));
        await this.#options.wait(Math.min(retryMs * 2 ** failures++, slowestRetryMs));
      }
    }
  }

  async #open(unfold: Unfold, { id, ...change }: Opening): Promise<void> {
    const result = await this.#options.open(change).then(workspace => ({ opened: true, workspace }), error => ({ opened: false, message: messageOf(error) }));
    await unfold.post(`/api/cockpits/opens/${id}/result`, result).catch(error => this.#options.log(`Unfold did not hear how opening went: ${messageOf(error)}`));
  }
}
