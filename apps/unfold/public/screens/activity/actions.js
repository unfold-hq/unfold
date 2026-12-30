import { confirmationText, outcomes, recordRow, targetLink, visibilityHint } from '../../action-log.js';
import { escape } from '../../core/dom.js';
import { plural } from '../../core/format.js';
import { badge, button, callout, emptyState, field, note, page, row, rows, skeleton, timeAgo, toolbar } from '../../core/ui.js';
import { choiceFilter, listEnd } from '../feeds/filters.js';
import { activityTabs } from './page.js';

const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

function about(target) {
  const link = targetLink(target);
  if (!link) return '';
  return link.href ? `<a href="${escape(link.href)}">${escape(link.label)}</a>` : escape(link.label);
}

/**
 * One thing a person did: what, by whom, through which channel and with which confirmation. Only what was refused or
 * failed has a mark.
 * @param {object} entry A row of `recordRow` or `engineRows`.
 * @param {{ userId?: string, withTarget?: boolean }} [options] `withTarget` names what it was about, with a link.
 */
export function actionRow(entry, { userId, withTarget = false } = {}) {
  const outcome = outcomes[entry.outcome] ?? outcomes.failed, done = entry.outcome === 'done', you = Boolean(entry.userId) && entry.userId === userId;
  return row({
    icon: outcome.glyph, tone: done ? undefined : outcome.tone, title: capital(entry.what),
    badge: done ? '' : badge({ tone: outcome.tone, label: entry.status ? `${outcome.label} · ${entry.status}` : outcome.label, size: 'sm' }),
    meta: [withTarget ? about(entry.target) : '', escape(`${entry.person}${you ? ' (you)' : ''}`), escape(entry.source === 'engine' ? 'recorded by Ploeg' : `through ${entry.channel}`), escape(confirmationText(entry))], time: timeAgo(entry.at),
  });
}

function peopleOf(people = [], userId, chosen) {
  const list = [...people];
  if (userId && !list.some(person => person.userId === userId)) list.unshift({ userId, userName: '' });
  if (chosen && chosen !== 'all' && !list.some(person => person.userId === chosen)) list.push({ userId: chosen, userName: chosen });
  return list.map(({ userId: value, userName }) => ({ value, label: value === userId ? userName ? `${userName} (you)` : 'You' : userName }));
}

function filters(view, { admin, userId }) {
  const channels = [...new Set([...(view.facets?.channels ?? []).map(entry => entry.channel), ...(view.channel ? [view.channel] : [])])];
  return toolbar([
    admin ? field({ id: 'actions-person', label: 'Person', inline: true, type: 'select', value: view.person, options: [{ value: 'all', label: 'Everyone' }, ...peopleOf(view.facets?.people, userId, view.person)] }) : '',
    choiceFilter({ id: 'actions-outcome', label: 'Outcome', all: 'Any outcome', options: Object.entries(outcomes).map(([value, { label }]) => ({ value, label })), value: view.outcome }),
    choiceFilter({ id: 'actions-channel', label: 'Channel', all: 'Any channel', options: channels, value: view.channel }),
    view.rangeControl ?? '',
  ]);
}

function nothing(view, admin) {
  const filtered = Boolean(view.outcome || view.channel);
  return emptyState({
    icon: 'user', title: filtered ? 'No actions match these filters' : admin && view.person === 'all' ? 'Nobody acted in this period' : 'No actions in this period',
    body: `<p>${filtered ? 'Choose Any outcome and Any channel, or a longer period.' : 'Approving, rejecting, stopping, asking, handing a task to a Team or steering a session, in the browser or through an editor or MCP client, shows up here.'}</p>`,
    actions: button({ label: 'Zoom out', icon: 'zoom-out', size: 'sm', action: 'actions-range-zoom-out' }),
  });
}

/**
 * Who did what: one line for each thing a person did, newest first.
 * @param {object} view The page state of `views/actions.js`, with the markup of the time picker as `rangeControl`.
 * @param {{ admin: boolean, userId?: string }} options
 */
export function actionsPage(view, { admin, userId }) {
  const found = (view.records ?? []).map(recordRow);
  const above = [filters(view, { admin, userId }), admin ? '' : note({ text: visibilityHint({ admin }) })], tabs = activityTabs('actions');
  if (view.records === null) return tabs + page([...above, view.error ? `<div role="alert">${emptyState({ icon: 'x-circle', tone: 'danger', title: 'Could not load who did what', body: `<p>${escape(view.error)}</p>`, actions: button({ label: 'Try again', action: 'actions-retry' }) })}</div>` : `<div aria-busy="true">${skeleton({ rows: 4, variant: 'list' })}</div>`]);
  if (!found.length) return tabs + page([...above, nothing(view, admin)]);
  return tabs + page([
    ...above, rows(found.map(entry => actionRow(entry, { userId, withTarget: true })), { framed: true, label: 'Who did what, newest first' }),
    view.error ? `<div role="alert">${callout({ tone: 'attention', title: 'Could not load older actions', body: `<p>${escape(view.error)}</p>` })}</div>` : '',
    listEnd({ id: 'actions-older', action: 'actions-older', more: Boolean(view.nextBefore), covered: false, busy: Boolean(view.loadingOlder), filling: false, outside: '', last: 'No older actions in this period.', loaded: `${plural(found.length, 'action')} loaded` }),
  ], { id: 'actions-list' });
}
