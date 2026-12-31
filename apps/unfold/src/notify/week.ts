import { compactDuration, listed } from '../../public/core/format.js';
import type { DeliveryPace, OwnWorkFigures } from '../delivery-economics.ts';
import { morningOf } from './mornings.ts';
import { routed, type NotificationMessage } from './triggers.ts';

/** What the past seven days brought in the Teams a person reads, and what waits for a person now. */
export type WeekReading = { merged: number; undone: number; more: boolean; pace: DeliveryPace; ownWork: Pick<OwnWorkFigures, 'merged' | 'working'>; awaitingReview: number; needsHuman: number; stopped: number };

const mondayMorning = 8;

/**
 * The date of this Monday (`2026-12-21`) in `timeZone` once it is eight in the morning there, and null on every other
 * moment of the week: a summary that could not leave on Monday is not sent on Tuesday.
 */
export function weekDue(at: number, timeZone: string): string | null {
  const morning = morningOf(at, timeZone, mondayMorning);
  return morning?.weekday === 'Mon' ? morning.date : null;
}

const pieces = (n: number) => n === 1 ? '1 piece of work was' : `${n} pieces of work were`;

function pace({ workItems, agentSeconds, personSeconds }: DeliveryPace): string {
  if (!workItems) return '';
  const waited = (personSeconds ?? 0) < 60 ? 'it hardly waited for a person' : `it waited ${compactDuration(personSeconds)} for a person`;
  return `${workItems === 1 ? 'Agents worked' : 'Typically agents worked'} ${compactDuration(agentSeconds)} on ${workItems === 1 ? 'it' : 'one'} and ${waited}.`;
}

function undoing({ merged, undone }: WeekReading): string {
  if (!undone) return '';
  return `${merged === 1 ? 'It' : `${undone} of them`} ${undone === 1 ? 'was' : 'were'} undone later.`;
}

function byPeople({ merged, ownWork: { merged: own } }: WeekReading): string {
  return own ? `People finished ${own}${merged ? ' more' : ''} themselves.` : '';
}

function waiting({ awaitingReview, needsHuman, stopped, ownWork }: WeekReading): string {
  const undecided = Math.max(0, needsHuman - ownWork.working);
  const waits = [awaitingReview ? `${awaitingReview} for a review` : '', undecided ? `${undecided} for an answer or a decision` : '', stopped ? `${stopped} because agents kept failing` : ''].filter(Boolean);
  return waits.length ? `Waiting now: ${listed(waits)}.` : 'Nothing waits for a person now.';
}

/**
 * The Monday notice for someone who plans or pays for the work and seldom opens Unfold: what was merged, whether it
 * waited for agents or for people, and what waits now. It names no amount, as no notice does, and opens Insights,
 * which has them. Null after a week in which nothing was merged and nothing waits.
 */
export function weekMessage(reading: WeekReading, monday: string, baseUrl?: string): NotificationMessage | null {
  if (!reading.merged && !reading.ownWork.merged && !reading.awaitingReview && !reading.needsHuman && !reading.stopped) return null;
  const merged = reading.merged || reading.ownWork.merged;
  const title = merged ? `${reading.more ? 'At least ' : ''}${pieces(merged)} merged in the past week` : 'Nothing was merged in the past week';
  return { trigger: 'week', title, body: [undoing(reading), pace(reading.pace), byPeople(reading), waiting(reading)].filter(Boolean).join(' '), ...routed(baseUrl, 'insights'), tag: `week-${monday}` };
}
