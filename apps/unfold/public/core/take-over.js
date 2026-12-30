import { escape } from './dom.js';
import { button, callout, iconButton } from './ui.js';
import { time } from './format.js';
import { handBackOffer, takeControlOffer, takeOverOf } from './take-over-rules.js';

export * from './take-over-rules.js';

const short = sha => String(sha ?? '').slice(0, 12);

/** The Claude Code command and the plain git commands that pick up a taken-over Work Item's branch. */
export function takeOverCommands(detail) {
  const current = takeOverOf(detail);
  const branch = current?.branch || '';
  const quoted = `'${branch.replace(/'/g, `'\\''`)}'`;
  return { plugin: `/unfold:takeover ${detail.item.id}`, git: branch ? `git fetch origin ${quoted} && git switch ${quoted}` : '' };
}

/** The take-over in words for the panel's title and the two-track view, from the viewer's point of view. */
export function takeOverWords(current, viewerId) {
  const who = current.by === viewerId ? 'You' : current.by;
  if (current.state === 'yielding') return 'Waiting for the Run to stop at a safe point';
  if (current.state === 'taken_over') return `${who} took control`;
  if (current.state === 'handed_back') return `${who} handed it back to Ploeg`;
  return 'The take-over ended before the Run stopped';
}

function commandRow(label, command) {
  return `<p class="field-label">${escape(label)}</p><p><code class="mono" data-private>${escape(command)}</code> ${button({ label: 'Copy', icon: 'copy', size: 'sm', action: 'work-copy-command', data: { value: command } })}</p>`;
}

function whereTheWorkIs(current) {
  const facts = [
    current.branch ? `Branch <code class="mono">${escape(current.branch)}</code>` : '',
    current.commit ? `head <code class="mono">${escape(short(current.commit))}</code>` : '',
    current.workInProgress ? `work in progress commit <code class="mono">${escape(short(current.workInProgress))}</code>` : '',
  ].filter(Boolean);
  const lost = current.pushed === false ? `<p class="meta" role="note">${escape(`The worker could not put the agent’s last changes on the forge${current.detail ? `: ${current.detail}` : '.'}`)}</p>` : '';
  return `${facts.length ? `<p>${facts.join(' · ')}</p>` : ''}${lost}`;
}

const partOfACorrection = ({ correction }, takeOver) => correction?.state === 'sent' && Date.parse(takeOver.requestedAt) >= Date.parse(correction.requestedAt) && Date.parse(takeOver.requestedAt) <= Date.parse(correction.settledAt);

/**
 * The take-over panel of a Work Item: Take control while a Run runs (disabled with Ploeg's reason when it would
 * refuse), "Waiting for the Run to stop at a safe point" while it yields, and once it is parked for the person the
 * branch and commit, the commands that pick it up and Hand back with an optional note. Empty when there is nothing to
 * show. `result` is the last take-over or hand-back answer in this browser, shown when it failed, and `correct` the page's
 * button that corrects the agent instead.
 * @param {object} detail
 * @param {{ viewer: { id?: string, role?: string } | null, busy?: boolean, result?: { error?: string } | null, correct?: string }} options
 * @returns {string}
 */
export function takeOverMarkup(detail, { viewer, busy = false, result = null, correct = '' } = {}) {
  const current = takeOverOf(detail);
  const offer = takeControlOffer(detail, viewer);
  const back = handBackOffer(detail, viewer);
  const failed = result?.error ? `<p class="take-over-error" role="alert">${escape(result.error)}</p>` : '';
  const id = escape(detail.item.id);
  if (current?.state === 'yielding') {
    return `<section class="take-over" aria-label="Take control" data-state="yielding">${callout({ tone: 'live', icon: 'pause-circle', title: 'Waiting for the Run to stop at a safe point', body: `<p>${escape(`${current.by === viewer?.id ? 'You' : current.by} asked at ${time(current.requestedAt)}. The agent finishes the step it is on, at most two minutes for a tool call, then Ploeg commits what it left uncommitted to ${current.branch || 'the Work Item’s branch'} and parks the Work Item for ${current.by === viewer?.id ? 'you' : current.by}.`)}</p>` })}${failed}</section>`;
  }
  if (current?.state === 'taken_over') {
    const commands = takeOverCommands(detail);
    const form = back ? `<form class="take-over-hand-back" data-form="work-hand-back" data-id="${id}"${back.actFor ? ` data-act-for="${escape(back.actFor)}"` : ''}><label class="field-label" for="work-hand-back-note-${id}">Note for the next Run (optional)</label><textarea id="work-hand-back-note-${id}" name="note" rows="3" maxlength="4096" placeholder="What you changed and what Ploeg should do next"></textarea><p class="field-error" data-error-for="note" hidden></p><p class="meta">${escape('Ploeg resumes the Round that stopped on the same branch, from your latest commit, with the budget the attempt had left. Commit and push your changes first.')}</p>${button({ label: back.actFor ? `Hand back for ${back.actFor}` : 'Hand back', icon: 'undo', type: 'submit', size: 'sm', variant: 'primary', disabled: !back.enabled || busy, busy, title: back.enabled ? '' : back.reason })}${back.enabled ? '' : ` <span class="meta">${escape(back.reason)}</span>`}</form>` : '';
    return `<section class="take-over" aria-label="Take control" data-state="taken_over">${callout({ tone: 'attention', icon: 'terminal', title: takeOverWords(current, viewer?.id), body: `<p>${escape(`The Run stopped at a safe point${current.yieldedAt ? ` at ${time(current.yieldedAt)}` : ''}. Nothing runs until it is handed back.`)}</p>${whereTheWorkIs(current)}` })}${commandRow('In Claude Code, in a clone of the repository', commands.plugin)}${commands.git ? commandRow('Or with git', commands.git) : ''}${form}${failed}</section>`;
  }
  const history = current?.state === 'handed_back' && !partOfACorrection(detail, current) ? `<p class="meta">${escape(`${takeOverWords(current, viewer?.id)}${current.handedBackAt ? ` at ${time(current.handedBackAt)}` : ''}; Ploeg continues on ${current.branch || 'the branch'}.`)}</p>`
    : current?.state === 'ended' ? `<p class="meta">${escape(`${takeOverWords(current, viewer?.id)}: the attempt closed another way first.`)}</p>` : '';
  if (!offer) return history || failed ? `<section class="take-over" aria-label="Take control" data-state="${escape(current?.state ?? 'idle')}">${history}${failed}</section>` : '';
  const lead = 'Stop the agent at its next safe point and finish the work yourself. Ploeg commits what the agent left uncommitted to the Work Item’s branch, so nothing it did is lost, and gives back what the Run did not spend.';
  const control = button({ label: offer.actFor ? `Take control for ${offer.actFor}` : 'Take control', icon: 'pause-circle', size: 'sm', action: 'work-take-control', data: { id: detail.item.id, ...(offer.shiftId ? { shift: offer.shiftId } : {}), ...(offer.actFor ? { actFor: offer.actFor } : {}) }, disabled: !offer.enabled || busy, busy, title: offer.enabled ? '' : offer.reason });
  return `<section class="take-over" aria-label="Take control" data-state="${offer.enabled ? 'offered' : 'refused'}"><p class="field-label">Take control</p><p class="meta">${escape(lead)}</p><p>${control}${correct ? ` ${correct}` : ''}${offer.enabled ? '' : ` <span class="meta take-over-reason">${escape(offer.reason)}</span>`}</p>${history}${failed}</section>`;
}

/** The confirmation dialog for Take control: what stops, where the work goes and what it costs. */
export function takeControlDialogMarkup(detail, offer) {
  const branch = (detail.shifts ?? []).find(shift => !shift.closedAt)?.branch || detail.item.latestShift?.branch || 'the Work Item’s branch';
  const runs = offer.runs.map(run => `the ${run.role || 'agent'} Run`).join(', ');
  return `<form data-form="work-take-control" data-id="${escape(detail.item.id)}"${offer.shiftId ? ` data-shift="${escape(offer.shiftId)}"` : ''}${offer.actFor ? ` data-act-for="${escape(offer.actFor)}"` : ''} class="work-take-control-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">${escape(offer.actFor ? `Take control for ${offer.actFor}?` : 'Take control?')}</h2>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body"><p>${escape(`Ploeg asks ${runs} to stop at its next safe point, within about 20 seconds plus the tool call it may be finishing. The worker commits what the agent left uncommitted as one marked work in progress commit and pushes it to ${branch}, without forcing. If a pull request is open, that push updates it and may start its CI.`)}</p><p>${escape('The Work Item then waits for you. What the Run did not spend goes back to the attempt, and Hand back resumes the Round from your latest commit.')}</p></div><footer class="dialog-footer">${button({ label: 'Keep it running', action: 'close-dialog' })}${button({ label: 'Take control', icon: 'pause-circle', variant: 'primary', type: 'submit' })}</footer></form>`;
}

