import { button, row, rows, section, stateBadge } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { attributionLine, howLinked, linkedStates, linkedStatusLine, sessionPlace, sessionTitle } from '../../core/linked-sessions.js';

function sessionRow(session, { now, canChange, workItemId }) {
  const how = howLinked(session, workItemId);
  return row({
    icon: 'terminal', title: sessionTitle(session), href: `#linked-session/${encodeURIComponent(session.id)}`, badge: stateBadge(linkedStates[session.state] ?? linkedStates.idle),
    text: linkedStatusLine(session, now),
    meta: [`${sessionPlace(session)}${session.model ? `, ${session.model}` : ''}`, session.mine ? 'you' : session.ownerName, session.branch ? `branch ${session.branch}` : '', attributionLine(session), how ? `linked ${how}` : ''].filter(Boolean).map(escape),
    controls: canChange && session.mine ? button({ label: 'Unlink', icon: 'x', variant: 'ghost', size: 'sm', action: 'linked-session-unlink', data: { id: session.id, workItem: workItemId } }) : '',
  });
}

/**
 * The sessions people run outside Unfold that are linked to this Work Item, each with its state, owner, branch and
 * AI-written lines. Empty when none is linked.
 */
export function linkedSessionsPart(detail, linked, { now = Date.now(), canChange = true, open = false } = {}) {
  if (!linked || linked.error || !linked.sessions?.length) return '';
  return section({
    id: 'work-linked-sessions', title: 'Agent sessions of people', count: linked.sessions.length, level: 3, fold: true, open, note: 'On their own computers, linked here',
    body: rows(linked.sessions.map(session => sessionRow(session, { now, canChange, workItemId: detail.item.id })), { framed: true }),
  });
}
