import type { PloegBindResult } from './ploeg-connection-api.ts';
import { PloegOperatorRefusal } from './ploeg.ts';

/** The states Ploeg tells a tracker, each with the names a List usually gives that status, the most usual first. Ploeg says done when a pull request merges, so a List that tells merged from done gets merged. */
const usualNames = Object.freeze({
  active: ['in progress', 'doing'],
  awaiting_review: ['in review', 'review', 'for review'],
  needs_human: ['blocked', 'on hold'],
  done: ['merged', 'complete', 'done'],
});

type TrackerState = keyof typeof usualNames;
/** The status a List's tasks move to in each state Ploeg tells a tracker. A state without one leaves the task's status alone. */
export type ListStatuses = Partial<Record<TrackerState, string>>;

const absentNames = (text: string): Set<string> => new Set([...text.matchAll(/"([^"]+)"/g)].map(found => found[1]!.toLowerCase()));

/**
 * Finds the statuses of a List that mean in progress, in review, blocked and done, and the dry run that accepts them.
 * Ploeg does not tell Unfold which statuses a List has, but its dry run names the ones the List lacks, so each round
 * drops those and tries the next usual name. A Ploeg that does not take a status for work in progress yet is asked
 * again without one.
 */
export async function matchListStatuses(dryRun: (statuses: ListStatuses) => Promise<PloegBindResult>): Promise<{ statuses: ListStatuses; dry: PloegBindResult }> {
  let left = Object.entries(usualNames).map(([state, names]) => ({ state: state as TrackerState, names: [...names] }));
  for (;;) {
    const statuses: ListStatuses = Object.fromEntries(left.map(({ state, names }) => [state, names[0]]));
    let dry: PloegBindResult;
    try { dry = await dryRun(statuses); }
    catch (error) {
      if (!(error instanceof PloegOperatorRefusal && error.status === 400 && statuses.active)) throw error;
      left = left.filter(entry => entry.state !== 'active');
      continue;
    }
    const refused = dry.checks.find(check => check.id === 'statuses_exist' && check.status === 'problem');
    if (!refused) return { statuses, dry };
    const absent = absentNames(refused.text);
    left = left.some(({ names }) => absent.has(names[0]!))
      ? left.map(({ state, names }) => ({ state, names: absent.has(names[0]!) ? names.slice(1) : names })).filter(({ names }) => names.length)
      : [];
  }
}
