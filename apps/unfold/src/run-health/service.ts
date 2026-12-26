import type { User } from '../types.ts';
import type { PloegDetail, PloegRun } from '../ploeg.ts';
import { PloegError } from '../ploeg.ts';
import type { RunTranscript, TranscriptEntry } from '../run-transcript.ts';
import type { Store } from '../store.ts';
import { runHealth } from '../../public/core/run-health.js';
import { guardSignals, transcriptCalls } from '../../public/core/guard.js';
import { tailAdd, tailEntries, transcriptTail } from '../../public/core/transcript-tail.js';
import { runWork } from '../../public/core/expectations.js';
import { isProgressCheck } from '../../public/core/checks.js';
import { latestOutput, planStep } from '../../public/core/latest-output.js';
import { demoCourseRecord } from './demo-course.ts';

/** The Ploeg reads Run health needs. Both refuse a Work Item outside the caller's Teams. */
export interface RunHealthWorkItems {
  detail(user: User, id: string, fresh?: boolean): Promise<PloegDetail>;
  runTranscript(user: User, id: string, runId: string, after?: string, fresh?: boolean): Promise<RunTranscript>;
}

/** One signal's verdict, as `runHealth` computes it, with how far off course it is in percent; the Checks signal names the decider's check, and Checks and Tripwire also say what they saw without its age. */
export type HealthSignal = { key: string; health: string; reason: string; judged: boolean; level: number; check?: string; said?: string };
/** A Run's Work Kind as the rules set it, with why, and the expectations it was judged against (RFC-0009). */
export type RunWorkView = { kind: string; family: string; label: string; source: string; rule: string; expectations: { readMinutes: number | null; firstChangeMinutes: number | null; cycles: number | null; verifyBeforeShip: boolean; changes: boolean; pinned: string[] } };
/** What the agent of a running Run is at: the step of its own plan, when it has one, and its last output with the moment it came. */
export type RunDoing = { step: { number: number; of: number; text: string } | null; output: { at: string; what: string } | null };
/** What the health route answers for one Run. `health` is null for a Run that is not running. */
export type RunHealthView = { runId: string; state: PloegRun['state']; health: string | null; signals: HealthSignal[]; deciding: string | null; reason: string; stale: boolean; asOf: string; demo: boolean; work: RunWorkView | null; doing: RunDoing | null };
export type RunHealthOptions = {
  demo: boolean;
  record?: (user: User, name: string, workItemId: string, props: Record<string, string | number | boolean>) => void;
  expectations?: (team: string) => Record<string, Record<string, unknown>> | null;
  now?: () => Date;
};

type Result = { health: string | null; signals: HealthSignal[]; deciding: string | null; reason: string; stale?: boolean };
type Tripwire = { id: string; severity: string; label: string; at: number | null };
type TranscriptTail = Omit<ReturnType<typeof transcriptTail>, 'entries' | 'plan' | 'calls'> & { entries: TranscriptEntry[]; plan: TranscriptEntry | null; calls: Map<string, TranscriptEntry> };
type Tail = TranscriptTail & { cursor: number; tripwires: Map<string, Tripwire>; available: boolean; reason: 'demo' | 'unsupported'; reading: Promise<boolean> | null; last: Result | null; lastAt: string; reported: string | null; };

const pagesPerRead = 10;
const trackedRuns = 200;
const tripwireLimit = 50;

/**
 * Computes the health of a running Run on Unfold's server (RFC-0007, Unfold ADR 0046), so every viewer sees one answer.
 * It keeps, per Run, a small tail of the transcript read incrementally from Ploeg, and every guard.js tripwire hit it
 * saw (up to 50), so a hit still counts once its entries left the tail.
 */
export class RunHealthService {
  private readonly store: Store;
  private readonly workItems: RunHealthWorkItems;
  private readonly options: RunHealthOptions;
  private readonly tails = new Map<string, Tail>();

  constructor(store: Store, workItems: RunHealthWorkItems, options: RunHealthOptions) { this.store = store; this.workItems = workItems; this.options = options; }

  private clock(): number { return (this.options.now?.() ?? new Date()).getTime(); }

  private emptyTail(): Tail {
    return { ...(transcriptTail() as TranscriptTail), cursor: 0, tripwires: new Map(), available: true, reason: 'unsupported', reading: null, last: null, lastAt: '', reported: null };
  }

  private sampleTail(entries: TranscriptEntry[], now: number): Tail {
    const tail = { ...this.emptyTail(), lastAt: new Date(now).toISOString() };
    this.absorb(tail, entries);
    return tail;
  }

  private tail(runId: string): Tail {
    let tail = this.tails.get(runId);
    if (!tail) {
      tail = this.emptyTail();
      this.tails.set(runId, tail);
      if (this.tails.size > trackedRuns) this.tails.delete(this.tails.keys().next().value!);
    }
    return tail;
  }

  private absorb(tail: Tail, entries: TranscriptEntry[]): void {
    const ids = new Set(entries.map(entry => entry.toolCallId).filter(Boolean));
    for (const hit of guardSignals(transcriptCalls([...[...tail.calls.values()].filter(call => ids.has(call.toolCallId)), ...entries])) as Tripwire[]) {
      if (!tail.tripwires.has(hit.id) && tail.tripwires.size < tripwireLimit) tail.tripwires.set(hit.id, { id: hit.id, severity: hit.severity, label: hit.label, at: hit.at });
    }
    for (const entry of entries) tailAdd(tail as never, entry);
  }

  private read(user: User, workItemId: string, runId: string, tail: Tail): Promise<boolean> {
    tail.reading ??= (async () => {
      try {
        for (let page = 0; page < pagesPerRead; page += 1) {
          const read = await this.workItems.runTranscript(user, workItemId, runId, String(tail.cursor), false);
          tail.available = read.available;
          if (!read.available) { tail.reason = read.reason === 'demo' ? 'demo' : 'unsupported'; return true; }
          this.absorb(tail, read.entries);
          tail.cursor = Math.max(tail.cursor, read.nextAfter);
          if (!read.hasMore) break;
        }
        return true;
      } catch { return false; }
      finally { tail.reading = null; }
    })();
    return tail.reading;
  }

  /**
   * The health of one Run of a Work Item the caller can see, null for a finished or pending one. A demo Run is judged on the same sample record its course is read from.
   */
  async health(user: User, workItemId: string, runId: string): Promise<RunHealthView> {
    const detail = await this.workItems.detail(user, workItemId);
    const found = detail.runs.find(entry => entry.id === runId);
    if (!found || found.workItemId !== workItemId) throw new PloegError(404, 'ploeg_not_found', 'This Run is not part of the Work Item.');
    const demo = this.options.demo || detail.demo === true;
    const now = this.clock();
    const sample = demo && found.state === 'running' ? demoCourseRecord(found, now) : null;
    const run = sample?.run ?? found;
    const base = { runId, state: run.state, demo };
    if (run.state !== 'running') {
      this.tails.delete(runId);
      return { ...base, health: null, signals: [], deciding: null, reason: '', stale: false, asOf: new Date(now).toISOString(), work: null, doing: null };
    }
    const tail = sample ? this.sampleTail(sample.entries, now) : this.tail(runId);
    const fresh = sample !== null || await this.read(user, workItemId, runId, tail);
    const entries = tailEntries(tail as never) as TranscriptEntry[];
    const stale = !fresh && tail.last !== null;
    const work = runWork(detail.item, run, tail.tally, this.options.expectations?.(run.team) ?? null, this.store.deciderKind(run.id) ?? null, detail.runs);
    const checks = sample ? sample.checks : this.store.tripwireHits(workItemId).filter(hit => hit.runId === run.id && isProgressCheck(hit.check));
    const result = (stale ? runHealth({ run, now, stale: tail.last }) : runHealth({ run, entries, now, transcriptState: !fresh ? 'failed' : tail.available ? 'loaded' : tail.reason, tripwires: [...tail.tripwires.values()], work, checks })) as Result;
    if (!stale && !sample) this.remember(user, workItemId, runId, tail, result, now);
    const { tally: _tally, ownWorkFrom: _ownWorkFrom, ...workView } = work;
    return { ...base, health: result.health, signals: result.signals, deciding: result.deciding, reason: result.reason, stale, asOf: tail.lastAt, work: workView as RunWorkView, doing: stale || !tail.available ? null : { step: planStep(tail.plan?.plan), output: latestOutput(tail.entries, tail.calls) } };
  }

  private remember(user: User, workItemId: string, runId: string, tail: Tail, result: Result, now: number): void {
    tail.last = result;
    tail.lastAt = new Date(now).toISOString();
    if (result.health && result.health !== tail.reported) {
      this.options.record?.(user, 'run.health.changed', workItemId, { old: tail.reported ?? 'none', new: result.health, signal: result.deciding ?? 'none', run: runId });
      tail.reported = result.health;
    }
  }
}
