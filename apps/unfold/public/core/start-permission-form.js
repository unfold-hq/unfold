import { amountText, money, namedDate, parseAmount } from './format.js';
import { language } from './language.js';
import { startPermissionLimits, startPermissionText, utcDay } from './start-permission.js';

const day = value => namedDate(`${value}T12:00:00`);

/**
 * Whether the person hears about work their AI clients start: `yes` when a channel sends them notices about it, `no`
 * when they could turn that on, and null when this Unfold sends none or it is not known.
 * @param {object|null} notices `GET /api/me/notifications`.
 * @returns {'yes'|'no'|null}
 */
export function hearsBack(notices) {
  if (!notices || notices.demo) return null;
  const available = (notices.channels ?? []).filter(channel => channel.available).map(channel => channel.id);
  if (!available.length) return null;
  const { channels = [], handedOff } = notices.preferences ?? {};
  return handedOff !== false && channels.some(channel => available.includes(channel)) ? 'yes' : 'no';
}

/**
 * What the form starts with: what the person allows now, or a careful first offer.
 * @param {object | undefined} permission
 * @param {number | null} projectBudget What the project sets for one attempt.
 * @param {number} now
 * @returns {{ perDay: string, budget: string, until: string }}
 */
export function permissionValues(permission, projectBudget, now) {
  if (permission) return { perDay: String(permission.perDay), budget: amountText(permission.budgetUsd), until: permission.until };
  return { perDay: String(startPermissionLimits.offeredPerDay), budget: projectBudget === null ? '' : amountText(projectBudget), until: utcDay(now, startPermissionLimits.offeredDays) };
}

/** The fields of the form that cannot be saved, each with what is wrong. */
export function permissionProblems({ perDay, budget, until }, now) {
  const problems = {};
  const jobs = Number(perDay);
  if (!perDay.trim() || !Number.isInteger(jobs) || jobs < 1 || jobs > startPermissionLimits.perDay) problems['permission-per-day'] = `Write a whole number from 1 to ${startPermissionLimits.perDay}.`;
  const amount = parseAmount(budget);
  if (!(amount >= 0.01) || amount > startPermissionLimits.budgetUsd) problems['permission-budget'] = `Write an amount of at most ${money(startPermissionLimits.budgetUsd)}, such as 5.00.`;
  const [first, last] = [utcDay(now), utcDay(now, startPermissionLimits.days)];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < first || until > last) problems['permission-until'] = `Choose a day from ${day(first)} to ${day(last)}.`;
  return problems;
}

/** The body the form is saved with, with the exact text the person read in `statement`. */
export function permissionBody(values, offer) {
  const limits = { perDay: Number(values.perDay), budgetUsd: parseAmount(values.budget), until: values.until };
  return { ...limits, statement: startPermissionText({ ...offer, ...limits }, language) };
}
