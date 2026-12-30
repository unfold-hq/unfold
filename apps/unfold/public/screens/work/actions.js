import { badge, button, callout, emptyState, note, row, rows, section, skeleton, stack, timeAgo } from '../../components/index.js';
import { confirmationText, exportButtons, outcomes, visibilityHint, workActionRows } from '../../action-log.js';
import { escape } from '../../core/dom.js';
import { plural } from '../../core/format.js';

const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

function actionRow(entry, userId) {
  const outcome = outcomes[entry.outcome] ?? outcomes.failed;
  const you = entry.userId && userId && entry.userId === userId;
  return row({
    icon: outcome.glyph, tone: entry.outcome === 'done' ? undefined : outcome.tone, title: capital(entry.what),
    badge: entry.outcome === 'done' ? '' : badge({ tone: outcome.tone, label: entry.status ? `${outcome.label} · ${entry.status}` : outcome.label, size: 'sm' }),
    meta: [`${entry.person}${you ? ' (you)' : ''}`, entry.source === 'engine' ? 'recorded by Ploeg' : `through ${entry.channel}`, confirmationText(entry)].map(escape), time: timeAgo(entry.at),
  });
}

function listOf(loaded, found, { admin, userId, workItemId }) {
  if (!loaded) return `<div aria-busy="true">${skeleton({ rows: 2, variant: 'list' })}</div>`;
  if (loaded.error && !found.length) return emptyState({ icon: 'x-circle', tone: 'danger', compact: true, title: 'Could not load who did what', body: `<p role="alert">${escape(loaded.error)}</p>`, actions: button({ label: 'Try again', action: 'work-actions-retry', data: { id: workItemId } }) });
  if (!found.length) return emptyState({ icon: 'user', compact: true, title: admin ? 'Nobody has acted on this Work Item yet' : 'You have not acted on this Work Item yet', body: '<p>Approving, rejecting, stopping, asking or adding a file here, or through an editor or MCP client, shows up in this list.</p>' });
  return stack([
    loaded.error ? callout({ tone: 'attention', title: 'Unfold’s records could not be read', body: `<p role="alert">${escape(loaded.error)}</p>` }) : '',
    rows(found.map(entry => actionRow(entry, userId)), { label: 'Who did what on this Work Item', framed: true }),
    loaded.nextBefore ? note({ html: `${escape(`Showing the latest ${plural(loaded.records.length, 'action')} from Unfold.`)} <a href="#activity/actions">See them all on Activity</a>` }) : '',
  ]);
}

function said(loaded, found, admin) {
  if (!loaded) return '';
  if (loaded.error && !found.length) return 'Could not be loaded';
  if (found.length) return 'What people did, newest first';
  return admin ? 'Nobody has acted on it yet' : 'You have not acted on it yet';
}

/**
 * Who did what on one Work Item. `model.actions` is `{ records, nextBefore, error }` or null while loading;
 * `detail.events` adds the events of Ploeg that name their person.
 */
export function actionsPart(detail, model) {
  const loaded = model.actions;
  const admin = model.userRole === 'admin';
  const found = workActionRows(loaded?.records, detail);
  return section({
    id: 'work-actions', title: 'Who did what', count: found.length || null, level: 3, fold: true, open: Boolean(model.openSections?.has('work-actions')), note: said(loaded, found, admin),
    description: visibilityHint({ admin, engine: true }), body: listOf(loaded, found, { admin, userId: model.userId, workItemId: detail.item.id }), actions: exportButtons({ action: 'work-actions-export', shown: found.length > 0 }),
  });
}
