import { decimal, formatLocale } from './format.js';

/** An amount in whole euros, as the reader writes it. */
export const amount = cents => new Intl.NumberFormat(formatLocale() === 'nl' ? 'nl-NL' : undefined, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(cents / 100);

/** Hours as an estimate shows them, with a decimal only for small ones. */
export const hoursText = hours => `${decimal(hours, hours < 10 ? 1 : 0)} h`;
