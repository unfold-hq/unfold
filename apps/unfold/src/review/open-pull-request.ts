import type { FactsPullRequest } from '../cards/facts.ts';

/** A Work Item's newest open pull request, or null when none is open. */
export function openPullRequest(pullRequests: readonly FactsPullRequest[]): FactsPullRequest | null {
  const open = pullRequests.filter(entry => entry.state === 'open');
  return open.sort((a, b) => (b.openedAt ?? b.firstSeenAt).localeCompare(a.openedAt ?? a.firstSeenAt) || b.number - a.number)[0] ?? null;
}
