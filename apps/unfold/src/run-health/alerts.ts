import type { User } from '../types.ts';
import { PloegError, type PloegDetail, type PloegRunRow } from '../ploeg.ts';
import type { RunTranscript } from '../run-transcript.ts';
import type { Store } from '../store.ts';
import type { Told } from '../notify/store.ts';
import { cleanText } from '../ask/service.ts';
import { alertRule, courseAlerts, remarkBehind } from '../../public/core/course-alert.js';
import { CourseAlertStore, type AlertEnd, type AlertedRun, type AlertVerdict, type CourseAlert } from './alert-store.ts';
import type { DeciderHit, RunCourse, RunCourseService, WorkCourse } from './course.ts';
import type { RunHealthWorkItems } from './service.ts';

/** The Ploeg reads the watch needs, all for no viewer and none of them a write. */
export interface CourseWatchSource {
  followRunning(): Promise<Pick<PloegRunRow, 'id' | 'workItemId' | 'team'>[]>;
  followWorkItem(workItemId: string): Promise<PloegDetail>;
  followTranscript(workItemId: string, runId: string, after: number): Promise<RunTranscript>;
}
/** How a running Run flies now, as its row on Now shows it. */
export type RunBearing = { share: number; health: string; trend: string; at: string };
/** One problem that calls a person: what is wrong, the measured fact when there is one or else the agent's own words the decider called for (redacted), and what to do. */
export type OffCourseProblem = { problem: string; title: string; ask: string; reason: string; wrote: string; since: string };
/** An alert as the Work Item page shows it: still standing while `endedAt` is null, otherwise with what ended it and what a person said. */
export type CourseAlertView = OffCourseProblem & { endedAt: string | null; endedBy: AlertEnd | null; verdict: AlertVerdict | null };
/** A running Run that needs a person because it went off course: its problems, the most pressing first. */
export type OffCourseRun = { runId: string; workItemId: string; workItemTitle: string; team: string; role: string; round: number; share: number | null; told: Told | null; problems: OffCourseProblem[] };
export type CourseAlertOptions = {
  demo: boolean;
  enabled: (team: string) => Promise<boolean>;
  /** Per Run, how many people were told since a moment that it went off course. Absent, nobody knows. */
  told?: (since: string) => ReadonlyMap<string, Told>;
  record?: (user: User, name: string, workItemId: string, props: Record<string, string | number | boolean>) => void;
  secrets?: readonly string[];
  now?: () => Date;
  log?: (line: string) => void;
};

/** How often the watch reads the running Runs, how many it reads at once, and how long a notice gets to arrive before "nobody was told" is said. */
export const watchLimits = Object.freeze({ intervalMs: 60_000, together: 4, noticeMs: 60_000 });

const mostPressing = (a: { problem: string }, b: { problem: string }) => (alertRule(a.problem)?.order ?? 99) - (alertRule(b.problem)?.order ?? 99);

/**
 * Calls a person when a running agent goes off course (Unfold ADR 0081). Nobody watches a Run, so a server-side loop
 * reads the course of every running Run of a Team with `runs.course-alerts` on once a minute, whether or not a page is
 * open, and `courseAlerts` decides what is worth calling for. An alert ends by itself when the agent finds its way back
 * or its Run ends, and a person can say it is fine, after which that problem stays quiet for the rest of the Run. It
 * reads Ploeg for no viewer and never stops, steers or notes a Run.
 */
export class CourseAlerts {
  readonly store: CourseAlertStore;
  private readonly hits: Store;
  private readonly source: CourseWatchSource & RunHealthWorkItems;
  private readonly courses: RunCourseService;
  private readonly options: CourseAlertOptions;
  private readonly bearings = new Map<string, RunBearing>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private ticking: Promise<void> | null = null;

  constructor(store: Store, source: CourseWatchSource & RunHealthWorkItems, courses: RunCourseService, options: CourseAlertOptions) {
    this.store = new CourseAlertStore(store);
    this.hits = store;
    this.source = source;
    this.courses = courses;
    this.options = options;
  }

  /** Starts the watch; does nothing in the demo, whose Runs are samples. */
  start(): void {
    if (this.options.demo || this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, watchLimits.intervalMs);
    this.timer.unref?.();
  }

  /** Stops the watch. A round already running finishes. */
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = undefined; }

  /** One round over the running Runs, never two at once. Throws nothing. Public so a test can drive it. */
  tick(): Promise<void> {
    this.ticking ??= this.round().catch(error => this.log('course.round_failed', { message: this.clean(error) })).finally(() => { this.ticking = null; });
    return this.ticking;
  }

  private at(): string { return (this.options.now?.() ?? new Date()).toISOString(); }
  private clean(error: unknown): string { return cleanText(String((error as Error)?.message ?? error), 300, this.options.secrets ?? []); }
  private log(event: string, fields: Record<string, unknown>): void { (this.options.log ?? (line => console.error(line)))(JSON.stringify({ level: 'warn', event, ...fields })); }

  private async round(): Promise<void> {
    if (this.options.demo) return;
    const running = await this.source.followRunning();
    const teams = new Map<string, boolean>();
    for (const { team } of running) if (!teams.has(team)) teams.set(team, await this.options.enabled(team).catch(() => false));
    const watched = running.filter(run => teams.get(run.team));
    for (let index = 0; index < watched.length; index += watchLimits.together) await Promise.all(watched.slice(index, index + watchLimits.together).map(run => this.look(run)));
    const flying = new Set(watched.map(run => run.id));
    for (const id of this.bearings.keys()) if (!flying.has(id)) this.bearings.delete(id);
    for (const alert of this.store.open()) if (!flying.has(alert.runId)) this.store.end(alert.id, 'run', this.at());
  }

  private async look(row: Pick<PloegRunRow, 'id' | 'workItemId'>): Promise<void> {
    try {
      const detail = await this.source.followWorkItem(row.workItemId);
      const run = detail.runs.find(entry => entry.id === row.id);
      if (!run) return;
      const { course, checks } = await this.courses.followed(detail, run, after => this.source.followTranscript(row.workItemId, row.id, Number(after)));
      this.settle(run, course, checks);
    } catch (error) { this.log('course.run_unread', { run: row.id, workItem: row.workItemId, message: this.clean(error) }); }
  }

  private settle(run: AlertedRun, course: RunCourse, checks: DeciderHit[]): void {
    const at = this.at();
    if (course.share === null) { this.bearings.delete(run.id); return; }
    this.bearings.set(run.id, { share: course.share, health: course.health, trend: course.trend, at });
    const found = courseAlerts({ course, checks, now: Date.parse(at) });
    for (const alert of found) this.store.raise(run, { problem: alert.problem, reason: alert.reason, since: new Date(alert.since).toISOString() }, at);
    const standing = new Set(found.map(alert => alert.problem));
    for (const alert of this.store.ofRuns([run.id])) if (!standing.has(alert.problem)) this.store.end(alert.id, 'course', at);
  }

  /**
   * What Now shows about these running Runs, which the caller may see: how each flies, and the ones that need a person
   * because they went off course, the one waiting longest first. In the demo both come from its sample Runs.
   */
  async now<T extends PloegRunRow>(user: User, running: T[]): Promise<{ running: (T & { bearing?: RunBearing })[]; offCourse: OffCourseRun[] }> {
    const rows = await Promise.all(running.map(async run => {
      const { bearing, problems } = this.options.demo ? await this.sample(user, run) : { bearing: this.bearings.get(run.id), problems: [] };
      return { run, bearing, problems };
    }));
    const stored = this.options.demo ? [] : this.store.ofRuns(running.map(run => run.id)).filter(alert => alert.endedAt === null).sort(mostPressing);
    const told = this.toldOf(stored);
    const offCourse = rows.flatMap(({ run, bearing, problems }) => {
      const mine = this.options.demo ? problems : stored.filter(alert => alert.runId === run.id).map(this.problems(run.workItemId));
      return mine.length ? [{ runId: run.id, workItemId: run.workItemId, workItemTitle: run.workItemTitle, team: run.team, role: run.role, round: run.round, share: bearing?.share ?? null, told: told.get(run.id) ?? null, problems: mine }] : [];
    });
    const longest = (entry: OffCourseRun) => entry.problems.reduce((first, problem) => problem.since < first ? problem.since : first, entry.problems[0]!.since);
    return { running: rows.map(({ run, bearing }) => bearing ? { ...run, bearing } : run), offCourse: offCourse.sort((a, b) => longest(a).localeCompare(longest(b))) };
  }

  private async sample(user: User, row: PloegRunRow): Promise<{ bearing?: RunBearing; problems: OffCourseProblem[] }> {
    const detail = await this.source.detail(user, row.workItemId).catch(() => null);
    const run = detail?.runs.find(entry => entry.id === row.id);
    if (!detail || !run) return { problems: [] };
    const course = this.courses.sampled(detail, run);
    const problems = this.sampleProblems(course);
    return course.share === null ? { problems } : { bearing: { share: course.share, health: course.health, trend: course.trend, at: this.at() }, problems };
  }

  private sampleProblems(course: RunCourse): OffCourseProblem[] {
    return courseAlerts({ course, now: Date.parse(this.at()) }).map(alert => ({ ...alert, wrote: '', since: new Date(alert.since).toISOString() }));
  }

  private toldOf(standing: readonly CourseAlert[]): Map<string, Told> {
    const raised = new Map<string, string>();
    for (const alert of this.store.ofRuns([...new Set(standing.map(alert => alert.runId))])) if (!raised.has(alert.runId)) raised.set(alert.runId, alert.raisedAt);
    if (!this.options.told || !raised.size) return new Map();
    const told = this.options.told([...raised.values()].sort()[0]!);
    const settled = Date.parse(this.at()) - watchLimits.noticeMs;
    return new Map([...raised].map(([runId, at]) => ({ runId, at: Date.parse(at), of: told.get(runId) ?? { now: 0, later: 0, missed: 0 } })).filter(({ at, of }) => of.now > 0 || at <= settled).map(({ runId, of }) => [runId, of]));
  }

  private problems(workItemId: string): (alert: CourseAlert) => OffCourseProblem {
    let hits: ReturnType<Store['tripwireHits']> | undefined;
    return alert => {
      const rule = alertRule(alert.problem);
      if (rule?.hits) hits ??= this.hits.tripwireHits(workItemId);
      const wrote = remarkBehind(alert, (hits ?? []).filter(hit => hit.runId === alert.runId))?.excerpt ?? '';
      return { problem: alert.problem, title: rule?.title ?? alert.problem, ask: rule?.ask ?? '', reason: alert.reason, wrote, since: alert.since };
    };
  }

  /** A Work Item's courses with the alerts on each Run, the ones that still stand first, and how many people were told about the ones that do. The caller already may see the Work Item. */
  on(work: WorkCourse): Omit<WorkCourse, 'runs'> & { runs: (WorkCourse['runs'][number] & { alerts: CourseAlertView[]; told: Told | null })[] } {
    const stored = work.demo ? [] : this.store.ofRuns(work.runs.map(run => run.runId)).sort((a, b) => Number(a.endedAt !== null) - Number(b.endedAt !== null) || mostPressing(a, b));
    const standing = { endedAt: null, endedBy: null, verdict: null };
    const problemOf = this.problems(work.workItemId);
    const told = this.toldOf(stored.filter(alert => alert.endedAt === null));
    return { ...work, runs: work.runs.map(run => ({ ...run, told: told.get(run.runId) ?? null, alerts: work.demo ? this.sampleProblems(run).map(problem => ({ ...problem, ...standing })) : stored.filter(alert => alert.runId === run.runId).map(alert => ({ ...problemOf(alert), endedAt: alert.endedAt, endedBy: alert.endedBy, verdict: alert.verdict })) })) };
  }

  /** Whether an alert on this Run still stands. */
  standsOn(runId: string): boolean { return this.store.ofRuns([runId]).some(alert => alert.endedAt === null); }

  /**
   * Records what a person says about the alerts that stand on one Run, which ends them: `right`, or `fine`, which also
   * marks the decider's remarks behind them wrong, so the course climbs back. Any role that can see the Work Item. The
   * demo records nothing.
   */
  async answer(user: User, workItemId: string, runId: string, verdict: unknown): Promise<{ recorded: boolean; verdict: AlertVerdict; demo: boolean }> {
    if (verdict !== 'right' && verdict !== 'fine') throw new PloegError(400, 'course_verdict', 'Say right or fine.');
    const detail = await this.source.detail(user, workItemId);
    if (this.options.demo || detail.demo === true) return { recorded: false, verdict, demo: true };
    const standing = detail.runs.some(run => run.id === runId) ? this.store.ofRuns([runId]).filter(alert => alert.endedAt === null) : [];
    if (!standing.length) throw new PloegError(404, 'course_alert_not_found', 'Nothing calls a person on this Run any more.');
    const at = this.at();
    for (const alert of standing) {
      this.store.answer(alert.id, verdict, user.id, at);
      if (verdict === 'fine') for (const hit of this.hits.tripwireHits(workItemId)) if (hit.runId === runId && hit.check === alert.problem && hit.verdict === null) this.hits.setTripwireVerdict(hit.id, 'wrong', user.id, at);
      this.options.record?.(user, 'run.course.verdict', workItemId, { run: runId, problem: alert.problem, verdict });
    }
    return { recorded: true, verdict, demo: false };
  }
}
