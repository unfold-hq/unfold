import { button, emptyState, field, form, note, row, rows, section, skeleton, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { compactCount } from '../../core/format.js';
import { agentsText, attributionLine, linkedHow } from '../../core/linked-sessions.js';
import { startWorkItemForm } from './start.js';

const mostCommits = 50;
const traced = entry => entry.aiLines !== null && entry.aiLines !== undefined;
const workItemHref = id => `#work/${encodeURIComponent(id)}`;
const workItemTitle = (id, title) => title ? `${id} · ${title}` : `Work Item ${id}`;
const maybe = Object.freeze({ pull_request: 'Maybe this one: its pull request is one this session opened', repository: 'Maybe this one: it is open on this repository' });

function linkedRow(entry, { session, titles, readiness }) {
  const ready = readiness?.workItems?.find(({ id }) => String(id) === String(entry.id));
  const finish = ready?.available ? button({ label: 'Let Ploeg finish this', size: 'sm', action: 'linked-session-hand-off', data: { id: session.id, workItem: entry.id }, title: 'Ploeg restarts it with a note on your branch, last commit and pull request.' }) : '';
  return row({
    title: workItemTitle(entry.id, titles[entry.id] || ready?.title), href: workItemHref(entry.id), text: `Linked ${linkedHow(entry)}`, meta: session.mine && ready && !ready.available && ready.reason ? [escape(`Ploeg cannot finish it now. ${ready.reason}`)] : [],
    controls: session.mine ? `${finish}${button({ label: 'Unlink', ariaLabel: `Unlink Work Item ${entry.id}`, variant: 'ghost', size: 'sm', action: 'linked-session-unlink', data: { id: session.id, workItem: entry.id } })}` : '',
  });
}

const suggestedRow = (entry, session) => row({
  title: workItemTitle(entry.id, entry.title), href: workItemHref(entry.id), text: maybe[entry.reason] ?? 'Maybe this one',
  controls: button({ label: 'Link', ariaLabel: `Link Work Item ${entry.id}`, size: 'sm', action: 'linked-session-suggest', data: { id: session.id, workItem: entry.id } }),
});

const linkForm = session => form({
  name: 'linked-session-link', data: { id: session.id }, compact: true, actions: button({ label: 'Link', type: 'submit' }),
  fields: field({ id: 'linked-session-work-item', name: 'workItem', label: 'Link to Work Item', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off', placeholder: '184', width: 'sm' }),
});

/**
 * The Work Items of a session, with what its owner can do about each: let Ploeg finish it, unlink it, link one that
 * fits, or start a new one from here.
 */
export function workItemsPart(model) {
  const { session, suggestions = [], readiness, options, draft = {} } = model;
  const linked = session.workItems ?? [];
  const found = [...linked.map(entry => linkedRow(entry, model)), ...(session.mine ? suggestions.map(entry => suggestedRow(entry, session)) : [])];
  const none = linked.length ? '' : emptyState({ icon: 'work', compact: true, title: 'Not linked to a Work Item', body: '<p>Link it here, or name the Work Item or its task (VIK-123) in a prompt or a commit message. The Work Item’s own branch, a branch that names the task, such as feat/vik-123-login, and a pull request of the Work Item link it too.</p>' });
  const handOver = readiness?.workItems?.some(({ available }) => available) ? note({ text: 'Ploeg starts a new attempt from the Team’s budget. Its Runs read where your session left off: your branch, last commit and pull request.' }) : '';
  return section({ id: 'linked-session-work', title: 'Work Items', count: linked.length || null, body: stack([
    none, found.length ? rows(found, { framed: true }) : '', session.mine && linked.length && !readiness ? skeleton({ rows: 1 }) : '', handOver, session.mine ? linkForm(session) : '',
    session.mine ? section({ id: 'linked-session-start', level: 3, title: 'Start a new Work Item from this session', fold: true, action: '', open: Boolean(draft.title || draft.brief), note: 'Ploeg runs it', body: startWorkItemForm(session, options, draft) }) : '',
  ]) });
}

function commitRow(entry) {
  const lines = traced(entry) ? `${compactCount(entry.aiLines)} AI-written ${entry.aiLines === 1 ? 'line' : 'lines'}` : 'No Agent Trace record';
  const by = Object.values(entry.agents ?? {}).some(count => count > 0) ? `by ${agentsText(entry.agents)}` : '';
  const tool = entry.tool ? `<span title="Agent Trace record written by ${escape(entry.tool)}, not by Unfold's plugin">recorded by ${escape(entry.tool)}</span>` : '';
  return row({ icon: 'branch', title: entry.subject || entry.sha.slice(0, 10), meta: [`<span class="mono">${escape(entry.sha.slice(0, 10))}</span>`, escape(lines), by, tool, entry.trailer ? 'has the Unfold-Session trailer' : ''].filter(Boolean) });
}

/** What a session made: its commits with who wrote their lines, newest first, and its pull requests. */
export function commitsPart({ session }) {
  const commits = [...(session.commits ?? [])].reverse().slice(0, mostCommits);
  const pullRequests = session.pullRequests ?? [];
  const records = commits.some(traced) ? button({ label: 'Agent Trace records', icon: 'download', href: `/api/linked-sessions/${encodeURIComponent(session.id)}/agent-trace`, size: 'sm', variant: 'ghost' }) : '';
  const made = [...pullRequests.map(url => row({ icon: 'pull-request', title: url.replace(/^https:\/\//, ''), href: url, external: true, text: 'Pull request' })), ...commits.map(commitRow)];
  return section({
    id: 'linked-session-commits', title: 'Commits', description: commits.length ? attributionLine(session) : '', actions: records,
    body: made.length ? `<div data-private>${rows(made, { label: 'Commits this session reported', framed: true })}</div>` : note({ text: 'No commits reported yet. The plugin reports each commit as the session makes it.' }),
  });
}
