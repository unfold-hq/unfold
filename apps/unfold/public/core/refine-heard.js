import { escape } from './dom.js';
import { amount } from './refine-money.js';
import { day } from './refine-verdict.js';
import { badge, button } from './ui.js';

const fields = {
  deadline: { name: 'When', field: 'deadlineOn', take: entry => entry.date || null, read: day },
  budget: { name: 'Budget', field: 'budgetCents', take: entry => entry.toCents, read: amount },
  worth: { name: 'Worth per year', field: 'yearlyWorthCents', take: entry => entry.fromCents, read: amount },
};
const use = (about, value) => button({ label: `Use ${fields[about].read(value)}`, size: 'sm', action: 'estimate-take', data: { field: fields[about].field, value } });
const inTheirWords = ({ evidence: [said] }, language) => said?.quote ? `<p class="meta" lang="${escape(language)}" data-private><q>${escape(said.quote)}</q></p>` : '';

/** What the client said about time and money, each to take over with one click. Of a range it takes the most they want to spend and the least it is worth to them. */
export function heardList(heard, choices, language) {
  if (!heard?.length) return '';
  const items = heard.map(entry => {
    const { name, field, take, read } = fields[entry.about], value = take(entry);
    const end = value === null ? '' : choices[field] === value ? badge({ tone: 'success', label: `Uses ${read(value)}` }) : use(entry.about, value);
    return `<li><p class="overline">${name}${entry.firm ? '' : ', not settled yet'}</p><p lang="${escape(language)}">${escape(entry.says)}</p>${inTheirWords(entry, language)}${end}</li>`;
  });
  return `<ul class="estimate-heard" aria-label="What the client said about time and money">${items.join('')}</ul>`;
}

/** The strictest of what the client named: what is firm before what is not, and then the first day or the lowest budget. */
function strictest(heard, about) {
  const { take } = fields[about], named = heard.filter(entry => entry.about === about && take(entry) !== null);
  return named.sort((one, other) => Number(other.firm) - Number(one.firm) || (take(one) < take(other) ? -1 : 1))[0];
}

/** What the client wants that nobody laid beside the time or the amount yet. */
const notCompared = (heard = [], choices) => ({ deadline: choices.deadlineOn ? undefined : strictest(heard, 'deadline'), budget: choices.budgetCents ? undefined : strictest(heard, 'budget') });
const wantsBefore = date => `The client wants it done before ${day(date)}`;
const settled = ({ firm }) => firm ? '' : ', not settled yet';
const hasInMind = ({ fromCents, toCents }) => `The client has ${fromCents && fromCents < toCents ? `${amount(fromCents)} to ` : ''}${amount(toCents)} in mind`;

/** Asks for the start as well, because without one there is no day to lay beside the deadline. */
const startForm = (deadlineOn, ask) => `<form data-form="estimate-start" class="estimate-start"><input type="hidden" name="deadlineOn" value="${escape(deadlineOn)}"><div class="field"><label class="field-label" for="estimate-first-start">${ask}</label><input id="estimate-first-start" type="date" min="2000-01-01" name="startOn" required></div>${button({ label: 'See if it fits', type: 'submit' })}</form>`;

/** What to do about what the client wants, before the amount goes out: lay the deadline beside the time and the budget beside the amount. */
export function wantedSteps(heard, choices, language) {
  const { deadline, budget } = notCompared(heard, choices), step = (...parts) => `<div class="estimate-changed">${parts.join('')}</div>`;
  return [
    ...(deadline ? [[step(`<p>${wantsBefore(deadline.date)}${settled(deadline)}.</p>`, inTheirWords(deadline, language), choices.startOn ? use('deadline', deadline.date) : startForm(deadline.date, 'When can you start?')), 'Not compared yet']] : []),
    ...(choices.deadlineOn && !choices.startOn ? [[startForm(choices.deadlineOn, `When can you start? It has to be done before ${day(choices.deadlineOn)}.`), 'Not compared yet']] : []),
    ...(budget ? [[step(`<p>${hasInMind(budget)}${settled(budget)}.</p>`, inTheirWords(budget, language), use('budget', budget.toCents)), 'Not compared yet']] : []),
  ];
}

/** The same for a contract, where it is the last moment to look at it. */
export function wantedPoints(heard, choices) {
  const { deadline, budget } = notCompared(heard, choices);
  return [
    ...(deadline ? [`${wantsBefore(deadline.date)}, and nobody compared that with the time yet. ${use('deadline', deadline.date)}`] : []),
    ...(budget ? [`${hasInMind(budget)}, and nobody compared that with the amount yet. ${use('budget', budget.toCents)}`] : []),
  ];
}
