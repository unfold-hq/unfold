import type { User } from '../types.ts';
import type { PloegDetail, PloegRun } from '../ploeg.ts';
import type { TranscriptEntry } from '../run-transcript.ts';
import type { Store } from '../store.ts';
import { noCourse, runCourse, withMoments } from '../../public/core/run-course.js';
import { transcriptStates } from '../../public/core/run-health.js';
import { guardSignals, transcriptCalls } from '../../public/core/guard.js';
import { isProgressCheck } from '../../public/core/checks.js';
import { demoCourseRecord } from './demo-course.ts';
import type { RunJudgement } from './judge.ts';
import type { RunHealthWorkItems } from './service.ts';

/** Whether something reads what the agent writes against its task: `active`, `flag_off` for the Team, `no_decider`, or `off` in the demo and without Ploeg. */
export type CourseReading = 'off' | 'no_decider' | 'flag_off' | 'active';
/** One problem on a Run's course: how far off course it is and was at its worst, in percent, and how it moves. */
export type CourseProblem = { key: string; label: string; times: number; from: string; to: string | null; peak: number; peakAt: string; open: boolean; level: number; trend: string; health: string; reason: string };
/** How well one Run kept its course, as `runCourse` computes it. */
export type RunCourse = {
  running: boolean; share: number | null; health: string; trend: string; average: number | null; judgedSeconds: number;
  lowest: { share: number; at: string; label: string; reason: string } | null; lanes: { key: string; label: string; share: number | null }[]; points: { at: string; share: number | null; problem: string | null }[];
  problems: CourseProblem[]; checks: { judged: number; fine: number; missing: string[] }; reason: string;
};
/** What the course route answers for one Work Item: every started Run's course and AI judge verdicts, oldest first, and whether a decider or an AI judge reads the work against the task for its Team. */
export type WorkCourse = { workItemId: string; runs: (RunCourse & { runId: string; judgements: RunJudgement[] })[]; reading: CourseReading; judging: boolean; demo: boolean; asOf: string };
export type RunCourseOptions = {
  demo: boolean;
  reading: (team: string) => Promise<CourseReading>;
  judging: (user: User, team: string) => Promise<boolean>;
  expectations?: (team: string) => Record<string, Record<string, unknown>> | null;
  now?: () => Date;
};

type Hit = { id: string; severity: string; label: string; at: number | null };
type Transcript = { entries: TranscriptEntry[]; cursor: number; state: 'loaded' | 'unsupported' | 'failed'; complete: boolean; readAt: number; reading: Promise<void> | null };
type Kept = { key: string; readAt: number; course: RunCourse };

const isoMoments = (course: ReturnType<typeof runCourse>) => withMoments(course, moment => new Date(moment).toISOString()) as RunCourse;

/** The most Runs of one Work Item the route reads, transcripts read at once, transcript pages per read, transcripts and courses kept in memory, how long a running Run's transcript is served without a new read, and how long after its end a transcript may still grow. */
export const courseLimits = Object.freeze({ runs: 40, together: 4, pages: 12, transcripts: 30, courses: 400, freshMs: 5000, settleMs: 120_000 });
const verdictsRead = 20;
const settled = Infinity;

function oldestOut<T>(kept: Map<string, T>, most: number): void {
  while (kept.size > most) kept.delete(kept.keys().next().value!);
}

/**
 * Computes how well each Run of a Work Item kept its course (Unfold ADR 0080). Nothing is recorded while a Run works:
 * the course is replayed from the transcript Ploeg keeps, so it covers every moment whether or not anybody watched, and
 * a finished Run keeps the flight it flew. A finished Run's course is kept in memory until its verdicts change; a
 * running Run's transcript is read on from where the last read stopped, at most every five seconds.
 */
export class RunCourseService {
  private readonly store: Store;
  private readonly workItems: RunHealthWorkItems;
  private readonly options: RunCourseOptions;
  private readonly transcripts = new Map<string, Transcript>();
  private readonly courses = new Map<string, Kept>();

  constructor(store: Store, workItems: RunHealthWorkItems, options: RunCourseOptions) { this.store = store; this.workItems = workItems; this.options = options; }

  private clock(): number { return (this.options.now?.() ?? new Date()).getTime(); }

  /** The course of every started Run of a Work Item the caller can see, the newest forty, oldest first. */
  async course(user: User, workItemId: string): Promise<WorkCourse> {
    const detail = await this.workItems.detail(user, workItemId);
    const demo = this.options.demo || detail.demo === true;
    const started = detail.runs.filter(run => run.startedAt).sort((a, b) => Date.parse(a.startedAt!) - Date.parse(b.startedAt!)).slice(-courseLimits.runs);
    const hits = demo ? [] : this.store.tripwireHits(workItemId).filter(hit => isProgressCheck(hit.check));
    const runs: WorkCourse['runs'] = [];
    for (let index = 0; index < started.length; index += courseLimits.together) {
      const group = started.slice(index, index + courseLimits.together);
      runs.push(...await Promise.all(group.map(async run => ({ runId: run.id, judgements: demo ? [] : this.store.runJudgements(run.id, verdictsRead), ...(demo ? this.sample(detail, run) : await this.read(user, detail, run, hits.filter(hit => hit.runId === run.id))) }))));
    }
    return { workItemId, runs, reading: demo ? 'off' : await this.options.reading(detail.item.team), judging: !demo && await this.options.judging(user, detail.item.team), demo, asOf: new Date(this.clock()).toISOString() };
  }

  private sample(detail: PloegDetail, run: PloegRun): RunCourse {
    const now = this.clock();
    const record = demoCourseRecord(run, now);
    return isoMoments(runCourse({ item: detail.item, ...record, now }));
  }

  private async read(user: User, detail: PloegDetail, run: PloegRun, checks: { id: string; check: string; score: number; at: string; verdict: string | null }[]): Promise<RunCourse> {
    const judgements = this.store.runJudgements(run.id, verdictsRead);
    const kind = this.store.deciderKind(run.id) ?? null;
    const key = JSON.stringify([run.finishedAt, checks.map(hit => [hit.id, hit.verdict]), judgements.map(judgement => judgement.id), kind?.kind]);
    const kept = this.courses.get(run.id);
    if (kept?.key === key && kept.readAt === settled) return kept.course;
    const transcript = await this.transcript(user, detail.item.id, run);
    if (kept?.key === key && kept.readAt === transcript.readAt) return kept.course;
    if (transcript.state !== 'loaded' && !transcript.entries.length) return noCourse(transcriptStates[transcript.state], run.state === 'running') as RunCourse;
    const tripwires = guardSignals(transcriptCalls(transcript.entries)) as Hit[];
    const course = isoMoments(runCourse({
      item: detail.item, run, entries: transcript.entries, now: this.clock(),
      tripwires, checks, judgements, expectations: this.options.expectations?.(run.team) ?? null, kind,
    }));
    if (transcript.complete) this.transcripts.delete(run.id);
    this.courses.set(run.id, { key, readAt: transcript.complete ? settled : transcript.readAt, course });
    oldestOut(this.courses, courseLimits.courses);
    return course;
  }

  private async transcript(user: User, workItemId: string, run: PloegRun): Promise<Transcript> {
    let transcript = this.transcripts.get(run.id);
    if (!transcript) {
      transcript = { entries: [], cursor: 0, state: 'loaded', complete: false, readAt: 0, reading: null };
      this.transcripts.set(run.id, transcript);
      oldestOut(this.transcripts, courseLimits.transcripts);
    }
    if (run.state === 'running' && transcript.readAt && this.clock() - transcript.readAt < courseLimits.freshMs) return transcript;
    transcript.reading ??= this.readOn(user, workItemId, run, transcript).finally(() => { transcript.reading = null; });
    await transcript.reading;
    return transcript;
  }

  private async readOn(user: User, workItemId: string, run: PloegRun, transcript: Transcript): Promise<void> {
    const ended = run.state !== 'running' && this.clock() - Date.parse(run.finishedAt ?? '') >= courseLimits.settleMs;
    try {
      for (let page = 0; page < courseLimits.pages; page += 1) {
        const read = await this.workItems.runTranscript(user, workItemId, run.id, String(transcript.cursor), false);
        if (!read.available) { transcript.state = 'unsupported'; transcript.complete = run.state !== 'running'; break; }
        transcript.state = 'loaded';
        transcript.entries.push(...read.entries.filter(entry => entry.seq > transcript.cursor));
        transcript.cursor = Math.max(transcript.cursor, read.nextAfter);
        transcript.complete = run.state !== 'running' && !read.hasMore && (read.complete || ended);
        if (!read.hasMore) break;
      }
      transcript.entries.sort((a, b) => a.seq - b.seq);
    } catch { transcript.state = 'failed'; }
    transcript.readAt = this.clock();
  }
}
