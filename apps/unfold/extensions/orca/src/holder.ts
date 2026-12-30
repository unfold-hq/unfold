import { ownWorkOf } from '../shared/public/core/own-work.js';
import { workItemState } from '../shared/public/core/states.js';
import { toneOf } from './board.ts';
import type { WorkHolder } from './contract.ts';

type Json = Record<string, any>;
/** The Work Items the last look at Unfold found, and the person who looks, to say who has a ticket or a piece of work. */
export type Standing = { items: Json[]; viewer: string };

/** Who has a Work Item: the person themselves, a colleague or the agents. */
export function holderOf(item: Json, viewer: string): WorkHolder {
  const own = ownWorkOf(item as never);
  const { label, tone } = workItemState(item.state);
  if (!own) return { by: 'agents', name: '', chip: label, tone: toneOf(tone) };
  const mine = own.mine || viewer !== '' && own.by === viewer;
  return { by: mine ? 'you' : 'person', name: mine ? '' : String(own.name ?? ''), chip: '', tone: 'neutral' };
}
