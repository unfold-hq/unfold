import { actionList, badge, disclosure, emptyState, note, openRow, row, rows, section, stack, statusLine, timeAt } from '../../components/index.js';
import { actionCounts, actionLines, latestAction } from '../../core/action-lines.js';
import { opening } from '../../core/agent-text.js';
import { escape } from '../../core/dom.js';
import { duration, plural, time } from '../../core/format.js';
import { failureLine, sessionLog } from '../../core/session-log.js';
import { roleStatus, sessionNow } from '../../core/session-now.js';
import { verdict } from '../../core/states.js';
import { prose, shortHash } from './parts.js';

const textLength = 180;
const toMs = value => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const clock = at => toMs(at) === null ? '' : `<span class="num">${escape(time(at, { seconds: true }))}</span>`;

const briefParts = Object.freeze([['Objective', 'objective'], ['Role instruction', 'instruction'], ['Operator notes', 'notes'], ['Prior work', 'earlier'], ['Evidence supplied', 'evidence'], ['Guidance', 'guidance']]);

function receivedBrief({ key, prompt, promptSha }) {
  if (!prompt) return '';
  return disclosure({ id: `session-role-${key}-brief`, plain: true, summary: 'The brief this role received', body: stack([
    ...briefParts.filter(([, part]) => prompt[part]).map(([title, part]) => section({ title, level: 4, body: prose(prompt[part], { baseLevel: 5 }) })), promptSha ? note({ html: `Its fingerprint is ${shortHash(promptSha)}.` }) : '',
  ]) });
}

const endings = Object.freeze({
  completed: { tone: 'success', icon: 'check', label: 'Finished' }, running: { tone: 'live', live: true, label: 'Working' }, waiting_input: { tone: 'attention', icon: 'alert', label: 'Waits for you' },
  failed: { tone: 'danger', icon: 'x', label: 'Failed' }, paused: { icon: 'pause', label: 'Paused' }, interrupted: { tone: 'severe', icon: 'zap', label: 'Stopped' }, cancelled: { icon: 'x', label: 'Cancelled' },
});
const stoppedEarlier = { icon: 'circle', label: 'Stopped, then resumed' };

function endingOf(entry, status, newest) {
  if (entry.verdict) { const { tone, glyph, short } = verdict(entry.verdict); return { tone, icon: glyph, label: short }; }
  if (!newest) return entry.summary ? endings.completed : stoppedEarlier;
  return endings[status] ?? endings.completed;
}

function roleRow(entry, { session, newest, now }) {
  const run = session.runs.find(({ id }) => id === entry.runId);
  const status = roleStatus(run, session);
  const ending = endingOf(entry, status, newest);
  const working = newest && ['running', 'waiting_input'].includes(status);
  const until = working ? now : toMs(entry.endedAt ?? run?.finishedAt);
  const lines = actionLines(entry.items, until, { working: working && status === 'running' });
  const { actions, trouble } = actionCounts(lines);
  const line = working ? latestAction(lines) : entry.summary;
  const seconds = toMs(entry.at) === null || until === null ? null : (until - toMs(entry.at)) / 1000;
  return openRow({
    id: `session-role-${entry.key}`, data: { logRole: entry.runId }, level: 3, open: newest && !['completed', 'cancelled'].includes(status), tone: ending.tone, title: entry.name || run?.roleName || 'Agent',
    ...(ending.live ? { lead: '<span class="live-dot"></span>' } : { icon: ending.icon }),
    textHtml: line ? `<span data-private>${escape(opening(line, textLength))}</span>` : '',
    meta: [escape(ending.label), escape(entry.kind), entry.model ? `<code>${escape(entry.model)}</code>` : '', seconds === null ? '' : escape(duration(seconds) || '0 s'), actions ? plural(actions, 'action') : '', trouble ? plural(trouble, 'error') : ''], time: clock(entry.at),
    body: stack([
      receivedBrief(entry), lines.length ? actionList(lines, { id: `session-role-${entry.key}`, label: `What ${entry.name || 'the agent'} did`, now }) : note({ text: working ? 'Lines appear here as the agent works.' : 'Nothing was recorded for this role.' }),
      entry.summary ? disclosure({ id: `session-role-${entry.key}-report`, plain: true, summary: 'What it reported', body: prose(entry.summary) }) : '',
    ]),
  });
}

function eventRow({ key, title, text, tone, icon, at, questions = [] }) {
  const words = [text, ...questions].filter(Boolean);
  return row({ id: `session-event-${key}`, icon, tone: tone === 'neutral' ? undefined : tone, title, textHtml: words.length ? `<span data-private>${words.map(word => escape(word)).join('<br>')}</span>` : '', time: clock(at) });
}

function quietRow({ key, entries }) {
  const last = entries.at(-1);
  return openRow({ id: `session-event-${key}`, icon: 'circle', title: last.title, meta: [`and ${plural(entries.length - 1, 'step')} before it`], time: clock(last.at), body: rows(entries.map(eventRow)) });
}

const saidRow = ({ key, text, next, at }) => row({ id: `session-event-${key}`, icon: 'message', title: 'You', badge: next ? badge({ label: 'Next execution', size: 'sm' }) : '', textHtml: `<span data-private>${escape(text)}</span>`, time: clock(at) });

function nowLine(session, events) {
  const at = sessionNow(session, events);
  if (session.status === 'waiting_input') return statusLine({ tone: 'attention', icon: 'alert', text: `${session.runs.find(({ status }) => status === 'waiting_input')?.roleName || 'The team'} waits for your decision at the top of this page` });
  if (!at || session.runs.some(({ status }) => status === 'running')) return '';
  return statusLine({ tone: 'live', live: true, text: at.head, detail: at.sub, time: at.since ? timeAt(at.since) : '' });
}

const drawn = { said: saidRow, event: eventRow, quiet: quietRow };

/** What happened in a session, in order: one line per Role that opens to its actions, and what the workbench did between them. */
export function logPanel({ session, events, now }) {
  const entries = sessionLog(events);
  const { failure } = session;
  if (session.status === 'failed' && failure && !events.some(({ type }) => type === 'session.failed')) entries.push({ type: 'event', key: 'failure', at: session.updatedAt, ...failureLine(failure) });
  if (!entries.length) return emptyState({ icon: 'activity', compact: true, title: 'Nothing has happened yet', body: '<p>Start the team to see its work here as it happens.</p>' });
  const newest = new Map(entries.filter(({ type }) => type === 'role').map(entry => [entry.runId, entry]));
  return stack([rows(entries.map(entry => entry.type === 'role' ? roleRow(entry, { session, newest: newest.get(entry.runId) === entry, now }) : drawn[entry.type](entry)), { label: 'What happened', ordered: true }), nowLine(session, events)]);
}
