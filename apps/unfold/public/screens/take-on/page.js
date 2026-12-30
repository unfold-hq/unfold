import { escape } from '../../core/dom.js';
import { money, plural, timeHtml } from '../../core/format.js';
import { mayTakeOn, takeOnLists } from '../../core/take-on.js';
import { button, callout, emptyState, page, row, rows, section, skeleton, standing } from '../../core/ui.js';
import { workItemRef } from '../../ploeg.js';
import { readFailure, staleNotice } from '../feeds/notices.js';
import { proposalRow } from '../proposed/proposal.js';

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

function spent(item, demo) {
  if (demo) return '';
  const shift = item.latestShift, used = shift?.spentUsd ?? item.spentUsd;
  const allowed = isNumber(shift?.budgetUsd) ? ` of ${money(shift.budgetUsd)}` : '';
  return isNumber(used) ? `${money(used)}${allowed}` : allowed ? `up to ${money(shift.budgetUsd)}` : '';
}

const kinds = Object.freeze({
  handBack: { text: () => 'A person took the Run over. Hand it back once the change is pushed.', mark: () => ({ icon: 'pause-circle', tone: 'attention' }), action: 'take-on-hand-back', button: { label: 'Hand back', icon: 'undo' } },
  stop: { text: item => item.state === 'leased' ? 'An agent works on it now' : 'Waits for a worker', mark: item => item.state === 'leased' ? { live: true, tone: 'live' } : { icon: 'circle-dashed' }, action: 'take-on-stop', button: { label: 'Stop', icon: 'x-circle' } },
});

function workRow(item, kind, { decide, demo, now }) {
  const id = String(item.id), title = item.title || `Work Item ${id}`, { text, mark, action, button: shown } = kinds[kind];
  return row({
    id: `take-on-${id}`, titleId: `take-on-${id}-title`, title, href: `#work/${encodeURIComponent(id)}`, ...mark(item), text: text(item),
    meta: [item.team || 'Team not reported', workItemRef(item), spent(item, demo)].map(fact => escape(fact ?? '')), time: timeHtml(item.updatedAt, { now }),
    controls: decide ? button({ id: `${action}-${id}`, action, data: { id }, ariaLabel: `${shown.label}: ${title}`, ...shown }) : '',
  });
}

const parts = Object.freeze([
  { kind: 'approve', title: 'To approve', description: 'Agents proposed these. Nothing runs until someone approves.', from: 'waiting' },
  { kind: 'handBack', title: 'Taken over', description: 'A person holds these. Ploeg continues once they are handed back.', from: 'waiting' },
  { kind: 'stop', title: 'Running and queued', description: 'Stop withdraws the Work Item and stops what it runs.', from: 'active' },
]);

function part({ kind, title, description, from }, items, context, errors) {
  const failed = errors?.[from];
  if (!items.length && !failed) return '';
  const line = item => kind === 'approve' ? proposalRow(item, { actions: context.decide ? { approve: 'take-on-approve' } : undefined, size: 'md', now: context.now }) : workRow(item, kind, context);
  return section({
    id: `take-on-${kind}`, title, count: items.length, description,
    body: [failed ? callout({ tone: 'attention', title: 'Could not read this part', body: `<p>${escape(failed)}</p>` }) : '', rows(items.map(line), { framed: true })],
  });
}

function whatWaits({ approve, handBack, stop }, decide) {
  if (!decide) return standing({ id: 'take-on-now', head: 'You can read this work', sub: 'An operator or administrator approves it, hands it back or stops it.' });
  const waiting = approve.length + handBack.length;
  const going = stop.length ? `${plural(stop.length, 'Work Item runs or waits', 'Work Items run or wait')} for an agent. You can stop ${stop.length === 1 ? 'it' : 'each of them'}.` : 'Nothing runs or waits for an agent.';
  return standing({ id: 'take-on-now', head: waiting ? `${plural(waiting, 'Work Item waits', 'Work Items wait')} for you` : 'Nothing waits for you', tone: waiting ? 'attention' : undefined, icon: waiting ? 'alert' : 'check-circle', sub: going });
}

/**
 * Take on: the work a person can move with one press, on a phone too. Proposals to approve, work somebody took over
 * and can hand back, and what runs or waits and can be stopped. Viewers read the list and are told who decides.
 * @param {{ data: object|null, error: { message?: string, code?: string }|null }} view
 * @param {{ role?: string }|null} user
 * @param {number} [now]
 */
export function takeOnPage(view, user, now = Date.now()) {
  if (!view.data) return page([view.error ? readFailure(view.error, 'the work you can take on') : `<div aria-busy="true">${skeleton({ variant: 'list', rows: 4 })}</div>`]);
  const decide = mayTakeOn(user), lists = takeOnLists(view.data), context = { decide, demo: Boolean(view.data.demo), now };
  const shown = parts.map(each => part(each, lists[each.kind], context, view.data.errors)).filter(Boolean);
  if (!shown.length) return page([staleNotice(view), emptyState({ icon: 'check-circle', tone: 'success', title: 'Nothing to take on', body: '<p>No proposal waits for approval, nothing is taken over and nothing runs.</p>' })]);
  return page([staleNotice(view), whatWaits(lists, decide), ...shown]);
}
