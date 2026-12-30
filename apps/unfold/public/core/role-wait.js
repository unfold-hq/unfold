import { time } from './format.js';

/**
 * The Runs of the same Team and Role that work now while a Work Item's next Run waits, as Unfold's server read
 * them from Ploeg, or null. A Team gives each Role its own workers, one unless its configuration says more.
 * @param {{ state?: string, roleWait?: { role: string, runs: { workItemId: string, title: string, startedAt: string | null }[] } | null } | null | undefined} item
 * @returns {{ role: string, runs: { workItemId: string, title: string, startedAt: string | null }[] } | null}
 */
export function roleWaitOf(item) {
  return (item?.state === 'leased' || item?.state === 'queued') && item.roleWait?.runs?.length ? item.roleWait : null;
}

const nameOf = run => run.title ? `“${run.title}”` : `Work Item ${run.workItemId}`;

/** What the Team's agents of the Role work on first, such as `“Fix the total” (since 04:18)`; `name` words one Run. */
export function busyWith(wait, name = nameOf) {
  const [first, ...more] = wait.runs;
  const since = first.startedAt ? ` (since ${time(first.startedAt)})` : '';
  return `${name(first)}${since}${more.length ? ` and ${more.length} other ${more.length === 1 ? 'task' : 'tasks'}` : ''}`;
}

/** Says which work keeps the Team's agent of a Role busy; empty when nothing known does. */
export function roleWaitSentence(item) {
  const wait = roleWaitOf(item);
  return wait ? `The Team’s ${wait.role} works on ${busyWith(wait)} first. Ploeg starts this by itself after that.` : '';
}
