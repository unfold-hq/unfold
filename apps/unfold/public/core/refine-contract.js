import { scopeText } from './refine-proposal.js';

const daysInMonth = 30.4375;

/** Whole months the work takes, rounded up, because a contract counts in months. Null without any time. */
export function monthsOf({ weeks, startOn, endsOn }) {
  if (!startOn || !endsOn) return weeks ? Math.ceil(weeks * 7 / daysInMonth) : null;
  const [[fromYear, fromMonth, fromDay], [toYear, toMonth, toDay]] = [startOn, endsOn].map(date => date.split('-').map(Number));
  return Math.max(1, (toYear - fromYear) * 12 + toMonth - fromMonth + (toDay > fromDay ? 1 : 0));
}

/** What the contract system may ask for, by the name it has between braces in the address. */
export function contractValues({ language }, { offer, contract: { terms } }, page) {
  const written = value => value === null || value === undefined ? '' : String(value);
  return { client: offer.client, name: offer.name, amount: (terms.amountCents / 100).toFixed(2), months: written(monthsOf(terms)), weeks: written(terms.weeks), start: written(terms.startOn), end: written(terms.endsOn), link: page, scope: scopeText(offer, language) };
}

/** The address of a new contract with every value filled in. */
export const contractAddress = (address, values) => address.replace(/\{([a-z]+)\}/g, (_, name) => encodeURIComponent((values[name] ?? '').toWellFormed()));

/** Whether a contract opens without the text of the work, so that somebody has to paste it. */
export const opensWithoutText = place => Boolean(place) && !place.address.includes('{scope}');
