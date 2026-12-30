import type { FactsPullRequest } from '../cards/facts.ts';
import { codePaths, type ChangeBeside, type ChangedFile, type NamedChange, type PathRules } from './look-first.ts';
import { fitNow, standing, type PullRequestFit } from './merge-order.ts';

/** A Work Item whose open pull request waits for a person's review, with how Ploeg found that it fits beside others. */
export type WaitingChange = NamedChange & { pullRequest: FactsPullRequest; fit?: PullRequestFit | null };

/** The files a pull request changes at its newest commit, or null while Ploeg does not know them. */
export function changedFiles(pullRequest: FactsPullRequest): ChangedFile[] | null {
  const changed = pullRequest.changedPaths;
  return changed && (pullRequest.headSha === null || changed.headSha === pullRequest.headSha) ? changed.paths.map(({ path, status }) => ({ path, status })) : null;
}

/** Whether two pull requests go into the same branch of the same repository, as far as Ploeg knows their branches. */
export function sameDestination(one: FactsPullRequest, other: FactsPullRequest): boolean {
  return (['forge', 'owner', 'repo'] as const).every(key => one[key].toLowerCase() === other[key].toLowerCase()) && (!one.baseBranch || !other.baseBranch || one.baseBranch === other.baseBranch);
}

/** The open pull requests this one conflicts with that are no waiting Work Item: a colleague's, or one an agent still works on. */
function conflictsElsewhere(pullRequest: FactsPullRequest, fit: PullRequestFit | null | undefined, waiting: readonly WaitingChange[]): ChangeBeside[] {
  const known = new Set(waiting.map(({ number }) => number));
  return (fitNow({ headSha: pullRequest.headSha, fit })?.beside ?? []).filter(({ number, conflicts }) => conflicts.length && !known.has(number))
    .map(({ number, url, conflicts, goesFirst }) => ({ change: { workItemId: '', title: '', number, url }, same: conflicts, order: goesFirst ? 'after' : 'before' }));
}

/**
 * The other open pull requests to the same branch that change one of the same code files, with those files, or that Ploeg
 * found to conflict with this one, with the files they conflict in. Code files count, because a shared test or document
 * says nothing by itself; a conflict counts in any file. `fit` is what Ploeg found out about this pull request.
 */
export function changesBeside(pullRequest: FactsPullRequest, waiting: readonly WaitingChange[], rules: PathRules, fit?: PullRequestFit | null): ChangeBeside[] {
  const mine = new Set(codePaths(changedFiles(pullRequest) ?? [], rules));
  const others = waiting.filter(({ pullRequest: other }) => other.state === 'open' && other.number !== pullRequest.number && sameDestination(pullRequest, other));
  const beside = others.flatMap(({ pullRequest: other, fit: theirs, ...change }): ChangeBeside[] => {
    const { order, conflicts } = standing({ number: pullRequest.number, headSha: pullRequest.headSha, fit }, { number: other.number, headSha: other.headSha, fit: theirs });
    const same = conflicts.length ? conflicts : codePaths(changedFiles(other) ?? [], rules).filter(path => mine.has(path));
    return same.length ? [{ change, same, order }] : [];
  });
  return [...beside, ...conflictsElsewhere(pullRequest, fit, waiting)];
}
