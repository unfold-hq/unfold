import { amount } from './refine-money.js';
import { day } from './refine-verdict.js';

/** What the client can say that the estimate has a field for: its name, the field, the value it gives, and how that reads. Of a range it takes the most they want to spend and the least it is worth to them. */
export const heardFields = {
  deadline: { name: 'When', field: 'deadlineOn', take: entry => entry.date || null, read: day },
  budget: { name: 'Budget', field: 'budgetCents', take: entry => entry.toCents, read: amount },
  worth: { name: 'Worth per year', field: 'yearlyWorthCents', take: entry => entry.fromCents, read: amount },
};

/** The strictest of what the client named: what is firm before what is not, and then the first day or the lowest budget. */
function strictest(heard, about) {
  const { take } = heardFields[about], named = heard.filter(entry => entry.about === about && take(entry) !== null);
  return named.sort((one, other) => Number(other.firm) - Number(one.firm) || (take(one) < take(other) ? -1 : 1))[0];
}

const wantsBefore = ({ date }) => `The client wants it done before ${day(date)}`;
const hasInMind = ({ fromCents, toCents }) => `The client has ${fromCents && fromCents < toCents ? `${amount(fromCents)} to ` : ''}${amount(toCents)} in mind`;

/** What the client wants that nobody laid beside the time or the amount yet, each with what they said. */
export function notCompared(heard = [], choices) {
  const deadline = choices.deadlineOn ? undefined : strictest(heard, 'deadline'), budget = choices.budgetCents ? undefined : strictest(heard, 'budget');
  return [...(deadline ? [{ about: 'deadline', says: wantsBefore(deadline), against: 'the time', value: deadline.date, entry: deadline }] : []), ...(budget ? [{ about: 'budget', says: hasInMind(budget), against: 'the amount', value: budget.toCents, entry: budget }] : [])];
}
