import { capAmount, capLeft, capResets } from './spend-cap.js';
import { money } from './format.js';
import { administrator, anAdministrator } from './administrators.js';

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
  if (needsHigherCap(item)) return `${limit}, but ${needs}. It cannot start until ${administrator()} raises the spend cap.`;
  if (heldPastReset(wait)) return `${limit} and ${needs}, but Runs and sessions that are still open keep ${money(capAmount(wait.heldUsd))} of it set aside, also after the reset at ${capResets(wait.periodEnd)}. It starts when enough of those end.`;
  const sooner = wait.heldUsd > 0 ? ', or sooner when a Run that works now costs less than it set aside' : '';
  return `${limit}. ${money(capLeft(wait.remainingUsd))} is left and ${needs}. It starts when the budget resets at ${capResets(wait.periodEnd)}${sooner}.`;
}

/** Whether one Run sets aside more than the whole spend cap, so that no reset ever starts the work. */
export function needsHigherCap(item) {
  const wait = budgetWaitOf(item);
  return wait !== null && wait.neededUsd > wait.usd;
}

const heldPastReset = wait => wait.heldUsd > 0 && wait.heldUsd + wait.neededUsd > wait.usd;

/** What a person can do about work that waits for its Team's budget; empty when no budget holds it back. */
export function budgetAdvice(item) {
  const wait = budgetWaitOf(item);
  if (!wait) return '';
  if (needsHigherCap(item)) return `Ask ${administrator()} to raise the Team’s spend cap (spendCap) in Ploeg’s settings.`;
  return heldPastReset(wait) ? `End the sessions of this Team that nobody needs any more. ${anAdministrator()} can also raise the Team’s spend cap (spendCap) in Ploeg’s settings.` : `Nothing is needed if this can wait. To start it sooner, ${administrator()} raises the Team’s spend cap (spendCap) in Ploeg’s settings.`;
}
