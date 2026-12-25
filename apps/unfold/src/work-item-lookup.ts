import { branchCandidates, markedId, taskCandidate, type ResolvedReference, type ResolveTasks } from './linked-references.ts';
import type { PloegItem, PloegTrackerItems } from './ploeg.ts';
import { taskProviders, type TaskCandidate } from './task-providers/index.ts';
import type { User } from './types.ts';

/** The longest reference a person can look up, and the most tracker tasks one reference may name. */
export const lookupLimits = { reference: 500, tasks: 5 } as const;

/** The fields of a Work Item that a search result shows. */
export type FoundWorkItem = Pick<PloegItem, 'id' | 'title' | 'team' | 'state' | 'provider' | 'externalId' | 'url' | 'updatedAt'> & { pullRequestUrl: string };

/**
 * The tracker tasks a person may mean with `text`: the link of a task with whatever query it was copied with, a key
 * such as `OPS-12` in any case, a native id with or without the tracker's mark, or a branch that carries one. Empty for
 * anything with a space in it and for ordinary words.
 */
export function lookupCandidates(text: string): TaskCandidate[] {
  const typed = text.trim();
  if (!typed || typed.length > lookupLimits.reference || /\s/.test(typed)) return [];
  if (/^https?:\/\//i.test(typed)) {
    if (!URL.canParse(typed)) return [];
    const { origin, pathname } = new URL(typed);
    const candidate = taskCandidate(`${origin}${pathname}`);
    return candidate ? [candidate] : [];
  }
  if (/^[0-9a-z]{6,12}$/.test(typed) && markedId(typed)) return [{ kind: 'mark', id: typed }];
  const candidate = taskCandidate(typed) ?? taskCandidate(typed.toUpperCase());
  return candidate ? [candidate] : branchCandidates(typed);
}

const named = (candidate: TaskCandidate): ResolvedReference[] => taskProviders().flatMap(adapter => {
  const externalId = adapter.ploegTaskId?.(candidate);
  return externalId ? [{ provider: adapter.name, externalId }] : [];
});

function hostOf(address: string): string | undefined { return URL.canParse(address) ? new URL(address).host.toLowerCase() : undefined; }

/** Whether a Work Item can come from the address a candidate names. Two trackers can hold a task with the same number. */
function fromSameHost(candidate: TaskCandidate, item: PloegItem): boolean {
  const host = hostOf(item.url);
  return !('host' in candidate) || !candidate.host || !host || candidate.host === host;
}

/**
 * The Work Items Ploeg made from the tracker task a person names, in the Teams that person may see. A native id needs
 * no tracker; a key only the tracker knows, such as a ClickUp custom task id, is looked up in the person's own task sources.
 */
export async function findWorkItems(user: User, text: string, sources: { trackerItems: (user: User, provider: string, externalId: string) => Promise<PloegTrackerItems>; resolve: ResolveTasks }): Promise<FoundWorkItem[]> {
  const found = new Map<string, FoundWorkItem>();
  for (const candidate of lookupCandidates(text)) {
    const direct = named(candidate);
    const tasks = direct.length ? direct : await sources.resolve(user, [candidate]);
    for (const { provider, externalId } of tasks.slice(0, lookupLimits.tasks)) {
      const { items } = await sources.trackerItems(user, provider, externalId);
      for (const item of items) if (fromSameHost(candidate, item)) found.set(item.id, { id: item.id, title: item.title, team: item.team, state: item.state, provider: item.provider, externalId: item.externalId, url: item.url, updatedAt: item.updatedAt, pullRequestUrl: item.pullRequest?.url ?? '' });
    }
  }
  return [...found.values()].sort((a, b) => Number(BigInt(b.id) - BigInt(a.id)));
}
