/** Where a queued Work Item stands among the work its Team starts next. `ahead` names what starts before it, as far as the reader may see it, so it can hold fewer than `place - 1` entries. */
export type QueuePlace = { place: number; ahead: { workItemId: string; title: string }[] };

type Item = { id: string; title: string; state: string; priority: number; createdAt: string; nextEligibleAt?: string | null; waitingFor?: readonly unknown[] | null };
type PendingRun = { id: string; workItemId: string; role: string };
type Contender = { item: Item; run: PendingRun | undefined };

const namedAhead = 3;
const byRunId = (a: PendingRun, b: PendingRun) => BigInt(a.id) < BigInt(b.id) ? -1 : 1;

function oldestFirst(a: Contender, b: Contender): number {
  if (a.run && b.run) return byRunId(a.run, b.run);
  return a.item.createdAt.localeCompare(b.item.createdAt) || (BigInt(a.item.id) < BigInt(b.item.id) ? -1 : 1);
}

/**
 * The place of every queued Work Item of one Team that a free worker could take now, in the order Ploeg's claim takes
 * work: the highest tracker priority first, then the oldest pending Run, or the oldest task where no Run waits yet.
 * Work Items whose next Runs belong to different Roles never wait for each other. One that waits for another task or
 * for a later retry has no place.
 */
export function queuePlaces(items: readonly Item[], pending: readonly PendingRun[], now: number, visible: (id: string) => boolean = () => true): Map<string, QueuePlace> {
  const contenders = items.filter(item => !item.waitingFor?.length && !(item.nextEligibleAt && Date.parse(item.nextEligibleAt) > now))
    .map(item => ({ item, run: pending.filter(run => run.workItemId === item.id).sort(byRunId)[0] }))
    .filter(({ item, run }) => run || item.state === 'queued');
  const places = new Map<string, QueuePlace>();
  for (const role of new Set(contenders.map(({ run }) => run?.role))) {
    const inOrder = contenders.filter(({ run }) => run?.role === role).sort((a, b) => b.item.priority - a.item.priority || oldestFirst(a, b));
    inOrder.forEach(({ item }, index) => {
      if (item.state !== 'queued') return;
      const ahead = inOrder.slice(0, index).filter(entry => visible(entry.item.id)).slice(0, namedAhead).map(entry => ({ workItemId: entry.item.id, title: entry.item.title }));
      places.set(item.id, { place: index + 1, ahead });
    });
  }
  return places;
}
