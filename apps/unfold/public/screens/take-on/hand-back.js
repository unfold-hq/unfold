import { escape } from '../../core/dom.js';
import { button, callout, dialogFrame, dl, field, meter } from '../../core/ui.js';
import { workItemRef } from '../work/records.js';

/**
 * The question before a Work Item is handed back: what Ploeg resumes, from where and on which budget, with a note for
 * the next Run. An offer that is refused shows its reason and no live button.
 * @param {object} detail
 * @param {{ enabled?: boolean, reason?: string, actFor?: string }|null} offer From `handBackOffer(detail, viewer)`.
 */
export function handBackDialog(detail, offer) {
  const { item } = detail, enabled = Boolean(offer?.enabled), label = offer?.actFor ? `Hand back for ${offer.actFor}` : 'Hand back';
  const shift = (detail.shifts ?? []).find(entry => !entry.closedAt) ?? item.latestShift ?? null;
  return dialogFrame({
    form: 'take-on-hand-back', title: `${label}?`, subtitle: [item.title || `Work Item ${item.id}`, workItemRef(item)].filter(Boolean).join(' · '), data: { id: item.id }, closeAction: 'ploeg-dialog-close',
    body: [
      '<p>Ploeg resumes the Round that stopped on the same branch, from your latest commit, with the budget the attempt had left. Its Runs spend from that budget again. Commit and push your changes first.</p>',
      shift ? dl([['Spend so far', meter({ settled: shift.spentUsd, reserved: shift.reservedUsd, authorized: shift.budgetUsd, demo: Boolean(detail.demo), label: '' })]], { rows: true }) : '',
      field({ id: 'take-on-hand-back-note', label: 'Note for the next Run', optional: true, name: 'note', type: 'textarea', rows: 3, maxlength: 4096, placeholder: 'What you changed and what Ploeg should do next', disabled: !enabled }),
      enabled ? '' : callout({ tone: 'neutral', title: detail.demo ? 'Not available in the demo' : 'You cannot hand this back', body: `<p>${escape(offer?.reason || 'Ploeg would refuse this hand-back.')}</p>` }),
    ],
    actions: [button({ label: 'Keep it', action: 'ploeg-dialog-close', autofocus: true }), button({ label, icon: 'undo', variant: 'primary', type: 'submit', disabled: !enabled })],
  });
}
