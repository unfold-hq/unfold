import { escape } from './dom.js';
import { time } from './format.js';
import { button, callout, iconButton } from './ui.js';
import { takeControlOffer } from './take-over.js';
import { dictationMarkup } from './dictation.js';

/** The most characters a correction holds: Ploeg's limit for the note of a hand-back, 4096, less what Unfold adds to it. */
export const correctionLimit = 3800;

/** What is wrong with a correction as typed, or '' when it can be sent. */
export function correctionProblem(note) {
  const text = String(note ?? '').trim();
  if (!text) return 'Type what the agent should do instead.';
  return text.length > correctionLimit ? `Keep it under ${correctionLimit} characters.` : '';
}

/** Whether the agent of this Work Item is stopping now to go on with a correction. */
export const correcting = detail => ['asking', 'stopping'].includes(detail?.correction?.state);

/** Whether the viewer can correct the running agent: whoever may take control of it, and anybody who can write in the demo, which changes nothing. */
export function canCorrect(detail, viewer) {
  if (correcting(detail)) return false;
  const offer = takeControlOffer(detail, viewer);
  return Boolean(offer?.enabled || offer?.code === 'demo');
}

/** The button that opens the correction, or '' when the viewer cannot correct the agent now. */
export function correctButton(detail, viewer, { label = 'Correct it', variant = 'secondary', size = 'sm', busy = false } = {}) {
  return canCorrect(detail, viewer) ? button({ label, icon: 'send', variant, size, action: 'work-correct-open', disabled: busy, data: { id: detail.item.id } }) : '';
}

/** The dialog in which a person says what the running agent should do instead; words that did not reach it are there to send again. With `dictation` of the bootstrap the person can say them. */
export function correctDialogMarkup(detail, { dictation = null } = {}) {
  const steps = detail.demo ? 'The demo runs no agents, so nothing stops.' : 'The agent finishes the step it is on and stops, usually within two minutes. What it made stays on the branch. A fresh agent goes on from there with your words next to the task. You can close this page.';
  const again = detail.correction?.state === 'failed' ? detail.correction.note : '';
  const field = `<div class="field"><label class="field-label" for="work-correct-note">What should it do instead?</label><textarea id="work-correct-note" name="note" rows="4" maxlength="${correctionLimit}" required aria-describedby="work-correct-hint">${escape(again)}</textarea><p class="field-hint" id="work-correct-hint">For example: leave the login page alone, only fix the total on the invoice.</p><p class="field-error" data-error-for="note" hidden></p>${dictationMarkup('work-correct-note', dictation)}</div>`;
  return `<form data-form="work-correct" data-id="${escape(detail.item.id)}" class="work-correct-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">Correct the agent</h2>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body">${field}<p class="meta">${escape(steps)}</p></div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: 'Stop and correct', variant: 'primary', type: 'submit' })}</footer></form>`;
}

const quoted = note => `<blockquote class="work-correction-note" data-private>${escape(note)}</blockquote>`;
const withTheTask = (detail, correction) => (detail.personNotes ?? []).some(note => note.by === correction.by && note.text === correction.note.trim());
const followedBy = (detail, correction) => (detail.shifts ?? []).filter(shift => Date.parse(shift.openedAt) >= Date.parse(correction.requestedAt)).length;

/**
 * How far the newest correction of a Work Item got: on its way, passed on while the attempt that got it is the newest,
 * or not passed on and why. Empty when there is nothing to say any more.
 * @param {object} detail
 * @param {{ viewer: { id?: string, role?: string } | null, busy?: boolean }} options
 * @returns {string}
 */
export function correctionMarkup(detail, { viewer, busy = false }) {
  const correction = detail?.correction;
  if (!correction) return '';
  const who = correction.by === viewer?.id ? 'You' : correction.name;
  const box = content => `<section class="work-correction" aria-label="Correction" data-state="${escape(correction.state)}">${content}</section>`;
  if (correcting(detail)) return box(callout({ tone: 'live', icon: 'send', title: `The agent stops to go on with ${correction.by === viewer?.id ? 'your' : `${correction.name}’s`} words`, body: `${quoted(correction.note)}<p>Asked at ${escape(time(correction.requestedAt))}. It finishes the step it is on first, usually within two minutes. You can close this page.</p>` }));
  if (correction.state === 'sent') return followedBy(detail, correction) > 1 ? '' : box(`<p class="meta">${escape(`${who} corrected the agent at ${time(correction.requestedAt)}. A fresh one went on at ${time(correction.settledAt)}, from the same branch${withTheTask(detail, correction) ? '. The words stand with the task.' : ', with:'}`)}</p>${withTheTask(detail, correction) ? '' : quoted(correction.note)}`);
  const held = detail.takeOver?.state === 'taken_over';
  const next = held ? 'The agent did stop. Hand the work back yourself to let it go on, and say it there.' : 'Send it again if it still matters.';
  return followedBy(detail, correction) ? '' : box(callout({ tone: 'attention', icon: 'alert', title: 'The correction did not reach the agent', body: `<p>${escape(correction.reason)} ${escape(next)}</p>${quoted(correction.note)}`, actions: [correctButton(detail, viewer, { label: 'Send it again', busy })].filter(Boolean) }));
}
