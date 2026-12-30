import { namedDate } from './format.js';
import { amount } from './refine-money.js';
import { badge } from './ui.js';

/** A calendar day such as 2027-05-01 with its month named, the same day in every time zone. */
export const day = date => namedDate(`${date}T12:00`);

const readiness = {
  agree: { tone: 'success', glyph: 'check', label: 'You can agree to this amount' },
  settle_first: { tone: 'attention', glyph: 'alert', label: 'Settle a few things before you agree' },
  after_deadline: { tone: 'danger', glyph: 'alert', label: 'Not before the deadline' },
  above_budget: { tone: 'danger', glyph: 'alert', label: 'Not for this budget' },
  find_out_first: { tone: 'danger', glyph: 'alert', label: 'Too uncertain to agree to yet' },
};

/** Whether answering the open questions alone brings the amount within the client's budget. */
export const fitsOnceAnswered = ({ budget, narrows: { answeredCents } }) => Boolean(budget?.fit && answeredCents && answeredCents <= budget.amountCents);

/** Every reason not to agree yet, because a budget and a deadline can both be missed. */
export function verdicts({ readiness: { say }, safe, budget, narrows, timeline }) {
  const misses = [...(budget && safe && safe.amountCents > budget.amountCents ? ['above_budget'] : []), ...(timeline?.deadline?.met === false ? ['after_deadline'] : [])];
  return [...new Set([say, ...misses])].map(reason => badge({ ...readiness[reason], ...(reason === 'above_budget' && fitsOnceAnswered({ budget, narrows }) ? { tone: 'attention', label: 'Not for this budget yet' } : {}), ...(reason === 'after_deadline' && timeline?.deadline ? { label: `Not before ${day(timeline.deadline.on)}` } : {}) })).join('');
}

/** What the client wants that this amount and this time do hold. As long as it is too uncertain to agree to, nothing holds. */
export function fits({ readiness: { say }, safe, budget, timeline }) {
  if (say === 'find_out_first') return '';
  const held = [...(timeline?.deadline?.met ? [`In time for ${day(timeline.deadline.on)}`] : []), ...(budget && safe && safe.amountCents <= budget.amountCents ? [`Within ${amount(budget.amountCents)}`] : [])];
  return held.map(label => badge({ tone: 'success', glyph: 'check', label })).join('');
}
