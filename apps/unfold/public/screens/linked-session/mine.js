import { button, emptyState, figures, note, row, rows, section, segmented, skeleton, timeAgo } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { failureCallout } from '../../core/failure.js';
import { compactCount, money, plural } from '../../core/format.js';
import { attributionLine, linkedStates, sessionPlace, sessionTitle } from '../../core/linked-sessions.js';

/** What a person's own sessions add up to over a window, from `GET /api/linked-sessions/digest`. */
export function digestMarkup(digest) {
  if (!digest) return '';
  const days = digest.window === '30d' ? '30 days' : '7 days';
  const counted = [
    { label: 'Sessions', value: compactCount(digest.active), means: `${compactCount(digest.started)} started in the last ${days}` },
    { label: 'Work Items', value: compactCount(digest.workItems), means: 'Linked to those sessions' },
    { label: 'Commits', value: compactCount(digest.commits), means: `${compactCount(digest.aiLines)} AI-written ${digest.aiLines === 1 ? 'line' : 'lines'}` },
    { label: 'API-price estimate', value: digest.costUsd === null ? 'Not reported' : money(digest.costUsd), means: digest.costReason || (digest.uncosted ? `Claude Code sessions only: ${plural(digest.uncosted, 'other session')} reported no cost. A Claude plan is not billed this.` : 'Claude Code’s own estimate. A Claude plan is not billed this.'), quiet: digest.costUsd === null },
  ];
  return `${figures(counted, { label: `Your sessions in the last ${days}` })}${digest.truncated ? note({ text: 'Only your most recent sessions are counted.' }) : ''}`;
}

const windows = Object.freeze([{ id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }]);

/** What a person's sessions add up to, with the choice of period. */
export function digestPart({ digest, window }) {
  const body = digest?.error ? `<p role="alert">${escape(digest.error)}</p>` : digest ? digestMarkup(digest) : skeleton({ rows: 1 });
  return section({
    id: 'linked-digest', title: 'Your sessions at a glance', description: 'Counted from what your sessions reported; the cost is Claude Code’s own estimate.', body,
    actions: segmented({ label: 'Period', action: 'linked-digest-window', items: windows.map(period => ({ ...period, selected: period.id === window })) }),
  });
}

const workItemsLine = ({ workItems }) => workItems.length ? `Work ${workItems.length === 1 ? 'Item' : 'Items'} ${workItems.map(({ id }) => id).join(', ')}` : 'Not linked to a Work Item';

function mineRow(session) {
  const { label, tone, live, glyph } = linkedStates[session.state] ?? linkedStates.idle;
  return row({
    id: `linked-${session.id}`, title: sessionTitle(session), href: `#linked-session/${encodeURIComponent(session.id)}`, icon: glyph, live, tone: tone === 'neutral' ? undefined : tone, text: label,
    meta: [sessionPlace(session), workItemsLine(session), attributionLine(session)].map(escape), time: timeAgo(session.lastSeenAt),
  });
}

/** A person's own agent sessions, the one that reported last first, or how to connect the first. */
export function minePart({ sessions, error }) {
  if (error && !sessions) return failureCallout({ title: 'Could not read your agent sessions', failure: error });
  const none = emptyState({ icon: 'bot', compact: true, title: 'No sessions have reported yet', body: '<p>Connect Claude Code once. Each session you start then shows up here within a second.</p>', actions: button({ label: 'Connect Claude Code', variant: 'primary', href: '#settings/claude-code' }) });
  return section({ id: 'linked-mine', title: 'Your agent sessions', count: sessions?.length || null, body: !sessions ? skeleton({ rows: 3 }) : sessions.length ? rows(sessions.map(mineRow), { framed: true }) : none });
}

export const privacyNote = note({ icon: 'lock', text: 'The plugin sends the session id, title, repository, branch, model, state and commit ids. While you read a session’s conversation here, it passes the prompts, replies and redacted tool lines to you; Unfold stores none of it. Files, tool output and your Claude credentials never leave your machine through it.' });
