import { escape } from './dom.js';
import { button, card, cluster, row, rows } from '../components/index.js';
import { compactDuration, time } from './format.js';

/** The event views listen for after a prompt was answered here, so they read what still waits. */
export const permissionsChangedEvent = 'unfold:linked-permissions-changed';

/**
 * The waiting prompts of a `GET /api/linked-permissions` list, by session id, oldest first.
 * @param {object[]|null|undefined} requests
 * @returns {Map<string, object[]>}
 */
export function permissionsBySession(requests) {
  const out = new Map();
  for (const request of Array.isArray(requests) ? requests : []) {
    if (!request?.sessionId || !request.id) continue;
    out.set(String(request.sessionId), [...(out.get(String(request.sessionId)) ?? []), request]);
  }
  return out;
}

/**
 * How long a prompt still waits for an answer from Unfold, in seconds, or null when unknown. After that the plugin
 * stops waiting and only the terminal can answer.
 */
export function secondsLeft(request, now = Date.now()) {
  const at = Date.parse(request?.expiresAt ?? '');
  return Number.isFinite(at) ? Math.max(0, Math.round((at - now) / 1000)) : null;
}

/** The tool and summary of a prompt on one line, as the plugin wrote them, such as `Bash: Remove node_modules (Runs rm)`. */
export function permissionLine(request) {
  return `${request.tool}: ${request.summary}${request.detail ? ` (${request.detail})` : ''}`;
}

/**
 * The Approve and Deny buttons of one waiting prompt. Approve asks first for a shell command; Deny asks for an
 * optional reason. `prefix` keeps the ids unique where one page shows the prompt twice.
 * @param {object} request A waiting prompt.
 * @param {{ prefix?: string, size?: 'xs'|'sm'|'md' }} [options]
 */
export function permissionButtons(request, { prefix = 'linked', size = 'sm' } = {}) {
  const key = `${prefix}-${String(request.id).replace(/[^A-Za-z0-9_-]/g, '-')}`;
  const data = { session: request.sessionId, request: request.id, tool: request.tool, line: permissionLine(request) };
  return cluster([
    button({ id: `${key}-allow`, label: 'Approve', variant: 'primary', size, action: 'linked-permission-allow', data, ariaLabel: `Approve ${permissionLine(request)}` }),
    button({ id: `${key}-deny`, label: 'Deny', size, action: 'linked-permission-deny', data, ariaLabel: `Deny ${permissionLine(request)}` }),
  ]);
}

/**
 * One waiting prompt: the tool, the summary the plugin wrote (data from the agent, shown as text), how long it still
 * waits for Unfold, and the Approve and Deny buttons.
 * @param {object} request
 * @param {{ now?: number, prefix?: string }} [options]
 */
export function permissionPrompt(request, { now = Date.now(), prefix = 'linked' } = {}) {
  const left = secondsLeft(request, now);
  const until = left === null ? '' : left > 0 ? `Waits for an answer here for ${compactDuration(left)} more, until ${time(request.expiresAt)}; your terminal can answer at any time.` : 'No longer waits for an answer here. Answer it in your terminal.';
  return row({ id: `${prefix}-request-${request.id}`, title: request.summary, text: [request.tool, request.detail].filter(Boolean).join(' · '), extra: until ? `<p class="meta">${escape(until)}</p>` : '', controls: left === 0 ? '' : permissionButtons(request, { prefix }) });
}

/**
 * The "Waiting for your answer" card of a Linked Session's page: each tool prompt the session waits on, for its owner
 * only. Empty when nothing waits.
 * @param {object} session
 * @param {object[]|null|undefined} requests
 * @param {{ now?: number }} [options]
 */
export function permissionsCard(session, requests, { now = Date.now() } = {}) {
  if (!session?.mine || !Array.isArray(requests) || !requests.length) return '';
  const asked = rows(requests.map(request => permissionPrompt(request, { now, prefix: 'linked-page' })));
  return card({ id: 'linked-session-permissions', title: 'Waiting for your answer', count: requests.length, subtitle: 'Approving runs the tool on your machine, once. The summary comes from the session, so read it as the agent’s words. Unfold never offers “always allow”.', flush: true, body: asked });
}
