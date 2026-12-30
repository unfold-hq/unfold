import { button, cluster } from '../components/index.js';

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
