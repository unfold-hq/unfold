import type { User } from '../types.ts';
import type { PloegDetail } from '../ploeg.ts';
import { commentPullRequest } from '../agent-trace-comments.ts';
import type { FactsPullRequest, WorkItemFacts } from '../cards/facts.ts';
import { findDeliveryPublisher } from '../delivery-publisher.ts';
import { compileRarityRules } from '../cards/rarity.ts';
import { compileShapeRules } from '../cards/playkpi-shape.ts';
import type { CardRepositorySettings } from '../cards/settings.ts';
import type { CourseAlertView } from '../run-health/alerts.ts';
import type { WorkCourse } from '../run-health/course.ts';
import { lookFirst, type ChangedFile, type LaterMerge, type LookPoint, type PathRules, type RunRemark } from './look-first.ts';

/** A point with, for every file it names, the address of that file in the pull request's changes. */
export type LinkedPoint = Omit<LookPoint, 'paths'> & { paths: { path: string; url: string | null }[] };
/** What to look at first in a Work Item's open pull request. `files` is null while Ploeg does not know which files it changes at its newest commit, or whether there is one. */
export type WorkLookFirst = { workItemId: string; points: LinkedPoint[]; files: number | null; truncated: boolean; headSha: string; capturedAt: string | null; demo: boolean };
/** The courses of a Work Item's Runs, with the alerts on them. */
export type AlertedCourse = Omit<WorkCourse, 'runs'> & { runs: (WorkCourse['runs'][number] & { alerts?: CourseAlertView[] })[] };
export type LookFirstSource = {
  detail(user: User, id: string): Promise<PloegDetail>;
  workItemFacts(id: string, fresh?: boolean): Promise<WorkItemFacts>;
  course(user: User, id: string): Promise<AlertedCourse>;
  /** The delivery facts of a Team's Work Items with news since that moment, the newest first. */
  factsSince(team: string, since: string): Promise<WorkItemFacts[]>;
};
export type LookFirstOptions = { demo: boolean; repositories?: Record<string, CardRepositorySettings>; log?: (line: string) => void };

/** A problem of a finished Run counts for the review once it took the Run this far off course, in percent. */
export const remarkFloor = 50;
const sampleFiles: readonly ChangedFile[] = Object.freeze([
  { path: 'src/invoices/rounding.ts', status: 'modified' }, { path: 'test/invoice-total.test.ts', status: 'deleted' }, { path: 'AGENTS.md', status: 'modified' },
]);

/** The path rules of one repository: its own where `cards.rules.repositories` sets them, the defaults otherwise. */
export function pathRules(repository: CardRepositorySettings | undefined): PathRules {
  const shape = compileShapeRules(repository?.shape);
  const marked = compileRarityRules({ sensitivePaths: repository?.rarity?.sensitivePaths ?? [], attentionPaths: repository?.rarity?.attentionPaths ?? [] });
  return { test: shape.test, doc: shape.doc, marked: marked.sensitive };
}

/** What the Runs did that a reviewer should know, oldest first, without what a person already said is fine. */
export function runRemarks(detail: Pick<PloegDetail, 'runs'>, course: Pick<AlertedCourse, 'runs'> | null): RunRemark[] {
  const runs = new Map(detail.runs.map(run => [run.id, run]));
  return (course?.runs ?? []).flatMap(flown => {
    const run = runs.get(flown.runId);
    const fine = new Set((flown.alerts ?? []).filter(alert => alert.verdict === 'fine').map(alert => alert.problem));
    return run ? flown.problems.filter(problem => problem.peak >= remarkFloor && !fine.has(problem.key)).map(problem => ({ runId: run.id, role: run.role, round: run.round, problem: problem.key, at: problem.peakAt })) : [];
  });
}

const linked = (points: LookPoint[], pullRequest: FactsPullRequest | null): LinkedPoint[] => points.map(point => ({ ...point, paths: point.paths.map(path => ({ path, url: pullRequest && (findDeliveryPublisher(pullRequest.forge)?.changedFileUrl(pullRequest.url, path) ?? null) })) }));
const changedFiles = (pullRequest: FactsPullRequest): ChangedFile[] | null => {
  const changed = pullRequest.changedPaths;
  return changed && (pullRequest.headSha === null || changed.headSha === pullRequest.headSha) ? changed.paths.map(({ path, status }) => ({ path, status })) : null;
};

/** When the agents last finished writing in this Work Item, or null while no writer did. */
const writtenAt = (detail: Pick<PloegDetail, 'runs'>) => detail.runs.filter(run => run.writes && run.finishedAt).map(run => run.finishedAt!).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;

/** The pull requests of other Work Items that merged into the same branch of the same repository after `since`, with the files they changed. */
export function laterMerges(facts: readonly WorkItemFacts[], workItemId: string, pullRequest: FactsPullRequest, since: string): LaterMerge[] {
  const sameBranch = (other: FactsPullRequest) => (['forge', 'owner', 'repo'] as const).every(key => other[key].toLowerCase() === pullRequest[key].toLowerCase()) && (!other.baseBranch || !pullRequest.baseBranch || other.baseBranch === pullRequest.baseBranch);
  return facts.filter(entry => entry.workItem.id !== workItemId).flatMap(entry => entry.pullRequests
    .filter(other => other.state === 'merged' && other.mergedAt !== null && Date.parse(other.mergedAt) > Date.parse(since) && sameBranch(other))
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
    const task = `${detail.item.title}\n${detail.item.description ?? ''}`;
    if (demo) return { workItemId, points: linked(lookFirst({ task, files: [...sampleFiles], lines: 60, ci: 'success', remarks: [], rules: pathRules(undefined) }), null), files: sampleFiles.length, truncated: false, headSha: '', capturedAt: null, demo };
    const [facts, course] = await Promise.all([this.source.workItemFacts(workItemId), this.source.course(user, workItemId).catch(error => { this.missed('course', workItemId, error); return null; })]);
    const pullRequest = commentPullRequest(facts.pullRequests);
    const files = pullRequest && changedFiles(pullRequest);
    const lines = pullRequest && pullRequest.additions !== null && pullRequest.deletions !== null ? pullRequest.additions + pullRequest.deletions : null;
    const later = await this.later(detail, pullRequest);
    const rules = pathRules(pullRequest ? this.options.repositories?.[`${pullRequest.owner}/${pullRequest.repo}`.toLowerCase()] : undefined);
    return {
      workItemId, points: linked(lookFirst({ task, files, lines, ci: pullRequest?.commitStatus?.state ?? '', remarks: runRemarks(detail, course), rules, later }), pullRequest),
      files: files?.length ?? null, truncated: files !== null && pullRequest!.changedPaths!.truncated, headSha: pullRequest?.headSha ?? '', capturedAt: files ? pullRequest!.changedPaths!.capturedAt : null, demo,
    };
  }

  private async later(detail: PloegDetail, pullRequest: FactsPullRequest | null): Promise<LaterMerge[]> {
    const since = writtenAt(detail);
    if (!pullRequest || !since) return [];
    try { return laterMerges(await this.source.factsSince(detail.item.team, since), detail.item.id, pullRequest, since); }
    catch (error) { this.missed('later_merges', detail.item.id, error); return []; }
  }

  private missed(what: 'course' | 'later_merges', workItemId: string, error: unknown): void {
    (this.options.log ?? (line => console.error(line)))(JSON.stringify({ level: 'warn', event: `look_first.${what}_unread`, workItem: workItemId, message: String((error as Error)?.message ?? error).slice(0, 200) }));
  }
}
