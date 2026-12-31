import { canDecide } from '../../core/insights.js';
import { plural } from '../../core/format.js';
import { emptyState, page, rows, skeleton, standing } from '../../core/ui.js';
import { readFailure, staleNotice } from '../feeds/notices.js';
import { proposalRow } from './proposal.js';

const answers = Object.freeze({ approveAction: 'ploeg-approve', rejectAction: 'ploeg-reject' });

function waiting({ items, truncated }, decide) {
  const what = plural(items.length, 'proposal waits', 'proposals wait');
  return standing({
    id: 'proposed-waiting', head: `${truncated ? 'More than ' : ''}${what} for ${decide ? 'your answer' : 'an answer'}`, tone: decide ? 'attention' : undefined, icon: 'proposed',
    sub: decide ? 'Approving queues the work for its Team, which pays for it. Ploeg does not report Team budgets to Unfold yet, so no amounts are shown.' : 'You can read proposed work. An operator or administrator approves or rejects it.',
  });
}

/**
 * Proposed: work that agents suggested while they worked, one line for each with Approve and Reject for whoever may
 * decide. A line opens into the whole brief, where it came from and which budget it spends.
 * @param {object} view `state.ploegProposed`, with `unfolded` the ids that stand open.
 * @param {object|null} user
 * @param {number} [now]
 */
export function proposedPage(view, user, now = Date.now()) {
  if (!view.items) return page([view.error ? readFailure(view.error, 'proposed work') : `<div aria-busy="true">${skeleton({ variant: 'list', rows: 3 })}</div>`]);
  if (!view.items.length) return page([staleNotice(view), emptyState({ icon: 'check-circle', tone: 'success', title: 'No proposed work waits for you', body: '<p>When an agent proposes a Work Item while it works, it waits here until someone approves it.</p>' })]);
  const decide = canDecide(user);
  return page([
    staleNotice(view), waiting(view, decide),
    rows(view.items.map(entry => proposalRow(entry, { ...(decide ? answers : {}), expandAction: 'proposal-fold', open: Boolean(view.unfolded?.has(String(entry.id))), busy: view.busy, now })), { framed: true, label: 'Proposals' }),
  ]);
}
