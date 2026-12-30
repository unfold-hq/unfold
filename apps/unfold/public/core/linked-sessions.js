import { escape } from './dom.js';
import { compactCount, plural, relativeWords } from './format.js';
import { collisionCallout, collisions, collisionsOf, runningRunsOf } from './collisions.js';

/** How each Linked Session state reads: its label, tone and glyph, the same for every surface that shows one. */
export const linkedStates = {
  working: { key: 'linked:working', label: 'Working', tone: 'live', live: true },
  waiting: { key: 'linked:waiting', label: 'Waiting for its person', tone: 'attention', glyph: 'bell' },
  idle: { key: 'linked:idle', label: 'Idle', tone: 'neutral', glyph: 'pause' },
  ended: { key: 'linked:ended', label: 'Ended', tone: 'neutral', glyph: 'check' },
  stale: { key: 'linked:stale', label: 'Not heard from', tone: 'neutral', glyph: 'clock' },
};

const harnessNames = { 'claude-code': 'Claude Code', opencode: 'OpenCode', codex: 'Codex', acp: 'ACP agent', 'vscode-copilot': 'VS Code Copilot' };
const waitingWords = { permission_prompt: 'asks for a permission', idle_prompt: 'waits for your next prompt', elicitation_dialog: 'asks you a question', agent_needs_input: 'needs your input' };

/** The name of a harness, such as `Claude Code` for `claude-code`. */
export function harnessName(harness) { return harnessNames[harness] ?? String(harness ?? 'Agent'); }

/** The harness and the cockpit a session runs in, such as `Claude Code in T3 Code`, or the harness alone in a terminal. */
export function sessionPlace(session) { return `${harnessName(session.harness)}${session.cockpit ? ` in ${session.cockpit.name}` : ''}`; }

/**
 * Where a session opens from Unfold: in Claude when it runs under Remote Control, else its thread in the cockpit it runs
 * in. Null when neither has an address for it.
 * @returns {{ app: string, url: string } | null}
 */
export function sessionOpens(session) {
  if (session.remoteUrl) return { app: 'Claude', url: session.remoteUrl };
  return session.cockpit?.url ? { app: session.cockpit.name, url: session.cockpit.url } : null;
}

/** One line saying what a Linked Session is doing: its state, what it waits for, and when it last reported. */
export function linkedStatusLine(session, now = Date.now()) {
  return `${(linkedStates[session.state] ?? linkedStates.idle).label} · ${heardLine(session, now)}`;
}

function heardLine(session, now) {
  const waits = session.state === 'waiting' && waitingWords[session.waitingFor] ? `${waitingWords[session.waitingFor]} · ` : '';
  return `${waits}last heard ${relativeWords(session.lastSeenAt, now)}`;
}

/** What a session's commits say about AI-written lines: `312 AI-written lines in 4 commits`, or why there is nothing to count. */
export function attributionLine(session) {
  const commits = session.commits ?? [];
  if (!commits.length) return 'No commits yet';
  const traced = commits.filter(entry => entry.aiLines !== null && entry.aiLines !== undefined);
  if (!traced.length) return `${plural(commits.length, 'commit')}, none with an Agent Trace record`;
  return `${compactCount(session.aiLines ?? 0)} AI-written ${session.aiLines === 1 ? 'line' : 'lines'} in ${plural(traced.length, 'commit')}${traced.length < commits.length ? ` of ${commits.length}` : ''}`;
}

/** The name a Linked Session shows: the server's display title, or its branch or harness when an older server sent none. */
export function sessionTitle(session) { return session.displayTitle || session.title || (session.branch ? `On ${session.branch}` : `${harnessName(session.harness)} session`); }

const howWords = { branch: 'by its branch', commit: 'by a commit message', mention: 'by name in a prompt', pull_request: 'by its pull request' };

/** How a Work Item came to be linked, in words: `by its branch`, `by name in a prompt`, or `by <person>`. */
export function linkedHow(entry) { return howWords[entry?.how] ?? `by ${entry?.linkedBy ?? 'a person'}`; }

/** How a session came to be linked to one Work Item, in words, or '' when a person linked it. */
export const howLinked = (session, workItemId) => howWords[session.workItems?.find(entry => entry.id === String(workItemId))?.how] ?? '';

/** The warning that two live sessions, or a live session and a running Run, work one Work Item at once; '' without one. */
export function linkedClashMarkup(detail, linked) {
  if (!linked?.sessions?.length) return '';
  return collisionCallout(collisionsOf(collisions({ sessions: linked.sessions, runs: runningRunsOf(detail) }), { workItemId: detail.item.id }));
}

/** Who wrote a commit's AI lines: `main 12 · code-reviewer 40`, or a dash when the record names no agents. */
export function agentsText(agents) {
  const entries = Object.entries(agents ?? {}).filter(([, lines]) => lines > 0);
  if (!entries.length) return '<span class="meta">—</span>';
  return entries.map(([agent, lines]) => `${escape(agent === 'main' ? 'main agent' : agent)} ${escape(compactCount(lines))}`).join(' · ');
}
