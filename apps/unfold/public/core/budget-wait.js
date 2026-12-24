import { capAmount, capLeft, capResets } from './spend-cap.js';
import { money } from './format.js';

/**
 * The Team spend cap that keeps a waiting Work Item's next Run from starting, as Unfold's server read it from Ploeg, or
 * null. Ploeg starts no Run that would take the Team over its cap, however many workers are free (Ploeg ADR-0162).
 * @param {{ state?: string, budgetWait?: object | null } | null | undefined} item
 * @returns {{ usd: number, period: 'day' | 'week' | 'month', periodEnd: string, remainingUsd: number, heldUsd?: number, neededUsd: number } | null}
 */
export function budgetWaitOf(item) {
  return (item?.state === 'queued' || item?.state === 'leased') && item.budgetWait ? item.budgetWait : null;
}

/** Says which budget is used up and when the work starts again; empty when no budget holds it back. */
export function budgetSentence(item) {
  const wait = budgetWaitOf(item);
  if (!wait) return '';
  const limit = `The Team may spend ${money(capAmount(wait.usd))} a ${wait.period}`;
  const needs = `the next Run sets aside ${money(capAmount(wait.neededUsd))}`;
  if (neverFits(wait)) return `${limit}, but ${needs}. It cannot start until an administrator raises the spend cap.`;
  const sooner = wait.heldUsd > 0 ? ', or sooner when a Run that works now costs less than it set aside' : '';
  return `${limit}. ${money(capLeft(wait.remainingUsd))} is left and ${needs}. It starts when the budget resets at ${capResets(wait.periodEnd)}${sooner}.`;
}

const neverFits = wait => wait.neededUsd > wait.usd;

/** What a person can do about work that waits for its Team's budget; empty when no budget holds it back. */
export function budgetAdvice(item) {
  const wait = budgetWaitOf(item);
  if (!wait) return '';
  return neverFits(wait) ? 'Ask an administrator to raise the Team’s spend cap (spendCap) in Ploeg’s settings.' : 'Nothing is needed if this can wait. To start it sooner, an administrator raises the Team’s spend cap (spendCap) in Ploeg’s settings.';
}
