import { escape, safeUrl } from '../../core/dom.js';
import { trackerName } from '../../core/trackers.js';
import { icon } from '../../core/icons.js';
import { plural, decimal } from '../../core/format.js';
import * as ui from '../../core/ui.js';
import { heldByTracker } from '../../core/terms.js';
import { workItemRef, latestShift, prLink, settledByItsTask, shiftMeter } from './records.js';

/** The file types the Add context dialog offers: an archive or one document or image. Ploeg decides what it accepts. */
export const contextAccept = '.zip,.tar.gz,.tgz,.md,.txt,.json,.yaml,.yml,.pdf,.png,.jpg';

/** The largest file the Add context dialog sends, in bytes; Unfold's server refuses anything larger. */
const contextLimit = 20 * 1024 * 1024;

/** A byte count as people read it: `512 B`, `1,5 KiB`, `20 MiB`. */
export function contextSize(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${decimal(bytes / 1024, 1)} KiB`;
  return `${decimal(bytes / 1024 / 1024, 1)} MiB`;
}

/** What context reaches: the next Run while a Shift is open, every Run before the first Shift, later Runs otherwise. */
export function contextReach(detail) {
  const open = Boolean(detail.item.latestShift && !detail.item.latestShift.closedAt) || (detail.shifts || []).some(shift => !shift.closedAt);
  if (open) return { open: true, text: 'Reaches the next Run, not the one running now.' };
  if (!detail.item.latestShift && !(detail.shifts || []).length) return { open: false, text: 'Every Run on this Work Item gets these files.' };
  return { open: false, text: 'Every Run claimed from now on gets these files.' };
}

/** The Ask a question dialog for `detail`: one question of at most 2000 characters, which never reaches the agents, and outside the demo a choice to ask the model even for a standing question. `question` fills the field, to ask a failed question again; `recordOnly` leaves out the model for a Team without one. */
export function askDialogMarkup(detail, { question = '', recordOnly = false } = {}) {
  const demo = Boolean(detail.demo);
  const field = `<div class="field"><label class="field-label" for="work-ask-question">${escape('Your question')}</label><textarea id="work-ask-question" name="question" rows="3" maxlength="2000" required aria-describedby="work-ask-hint">${escape(question)}</textarea><p class="field-hint" id="work-ask-hint">${escape('For example: why did it stop, what changed, what has it cost so far?')}</p><p class="field-error" data-error-for="question" hidden></p></div>`;
  const note = demo ? 'This is a demo: the answer comes from fixed rules, with no model call and no spend.' : 'The answer comes from what Unfold knows about this Work Item. The agents do not see your question. A standing question, such as where it stands, why it stopped, what it cost or what to do next, is answered from the record for free' + (recordOnly ? '. Your Team has no model for other questions.' : '; any other answer is one model call paid from your Team\'s Ask Allowance.');
  const anyway = demo || recordOnly ? '' : `<div class="session-choice"><input type="checkbox" id="work-ask-model" name="askModel" value="true" aria-describedby="work-ask-model-hint"><div><label class="field-label" for="work-ask-model">${escape('Ask the model even if the record answers it')}</label><p class="field-hint" id="work-ask-model-hint">${escape('One model call, paid from your Team\'s Ask Allowance.')}</p></div></div>`;
  return `<form data-form="work-ask" data-id="${escape(detail.item.id)}" class="work-ask-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">${escape('Ask about this work')}</h2>${ui.iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body"><p>${escape(note)}</p>${field}${anyway}</div><footer class="dialog-footer">${ui.button({ label: 'Cancel', action: 'close-dialog' })}${ui.button({ label: 'Ask', variant: 'primary', type: 'submit' })}</footer></form>`;
}

/** The Add context dialog for `detail`: a file (an archive or one file, up to 20 MiB) and an optional note of at most 500 characters. */
export function contextDialogMarkup(detail) {
  const reach = contextReach(detail);
  const file = `<div class="field"><label class="field-label" for="work-context-file">File</label><input id="work-context-file" name="file" type="file" accept="${escape(contextAccept)}" required aria-describedby="work-context-file-hint"><p class="field-hint" id="work-context-file-hint">${escape('A zip or tar.gz archive, or one file such as Markdown, text, JSON, YAML, PDF or an image. At most 20 MiB.')}</p><p class="field-error" data-error-for="file" hidden></p></div>`;
  const note = `<div class="field"><label class="field-label" for="work-context-note">Note</label><textarea id="work-context-note" name="note" rows="3" maxlength="500" aria-describedby="work-context-note-hint"></textarea><p class="field-hint" id="work-context-note-hint">${escape('Optional. What the agents should take from these files. At most 500 characters.')}</p><p class="field-error" data-error-for="note" hidden></p></div>`;
  return `<form data-form="work-context" data-id="${escape(detail.item.id)}" class="work-context-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">${escape('Add context')}</h2>${ui.iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body"><p>${escape(`Ploeg stores the file with this Work Item. ${reach.text} The agents read it as evidence, not as instructions.`)}</p>${file}${note}</div><footer class="dialog-footer">${ui.button({ label: 'Cancel', action: 'close-dialog' })}${ui.button({ label: 'Add context', variant: 'primary', type: 'submit' })}</footer></form>`;
}

/** Checks the Add context form before upload: a non-empty file within {@link contextLimit} and a note of at most 500 characters. */
export function contextErrors(file, note) {
  const errors = {};
  if (!file || typeof file.size !== 'number' || !file.name) errors.file = 'Choose a file.';
  else if (file.size === 0) errors.file = 'The file is empty.';
  else if (file.size > contextLimit) errors.file = 'The file is larger than the 20 MiB upload limit.';
  else if (file.name.length > 200) errors.file = 'The file name is longer than 200 characters.';
  if (String(note ?? '').trim().length > 500) errors.note = 'Keep the note to at most 500 characters.';
  return errors;
}

/**
 * The confirm dialog for cancelling a Work Item: what Ploeg does (withdraws the Work Item and closes its Shift,
 * stops Runs that run, blocks their model keys, revokes the forge tokens, comments on the tracker task), the spend
 * so far, and that only the tracker can start it again. In the demo it explains that nothing runs and the confirm
 * button is disabled.
 */
function taskDecides(item, tracker) {
  const instead = item.state === 'stale' ? '' : ` Close the task in ${tracker} instead; that closes the Work Item too.`;
  return [
    ['search', `Looks for the task in ${tracker} again.`],
    ['x-circle', 'Withdraws the Work Item if the task was deleted, or if Ploeg may no longer read it.'],
    ['info', `Changes nothing if the task is still there.${instead}`],
  ];
}

export function cancelDialogMarkup(detail, { demo = false } = {}) {
  const item = detail.item;
  const shift = latestShift(detail);
  const running = detail.runs.filter(run => run.state === 'running').length;
  const pending = detail.runs.filter(run => run.state === 'pending').length;
  const held = heldByTracker(item);
  const tracker = trackerName(item.provider) || 'its tracker';
  const again = held ? `take the task off the Team in ${tracker} and assign it again` : 'start it as new work';
  const open = shift && !shift.closedAt;
  const undecided = settledByItsTask(detail);
  const consequences = undecided ? taskDecides(item, tracker) : [['x-circle', open ? 'Withdraws the Work Item and closes its open attempt.' : 'Withdraws the Work Item.']];
  if (running || pending) {
    consequences.push(['pause-circle', running ? `Stops ${plural(running, 'running Run')}${pending ? ` and cancels ${plural(pending, 'waiting Run')}` : ''}.` : `Cancels ${plural(pending, 'waiting Run')}.`]);
    consequences.push(['lock', 'Blocks the model keys of those Runs, so they cannot spend more.']);
    consequences.push(['shield', 'Revokes the forge tokens Ploeg issued for them.']);
  } else if (['ingested', 'queued', 'leased'].includes(item.state)) {
    consequences.push(['lock', 'Stops any Run that starts before Ploeg handles the cancel, blocks its model key and revokes its forge token.']);
  }
  if (held && !undecided) consequences.push(['send', `Comments on the task in ${tracker} that the work was cancelled.`]);
  if (item.state === 'awaiting_review' || safeUrl(prLink(detail))) consequences.push(['pull-request', 'Leaves the pull request on the forge. Close it there if you do not want it.']);
  const list = `<ul class="work-consequences">${consequences.map(([glyph, text]) => `<li>${icon(glyph)}<span>${escape(text)}</span></li>`).join('')}</ul>`;
  const spend = shift ? ui.dl([['Spend so far', shiftMeter(shift, demo, '')]], { rows: true }) : '';
  const note = demo
    ? ui.callout({ tone: 'neutral', title: 'Not available in the demo', body: `<p>${escape('Nothing runs here, so there is nothing to cancel. In a live workbench this button asks Ploeg to do the above.')}</p>` })
    : ui.callout({ tone: 'attention', title: 'This cannot be undone', body: `<p>${escape(undecided ? 'A withdrawn Work Item does not come back. To try again later, start it as new work.' : `The Work Item becomes Withdrawn. To try again later, ${again}.`)}</p>` });
  return `<form method="dialog" class="work-cancel-form"><header class="dialog-header"><h2 id="confirm-title">Cancel this Work Item?</h2><button type="submit" class="button ghost icon-only sm" value="keep" aria-label="Close" title="Close">${icon('x')}</button></header><div class="dialog-body"><p><strong>${escape(item.title || `Work Item ${item.id}`)}</strong> <span class="subtle">${escape(workItemRef(item))}</span></p><p>${escape('Ploeg then:')}</p>${list}${spend}${note}</div><footer class="dialog-footer"><button type="submit" class="button secondary" value="keep" autofocus>Keep it</button><button type="submit" class="button danger" value="cancel"${demo ? ' disabled' : ''}>Cancel Work Item</button></footer></form>`;
}
