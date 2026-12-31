import { capAmount, capLeft, capResets } from '../public/core/spend-amounts.js';
const periods = ['day', 'week', 'month'];
const amount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
/**
 * Reads `spendCap` from one team of Ploeg's Teams read: the cap, null when Ploeg reports the Team has none, and
 * undefined when this Ploeg does not report it or reports it in a shape Unfold does not know.
 */
export function teamSpendCap(value) {
    if (value === null)
        return null;
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return undefined;
    const data = value;
    const usd = amount(data.usd);
    const remainingUsd = amount(data.remainingUsd);
    const period = periods.find(entry => entry === data.period);
    const periodEnd = typeof data.periodEnd === 'string' && Number.isFinite(Date.parse(data.periodEnd)) ? new Date(Date.parse(data.periodEnd)).toISOString() : undefined;
    if (usd === undefined || usd === 0 || remainingUsd === undefined || !period || !periodEnd)
        return undefined;
    const settledUsd = amount(data.settledUsd);
    const heldUsd = amount(data.heldUsd);
    return { usd, period, periodEnd, remainingUsd, ...(settledUsd === undefined ? {} : { settledUsd }), ...(heldUsd === undefined ? {} : { heldUsd }) };
}
/** An amount of US dollars as the confirmations of AI clients write it. */
export const dollars = (value) => `$${value.toFixed(2)}`;
const capSpend = (team, cap) => `Ploeg starts no Run for Team ${team} that would take its spend this ${cap.period} (UTC) over ${dollars(capAmount(cap.usd))}, and ${dollars(capLeft(cap.remainingUsd))} of that is left until ${capResets(cap.periodEnd)}.`;
/**
 * The spend sentence of `unfold_hand_off`'s confirmation, from figures Ploeg reported and nothing else. `cap` is the
 * offered Team's `spendCap`: what is left of it is rounded down, so the sentence never says more is left than Ploeg
 * reported. The pool of one Work Item comes from the Team's plan, which Ploeg reports only once the Work Item exists.
 */
export function handOffSpend(team, cap, demo) {
    if (demo)
        return 'This is the illustrative demo: no Run starts and no money is spent.';
    const unknown = `The spend limit for Team ${team} is not known until Ploeg picks this up.`;
    if (cap === undefined)
        return `Its Runs spend from Team ${team}'s budget. ${unknown}`;
    if (cap === null)
        return `Its Runs spend from Team ${team}'s budget, and Ploeg reports no spend cap for Team ${team}. What this task may spend is not known until Ploeg picks it up.`;
    return `Its Runs spend from Team ${team}'s budget: ${capSpend(team, cap)} What this task alone may spend is set by the Team's plan and is not known until Ploeg picks it up.`;
}
/**
 * The spend sentence of `unfold_start_work`'s confirmation. A project's budget bounds one attempt; without one the
 * Team's plan decides, so it says what {@link handOffSpend} says.
 */
export function startSpend(team, cap, budgetUsd, demo) {
    if (demo || budgetUsd === null)
        return handOffSpend(team, cap, demo);
    return `Its Runs spend from Team ${team}'s budget, at most ${dollars(budgetUsd)} for one attempt, as the project sets.${cap ? ` ${capSpend(team, cap)}` : ''}`;
}
