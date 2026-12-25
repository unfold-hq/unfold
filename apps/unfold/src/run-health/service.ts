import type { User } from '../types.ts';
import type { PloegDetail, PloegRun } from '../ploeg.ts';
import { PloegError } from '../ploeg.ts';
import type { RunTranscript, TranscriptEntry } from '../run-transcript.ts';
import type { Store } from '../store.ts';
import { askedSince, taskNow, type PersonNote } from '../person-notes.ts';
import { combineHealth, latestPlan, runHealth } from '../../public/core/run-health.js';
import { guardSignals, transcriptCalls } from '../../public/core/guard.js';
import { tailAdd, tailEntries, transcriptTail } from '../../public/core/transcript-tail.js';
import { runWork } from '../../public/core/expectations.js';
import { isProgressCheck } from '../../public/core/checks.js';
import { latestOutput, planStep } from '../../public/core/latest-output.js';
import { demoCourseRecord } from './demo-course.ts';
import { judgeLimits, type JudgeState, type RunJudge, type RunJudgement } from './judge.ts';

/** The Ploeg reads Run health needs. Both refuse a Work Item outside the caller's Teams. */
export interface RunHealthWorkItems {
  detail(user: User, id: string, fresh?: boolean): Promise<PloegDetail>;
  runTranscript(user: User, id: string, runId: string, after?: string, fresh?: boolean): Promise<RunTranscript>;
  /** What people said after the task was written, so the judge holds the agent to that too. */
  personNotes?(detail: PloegDetail): Promise<PersonNote[]>;
}

/** One signal's verdict, as `runHealth` computes it, with how far off course it is in percent; the Checks signal names the decider's check, and Checks and Tripwire also say what they saw without its age. */
export type HealthSignal = { key: string; health: string; reason: string; judged: boolean; level: number; check?: string; said?: string };
/** What the health route answers for one Run. `health` is null for a Run that is not running; `combined` is the badge, the signals raised by the judge. */
/** A Run's Work Kind as the rules set it, with why, and the expectations it was judged against (RFC-0009). */
export type RunWorkView = { kind: string; family: string; label: string; source: string; rule: string; expectations: { readMinutes: number | null; firstChangeMinutes: number | null; cycles: number | null; verifyBeforeShip: boolean; changes: boolean; pinned: string[] } };
/** What the agent of a running Run is at: the step of its own plan, when it has one, and its last output with the moment it came. */
export type RunDoing = { step: { number: number; of: number; text: string } | null; output: { at: string; what: string } | null };
export type RunHealthView = { runId: string; state: PloegRun['state']; health: string | null; signals: HealthSignal[]; deciding: string | null; reason: string; combined: { health: string; source: 'signals' | 'judge' } | null; judge: RunJudgement | null; judgeState: JudgeState; judgements: number; history: RunJudgement[]; stale: boolean; asOf: string; demo: boolean; work: RunWorkView | null; doing: RunDoing | null };
export type RunHealthOptions = {
  demo: boolean;
  judge?: RunJudge;
  judgeEnabled: (user: User, team: string) => Promise<boolean>;
  record?: (user: User, name: string, workItemId: string, props: Record<string, string | number | boolean>) => void;
  expectations?: (team: string) => Record<string, Record<string, unknown>> | null;
  now?: () => Date;
};

type Result = { health: string | null; signals: HealthSignal[]; deciding: string | null; reason: string; stale?: boolean };
type Tripwire = { id: string; severity: string; label: string; at: number | null };
type TranscriptTail = Omit<ReturnType<typeof transcriptTail>, 'entries' | 'plan' | 'calls'> & { entries: TranscriptEntry[]; plan: TranscriptEntry | null; calls: Map<string, TranscriptEntry> };
type Tail = TranscriptTail & { cursor: number; tripwires: Map<string, Tripwire>; available: boolean; reason: 'demo' | 'unsupported'; reading: Promise<boolean> | null; last: Result | null; lastAt: string; reported: string | null; signals: Record<string, string>; turnedWatch: boolean; planKey: string; judgedPlanKey: string; judgedAt: number; attempts: number | null; state: JudgeState; judging: Promise<void> | null };

const pagesPerRead = 10;
const trackedRuns = 200;
const historyLimit = 20;
const tripwireLimit = 50;

/**
 * Computes the health of a running Run on Unfold's server (RFC-0007, Unfold ADR 0046), so every viewer sees one answer
 * and the judge does not depend on a browser. It keeps, per Run, a small tail of the transcript read incrementally from
 * Ploeg, and every guard.js tripwire hit it saw (up to 50), so a hit still counts once its entries left the tail. With the Team's `cards.health.judge` flag on, a non-viewer's read may start one shadow judgement: on a plan
 * change, on a signal turning to Watch, otherwise at most every 10 minutes, never within 30 seconds of the last, at most 9 per Run, one at a time, never in
 * the demo and never for a Run that is not running. A judgement only records and shows.
 */
export class RunHealthService {
  private readonly store: Store;
  private readonly workItems: RunHealthWorkItems;
  private readonly options: RunHealthOptions;
  private readonly tails = new Map<string, Tail>();

  constructor(store: Store, workItems: RunHealthWorkItems, options: RunHealthOptions) { this.store = store; this.workItems = workItems; this.options = options; }

  private clock(): number { return (this.options.now?.() ?? new Date()).getTime(); }

  private emptyTail(): Tail {
    return { ...(transcriptTail() as TranscriptTail), cursor: 0, tripwires: new Map(), available: true, reason: 'unsupported', reading: null, last: null, lastAt: '', reported: null, signals: {}, turnedWatch: false, planKey: '', judgedPlanKey: '', judgedAt: 0, attempts: null, state: 'idle', judging: null };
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
      if (this.tails.size > trackedRuns) for (const [id, entry] of this.tails) { if (!entry.judging && id !== runId) { this.tails.delete(id); break; } }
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
   * The health of one Run of a Work Item the caller can see. Finished and pending Runs answer their stored verdicts
   * only. A demo Run is judged on the same sample record its course is read from.
   */
  async health(user: User, workItemId: string, runId: string): Promise<RunHealthView> {
    const detail = await this.workItems.detail(user, workItemId);
    const found = detail.runs.find(entry => entry.id === runId);
    if (!found || found.workItemId !== workItemId) throw new PloegError(404, 'ploeg_not_found', 'This Run is not part of the Work Item.');
    const demo = this.options.demo || detail.demo === true;
    const history = this.store.runJudgements(runId, historyLimit);
    const now = this.clock();
    const sample = demo && found.state === 'running' ? demoCourseRecord(found, now) : null;
    const run = sample?.run ?? found;
    const base = { runId, state: run.state, judge: history[0] ?? null, judgements: this.store.countRunJudgements(runId), history, demo };
    if (run.state !== 'running') {
      this.tails.delete(runId);
      return { ...base, health: null, signals: [], deciding: null, reason: '', combined: null, judgeState: 'off', stale: false, asOf: new Date(now).toISOString(), work: null, doing: null };
    }
    const tail = sample ? this.sampleTail(sample.entries, now) : this.tail(runId);
    const fresh = sample !== null || await this.read(user, workItemId, runId, tail);
    const entries = tailEntries(tail as never) as TranscriptEntry[];
    const stale = !fresh && tail.last !== null;
    const work = runWork(detail.item, run, tail.tally, this.options.expectations?.(run.team) ?? null, this.store.deciderKind(run.id) ?? null, detail.runs);
    const checks = sample ? sample.checks : this.store.tripwireHits(workItemId).filter(hit => hit.runId === run.id && isProgressCheck(hit.check));
    const result = (stale ? runHealth({ run, now, stale: tail.last }) : runHealth({ run, entries, now, transcriptState: !fresh ? 'failed' : tail.available ? 'loaded' : tail.reason, tripwires: [...tail.tripwires.values()], work, checks })) as Result;
    if (!stale && !sample) this.remember(user, workItemId, runId, tail, result, now);
    const judgeState = await this.consider(user, detail, run, tail, result, entries, stale, demo);
    const view = { ...base, judge: this.store.runJudgements(runId, 1)[0] ?? null, judgements: this.store.countRunJudgements(runId) };
    const { tally: _tally, ownWorkFrom: _ownWorkFrom, ...workView } = work;
    return { ...view, health: result.health, signals: result.signals, deciding: result.deciding, reason: result.reason, combined: combineHealth({ health: result.health ?? 'unknown' }, view.judge), judgeState, stale, asOf: tail.lastAt, work: workView as RunWorkView, doing: stale || !tail.available ? null : { step: planStep(tail.plan?.plan), output: latestOutput(tail.entries, tail.calls) } };
  }

  private remember(user: User, workItemId: string, runId: string, tail: Tail, result: Result, now: number): void {
    tail.last = result;
    tail.lastAt = new Date(now).toISOString();
    if (result.health && result.health !== tail.reported) {
      this.options.record?.(user, 'run.health.changed', workItemId, { old: tail.reported ?? 'none', new: result.health, signal: result.deciding ?? 'none', run: runId });
      tail.reported = result.health;
    }
  }

  private async consider(user: User, detail: PloegDetail, run: PloegRun, tail: Tail, result: Result, entries: TranscriptEntry[], stale: boolean, demo: boolean): Promise<JudgeState> {
    const previous = tail.signals;
    tail.turnedWatch ||= result.signals.some(entry => entry.health === 'watch' && previous[entry.key] !== 'watch');
    tail.signals = Object.fromEntries(result.signals.map(entry => [entry.key, entry.health]));
    const plan = latestPlan(entries);
    tail.planKey = plan ? JSON.stringify(plan) : '';
    if (demo || !this.options.judge) return 'off';
    if (!await this.options.judgeEnabled(user, run.team)) return 'off';
    tail.attempts ??= this.store.countRunJudgements(run.id);
    if (tail.judging) return 'judging';
    if (tail.attempts >= judgeLimits.perRun) return 'cap_reached';
    if (user.role === 'viewer' || stale || !result.health || result.health === 'not_yet') return tail.state;
    const now = this.clock();
    const planChanged = tail.planKey !== '' && tail.planKey !== tail.judgedPlanKey;
    const rested = now - tail.judgedAt;
    if (rested < (planChanged || tail.turnedWatch ? judgeLimits.restMs : judgeLimits.intervalMs)) return tail.state;
    tail.attempts += 1;
    tail.judgedAt = now;
    tail.turnedWatch = false;
    tail.judgedPlanKey = tail.planKey;
    tail.state = 'judging';
    const judge = this.options.judge;
    const started = run.startedAt ? Date.parse(run.startedAt) : NaN;
    const minutes = (at: number | null) => at === null || !Number.isFinite(started) ? null : Math.max(0, Math.round((at - started) / 60_000));
    const progress = { elapsedMinutes: minutes(now), limitMinutes: run.limits?.promptSeconds ? Math.round(run.limits.promptSeconds / 60) : null, calls: { ...tail.tally.calls }, firstChangeMinutes: minutes(tail.tally.firstChangeAt), cycles: tail.tally.cycles };
    const window = tail.entries;
    tail.judging = this.taskText(detail)
      .then(description => judge.judge({ user, workItemId: detail.item.id, runId: run.id, title: detail.item.title, description, plan, progress, entries: window, signals: result }))
      .then(outcome => {
        if (!outcome.admitted) tail.attempts = Math.max(0, (tail.attempts ?? 1) - 1);
        if (outcome.judgement) this.store.saveRunJudgement(outcome.judgement);
        tail.state = outcome.state;
      })
      .finally(() => { tail.judging = null; });
    return 'judging';
  }

  private async taskText(detail: PloegDetail): Promise<string> {
    return taskNow(detail.item.description, askedSince(await this.workItems.personNotes?.(detail) ?? [], detail.questions), judgeLimits.description);
  }

  /** Resolves once the judgement running for `runId`, if any, has finished. */
  async settled(runId: string): Promise<void> { await this.tails.get(runId)?.judging; }

  /** Records that a person found one judge verdict wrong, as a product event (RFC-0001). The caller must see the Work Item. */
  async wrong(user: User, workItemId: string, runId: string, judgementId: string): Promise<{ recorded: boolean }> {
    await this.workItems.detail(user, workItemId);
    const judgement = this.store.getRunJudgement(judgementId);
    if (!judgement || judgement.runId !== runId || judgement.workItemId !== workItemId) throw new PloegError(404, 'judgement_not_found', 'This judgement is not part of the Run.');
    this.options.record?.(user, 'run.health.judge_wrong', workItemId, { run: runId, judgement: judgement.id, health: judgement.health, model: judgement.model.slice(0, 64) });
    return { recorded: true };
  }
}
