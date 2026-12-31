import { createHash } from 'node:crypto';
import type { Offer } from './offer.ts';

/** Where the agency makes its contracts: what people call it, and the address that opens a new contract there. */
export type ContractPlace = { name: string; address: string };
/** What a contract says about this Refinement now. `work` changes as soon as the text that goes along would say something else. */
export type ContractTerms = { amountCents: number; weeks: number | null; startOn: string | null; endsOn: string | null; work: string };
/** The terms a contract was opened with. Unfold knows that somebody opened it, not whether anybody signed it. */
export type ContractMade = ContractTerms & { place: string; by: string; at: string };
/** What is no longer the same as when the contract was opened. */
export type ContractChange = 'amount' | 'time' | 'work';

/** What the browser fills in, each encoded. The text of the work only goes behind the #, because that part of an address never reaches a server or its log. */
export const contractBlanks = ['client', 'name', 'amount', 'months', 'weeks', 'start', 'end', 'link', 'scope'];
const blank = /\{([^{}]*)\}/g;
const longestAddress = 2000;
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

function filledIn(address: string, value: string): URL {
  try { return new URL(address.replace(blank, value)); } catch { throw new Error('The address must be complete, such as https://contracts.example.com/new?client={client}'); }
}

/** Reads the address of a new contract. It throws when the address is not safe to open or asks for something Unfold does not know. */
export function readContractAddress(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > longestAddress) throw new Error(`The address must be a text of at most ${longestAddress.toLocaleString('en-US')} characters`);
  const address = value.trim(), one = filledIn(address, 'a'), other = filledIn(address, 'b');
  if (one.protocol !== 'https:' && !(one.protocol === 'http:' && loopback.has(one.hostname))) throw new Error('The address must start with https');
  if (one.username || one.password) throw new Error('The address must not hold a name or a password');
  if (one.origin !== other.origin) throw new Error('What Unfold fills in must come after the name of the site');
  const unknown = [...address.matchAll(blank)].map(([, name]) => name!).find(name => !contractBlanks.includes(name));
  if (unknown !== undefined) throw new Error(`Unfold cannot fill in {${unknown}}. It knows ${contractBlanks.map(name => `{${name}}`).join(', ')}`);
  if (address.split('#')[0]!.includes('{scope}')) throw new Error('The text of the work must come after a #, so that it stays out of the logs of the contract system');
  return address;
}

const textOf = ({ client, includes, once, monthly, parts, excludes, postponed, assumes, open, systems, named }: Offer): string =>
  JSON.stringify([client, includes, once, monthly, parts.map(({ title, outcome, work }) => [title, outcome, work]), excludes, postponed.map(({ what, instead }) => [what, instead ?? '']), assumes, open, systems, ...(named ? [named] : [])]);

/** What a contract would say now. Null while the client has a range or no amount, because a contract names one amount. */
export function contractTerms(offer: Offer): ContractTerms | null {
  const { amountCents, weeks, startOn, endsOn } = offer;
  if (!amountCents || amountCents.low !== amountCents.high) return null;
  return { amountCents: amountCents.low, weeks, startOn, endsOn, work: createHash('sha256').update(textOf(offer)).digest('hex').slice(0, 16) };
}

/** What changed after the contract was opened. */
export function changedSince(made: ContractTerms, now: ContractTerms | null): ContractChange[] {
  if (!now) return ['amount'];
  const changes: Record<ContractChange, boolean> = { amount: made.amountCents !== now.amountCents, time: made.weeks !== now.weeks || made.startOn !== now.startOn || made.endsOn !== now.endsOn, work: made.work !== now.work };
  return (Object.keys(changes) as ContractChange[]).filter(change => changes[change]);
}
