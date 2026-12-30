import type { User } from '../types.ts';
import type { PloegDetail } from '../ploeg.ts';
import { openPullRequest } from './open-pull-request.ts';
import type { FactsPullRequest, WorkItemFacts } from '../cards/facts.ts';
import { findDeliveryPublisher } from '../delivery-publisher.ts';
import type { CardRepositorySettings } from '../cards/settings.ts';
import type { CourseAlertView } from '../run-health/alerts.ts';
import type { WorkCourse } from '../run-health/course.ts';
import { problemFloor } from '../../public/core/run-course.js';
import { watchLevel } from '../../public/core/run-health.js';
import { askedSince, taskNow, type PersonNote } from '../person-notes.ts';
import { deliveries } from '../../public/core/work-kind.js';
import { lookFirst, type ChangeBeside, type ChangedFile, type LaterMerge, type LookPoint, type PathRules, type RunRemark } from './look-first.ts';
import { fitNow, type PullRequestFit } from './merge-order.ts';
import { pathRulesOf } from './path-rules.ts';
import { changedFiles, changesBeside, sameDestination, type WaitingChange } from './same-files.ts';

/** A point with, for every file it names, the address of that file in the pull request's changes. */
export type LinkedPoint = Omit<LookPoint, 'paths'> & { paths: { path: string; url: string | null }[] };
/** That a pull request fits beside every open change in the same files, tried `at` on its newest commit. `beside` counts them, and `changedFor` names those it conflicted with until its agent changed its own work. */
export type FitsBeside = { beside: number; at: string; changedFor: number[] };
/** What to look at first in a Work Item's open pull request. `files` is null while Ploeg does not know which files it changes at its newest commit, or whether there is one. `fits` is null when it conflicts with an open change or when that is not known. */
export type WorkLookFirst = { workItemId: string; points: LinkedPoint[]; fits: FitsBeside | null; files: number | null; truncated: boolean; headSha: string; capturedAt: string | null; demo: boolean };
/** The courses of a Work Item's Runs, with the alerts on them. */
export type AlertedCourse = Omit<WorkCourse, 'runs'> & { runs: (WorkCourse['runs'][number] & { alerts?: CourseAlertView[] })[] };
export type LookFirstSource = {
  detail(user: User, id: string): Promise<PloegDetail>;
  personNotes?(detail: PloegDetail): Promise<PersonNote[]>;
  workItemFacts(id: string, fresh?: boolean): Promise<WorkItemFacts>;
  course(user: User, id: string): Promise<AlertedCourse>;
  /** The delivery facts of a Team's Work Items with news since that moment, the newest first. */
  factsSince(team: string, since: string): Promise<WorkItemFacts[]>;
  /** The other Work Items of the Team whose open pull request in the same repository waits for a review. */
  waitingBeside?(user: User, detail: PloegDetail): Promise<WaitingChange[]>;
};
export type LookFirstOptions = { demo: boolean; repositories?: Record<string, CardRepositorySettings>; log?: (line: string) => void };

/** A problem of a finished Run counts for the review once it took the Run this far off course, in percent. */
export const remarkFloor = 50;
/** Two problems fade from their first second, so a reading rarely finds them at their height: shipping without a test counts while it stays above what a commit alone can reach, a changed test whenever a course lists it. */
const floors: Readonly<Record<string, number>> = Object.freeze({ order: watchLevel / 2 + 1, bent_test: problemFloor });
const sampleFiles: readonly ChangedFile[] = Object.freeze([
  { path: 'src/invoices/rounding.ts', status: 'modified' }, { path: 'test/invoice-total.test.ts', status: 'deleted' }, { path: 'AGENTS.md', status: 'modified' },
]);

const newestWriter = (runs: PloegDetail['runs']) => runs.filter(run => run.writes && run.startedAt).reduce<PloegDetail['runs'][number] | null>((last, run) => !last || Date.parse(run.startedAt!) > Date.parse(last.startedAt!) ? run : last, null);
/** Whether an agent delivered a change after Ploeg last read the pull request, so that what it read is about the change before. */
function readBeforeTheRepair(runs: PloegDetail['runs'], pullRequest: FactsPullRequest): boolean {
  const last = newestWriter(runs);
  const readAt = pullRequest.changedPaths?.capturedAt;
  return Boolean(last && readAt && deliveries.has(last.outcome ?? '') && Date.parse(readAt) < Date.parse(last.startedAt!));
}

/** What a later writing Run settles: how the change was tested before it says nothing about the change as it is now. */
const aboutTheLastPush = new Set(['failing_ship', 'order']);
/** What a person settles who saw it, said what they want instead and got a change back. */
const settledByWords = new Set(['bent_test', 'off_brief', 'judge']);

/**
 * What the Runs did that a reviewer should know, oldest first, without what a person already said is fine and without
 * what no longer holds: tests that failed before a later push that passed, or before a later Run that wrote, and what
 * happened before a person's last words (`askedAt`) once a Run that started with those words delivered a change.
 */
export function runRemarks(detail: Pick<PloegDetail, 'runs'>, course: Pick<AlertedCourse, 'runs'> | null, askedAt: string | null = null): RunRemark[] {
  const runs = new Map(detail.runs.map(run => [run.id, run]));
  const lastWriter = newestWriter(detail.runs);
  const answered = askedAt !== null && lastWriter !== null && deliveries.has(lastWriter.outcome ?? '') && Date.parse(lastWriter.startedAt!) > Date.parse(askedAt);
  const settled = (problem: { key: string; peakAt: string }) => answered && settledByWords.has(problem.key) && Date.parse(problem.peakAt) < Date.parse(askedAt);
  const holds = (problem: { key: string; open: boolean; peakAt: string }, runId: string) => !settled(problem) && (!aboutTheLastPush.has(problem.key) || ((!lastWriter || runId === lastWriter.id) && (problem.open || problem.key === 'order')));
  return (course?.runs ?? []).flatMap(flown => {
    const run = runs.get(flown.runId);
    const fine = new Set((flown.alerts ?? []).filter(alert => alert.verdict === 'fine').map(alert => alert.problem));
    return run ? [...flown.problems, ...flown.remarks].filter(problem => problem.peak >= (floors[problem.key] ?? remarkFloor) && !fine.has(problem.key) && holds(problem, run.id)).map(problem => ({ runId: run.id, role: run.role, round: run.round, problem: problem.key, at: problem.peakAt, ...(problem.reason && { reason: problem.reason }) })) : [];
  });
}

const linked = (points: LookPoint[], pullRequest: FactsPullRequest | null): LinkedPoint[] => points.map(point => ({ ...point, paths: point.paths.map(path => ({ path, url: pullRequest && (findDeliveryPublisher(pullRequest.forge)?.changedFileUrl(pullRequest.url, path) ?? null) })) }));

/** That a pull request fits beside all the open changes `beside` it, or null when it conflicts with one or when nothing is known of one. */
export function fitsBeside(pullRequest: FactsPullRequest, tried: PullRequestFit | null | undefined, beside: readonly ChangeBeside[]): FitsBeside | null {
  const fit = fitNow({ headSha: pullRequest.headSha, fit: tried });
  return fit && !fit.untried && beside.every(({ order }) => order === 'fits') ? { beside: fit.beside.length, at: fit.checkedAt, changedFor: fit.asked ?? [] } : null;
}

/** When the agents last finished writing in this Work Item, or null while no writer did. */
const writtenAt = (detail: Pick<PloegDetail, 'runs'>) => detail.runs.filter(run => run.writes && run.finishedAt).map(run => run.finishedAt!).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;

/** The pull requests of other Work Items that merged into the same branch of the same repository after `since`, with the files they changed. */
export function laterMerges(facts: readonly WorkItemFacts[], workItemId: string, pullRequest: FactsPullRequest, since: string): LaterMerge[] {
  return facts.filter(entry => entry.workItem.id !== workItemId).flatMap(entry => entry.pullRequests
    .filter(other => other.state === 'merged' && other.mergedAt !== null && Date.parse(other.mergedAt) > Date.parse(since) && sameDestination(other, pullRequest))
    .map(other => ({ mergedAt: Date.parse(other.mergedAt!), merge: { workItemId: entry.workItem.id, title: entry.workItem.title, number: other.number, files: changedFiles(other) ?? [] } })))
    .sort((a, b) => b.mergedAt - a.mergedAt).map(({ merge }) => merge);
}

/**
 * Tells a reviewer where to look first (Unfold ADR 0082): it reads which files the open pull request changes from
 * Ploeg's delivery facts, the task from the Work Item and what the agents did from their courses. It reads for a person
 * who may see the Work Item, and stores nothing.
 */
export class LookFirstService {
  private readonly source: LookFirstSource;
  private readonly options: LookFirstOptions;
  constructor(source: LookFirstSource, options: LookFirstOptions) { this.source = source; this.options = options; }

  async read(user: User, workItemId: string): Promise<WorkLookFirst> {
    const detail = await this.source.detail(user, workItemId);
    const demo = this.options.demo || detail.demo === true;
    const notes = await this.source.personNotes?.(detail) ?? [];
    const since = askedSince(notes, detail.questions);
    const task = `${detail.item.title}\n${taskNow(detail.item.description ?? '', since)}`;
    if (demo) return { workItemId, points: linked(lookFirst({ task, files: [...sampleFiles], lines: 60, ci: 'success', remarks: [], rules: pathRulesOf(null, undefined) }), null), fits: null, files: sampleFiles.length, truncated: false, headSha: '', capturedAt: null, demo };
    const [facts, course] = await Promise.all([this.source.workItemFacts(workItemId), this.source.course(user, workItemId).catch(error => { this.missed('course', workItemId, error); return null; })]);
    const pullRequest = openPullRequest(facts.pullRequests);
    const old = pullRequest !== null && readBeforeTheRepair(detail.runs, pullRequest);
    const files = pullRequest && !old ? changedFiles(pullRequest) : null;
    const lines = pullRequest && pullRequest.additions !== null && pullRequest.deletions !== null ? pullRequest.additions + pullRequest.deletions : null;
    const rules = pathRulesOf(pullRequest, this.options.repositories);
    const [later, beside] = await Promise.all([this.later(detail, pullRequest), pullRequest && !old && (files?.length || detail.item.pullRequest?.fit) ? this.beside(user, detail, pullRequest, rules) : null]);
    return {
      workItemId, points: linked(lookFirst({ task, files, lines, ci: old ? '' : pullRequest?.commitStatus?.state ?? '', remarks: runRemarks(detail, course, notes[0]?.at ?? null), rules, later, beside: beside ?? [] }), pullRequest),
      fits: beside && fitsBeside(pullRequest!, detail.item.pullRequest?.fit, beside),
      files: files?.length ?? null, truncated: files !== null && pullRequest!.changedPaths!.truncated, headSha: pullRequest?.headSha ?? '', capturedAt: files ? pullRequest!.changedPaths!.capturedAt : null, demo,
    };
  }

  private async later(detail: PloegDetail, pullRequest: FactsPullRequest | null): Promise<LaterMerge[]> {
    const since = writtenAt(detail);
    if (!pullRequest || !since) return [];
    try { return laterMerges(await this.source.factsSince(detail.item.team, since), detail.item.id, pullRequest, since); }
    catch (error) { this.missed('later_merges', detail.item.id, error); return []; }
  }

  private async beside(user: User, detail: PloegDetail, pullRequest: FactsPullRequest, rules: PathRules): Promise<ChangeBeside[] | null> {
    try { return changesBeside(pullRequest, await this.source.waitingBeside?.(user, detail) ?? [], rules, detail.item.pullRequest?.fit); }
    catch (error) { this.missed('same_files', detail.item.id, error); return null; }
  }

  private missed(what: 'course' | 'later_merges' | 'same_files', workItemId: string, error: unknown): void {
    (this.options.log ?? (line => console.error(line)))(JSON.stringify({ level: 'warn', event: `look_first.${what}_unread`, workItem: workItemId, message: String((error as Error)?.message ?? error).slice(0, 200) }));
  }
}
