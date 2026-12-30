import { button, callout, connectNotOffered, connectNotServed, connectionsRefused, emptyState, errorCodeNote, note, ploegUnconfigured, skeleton, stack } from '../index.js';
import { icon } from '../../core/icons.js';
import { meta, story } from './shared.js';

export default meta('Messages', {
  about: 'A note explains. A callout says what went wrong, or what a person must know before they act. An empty screen says what comes here and how.',
  uses: ['note', 'callout', 'errorCodeNote', 'emptyState', 'skeleton', 'ploegUnconfigured', 'connectionsRefused', 'connectNotServed', 'connectNotOffered'],
});

export const Notes = story(() => stack([note({ text: 'These figures are a minute old.', icon: 'clock' }), note({ text: 'Spend reaches Unfold after the agent stops.' })]));

export const Callouts = story(() => stack([
  callout({ tone: 'attention', title: 'GitLab does not answer', body: '<p>New work waits until it does. Nothing is lost.</p>', actions: button({ label: 'Try again', size: 'sm' }) }),
  callout({ tone: 'danger', title: 'This was not saved', body: `<p>Someone changed it meanwhile.</p>${errorCodeNote('stale_version')}` }),
  callout({ tone: 'severe', title: 'Ploeg does not answer', body: '<p>No agent of any project can start. Pages show the last data they read.</p>' }),
  callout({ body: '<p>What you change here stays in this demo.</p>' }),
]));

export const NothingYet = story(() => emptyState({ icon: 'inbox', title: 'Nothing waits for you', body: '<p>Agents work on three things. You hear it here when one needs you.</p>', actions: button({ label: 'See what they do' }) }));

export const NothingInAPart = story(() => stack([
  emptyState({ icon: 'search', title: 'No work matches', body: '<p>Try another Team or fewer words.</p>', actions: button({ label: 'Clear the filters', size: 'sm' }), compact: true }),
  emptyState({ icon: 'x-circle', tone: 'danger', title: 'Could not read the Runs', body: '<p>Ploeg did not answer within 10 seconds.</p>', actions: button({ label: 'Try again', size: 'sm', icon: 'refresh' }), compact: true }),
], { gap: 'lg' }));

export const Loading = story(() => stack(['list', 'text', 'table', 'cards'].map(variant => skeleton({ rows: 2, variant })), { gap: 'xl' }));

export const Toasts = story(() => stack([
  `<div class="toast" data-tone="success">${icon('check-circle')}<span class="toast-message">Approved. It is queued for delivery.</span></div>`,
  `<div class="toast" data-tone="info">${icon('info')}<span class="toast-message">Auto-refresh paused.</span></div>`,
  `<div class="toast" data-tone="danger">${icon('x-circle')}<span class="toast-message">Could not refresh. Ploeg did not answer.</span><div class="toast-actions">${button({ label: 'Try again', size: 'sm', variant: 'ghost' })}</div></div>`,
]));

export const PloegIsNotConfigured = story(() => ploegUnconfigured());

export const ConnectingIsNotPossible = story(() => stack([
  connectionsRefused({ name: 'GitLab', action: 'design-again', refused: { code: 'admin_token_refused', message: 'Ploeg refused the token of Unfold.', install: 'ploeg.adminToken' } }),
  connectNotServed({ name: 'ClickUp', served: false, action: 'design-again' }),
  connectNotServed({ name: 'ClickUp', served: null, action: 'design-again' }),
  connectNotOffered({ name: 'ClickUp' }),
], { gap: 'lg' }));
