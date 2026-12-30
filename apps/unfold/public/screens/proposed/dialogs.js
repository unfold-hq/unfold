import { escape } from '../../core/dom.js';
import { button, callout, dialogFrame, dl, field } from '../../core/ui.js';
import { repositoryOf } from './proposal.js';

const titleOf = entry => entry.title || `Work Item ${entry.id}`;

/** The question before a proposal is approved: what approving queues, whose budget it spends and where it runs. The dialog closes with `confirm`. */
export function approveDialog(entry, demo) {
  const { name, missing } = repositoryOf(entry);
  return dialogFrame({
    title: 'Approve this proposal?', subtitle: titleOf(entry), answers: true, closeAction: 'ploeg-dialog-close',
    body: [
      '<p>Ploeg queues it for its Team. A worker picks it up and its Runs start spending.</p>',
      dl([
        ['Queued for', `The ${escape(entry.team)} Team`], ['Pays for it', `The ${escape(entry.team)} Team’s budget. Ploeg does not report that budget to Unfold yet, so Unfold cannot show the amount.`],
        ['Repository', escape(missing ? `${name}. ${missing}` : name)], ...(entry.ready === false ? [['Readiness', 'Needs refinement. It may wait in the queue until someone refines it.']] : []),
      ], { rows: true }),
      demo ? callout({ tone: 'neutral', body: '<p>Demo: approving changes only this demo’s sample data. Nothing is dispatched and nothing is spent.</p>' }) : '',
    ],
    actions: [button({ label: 'Keep it proposed', type: 'submit', value: 'cancel', autofocus: true }), button({ label: 'Approve and queue', icon: 'check', variant: 'primary', type: 'submit', value: 'confirm' })],
  });
}

/** The form to reject a proposal: a reason that has to be given, and what rejecting does. */
export function rejectDialog(entry, demo, { error = '', reason = '' } = {}) {
  return dialogFrame({
    title: 'Reject this proposal?', subtitle: titleOf(entry), form: 'ploeg-reject', data: { id: entry.id }, closeAction: 'ploeg-dialog-close',
    body: [
      `<p>${demo ? 'In this demo the proposal is withdrawn from the sample data. Nothing is dispatched.' : 'Ploeg marks it Done without running it and keeps your reason in its history. The Work Item it came from does not change.'}</p>`,
      field({ id: 'proposal-reject-reason', label: 'Reason', name: 'reason', type: 'textarea', rows: 3, maxlength: 4096, required: true, autofocus: true, value: reason, hint: 'Say why, so the Team can learn from it.', error }),
    ],
    actions: [button({ label: 'Keep it proposed', action: 'ploeg-dialog-close' }), button({ label: 'Reject', variant: 'danger', type: 'submit' })],
  });
}
