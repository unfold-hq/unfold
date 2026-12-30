import { escape } from './dom.js';
import { icon } from './icons.js';
import { plural } from './format.js';
import { button, callout } from './ui.js';
import { listReason, retryable, sessionDriven, sharedCause } from './reasons.js';

const namedTitles = 5;
const longestWaitSeconds = 60;
const titleOf = entry => entry.title || `Work Item ${entry.id}`;

/** The Work Items of a reason group that a person may start again from Unfold: not one that waits for an answer, nor one an Unfold session drives. */
export function startsAgain(items, { demo = false } = {}) {
  return items.filter(item => !item.question?.text && !sessionDriven(item) && retryable(listReason(item, { demo })));
}

/**
 * The one button that starts every Work Item of a reason group again. Only a group that stopped on something outside the
 * work itself gets it (`sharedCause`), and only when two or more of its Work Items can start again: once that is
 * repaired, opening them one by one adds nothing. '' otherwise.
 * @param {{ code: string, chip: string }} reason
 * @param {object[]} items The whole group, also the rows the page folds away.
 * @param {{ id: string, demo?: boolean }} options `id` names the button, so the focus returns to it.
 * @returns {string}
 */
export function retryTogetherButton(reason, items, { id, demo = false }) {
  const ready = sharedCause(reason) ? startsAgain(items, { demo }) : [];
  if (ready.length < 2) return '';
  return button({ id, label: 'Try all again', icon: 'refresh', size: 'sm', action: 'retry-together', data: { ids: ready.map(item => item.id).join(' ') }, ariaLabel: `Try all ${ready.length} Work Items again: ${reason.chip}` });
}

function titleList(entries) {
  const more = entries.length - namedTitles;
  return `<ul>${entries.slice(0, namedTitles).map(entry => `<li>${escape(titleOf(entry))}</li>`).join('')}${more > 0 ? `<li>${escape(`and ${more} more`)}</li>` : ''}</ul>`;
}

function outcomePart({ started, refused, untried }) {
  const rows = refused.map(({ entry, message }) => `<li>${escape(titleOf(entry))}: ${escape(message)}</li>`);
  const rest = untried.length ? `<p>${escape(`Unfold stopped there and did not try the other ${untried.length}.`)}</p>` : '';
  return `<div role="alert">${callout({ tone: 'danger', title: `Started ${started.length} of ${started.length + refused.length + untried.length}`, body: `<ul>${rows.join('')}</ul>${rest}` })}</div>`;
}

/**
 * The dialog behind Try all again: which Work Items start over, what that costs and that the cause must be gone first.
 * While they start, the button counts along. When Ploeg refuses some, it says which and why, and offers the ones that are left.
 * @param {object[]} entries The Work Items to start again.
 * @param {{ demo?: boolean, busy?: boolean, done?: number, result?: { started: object[], refused: { entry: object, message: string }[], untried: object[] } | null }} [options]
 * @returns {string}
 */
export function retryTogetherMarkup(entries, { demo = false, busy = false, done = 0, result = null } = {}) {
  const reason = listReason(entries[0], { demo });
  const cost = demo ? 'This is the demo: nothing restarts and nothing is spent.' : 'Each attempt spends from its Team’s budget.';
  const label = busy ? `Started ${done} of ${entries.length}` : entries.length === 1 ? 'Try again' : `Try ${entries.length} again`;
  return `<form data-form="retry-together" novalidate aria-labelledby="confirm-title"><header class="dialog-header"><h2 id="confirm-title">Try ${escape(plural(entries.length, 'Work Item'))} again?</h2><button type="button" class="button ghost icon-only" data-action="close-dialog" aria-label="Close" title="Close">${icon('x')}</button></header><div class="dialog-body">${result ? outcomePart(result) : ''}<p>${escape(`${reason.fix} Until that is done, they stop again for the same reason.`)}</p>${titleList(entries)}<p>${escape(`Ploeg starts each one over from Round 1 with its own Team, as a new attempt. Their history stays. ${cost}`)}</p></div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog', variant: 'ghost' })}${button({ type: 'submit', variant: 'primary', icon: 'refresh', label, busy, disabled: busy, id: 'retry-together-submit' })}</footer></form>`;
}

/** What the toast says once every Work Item started again, or that the demo started none. */
export function retryTogetherNotice(started, demo = false) {
  return demo ? 'This is the demo: nothing restarted and nothing was spent.' : `Started ${plural(started.length, 'Work Item')} again.`;
}

const pause = seconds => new Promise(resolve => { setTimeout(resolve, seconds * 1000); });

async function withPatience(start, wait) {
  for (;;) {
    try { return await start(); }
    catch (error) {
      if (error.status !== 429) throw error;
      await wait(Math.min(longestWaitSeconds, Math.max(1, error.retryAfter || 1)));
    }
  }
}

const nobodyAnswers = status => !status || status === 401 || status >= 500;

/**
 * Starts the Work Items one after the other, in the order given. A refusal of one leaves the others alone; when Ploeg or
 * Unfold does not answer, the rest is left untried. A request over the rate limit waits as long as Unfold asks for.
 * @param {object[]} entries
 * @param {(entry: object) => Promise<unknown>} start
 * @param {{ report?: (done: number) => void, wait?: (seconds: number) => Promise<void> }} [options]
 * @returns {Promise<{ started: object[], refused: { entry: object, message: string }[], untried: object[] }>}
 */
export async function startTogether(entries, start, { report = () => {}, wait = pause } = {}) {
  const started = [];
  const refused = [];
  for (const [index, entry] of entries.entries()) {
    try {
      await withPatience(() => start(entry), wait);
      started.push(entry);
      report(started.length);
    } catch (error) {
      refused.push({ entry, message: error.message || 'Ploeg did not answer.' });
      if (nobodyAnswers(error.status)) return { started, refused, untried: entries.slice(index + 1) };
    }
  }
  return { started, refused, untried: [] };
}
