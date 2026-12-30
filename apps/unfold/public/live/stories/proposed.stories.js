import { pageHeader } from '../../core/ui.js';
import { approveDialog, rejectDialog } from '../../screens/proposed/dialogs.js';
import { proposedPage } from '../../screens/proposed/page.js';
import { handBackDialog } from '../../screens/take-on/hand-back.js';
import { takeOnPage } from '../../screens/take-on/page.js';
import { meta } from './shared.js';

const now = Date.now();
const ago = minutes => new Date(now - minutes * 60_000).toISOString();
const proposal = {
  id: '330', state: 'proposed', title: 'Add a test for negative half-cent totals', team: 'delivery', createdKind: 'discovered', ready: true, createdAt: ago(26), externalId: 'run-53-1', sourceWorkItemId: '311', sourceTitle: 'Round half-cent totals consistently',
  target: { owner: 'example', repo: 'order-service', baseBranch: 'main' }, descriptionMarkdown: 'The rounding of a negative half cent has no test. A refund of € 0,005 now rounds away from zero.\n\n- Add a case to `totals.test.ts`.\n- Keep the rounding as it is.',
};
const unrouted = { ...proposal, id: '331', title: 'Clarify which markets the research brief covers', team: 'research', createdKind: 'clarify', ready: false, createdAt: ago(240), externalId: 'x', sourceTitle: 'Collect the evidence for the market brief', target: null, descriptionMarkdown: '' };
const operator = { id: 'u-kim', role: 'operator' };
const refused = { code: '', message: 'Ploeg did not answer in 10 seconds.' };
const held = { id: '309', state: 'needs_human', reasonCode: 'taken_over', reason: 'taken over', title: 'Keep the reservation when a customer changes the pick-up location while the payment is still being processed', team: 'delivery', externalRef: 'ORDER-309', updatedAt: ago(70), latestShift: { spentUsd: 1.62, budgetUsd: 3, reservedUsd: 0 } };
const running = { id: '318', state: 'leased', title: 'Send a reminder a day before the delivery', team: 'delivery', externalRef: 'ORDER-318', updatedAt: ago(9), latestShift: { spentUsd: 0.31, budgetUsd: 3, reservedUsd: 1.5 } };
const queued = { id: '320', state: 'queued', title: 'Count returns in the stock overview', team: 'research', externalRef: 'ORDER-320', updatedAt: ago(1), latestShift: { budgetUsd: 3 } };

const drawProposed = ({ user = operator, unfolded = [], ...more }) => `${pageHeader({ title: 'Proposed', subtitle: 'Work that agents proposed while they worked. Nothing runs until someone approves it.' })}${proposedPage({ items: [proposal, unrouted], busy: false, error: null, truncated: false, ...more, unfolded: new Set(unfolded) }, user, now)}`;
const drawTakeOn = ({ user = operator, data = { waiting: [proposal, unrouted, held], active: [running, queued] }, error = null }) => `${pageHeader({ title: 'Take on', subtitle: 'Work you can approve, hand back or stop.' })}${takeOnPage({ data, error }, user, now)}`;
const drawDialog = ({ markup }) => `<dialog class="dialog" open aria-labelledby="confirm-title">${markup}</dialog>`;

export default meta({ title: 'Screens/Proposed and Take on', frame: 'page', render: drawProposed });

export const TwoWait = { args: { unfolded: ['330'] } };
export const Deciding = { args: { busy: '330' } };
export const ForAReader = { args: { user: { id: 'u-lee', role: 'viewer' } } };
export const NothingProposed = { args: { items: [] } };
export const Loading = { args: { items: null } };
export const NotReachable = { args: { items: null, error: refused } };
export const Approve = { render: drawDialog, args: { markup: approveDialog(unrouted, false) } };
export const Reject = { render: drawDialog, args: { markup: rejectDialog(proposal, false, { error: 'Write a reason before you reject it.' }) } };
export const TakeOn = { render: drawTakeOn, args: {} };
export const TakeOnForAReader = { render: drawTakeOn, args: { user: { id: 'u-lee', role: 'viewer' } } };
export const TakeOnHalfRead = { render: drawTakeOn, args: { data: { waiting: [], active: [running], errors: { waiting: refused.message } } } };
export const NothingToTakeOn = { render: drawTakeOn, args: { data: { waiting: [], active: [] } } };
export const HandBack = { render: drawDialog, args: { markup: handBackDialog({ item: held, shifts: [] }, { enabled: true }) } };
export const HandBackRefused = { render: drawDialog, args: { markup: handBackDialog({ item: held, shifts: [], demo: true }, { enabled: false, reason: 'The demo has no Run to resume.' }) } };
