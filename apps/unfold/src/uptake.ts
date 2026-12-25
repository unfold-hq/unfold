import { economicsWindows, type EconomicsWindow } from './delivery-economics.ts';
import { defaultTenant } from './insight.ts';
import { triggers } from './notify/triggers.ts';
import type { ProductEventTally } from './store.ts';

/** The fewest people a count about people may cover, so nobody can be picked out of it (RFC-0001). */
export const smallestGroup = 5;
const mostAsked = 5;

/** One moment people get notices about: how many arrived and how many were opened. */
export type NoticeMoment = { trigger: string; label: string; sent: number; opened: number };
/**
 * `GET /api/insight/uptake`: whether people use what Unfold offers them, as counts without names. `notices` is `none`
 * when none arrived and `few` when they reached fewer people than {@link smallestGroup}, without any count.
 */
export type Uptake = {
  window: EconomicsWindow; since: string; smallestGroup: number;
  notices: { state: 'none' | 'few' } | { state: 'counted'; sent: number; opened: number; moments: NoticeMoment[] };
  help: { opened: number; people: number | null; unanswered: number; asked: { guide: string; count: number }[] };
  practice: { started: number; finished: number };
};

type Tallies = { tallyProductEvents(tenantId: string, names: readonly string[], since: string): ProductEventTally[]; countEventActors(tenantId: string, name: string, since: string): number };

const counted = ['notice.sent', 'notice.opened', 'help.opened', 'help.answered', 'help.missed', 'practice.started', 'practice.finished'] as const;

function noticesOf(store: Tallies, since: string, of: (name: typeof counted[number]) => ProductEventTally[]): Uptake['notices'] {
  const people = store.countEventActors(defaultTenant, 'notice.sent', since);
  if (people === 0) return { state: 'none' };
  if (people < smallestGroup) return { state: 'few' };
  const opened = new Map(of('notice.opened').map(row => [row.subject, row.occasions]));
  const sent = new Map(of('notice.sent').map(row => [row.subject, row.count]));
  const moments = triggers.flatMap(({ id, label }) => {
    const arrived = sent.get(id) ?? 0;
    return arrived ? [{ trigger: id, label, sent: arrived, opened: Math.min(arrived, opened.get(id) ?? 0) }] : [];
  });
  const total = (key: 'sent' | 'opened') => moments.reduce((sum, moment) => sum + moment[key], 0);
  return { state: 'counted', sent: total('sent'), opened: total('opened'), moments };
}

/** Counts what people did with Help, the practice round and their notices in the window that ends at `now`. */
export function readUptake(store: Tallies, window: EconomicsWindow, now: number): Uptake {
  const since = new Date(now - economicsWindows[window]).toISOString();
  const rows = store.tallyProductEvents(defaultTenant, counted, since);
  const of = (name: typeof counted[number]) => rows.filter(row => row.name === name);
  const total = (name: typeof counted[number]) => of(name).reduce((sum, row) => sum + row.count, 0);
  const people = store.countEventActors(defaultTenant, 'help.opened', since);
  return {
    window, since, smallestGroup,
    notices: noticesOf(store, since, of),
    help: {
      opened: total('help.opened'), people: people < smallestGroup ? null : people, unanswered: total('help.missed'),
      asked: of('help.answered').filter(row => row.subject).sort((a, b) => b.count - a.count || a.subject.localeCompare(b.subject)).slice(0, mostAsked).map(row => ({ guide: row.subject, count: row.count })),
    },
    practice: { started: total('practice.started'), finished: total('practice.finished') },
  };
}
