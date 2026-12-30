/** Another open pull request that changes a file this one changes too, as merging the two on trial showed. `conflicts` holds the files that need a choice when both go in; empty means that they fit in either order. */
export type PullRequestBeside = { number: number; url: string; head: string; shared: string[]; conflicts: string[]; goesFirst: boolean };
/** How a pull request fits beside the others that were open when an agent delivered `headSha` (Ploeg ADR-0226). `untried` counts those nothing is known of, and `asked` names those it conflicted with first, for which its agent got a further turn. */
export type PullRequestFit = { headSha: string; checkedAt: string; untried: number; beside: PullRequestBeside[]; asked?: number[] };
/** A pull request at its newest commit, with what Ploeg found out about it. */
export type FittedPullRequest = { number: number; headSha: string | null; fit?: PullRequestFit | null };
/** Where a pull request stands to another one: they fit in either order, it goes in `after` the other or `before` it, or nobody knows. */
export type MergeOrder = 'fits' | 'after' | 'before' | 'unknown';
export type Standing = { order: MergeOrder; conflicts: string[] };

const nothingKnown: Standing = Object.freeze({ order: 'unknown', conflicts: [] });

/** What Ploeg found out about a pull request, as long as that is about its newest commit. */
export const fitNow = ({ headSha, fit }: Pick<FittedPullRequest, 'headSha' | 'fit'>): PullRequestFit | null => fit && fit.headSha === headSha ? fit : null;

function trial(one: FittedPullRequest, other: FittedPullRequest): { at: number; beside: PullRequestBeside } | null {
  const fit = fitNow(one);
  const beside = fit?.beside.find(entry => entry.number === other.number && entry.head === other.headSha);
  return fit && beside ? { at: Date.parse(fit.checkedAt), beside } : null;
}

const standingOf = ({ conflicts }: PullRequestBeside, order: MergeOrder): Standing => conflicts.length ? { order, conflicts } : { order: 'fits', conflicts: [] };

/** Where `mine` stands to `other`. Ploeg records a trial on the pull request that was delivered last, so both are read and the newest trial of these two commits decides. */
export function standing(mine: FittedPullRequest, other: FittedPullRequest): Standing {
  const own = trial(mine, other), theirs = trial(other, mine);
  if (own && (!theirs || own.at >= theirs.at)) return standingOf(own.beside, own.beside.goesFirst ? 'after' : 'before');
  return theirs ? standingOf(theirs.beside, theirs.beside.goesFirst ? 'before' : 'after') : nothingKnown;
}
