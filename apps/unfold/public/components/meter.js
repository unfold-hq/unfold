import * as format from '../core/format.js';
import { escape } from '../core/dom.js';
import { present } from './markup.js';

const amount = value => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : null;
const round2 = value => Math.round(value * 100) / 100;
const moneyText = value => format.money(value);

/**
 * A budget meter: settled spend (solid) and held spend (lighter) against the authorized amount, drawn with SVG
 * attributes only. Unknown settled spend renders a hatched bar that reads "Not reported", never zero. `demo` reads
 * "Demo · no model calls" and draws no spend. Spend over the authorization turns the bar to the danger tone.
 * @param {object} options
 * @param {number|null} [options.settled] US dollars settled; null or undefined is unknown.
 * @param {number|null} [options.reserved] US dollars held for running work.
 * @param {number|null} [options.authorized] US dollars authorized.
 * @param {boolean} [options.demo]
 * @param {string} [options.label] Caption before the amount; defaults to "Spend". Pass '' for none.
 * @param {'sm'|'md'|'lg'} [options.size] `sm` leaves the percentage out of sight (it stays in the accessible
 *   value) and keeps only an over-budget amount at the end.
 * @param {boolean} [options.observed] The amount is observed so far rather than settled, for a running Run.
 * @returns {string}
 */
export function meter({ settled, reserved, authorized, demo = false, label = 'Spend', size, observed = false } = {}) {
  const spent = amount(settled);
  const held = amount(reserved) ?? 0;
  const budget = amount(authorized);
  const classes = `meter${size === 'sm' || size === 'lg' ? ` ${size}` : ''}`;
  const caption = present(label) ? `<span class="meter-caption">${escape(label)}</span> ` : '';
  const bar = rects => `<svg class="meter-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="meter-track" width="100" height="6"/>${rects}</svg>`;
  const budgetText = budget ? `of ${escape(moneyText(budget))}` : 'no budget reported';
  const small = size === 'sm';
  if (demo) {
    return `<div class="${classes}" data-demo><div class="meter-label"><span class="meter-text">${caption}<span class="meter-value">Demo · no model calls</span></span>${budget ? `<span class="meter-end">${escape(moneyText(budget))} authorized</span>` : ''}</div>${bar('')}</div>`;
  }
  if (spent === null) {
    return `<div class="${classes}" data-unknown><div class="meter-label"><span class="meter-text">${caption}<span class="meter-value">Not reported</span>${budget ? ` <span class="meter-of">${budgetText}</span>` : ''}</span></div>${bar('')}</div>`;
  }
  if (!budget) {
    return `<div class="${classes}" data-unknown="budget"><div class="meter-label"><span class="meter-text">${caption}<strong class="meter-value">${escape(moneyText(spent))}</strong></span><span class="meter-end">${budgetText}</span></div>${bar('')}</div>`;
  }
  const settledWidth = round2(Math.min(100, spent / budget * 100));
  const reservedWidth = round2(Math.max(0, Math.min(100 - settledWidth, held / budget * 100)));
  const over = spent > budget;
  const level = over ? 'over' : (spent + held) / budget >= 0.8 - 1e-9 ? 'warn' : '';
  const reservedText = held > 0 ? `, ${moneyText(held)} held` : '';
  const valueText = `${moneyText(spent)} ${observed ? 'observed so far' : 'settled'} of ${moneyText(budget)} authorized${reservedText}${over ? `, ${moneyText(round2(spent - budget))} over budget` : ''}`;
  const end = over ? `${escape(moneyText(round2(spent - budget)))} over` : small ? '' : `${Math.round(spent / budget * 100)}%`;
  const rects = `${settledWidth > 0 ? `<rect class="meter-settled" width="${settledWidth}" height="6"/>` : ''}${reservedWidth > 0 ? `<rect class="meter-reserved" x="${settledWidth}" width="${reservedWidth}" height="6"/>` : ''}`;
  return `<div class="${classes}"${level ? ` data-level="${level}"` : ''} role="meter" aria-label="${escape(present(label) ? label : 'Spend')}" aria-valuemin="0" aria-valuemax="${budget}" aria-valuenow="${Math.min(spent, budget)}" aria-valuetext="${escape(valueText)}"><div class="meter-label"><span class="meter-text">${caption}<strong class="meter-value">${escape(moneyText(spent))}</strong> <span class="meter-of">of ${escape(moneyText(budget))}${held > 0 ? ` · ${escape(moneyText(held))} held` : ''}</span></span>${end ? `<span class="meter-end">${end}</span>` : ''}</div>${bar(rects)}</div>`;
}
