import { escape } from '../../core/dom.js';
import { money } from '../../core/format.js';
import { button, callout, dialogFrame, field } from '../../components/index.js';
import { dictationMarkup } from '../../core/dictation.js';

function attemptCost(entry, demo) {
  const budget = entry.latestShift?.budgetUsd;
  return demo ? 'This is the demo: nothing restarts and nothing is spent.' : `A new attempt spends from Team ${entry.team}’s budget${typeof budget === 'number' ? `, up to ${money(budget)} like the last one` : ''}.`;
}

const retryForms = new Set(['loop-retry', 'work-retry']);

const refused = (title, error) => error ? `<div role="alert">${callout({ tone: 'danger', title, body: `<p>${escape(error)}</p>` })}</div>` : '';

/**
 * The Try again dialog of a stopped Work Item: what it costs, an optional note for the next Runs and one button.
 * Ploeg restarts it from Round 1 on the same Team; nothing in the tracker changes. Now and the Work Item page share it:
 * `form` names the submit handler of the page that opens it (`loop-retry` on Now, `work-retry` on the Work Item page),
 * and `caution` is one more sentence for a restart that is likely to end the same way (`retryCaution`). With `answered` the
 * agents gave an answer in place of a change, and the person says what it misses.
 * @param {object} entry A waiting Work Item of the Now response, or a Work Item detail's item with its latest Shift.
 * @param {{ demo?: boolean, busy?: boolean, error?: string, form?: 'loop-retry' | 'work-retry', caution?: string, answered?: boolean }} [options]
 * @returns {string}
 */
export function retryMarkup(entry, { demo = false, busy = false, error = '', form = 'loop-retry', caution = '', answered = false } = {}) {
  const title = entry.title || `Work Item ${entry.id}`;
  const cost = attemptCost(entry, demo);
  return dialogFrame({
    title: answered ? 'What does the answer miss?' : `Try “${title}” again?`, form: retryForms.has(form) ? form : 'loop-retry',
    body: [
      `<input type="hidden" name="id" value="${escape(entry.id)}"><p>${answered ? `The agents of Team ${escape(entry.team)} read what you write and start again.` : `Ploeg starts it over from Round 1 with Team ${escape(entry.team)}, as a new attempt of the same Work Item. Its history stays.`} ${escape(cost)}</p>`,
      caution ? `<p>${escape(caution)}</p>` : '',
      field({ id: 'loop-retry-note', name: 'note', type: 'textarea', rows: 4, maxlength: 4096, ...(answered ? { label: 'What is missing?', required: true, placeholder: 'For example: also look at orders from before 2024' } : { label: 'What should the next attempt know?', optional: true, placeholder: 'For example: the file moved to docs/operate/observability.md' }) }),
      refused('Ploeg did not restart it', error),
    ],
    actions: [button({ label: 'Cancel', action: 'close-dialog', variant: 'ghost' }), button({ type: 'submit', variant: 'primary', label: busy ? 'Starting…' : answered ? 'Send and start again' : 'Try again', busy, id: 'loop-retry-submit' })],
  });
}

const noteColumns = 66;
const rowsFor = note => Math.min(14, Math.max(4, note.split('\n').reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / noteColumns)), 0)));

/**
 * The Send back dialog of a Work Item whose pull request waits for review: the person says what is not right yet, and
 * the agents continue on that pull request as a new attempt.
 * @param {object} entry A Work Item detail's item with its latest Shift.
 * @param {{ demo?: boolean, busy?: boolean, error?: string, missing?: string, pullRequest?: string, note?: string, dictation?: { maxSeconds: number, goesTo: string | null } | null }} [options]
 *   `missing` is the refusal of an empty text, `pullRequest` names the pull request, such as `#12`, and `note` is the text
 *   the dialog opens with. `dictation` is that of the bootstrap: with it the person can say the text.
 * @returns {string}
 */
export function sendBackMarkup(entry, { demo = false, busy = false, error = '', missing = '', pullRequest = '', note = '', dictation = null } = {}) {
  const title = entry.title || `Work Item ${entry.id}`;
  const effect = `The agents of Team ${entry.team} read what you write here and continue on pull request${pullRequest ? ` ${pullRequest}` : ''}. ${attemptCost(entry, demo)}`;
  return dialogFrame({
    title: `Send “${title}” back?`, form: 'work-send-back',
    body: [
      `<input type="hidden" name="id" value="${escape(entry.id)}"><p>${escape(effect)}</p>`,
      field({ id: 'work-send-back-note', name: 'note', label: 'What is not right yet?', type: 'textarea', rows: rowsFor(note), maxlength: 4096, required: true, value: note, error: missing, placeholder: 'For example: also show the amount in the e-mail' }),
      busy ? '' : dictationMarkup('work-send-back-note', dictation),
      refused('Ploeg did not take it back', error),
    ],
    actions: [button({ label: 'Cancel', action: 'close-dialog', variant: 'ghost' }), button({ type: 'submit', variant: 'primary', label: busy ? 'Sending…' : 'Send back', busy, id: 'work-send-back-submit' })],
  });
}

/**
 * What the toast says once Ploeg took a Work Item back.
 * @param {object} entry The Work Item the dialog was opened for.
 * @param {{ demo?: boolean }} result The requeue answer.
 * @returns {string}
 */
export function sendBackNotice(entry, result) {
  return result?.demo ? 'This is the demo: nothing was sent back and nothing was spent.' : `Sent “${entry.title || `Work Item ${entry.id}`}” back. The agents continue with what you wrote.`;
}

/**
 * What the toast says once Ploeg answered a Try again: the Round it restarts from, or that the demo restarted nothing.
 * @param {object} entry The Work Item the dialog was opened for.
 * @param {{ demo?: boolean, fromRound?: number | null }} result The requeue answer.
 * @returns {string}
 */
export function retryNotice(entry, result) {
  return result?.demo ? 'This is the demo: nothing restarted and nothing was spent.' : `Started “${entry.title || `Work Item ${entry.id}`}” again from Round ${result?.fromRound ?? 1}.`;
}
