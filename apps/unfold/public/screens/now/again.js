import { escape } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { money } from '../../core/format.js';
import { button, callout } from '../../core/ui.js';
import { dictationMarkup } from '../../core/dictation.js';

function attemptCost(entry, demo) {
  const budget = entry.latestShift?.budgetUsd;
  return demo ? 'This is the demo: nothing restarts and nothing is spent.' : `A new attempt spends from Team ${entry.team}’s budget${typeof budget === 'number' ? `, up to ${money(budget)} like the last one` : ''}.`;
}

const retryForms = { 'loop-retry': '<form data-form="loop-retry"', 'work-retry': '<form data-form="work-retry"', 'work-send-back': '<form data-form="work-send-back"' };

/**
 * The Try again dialog of a stopped Work Item: what it costs, an optional note for the next Runs and one button.
 * Ploeg restarts it from Round 1 on the same Team; nothing in the tracker changes. Now and the Work Item page share it:
 * `form` names the submit handler of the page that opens it (`loop-retry` on Now, `work-retry` on the Work Item page),
 * and `caution` is one more sentence for a restart that is likely to end the same way (`retryCaution`).
 * @param {object} entry A waiting Work Item of the Now response, or a Work Item detail's item with its latest Shift.
 * @param {{ demo?: boolean, busy?: boolean, error?: string, form?: 'loop-retry' | 'work-retry', caution?: string }} [options]
 * @returns {string}
 */
export function retryMarkup(entry, { demo = false, busy = false, error = '', form = 'loop-retry', caution = '' } = {}) {
  const title = entry.title || `Work Item ${entry.id}`;
  const cost = attemptCost(entry, demo);
  const failure = error ? `<div role="alert">${callout({ tone: 'danger', title: 'Ploeg did not restart it', body: `<p>${escape(error)}</p>` })}</div>` : '';
  return `${retryForms[form] || retryForms['loop-retry']} novalidate aria-labelledby="confirm-title"><input type="hidden" name="id" value="${escape(entry.id)}"><header class="dialog-header"><h2 id="confirm-title">Try “${escape(title)}” again?</h2><button type="button" class="button ghost icon-only" data-action="close-dialog" aria-label="Close" title="Close">${icon('x')}</button></header><div class="dialog-body"><p>Ploeg starts it over from Round 1 with Team ${escape(entry.team)}, as a new attempt of the same Work Item. Its history stays. ${escape(cost)}</p>${caution ? `<p>${escape(caution)}</p>` : ''}<div class="field"><label class="field-label" for="loop-retry-note">What should the next attempt know? <span class="subtle">Optional</span></label><textarea id="loop-retry-note" name="note" maxlength="4096" rows="4" placeholder="For example: the file moved to docs/operate/observability.md"></textarea></div>${failure}</div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog', variant: 'ghost' })}${button({ type: 'submit', variant: 'primary', icon: 'refresh', label: busy ? 'Starting…' : 'Try again', busy, disabled: busy, id: 'loop-retry-submit' })}</footer></form>`;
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
  const failure = error ? `<div role="alert">${callout({ tone: 'danger', title: 'Ploeg did not take it back', body: `<p>${escape(error)}</p>` })}</div>` : '';
  const effect = `The agents of Team ${entry.team} read what you write here and continue on pull request${pullRequest ? ` ${pullRequest}` : ''}. ${attemptCost(entry, demo)}`;
  return `${retryForms['work-send-back']} novalidate aria-labelledby="confirm-title"><input type="hidden" name="id" value="${escape(entry.id)}"><header class="dialog-header"><h2 id="confirm-title">Send “${escape(title)}” back?</h2><button type="button" class="button ghost icon-only" data-action="close-dialog" aria-label="Close" title="Close">${icon('x')}</button></header><div class="dialog-body"><p>${escape(effect)}</p><div class="field"><label class="field-label" for="work-send-back-note">What is not right yet?</label><textarea id="work-send-back-note" name="note" maxlength="4096" rows="${rowsFor(note)}" required${missing ? ' aria-invalid="true" aria-describedby="work-send-back-missing"' : ''} placeholder="For example: also show the amount in the e-mail">${escape(note)}</textarea>${missing ? `<p class="field-error" id="work-send-back-missing" role="alert">${escape(missing)}</p>` : ''}${busy ? '' : dictationMarkup('work-send-back-note', dictation)}</div>${failure}</div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog', variant: 'ghost' })}${button({ type: 'submit', variant: 'primary', icon: 'undo', label: busy ? 'Sending…' : 'Send back', busy, disabled: busy, id: 'work-send-back-submit' })}</footer></form>`;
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
