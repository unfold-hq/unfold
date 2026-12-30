import { dockerRun, endOf, removeSandbox, runHere, sandboxes, stopSandbox } from '../shared/extensions/claude-code/scripts/computer-sandbox.mjs';
import { ownStepOf, runsOnComputerOf } from '../shared/public/core/own-computer-rules.js';
import { quoted } from '../shared/src/action-text.ts';
import { toClusterPlan, WorkRefused, type WorkPlan } from '../shared/src/work-plans.ts';
import type { UnfoldError, Unfold } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import type { OwnStep } from './contract.ts';
import type { OrcaHost } from './host.ts';

type Json = Record<string, any>;
/** Runs Docker's command line and answers what it printed. */
export type Docker = (args: string[], options?: { env?: Record<string, string>; timeoutMs?: number; errors?: boolean }) => Promise<string>;
type Box = { session: string; workItemId: string; server: string; worker: string; running: boolean };
/** A Work Item whose building steps the person runs here. `tried` is the last Run that was started or refused, `problem` why it does not run, `at` when that was. */
type Kept = { server: string; id: string; title: string; tried: string; problem: string; at: number };
/** What the plugin did by itself, for a notification. */
export type News = { title: string; body: string };
export type ComputerOptions = { orca: OrcaHost; docker?: Docker; changed(): void; tell(news: News): Promise<void> };

const keptKey = 'runs-here';
const passes = new Set(['docker_off', 'runs_here', 'team_full']);
const over = new Set(['done', 'withdrawn']);
const keptForMs = 30 * 24 * 3600_000;
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const stepName = (role: string) => `the ${role || 'building'} step`;
const capital = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;

/**
 * The Runs this computer works on: the cluster's own agent in closed containers (Ploeg ADR-0232). A Work Item that the
 * person started here once goes on here in later Rounds, until they stop it or give it to the cluster.
 */
export class Computer {
  #options: ComputerOptions;
  #docker: Docker;
  #kept: Promise<Map<string, Kept>>;
  #boxes: Box[] = [];
  #starting = new Map<string, string>();

  constructor(options: ComputerOptions) {
    this.#options = options;
    this.#docker = options.docker ?? dockerRun() as Docker;
    this.#kept = options.orca.storage.get(keptKey).then(list => new Map((list as Kept[] | null ?? []).map(kept => [`${kept.server} ${kept.id}`, kept])));
  }

  /** Where the building step stands that a person's own computer runs, or null when none does. */
  async view(unfold: Unfold, detail: Json, viewerId: string): Promise<OwnStep | null> {
    const { id } = detail.item, step = ownStepOf(detail, viewerId);
    const said = (state: OwnStep['state'], mine: boolean, sentence: string, more: Partial<OwnStep> = {}): OwnStep => ({ state, mine, sentence, progress: '', problem: '', ...more });
    const progress = this.#starting.get(`${unfold.base} ${id}`);
    if (progress !== undefined) return said('starting', true, `${capital(stepName(step?.role ?? ''))} starts on this computer.`, { progress });
    if (this.#boxOf(unfold, id)?.running) return said('running', true, 'The agent works on this computer, in closed containers.');
    if (step?.mine) return said('waiting', true, `${capital(stepName(step.role))} waits for your computer. The cluster's own agent does it there, in closed containers.`, { problem: (await this.#of(unfold, id))?.problem ?? '' });
    if (step) return said('waiting', false, step.message || `${capital(stepName(step.role))} waits for the computer of ${step.person || 'a person Ploeg does not know'}.`);
    const person = runsOnComputerOf(detail);
    if (!person) return null;
    return person === viewerId ? said('elsewhere', true, 'The agent works on another computer of yours.') : said('elsewhere', false, `The agent works on the computer of ${person}.`);
  }

  /** The start of the step that waits, here. It goes on by itself after the person's yes: getting the agent can take minutes. */
  runPlan(unfold: Unfold, detail: Json, viewerId: string): WorkPlan {
    const { item } = detail, id = String(item.id), step = ownStepOf(detail, viewerId);
    if (!step?.mine) throw new WorkRefused('no_computer_run', `No step of Work Item ${id} waits for your computer.`);
    return {
      message: `Run ${stepName(step.role)} of ${quoted(item)} on this computer? The cluster's own agent does it in closed containers in Docker. It reaches Ploeg and nothing else: not your files, your sign-ins, your tools or the internet. Later Rounds of this work start here by themselves while this app is open.`,
      perform: async (_send, confirmation) => {
        await this.#agree(unfold, id, String(item.title || `Work Item ${id}`), step.runId);
        void this.#start(unfold, id, confirmation);
        return { said: 'The agent starts on this computer. The first time takes longer, because Docker gets its image.', result: {} };
      },
    };
  }

  /** Keeps on running what this start asked for on this computer: the step starts here once Ploeg has it ready. */
  async expect(unfold: Unfold, id: string, title: string): Promise<void> { await this.#agree(unfold, id, title, ''); }

  /** The end of the agent on this computer. Its step waits again, until the person starts it here or gives it to the cluster. */
  stopPlan(unfold: Unfold, detail: Json): WorkPlan {
    const id = String(detail.item.id), box = this.#boxOf(unfold, id);
    if (!box?.running) throw new WorkRefused('not_here', `No agent works on Work Item ${id} on this computer.`);
    return {
      message: `Stop the agent that works on ${quoted(detail.item)} on this computer? What it pushed stays on its branch. The step then waits for you again.`,
      perform: async () => {
        await this.forget(unfold, id);
        await stopSandbox(box, this.#docker);
        await this.#look();
        return { said: `The agent of Work Item ${id} is stopped and its containers are gone.`, result: {} };
      },
    };
  }

  /** Gives the step that waits to the cluster, now and in later Rounds. */
  clusterPlan(unfold: Unfold, detail: Json): WorkPlan {
    const { message, perform } = toClusterPlan(detail, Boolean(detail.demo));
    return { message, perform: async (...agreed) => { const done = await perform(...agreed); await this.forget(unfold, String(detail.item.id)); return done; } };
  }

  /** Starts nothing by itself any more for this Work Item. */
  async forget(unfold: Unfold, id: string): Promise<void> {
    if ((await this.#kept).delete(`${unfold.base} ${id}`)) await this.#save();
  }

  /** Takes away what finished here, and starts the steps that wait for this computer and that the person agreed to. `items` is what Unfold lists for them. */
  async follow(unfold: Unfold, items: Json[], viewerId: string): Promise<void> {
    const kept = await this.#kept;
    if (!kept.size && !this.#boxes.length) return;
    const listed = new Map(items.map(item => [String(item.id), item]));
    await this.#clean(unfold, listed, viewerId);
    for (const entry of [...kept.values()].filter(({ server }) => server === unfold.base)) {
      const item = listed.get(entry.id), step = item && ownStepOf({ item }, viewerId);
      if (over.has(item?.state) || Date.now() - entry.at > keptForMs) await this.forget(unfold, entry.id);
      if (!step?.mine || step.runId === entry.tried || this.#starting.has(`${unfold.base} ${entry.id}`)) continue;
      await this.#keep({ ...entry, tried: step.runId });
      void this.#start(unfold, entry.id, '');
    }
  }

  /** Reads what runs here when the plugin starts, so that a panel shows it at once. */
  async begin(): Promise<void> { if ((await this.#kept).size) await this.#look(); }

  async #start(unfold: Unfold, id: string, confirmation: string): Promise<void> {
    const key = `${unfold.base} ${id}`, say = (text: string) => { this.#starting.set(key, text); this.#options.changed(); };
    if (this.#starting.has(key)) return;
    say('Looking at Docker.');
    try {
      await runHere({ workItemId: id, server: unfold.base, docker: this.#docker, said: say, order: () => unfold.post(`/api/ploeg/work-items/${id}/computer-run`, {}, confirmation) });
      const kept = (await this.#kept).get(key);
      if (kept) await this.#keep({ ...kept, problem: '' });
    } catch (error) { await this.#failed(unfold, id, error); }
    await this.#look();
    this.#starting.delete(key);
    this.#options.changed();
  }

  /** Keeps why a step does not run. One that can pass by itself is tried again at the next look, and is told once. */
  async #failed(unfold: Unfold, id: string, error: unknown): Promise<void> {
    const kept = (await this.#kept).get(`${unfold.base} ${id}`), problem = messageOf(error), code = String((error as UnfoldError)?.code ?? '');
    this.#options.orca.log(`Work Item ${id} did not start here (${code || 'no code'}): ${problem}`);
    if (!kept) return;
    await this.#keep({ ...kept, problem, ...(passes.has(code) ? { tried: '' } : {}) });
    if (kept.problem !== problem) await this.#options.tell({ title: `Not started: ${kept.title}`, body: problem });
  }

  /** Takes the containers away of every agent that finished here. A Run that waits still was never begun: its last words say why. */
  async #clean(unfold: Unfold, listed: Map<string, Json>, viewerId: string): Promise<void> {
    await this.#look();
    for (const box of this.#boxes.filter(({ running, workItemId, server }) => !running && !this.#starting.has(`${server} ${workItemId}`))) {
      const entry = box.server === unfold.base ? await this.#of(unfold, box.workItemId) : undefined, item = listed.get(box.workItemId);
      const waits = entry && item ? ownStepOf({ item }, viewerId) : null;
      const said = waits?.mine && waits.runId === entry!.tried ? await endOf(box, this.#docker) : '';
      if (said && !entry!.problem) { const problem = `The agent stopped before it began. ${said}`; await this.#keep({ ...entry!, problem }); await this.#options.tell({ title: `Not started: ${entry!.title}`, body: problem }); }
      await removeSandbox(box.session, this.#docker);
    }
    this.#boxes = this.#boxes.filter(({ running }) => running);
  }

  /** What runs here now. A Docker that does not answer runs nothing. */
  async #look(): Promise<void> { this.#boxes = await sandboxes(this.#docker).catch(() => []); }

  #boxOf(unfold: Unfold, id: unknown): Box | undefined { return this.#boxes.find(({ server, workItemId }) => server === unfold.base && workItemId === String(id)); }

  async #of(unfold: Unfold, id: unknown): Promise<Kept | undefined> { return (await this.#kept).get(`${unfold.base} ${id}`); }

  async #agree(unfold: Unfold, id: string, title: string, tried: string): Promise<void> { await this.#keep({ server: unfold.base, id, title, tried, problem: (await this.#of(unfold, id))?.problem ?? '', at: 0 }); }

  async #keep(kept: Kept): Promise<void> {
    (await this.#kept).set(`${kept.server} ${kept.id}`, { ...kept, at: Date.now() });
    await this.#save();
  }

  async #save(): Promise<void> { await this.#options.orca.storage.set(keptKey, [...(await this.#kept).values()]); }
}
