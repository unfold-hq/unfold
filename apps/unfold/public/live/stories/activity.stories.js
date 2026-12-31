import { exportButtons } from '../../action-log.js';
import { pageHeader } from '../../core/ui.js';
import { actionsPage } from '../../screens/activity/actions.js';
import { activityPage } from '../../screens/activity/page.js';
import { meta } from './shared.js';

const noon = new Date();
noon.setHours(12, 0, 0, 0);
const now = noon.getTime();
const ago = minutes => new Date(now - minutes * 60_000).toISOString();
const event = (id, minutes, action, workItemId, workItemTitle, more = {}) => ({ id: String(id), at: ago(minutes), actor: 'ploegd:shift-engine', action, workItemId, workItemTitle, team: 'delivery', detail: {}, ...more });

const delivery = 'Show the delivery date on the order confirmation';
const pickUp = 'Keep the reservation when a customer changes the pick-up location while the payment is still being processed';
const events = [
  event(940, 4, 'work_item.awaiting_review', '311', delivery, { detail: { reason: 'plan complete; a person is asked to review and merge' } }),
  event(938, 22, 'outcome.pr_updated', '311', delivery, { actor: 'team:delivery' }),
  event(935, 31, 'run.claimed', '311', delivery, { actor: 'team:delivery', detail: { role: 'implementer', round: 2, writes: true } }),
  event(931, 60, 'work_item.rejected', '306', 'Split the return costs into their own page', { actor: 'operator:unfold:u-sam', actorName: 'Sam', detail: { reason: 'already part of the refund page' } }),
  event(930, 75, 'work_item.needs_human', '309', pickUp, { detail: { reason: 'the reviewer kept asking for changes and the fix-round cap was reached' } }),
  event(921, 95, 'run.expired', '309', pickUp),
  event(910, 1300, 'work_item.queued', '309', pickUp, { actor: 'webhook:vikunja' }),
  event(908, 1330, 'work_item.done', '302', 'Clarify the refund period', { detail: { reason: 'pull request merged' }, team: 'research' }),
];

const action = (id, minutes, name, more = {}) => ({ id, at: ago(minutes), userId: 'u-sam', userName: 'Sam', role: 'operator', action: name, channel: 'browser', status: 200, outcome: 'done', target: { kind: 'work-item', id: '311' }, inputs: {}, ...more });
const records = [
  action(31, 6, 'POST /api/ploeg/work-items/:id/approve'),
  action(30, 24, 'POST /api/ploeg/work-items/:id/cancel', { outcome: 'refused', status: 409, channel: 'vscode', target: { kind: 'work-item', id: '309' } }),
  action(29, 90, 'POST /api/ploeg/work-items/:id/questions/:id/answer', { userId: 'u-kim', userName: 'Kim', confirmation: 'work.answer:41', channel: 'mcp' }),
  action(28, 1600, 'POST /api/client-projects', { outcome: 'failed', status: 502, target: { kind: 'project', id: 'order-service', name: 'Order service' } }),
];

function draw({ unfolded = [], teams = ['delivery', 'research'], ...more }) {
  const view = { events, nextCursor: null, latest: null, demo: false, error: null, ...more, unfolded: new Set(unfolded) };
  return `${pageHeader({ title: 'Activity', subtitle: 'What happened to the work of your Teams, newest first.' })}${activityPage(view, teams, { user: { id: 'u-kim' }, now })}`;
}

function drawActions({ admin = true, ...more }) {
  const view = { person: 'all', outcome: '', channel: '', records, nextBefore: null, error: '', loadingOlder: false, facets: { people: [{ userId: 'u-sam', userName: 'Sam' }, { userId: 'u-kim', userName: 'Kim' }], channels: [{ channel: 'browser' }, { channel: 'vscode' }] }, collecting: '', ...more };
  return `${pageHeader({ title: 'Activity', subtitle: 'What everyone did in Unfold, newest first.', actions: exportButtons({ action: 'actions-export', shown: Boolean(view.records?.length), collecting: view.collecting }) })}${actionsPage(view, { admin, userId: 'u-kim' })}`;
}

export default meta({ title: 'Screens/Activity', frame: 'page', render: draw });

const newest = events[0].id;
export const TwoDays = { args: { nextCursor: '908' } };
export const Unfolded = { args: { unfolded: events.map(({ at, workItemId }) => `${dayOf(at)}-${workItemId}`) } };
export const NewEvents = { args: { events: events.slice(1), latest: { events: [{ ...events[0], id: newest }], nextCursor: null } } };
export const OneKind = { args: { kind: 'spend' } };
export const NothingYet = { args: { events: [] } };
export const Loading = { args: { events: null } };
export const NotReachable = { args: { events: null, error: { code: '', message: 'Ploeg did not answer in 10 seconds.' } } };
export const WhoDidWhat = { render: drawActions, args: { nextBefore: 27 } };
export const WhoDidWhatAlone = { render: drawActions, args: { admin: false, records: [] } };
export const WhoDidWhatNotRead = { render: drawActions, args: { records: null, error: 'Unfold did not answer.' } };

function dayOf(at) {
  const day = new Date(at);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}
