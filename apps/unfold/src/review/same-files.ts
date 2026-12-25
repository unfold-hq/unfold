import type { FactsPullRequest } from '../cards/facts.ts';
import { codePaths, type ChangeBeside, type ChangedFile, type NamedChange, type PathRules } from './look-first.ts';

/** A Work Item whose open pull request waits for a person's review. */
export type WaitingChange = NamedChange & { pullRequest: FactsPullRequest };

/** The files a pull request changes at its newest commit, or null while Ploeg does not know them. */
export function changedFiles(pullRequest: FactsPullRequest): ChangedFile[] | null {
  const changed = pullRequest.changedPaths;
  return changed && (pullRequest.headSha === null || changed.headSha === pullRequest.headSha) ? changed.paths.map(({ path, status }) => ({ path, status })) : null;
}

/** Whether two pull requests go into the same branch of the same repository, as far as Ploeg knows their branches. */
export function sameDestination(one: FactsPullRequest, other: FactsPullRequest): boolean {
  return (['forge', 'owner', 'repo'] as const).every(key => one[key].toLowerCase() === other[key].toLowerCase()) && (!one.baseBranch || !other.baseBranch || one.baseBranch === other.baseBranch);
}

/** The other open pull requests to the same branch that change one of the same code files, with those files. A shared test or document says nothing. */
export function changesBeside(pullRequest: FactsPullRequest, waiting: readonly WaitingChange[], rules: PathRules): ChangeBeside[] {
  const mine = new Set(codePaths(changedFiles(pullRequest) ?? [], rules));
  return waiting.flatMap(({ pullRequest: other, ...change }) => {
    const same = other.state === 'open' && other.number !== pullRequest.number && sameDestination(pullRequest, other) ? codePaths(changedFiles(other) ?? [], rules).filter(path => mine.has(path)) : [];
    return same.length ? [{ change, same }] : [];
  });
}
