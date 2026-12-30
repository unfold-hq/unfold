import { decimal, formatLocale, hourSign } from './format.js';

/** An amount in whole euros, as the reader writes it. */
export const amount = cents => new Intl.NumberFormat(formatLocale() === 'nl' ? 'nl-NL' : undefined, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(cents / 100);

/** Hours as an estimate shows them, with a decimal only for small ones. */
export const hoursText = hours => `${decimal(hours, hours < 10 ? 1 : 0)} ${hourSign}`;

/** An amount or a number of hours as somebody typed it, also with a decimal comma or thousands points. Null when empty, NaN when it is no number. */
export function typedNumber(text) {
  const plain = String(text ?? '').replace(/[€\s]/g, '');
  if (!plain) return null;
  const mark = /[.,](?=\d{1,2}$)/.exec(plain);
  const [whole, part = ''] = mark ? [plain.slice(0, mark.index), plain.slice(mark.index + 1)] : [plain];
  return /^\d{1,3}(?:[.,]?\d{3})*$|^\d+$/.test(whole) ? Number(`${whole.replace(/[.,]/g, '')}.${part || 0}`) : Number.NaN;
}
