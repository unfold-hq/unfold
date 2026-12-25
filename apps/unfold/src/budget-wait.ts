import type { TeamSpendCap } from './hand-off-spend.ts';

/** A Team's spend cap while it keeps the Team's next Run from starting, with what that Run sets aside. */
export type BudgetWait = TeamSpendCap & { neededUsd: number };

type AuditEvent = { at: string; action: string; workItemId?: string; detail: Record<string, unknown> };

const refusedAction = 'team.spend_capped';
const refusedAmount = /\bthe Run would hold (\d+(?:\.\d+)?) USD\b/;
const halfCent = 0.005;
const dayMs = 86_400_000;

function periodStart(cap: TeamSpendCap): number {
  const end = new Date(cap.periodEnd);
  if (cap.period === 'month') return Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1);
  return end.getTime() - (cap.period === 'week' ? 7 : 1) * dayMs;
}

/**
 * What a Team's next Run waits for when Ploeg refused to start one over the Team's spend cap this period (Ploeg
 * ADR-0162), and null when the cap holds nothing back now. Ploeg records the refusal, newest first in `events`, once per
 * Run and period; the cap's own figures say whether it still stands, because a raised cap or a released hold ends it
 * without a new event. The Roles of a Team set aside different amounts, so the Work Item's own refusal counts before that
 * of another. Ploeg's operator API gives the amount only inside the refusal's sentence, rounded to cents, so a sentence
 * Unfold does not know reads as no refusal.
 */
export function budgetWait(cap: TeamSpendCap | null | undefined, events: AuditEvent[], workItemId?: string): BudgetWait | null {
  if (!cap || !hasSpend(cap)) return null;
  const refusals = events.filter(entry => entry.action === refusedAction && Date.parse(entry.at) >= periodStart(cap));
  const refusal = refusals.find(entry => entry.workItemId === workItemId) ?? refusals[0];
  const neededUsd = Number(refusedAmount.exec(String(refusal?.detail.reason ?? ''))?.[1]);
  return neededUsd - cap.remainingUsd > halfCent ? { ...cap, neededUsd } : null;
}

/** Whether a cap has any spend against it, so a reader asks for its refusals only when it can have refused. */
export function hasSpend(cap: TeamSpendCap | null | undefined): cap is TeamSpendCap { return Boolean(cap && cap.remainingUsd < cap.usd); }
