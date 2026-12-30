import { money } from './format.js';
import { capAmount, capLeft, capResets } from './spend-amounts.js';

export * from './spend-amounts.js';

const isAmount = value => typeof value === 'number' && Number.isFinite(value);
const periodWords = { day: 'today', week: 'this week', month: 'this month', year: 'this year' };
const thisPeriod = period => periodWords[period] ?? `this ${period}`;
const isCap = cap => Boolean(cap) && typeof cap === 'object' && isAmount(cap.usd) && isAmount(cap.remainingUsd) && typeof cap.period === 'string' && typeof cap.periodEnd === 'string';

/**
 * The spend-limit line of a Team where a person hands it a task, from Ploeg's `spendCap` (Ploeg ADR-0162) and nothing
 * else: what is left of the cap this period and when it resets, that Ploeg reports no cap (`null`), that the limit is
 * not known (`undefined` or a shape Unfold does not know), or that this is the demo.
 * @param {object|null|undefined} cap A team's `spendCap` from `GET /api/task-sources/:source/tasks/:id/ploeg`.
 * @param {{ demo?: boolean }} [options]
 * @returns {string}
 */
export function spendCapLine(cap, { demo = false } = {}) {
  if (demo) return 'Demo · no Run starts and no money is spent';
  if (cap === null) return 'No spend limit: Ploeg reports no cap for this Team';
  if (!isCap(cap)) return 'Spend limit not known: Ploeg did not report one for this Team';
  return `${money(capLeft(cap.remainingUsd))} of ${money(capAmount(cap.usd))} left ${thisPeriod(cap.period)} (UTC), resets ${capResets(cap.periodEnd)}`;
}

/**
 * The few words a Team's line shows for its spend cap, such as `US$ 12,34 left`: '' when the limit is not known or in
 * the demo, because `spendCapLine` says why.
 * @param {object|null|undefined} cap
 * @param {{ demo?: boolean }} [options]
 * @returns {string}
 */
export function spendCapShort(cap, { demo = false } = {}) {
  if (demo) return '';
  if (cap === null) return 'no spend cap';
  return isCap(cap) ? `${money(capLeft(cap.remainingUsd))} left` : '';
}
