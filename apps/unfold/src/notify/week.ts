import { compactDuration, listed } from '../../public/core/format.js';
import type { DeliveryPace } from '../delivery-economics.ts';
import { routed, type NotificationMessage } from './triggers.ts';

/** What the past seven days brought in the Teams a person reads, and what waits for a person now. */
export type WeekReading = { merged: number; more: boolean; pace: DeliveryPace; awaitingReview: number; needsHuman: number; stopped: number };

const mondayMorning = 8;

/**
 * The date of this Monday (`2026-12-21`) in `timeZone` once it is eight in the morning there, and null on every other
 * moment of the week: a summary that could not leave on Monday is not sent on Tuesday.
 */
export function weekDue(at: number, timeZone: string): string | null {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at)).map(part => [part.type, part.value]));
  return parts.weekday === 'Mon' && Number(parts.hour) >= mondayMorning ? `${parts.year}-${parts.month}-${parts.day}` : null;
}

const pieces = (n: number) => n === 1 ? '1 piece of work was' : `${n} pieces of work were`;

function pace({ workItems, agentSeconds, personSeconds }: DeliveryPace): string {
  if (!workItems) return '';
  const waited = (personSeconds ?? 0) < 60 ? 'it hardly waited for a person' : `it waited ${compactDuration(personSeconds)} for a person`;
  return `${workItems === 1 ? 'Agents worked' : 'Typically agents worked'} ${compactDuration(agentSeconds)} on ${workItems === 1 ? 'it' : 'one'} and ${waited}.`;
}

function waiting({ awaitingReview, needsHuman, stopped }: WeekReading): string {
  const waits = [awaitingReview ? `${awaitingReview} for a review` : '', needsHuman ? `${needsHuman} for an answer or a decision` : '', stopped ? `${stopped} because agents kept failing` : ''].filter(Boolean);
  return waits.length ? `Waiting now: ${listed(waits)}.` : 'Nothing waits for a person now.';
}

/**
 * The Monday notice for someone who plans or pays for the work and seldom opens Unfold: what was merged, whether it
 * waited for agents or for people, and what waits now. It names no amount, as no notice does, and opens Insights,
 * which has them. Null after a week in which nothing was merged and nothing waits.
 */
export function weekMessage(reading: WeekReading, monday: string, baseUrl?: string): NotificationMessage | null {
  if (!reading.merged && !reading.awaitingReview && !reading.needsHuman && !reading.stopped) return null;
  const title = reading.merged ? `${reading.more ? 'At least ' : ''}${pieces(reading.merged)} merged in the past week` : 'Nothing was merged in the past week';
  return { trigger: 'week', title, body: [pace(reading.pace), waiting(reading)].filter(Boolean).join(' '), ...routed(baseUrl, 'insights'), tag: `week-${monday}` };
}
