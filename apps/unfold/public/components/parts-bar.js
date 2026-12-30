import { escape } from '../core/dom.js';
import { attr } from './markup.js';

const round = value => Math.round(value * 100) / 100;

/**
 * What one amount is made of: one bar, dark where it is certain and lighter where it is less so, with every part
 * written out below it. Up to four parts, in the order given.
 * @param {{ label: string, value: number, text: string }[]} parts `text` is the written amount. Parts without a value are left out.
 * @param {{ label?: string }} [options] Accessible name of the list.
 * @returns {string}
 */
export function partsBar(parts = [], { label } = {}) {
  const shown = parts.map((part, index) => ({ ...part, shade: index + 1 })).filter(({ value }) => value > 0);
  const whole = shown.reduce((sum, { value }) => sum + value, 0);
  if (!whole) return '';
  let from = 0;
  const bars = shown.map(({ value, shade }) => { const width = value / whole * 100, bar = `<rect data-shade="${shade}" x="${round(from)}" width="${round(Math.max(0, width - 0.4))}" height="6"/>`; from += width; return bar; }).join('');
  return `<div class="parts-bar"><svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true" focusable="false">${bars}</svg><ul${attr('aria-label', label)}>${shown.map(part => `<li><span class="parts-bar-key" data-shade="${part.shade}" aria-hidden="true"></span><span>${escape(part.label)}</span><span class="parts-bar-value">${escape(part.text)}</span></li>`).join('')}</ul></div>`;
}
