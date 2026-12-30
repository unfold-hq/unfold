import { button, iconButton } from './ui.js';
import { harnessName, sessionOpens } from './linked-sessions.js';
import { permissionButtons, permissionLine } from './linked-permissions.js';

const asks = {
  permission_prompt: 'waits for you to approve a tool',
  idle_prompt: 'waits for your next prompt',
  elicitation_dialog: 'asks you a question',
  agent_needs_input: 'needs your input',
};

/**
 * What a waiting Linked Session waits for, as one sentence: "Your Claude Code session waits for you to approve a tool."
 * When the session asked Unfold to answer a tool prompt (`asked`, its waiting prompts), the sentence names the tool.
 * @param {{ harness?: string, waitingFor?: string }} session
 * @param {object[]} [asked] The session's waiting prompts from `GET /api/linked-permissions`.
 * @returns {string}
 */
export function linkedWaitSentence(session, asked = []) {
  return `Your ${harnessName(session?.harness)} session ${asked[0] ? `asks to use ${permissionLine(asked[0])}` : asks[session?.waitingFor] ?? 'waits for you'}.`;
}

/**
 * How long a session has waited, in seconds: since its last report, which is the one that said it waits. Null when
 * the report time is unknown.
 */
function waitedSeconds(session, now = Date.now()) {
  const at = Date.parse(session?.lastSeenAt ?? '');
  return Number.isFinite(at) ? Math.max(0, Math.round((now - at) / 1000)) : null;
}

/**
 * The signed-in person's own Linked Sessions that wait for them, longest wait first. A stale session (one that claims
 * to wait but has not reported for half an hour) is left out: it may have closed without saying so.
 * @param {object[]|null|undefined} sessions A `GET /api/linked-sessions` `sessions` list.
 * @param {number} [now]
 * @returns {object[]}
 */
export function waitingLinked(sessions, now = Date.now()) {
  return (Array.isArray(sessions) ? sessions : []).filter(session => session?.mine && session.state === 'waiting').map((session, index) => ({ session, index, waited: waitedSeconds(session, now) })).sort((a, b) => (b.waited ?? -1) - (a.waited ?? -1) || a.index - b.index).map(entry => entry.session);
}

function title(session) { return session.displayTitle || session.title || (session.branch ? `On ${session.branch}` : `${harnessName(session.harness)} session`); }

/**
 * How a person answers a waiting Linked Session: `primary` is the button that moves it on and `more` the other ways, for
 * a card that shows them apart.
 * @param {object} session
 * @param {object[]} [asked] Its waiting prompts.
 * @returns {{ key: string, title: string, href: string, primary: string, more: string[] }}
 */
export function linkedAnswer(session, asked = []) {
  const id = String(session.id);
  const key = id.replace(/[^A-Za-z0-9_-]/g, '-');
  const resume = session.resume || `claude --resume ${id}`;
  const opens = sessionOpens(session);
  const open = opens
    ? button({ id: `now-linked-open-${key}`, label: `Open in ${opens.app}`, icon: 'external', size: 'sm', href: opens.url, external: true, ariaLabel: `Open “${title(session)}” in ${opens.app} (opens in a new tab)` })
    : button({ id: `now-linked-copy-${key}`, label: 'Copy resume command', icon: 'copy', size: 'sm', action: 'linked-session-copy', data: { text: resume }, ariaLabel: `Copy ${resume}` });
  const answer = asked[0] ? permissionButtons(asked[0], { prefix: `now-linked-${key}` }) : '';
  const copy = opens ? iconButton({ id: `now-linked-copy-${key}`, icon: 'copy', label: `Copy ${resume}`, action: 'linked-session-copy', data: { text: resume }, size: 'sm' }) : '';
  return { key, title: title(session), href: `#linked-session/${encodeURIComponent(id)}`, primary: answer || open, more: [answer ? open : '', copy].filter(Boolean) };
}

