import { button, callout, dialogFrame, dl, factChecks, field, note } from '../../components/index.js';
import { contextAccept } from '../../core/context-files.js';
import { correctionLimit } from '../../core/correction.js';
import { dictationMarkup } from '../../core/dictation.js';
import { escape, safeUrl } from '../../core/dom.js';
import { plural } from '../../core/format.js';
import { heldByTracker } from '../../core/terms.js';
import { trackerName } from '../../core/trackers.js';
import { latestShift, prLink, settledByItsTask, shiftMeter, workItemRef } from './records.js';

const leave = (label = 'Cancel') => button({ label, action: 'close-dialog' });
const send = (label, options) => button({ label, variant: 'primary', type: 'submit', ...options });

/** What context reaches: the next Run while a Shift is open, every Run before the first Shift, later Runs otherwise. */
export function contextReach(detail) {
  const open = Boolean(detail.item.latestShift && !detail.item.latestShift.closedAt) || (detail.shifts || []).some(shift => !shift.closedAt);
  if (open) return 'It reaches the next agent, not the one at work now.';
  return !detail.item.latestShift && !(detail.shifts || []).length ? 'Every agent of this Work Item gets it.' : 'Every agent that starts from now on gets it.';
}

/** The dialog that adds a file to a Work Item: an archive or one file, up to 20 MiB, and an optional note of at most 500 characters. */
export function contextDialogMarkup(detail) {
  return dialogFrame({
    form: 'work-context', data: { id: detail.item.id }, title: 'Add a file', subtitle: `Ploeg stores it with this Work Item. ${contextReach(detail)} The agents read it as evidence, not as instructions.`,
    body: [
      field({ id: 'work-context-file', name: 'file', label: 'File', type: 'file', accept: contextAccept, required: true, hint: 'A zip or tar.gz archive, or one file such as Markdown, text, JSON, YAML, PDF or an image. At most 20 MiB.' }),
      field({ id: 'work-context-note', name: 'note', label: 'Note', type: 'textarea', rows: 3, maxlength: 500, hint: 'Optional. What the agents should take from it. At most 500 characters.' }),
    ],
    actions: [leave(), send('Add the file')],
  });
}

/** The dialog in which a person says what the running agent should do instead; words that did not reach it are there to send again. With `dictation` of the bootstrap the person can say them. */
export function correctDialogMarkup(detail, { dictation = null } = {}) {
  const again = detail.correction?.state === 'failed' ? detail.correction.note : '';
  return dialogFrame({
    form: 'work-correct', data: { id: detail.item.id }, title: 'Correct the agent',
    body: [
      field({ id: 'work-correct-note', name: 'note', label: 'What should it do instead?', type: 'textarea', rows: 4, maxlength: correctionLimit, required: true, value: again, hint: 'For example: leave the login page alone, only fix the total on the invoice.' }),
      dictationMarkup('work-correct-note', dictation),
      note({ text: detail.demo ? 'The demo runs no agents, so nothing stops.' : 'The agent finishes the step it is on and stops, usually within two minutes. What it made stays on the branch. A fresh agent goes on from there with your words next to the task. You can close this page.' }),
    ],
    actions: [leave(), send('Stop and correct')],
  });
}

/** The dialog that confirms Take control: what stops, where the work goes and what it costs. */
export function takeControlDialogMarkup(detail, offer) {
  const branch = (detail.shifts ?? []).find(shift => !shift.closedAt)?.branch || detail.item.latestShift?.branch || 'the Work Item’s branch';
  const runs = offer.runs.map(run => `the ${run.role || 'agent'} Run`).join(', ');
  return dialogFrame({
    form: 'work-take-control', data: { id: detail.item.id, shift: offer.shiftId || undefined, actFor: offer.actFor || undefined }, title: offer.actFor ? `Take control for ${offer.actFor}?` : 'Take control?',
    body: [
      `<p>${escape(`Ploeg asks ${runs} to stop at its next safe point, within about 20 seconds plus the tool call it may be finishing. The worker commits what the agent left uncommitted as one marked work in progress commit and pushes it to ${branch}, without forcing. If a pull request is open, that push updates it and may start its CI.`)}</p>`,
      '<p>The Work Item then waits for you. What the Run did not spend goes back to the attempt, and Hand back resumes the Round from your latest commit.</p>',
    ],
    actions: [leave('Keep it running'), send('Take control', { icon: 'pause-circle' })],
  });
}

function whatStops(detail) {
  const [running, pending] = ['running', 'pending'].map(state => detail.runs.filter(run => run.state === state).length);
  if (running || pending) return [
    running ? `Stops ${plural(running, 'running Run')}${pending ? ` and cancels ${plural(pending, 'waiting Run')}` : ''}.` : `Cancels ${plural(pending, 'waiting Run')}.`,
    'Blocks the model keys of those Runs, so they cannot spend more.',
    'Revokes the forge tokens Ploeg issued for them.',
  ];
  return ['ingested', 'queued', 'leased'].includes(detail.item.state) ? ['Stops any Run that starts before Ploeg handles the cancel, blocks its model key and revokes its forge token.'] : [];
}

function taskDecides(item, tracker) {
  return [
    `Looks for the task in ${tracker} again.`,
    'Withdraws the Work Item if the task was deleted, or if Ploeg may no longer read it.',
    `Changes nothing if the task is still there.${item.state === 'stale' ? '' : ` Close the task in ${tracker} instead; that closes the Work Item too.`}`,
  ];
}

/**
 * The dialog that confirms the cancel of a Work Item: what Ploeg does (withdraws the Work Item and closes its Shift,
 * stops Runs that run, blocks their model keys, revokes the forge tokens, comments on the tracker task), the spend
 * so far, and that only the tracker can start it again. In the demo it explains that nothing runs and the button that
 * confirms it is disabled.
 */
export function cancelDialogMarkup(detail, { demo = false } = {}) {
  const { item } = detail;
  const shift = latestShift(detail);
  const held = heldByTracker(item);
  const tracker = trackerName(item.provider) || 'its tracker';
  const undecided = settledByItsTask(detail);
  const consequences = [
    ...(undecided ? taskDecides(item, tracker) : [shift && !shift.closedAt ? 'Withdraws the Work Item and closes its open attempt.' : 'Withdraws the Work Item.']),
    ...whatStops(detail),
    ...(held && !undecided ? [`Comments on the task in ${tracker} that the work was cancelled.`] : []),
    ...(item.state === 'awaiting_review' || safeUrl(prLink(detail)) ? ['Leaves the pull request on the forge. Close it there if you do not want it.'] : []),
  ];
  const again = held ? `take the task off the Team in ${tracker} and assign it again` : 'start it as new work';
  const final = undecided ? 'A withdrawn Work Item does not come back. To try again later, start it as new work.' : `The Work Item becomes Withdrawn. To try again later, ${again}.`;
  return dialogFrame({
    form: 'work-cancel', data: { id: item.id }, title: 'Cancel this work?', subtitle: `${item.title || `Work Item ${item.id}`} · ${workItemRef(item)}`,
    body: [
      '<p>Ploeg then:</p>', factChecks(consequences.map(text => ({ ok: true, text }))),
      shift ? dl([['Spent so far', shiftMeter(shift, demo, '')]], { rows: true }) : '',
      demo ? callout({ title: 'Not available in the demo', body: '<p>Nothing runs here, so there is nothing to cancel. In a live workbench this button asks Ploeg to do the above.</p>' }) : callout({ tone: 'attention', title: 'This cannot be undone', body: `<p>${escape(final)}</p>` }),
    ],
    actions: [leave('Keep it'), button({ label: 'Cancel the work', variant: 'danger', type: 'submit', disabled: demo })],
  });
}
