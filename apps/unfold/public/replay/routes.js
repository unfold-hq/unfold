/**
 * The query parameters that only ask the server to skip its cache; the recording is keyed without them. This module is
 * the hosted replay's route table, which the product never loads: what the replay answers from the recording, what it
 * plays from the recorded session timeline, and what it refuses. The recorder keys its recording with
 * {@link replayKey}, and its lint checks that every `/api/` path in `public/` matches one of these routes.
 */
export const cacheParams = Object.freeze(['refresh']);

/** The error every refused request answers with: HTTP 409 and this body, which `api()` shows as a toast. */
export const staticDemoError = Object.freeze({ code: 'static_demo', message: 'This hosted replay is recorded. Run mise run demo to try this.' });

/** The text the recorder writes where a person's review note goes; the replay puts the typed note in its place. */
export const notePlaceholder = 'REPLAY-REVIEW-NOTE';

/**
 * The recording key of a request: its method and path, and its query without cache parameters, sorted.
 * @param {string} method
 * @param {string | URL} url An absolute URL, or a path that starts with `/`.
 */
export function replayKey(method, url) {
  const parsed = new URL(url, 'http://replay.invalid');
  const query = [...parsed.searchParams].filter(([name]) => !cacheParams.includes(name)).sort(([a, av], [b, bv]) => a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1);
  const search = new URLSearchParams(query).toString();
  return `${method.toUpperCase()} ${parsed.pathname}${search ? `?${search}` : ''}`;
}

const id = '[^/]+';

/** GET routes answered from the recorded responses. A recorded key the replay lacks answers 404 and counts as unmatched. */
export const recordedRoutes = Object.freeze([
  '/api/bootstrap', '/api/health', '/api/changelog', '/api/status', '/api/links', '/api/models', '/api/auth/methods', '/api/me/card-identity',
  '/api/binder', '/api/packs', '/api/packs/odds', `/api/packs/${id}`, '/api/season', `/api/cards/${id}/seen`,
  '/api/refinements', `/api/refinements/${id}`, `/api/refinements/${id}/estimate`, `/api/refinements/${id}/files`, '/api/client-projects', '/api/client-projects/options', '/api/client-projects/unfinished', `/api/client-projects/${id}`, `/api/client-projects/${id}/links`, `/api/client-projects/${id}/conversation`, '/api/ploeg/start-options', '/api/agents', '/api/agent-placements', '/api/agent-results', '/api/prepared-starts', '/api/now/snoozes',
  '/api/card-themes', `/api/card-themes/${id}`, `/api/card-themes/${id}/versions`, `/api/card-themes/${id}/versions/${id}`,
  '/api/task-sources', `/api/task-sources/${id}/tasks`, `/api/task-sources/${id}/tasks/${id}`,
  '/api/ploeg', '/api/ploeg/teams', '/api/ploeg/summary', '/api/ploeg/economics', '/api/ploeg/course-alerts', '/api/ploeg/deliveries', '/api/ploeg/runs', '/api/ploeg/events', '/api/ploeg/proposed', '/api/ploeg/now', '/api/ploeg/connections', '/api/onboarding', '/api/onboarding/clocks',
  '/api/ploeg/work-items', `/api/ploeg/work-items/${id}`, `/api/ploeg/work-items/${id}/card`, `/api/ploeg/work-items/${id}/versions`, `/api/ploeg/work-items/${id}/cracks`, `/api/ploeg/work-items/${id}/crack-candidates`, `/api/ploeg/work-items/${id}/value-stream`,
  `/api/ploeg/work-items/${id}/context`, `/api/ploeg/work-items/${id}/asks`, `/api/ploeg/work-items/${id}/runs/${id}/health`, `/api/ploeg/work-items/${id}/tripwire`, `/api/ploeg/work-items/${id}/course`, `/api/ploeg/work-items/${id}/look-first`, `/api/ploeg/work-items/${id}/change-proof`, `/api/ploeg/work-items/${id}/wording`, '/api/asks', '/api/actions', '/api/actions/filters', '/api/reports', '/api/reports/inbox',
].map(path => ({ method: 'GET', path })));

/** Requests answered from the recorded session timeline or acknowledged without being kept. */
export const timelineRoutes = Object.freeze([
  { method: 'GET', path: '/api/sessions' },
  { method: 'POST', path: '/api/sessions' },
  { method: 'GET', path: `/api/sessions/${id}` },
  { method: 'GET', path: `/api/sessions/${id}/history` },
  { method: 'GET', path: `/api/sessions/${id}/permissions` },
  { method: 'GET', path: `/api/sessions/${id}/events` },
  { method: 'POST', path: `/api/sessions/${id}/start` },
  { method: 'POST', path: `/api/sessions/${id}/review` },
  { method: 'POST', path: `/api/ploeg/work-items/${id}/cancel` },
  { method: 'POST', path: `/api/cards/${id}/seen` },
  { method: 'POST', path: '/api/insight/events' },
]);

/**
 * What the replay refuses with {@link staticDemoError}: everything that would change recorded state, sign in, reach a
 * tracker or model, or download a file the recording does not hold.
 */
export const refusedRoutes = Object.freeze([
  { method: 'POST', path: '/api/login' }, { method: 'POST', path: '/api/logout' }, { method: 'POST', path: '/api/reports' }, { method: 'POST', path: '/api/reports/seen' }, { method: 'GET', path: '/api/reports/similar' }, { method: 'GET', path: `/api/reports/${id}` }, { method: 'GET', path: `/api/reports/${id}/screenshot` }, { method: 'POST', path: `/api/reports/${id}/replies` }, { method: 'POST', path: `/api/reports/${id}/opened` }, { method: 'POST', path: `/api/reports/${id}/answers` }, { method: 'POST', path: `/api/reports/${id}/work` }, { method: 'POST', path: `/api/reports/${id}/file` }, { method: 'GET', path: '/api/auth/oidc' },
  { method: 'GET', path: '/api/flags' }, { method: 'PUT', path: `/api/flags/${id}/choice` }, { method: 'GET', path: '/api/admin/flags' }, { method: 'PUT', path: `/api/admin/flags/${id}/override` }, { method: '*', path: '/api/now/snoozes' }, { method: '*', path: '/api/me/notifications' }, { method: 'GET', path: '/api/me/usage' },{ method: '*', path: '/api/me/notifications/test' }, { method: '*', path: `/api/me/notifications/channels/${id}/${id}` }, { method: '*', path: `/api/me/notifications/channels/${id}/${id}/${id}` },
  { method: '*', path: '/api/admin/webhooks' }, { method: '*', path: `/api/admin/webhooks/${id}` }, { method: '*', path: `/api/admin/webhooks/${id}/test` }, { method: '*', path: `/api/admin/webhooks/${id}/rotate-secret` }, { method: '*', path: `/api/admin/webhooks/${id}/deliveries` }, { method: 'POST', path: `/api/admin/webhooks/${id}/deliveries/${id}/resend` },
  { method: '*', path: '/api/admin/people' }, { method: '*', path: `/api/admin/people/${id}/access` }, { method: '*', path: `/api/admin/people/${id}/data` }, { method: '*', path: '/api/admin/scim' }, { method: '*', path: `/api/admin/scim/tenants/${id}/token` }, { method: '*', path: `/api/admin/scim/tenants/${id}/group-mappings` },
  { method: 'GET', path: '/api/insight/uptake' }, { method: 'GET', path: '/api/admin/jobs' }, { method: '*', path: '/api/admin/backups' }, { method: 'GET', path: '/api/admin/audit/verify' }, { method: '*', path: '/api/admin/tenant-exports' }, { method: '*', path: `/api/admin/tenant-exports/${id}` }, { method: 'GET', path: `/api/admin/tenant-exports/${id}/download` },
  { method: '*', path: '/api/agent-host' },{ method: '*', path: '/api/agent-host/tokens' }, { method: 'GET', path: `/api/agent-host/${id}/${id}/link` },
  { method: '*', path: '/api/editor-credentials' }, { method: '*', path: `/api/editor-credentials/${id}` }, { method: '*', path: `/api/editor-requests/${id}` }, { method: '*', path: `/api/editor-requests/${id}/${id}` },
  { method: '*', path: '/api/links' }, { method: '*', path: `/api/links/${id}` }, { method: 'POST', path: `/api/links/${id}/approvals` }, { method: '*', path: `/api/links/${id}/approvals/${id}` },
  { method: '*', path: '/api/linked-sessions' }, { method: 'GET', path: '/api/linked-permissions' }, { method: 'GET', path: '/api/handoffs' }, { method: '*', path: `/api/prepared-starts/${id}` }, { method: 'POST', path: `/api/linked-sessions/${id}/permissions/${id}/answer` }, { method: '*', path: `/api/linked-sessions/${id}` }, { method: '*', path: `/api/linked-sessions/${id}/${id}` }, { method: '*', path: `/api/linked-sessions/${id}/work-items/${id}` }, { method: 'POST', path: `/api/linked-sessions/${id}/work-items/${id}/handoff` }, { method: 'GET', path: `/api/agent-trace/${id}` },
  { method: 'PUT', path: '/api/me/card-identity' }, { method: '*', path: '/api/me/notifications/away' }, { method: '*', path: `/api/cards/${id}/world` }, { method: 'POST', path: '/api/binder/seen' }, { method: 'POST', path: `/api/packs/${id}/open` },
  { method: '*', path: `/api/card-themes/${id}` }, { method: 'POST', path: '/api/card-assets' }, { method: 'GET', path: `/api/card-assets/${id}` }, { method: 'GET', path: `/api/ploeg/work-items/${id}/change-proof/${id}/${id}` }, { method: 'POST', path: '/api/card-art/generate' }, { method: 'POST', path: '/api/dictation' },
  { method: '*', path: '/api/billing' }, { method: '*', path: `/api/billing/${id}` }, { method: 'GET', path: '/api/ploeg/cost-export' }, { method: 'GET', path: '/api/ploeg/find' }, { method: 'POST', path: `/api/billing/lines/${id}/${id}` },
  { method: 'POST', path: '/api/onboarding/spend-cap' }, { method: '*', path: '/api/onboarding/clickup' }, { method: '*', path: `/api/onboarding/clickup/${id}` }, { method: '*', path: `/api/onboarding/clickup/${id}/${id}` }, { method: '*', path: `/api/onboarding/clickup/${id}/${id}/${id}` }, { method: 'POST', path: '/api/onboarding/prepare' }, { method: 'POST', path: '/api/onboarding/prepare/cancel' }, { method: 'GET', path: `/api/onboarding/${id}/connections/${id}/repositories` }, { method: 'GET', path: `/api/onboarding/${id}/connections/${id}/lists` }, { method: 'GET', path: '/api/onboarding/github' }, { method: 'POST', path: '/api/onboarding/github/flows' }, { method: 'POST', path: '/api/onboarding/github/targets' }, { method: 'DELETE', path: `/api/onboarding/github/connections/${id}` }, { method: 'DELETE', path: `/api/onboarding/github/targets/${id}` }, { method: 'GET', path: '/api/onboarding/gitlab' }, { method: 'POST', path: '/api/onboarding/gitlab/approvals' }, { method: '*', path: `/api/onboarding/gitlab/approvals/${id}` }, { method: 'POST', path: `/api/onboarding/gitlab/approvals/${id}/connections` }, { method: 'POST', path: `/api/onboarding/gitlab/approvals/${id}/repositories` }, { method: 'POST', path: `/api/onboarding/gitlab/approvals/${id}/connections` }, { method: 'POST', path: '/api/onboarding/gitlab/connections' }, { method: 'DELETE', path: `/api/onboarding/gitlab/connections/${id}` }, { method: 'POST', path: '/api/onboarding/gitlab/targets' }, { method: 'DELETE', path: `/api/onboarding/gitlab/targets/${id}` }, { method: '*', path: '/api/claude-routines' }, { method: '*', path: `/api/claude-routines/${id}` },
  { method: 'POST', path: '/api/status/notes' }, { method: 'POST', path: `/api/status/notes/${id}/resolve` },

  { method: 'POST', path: '/api/task-imports' }, { method: '*', path: `/api/task-sources/${id}/tasks/${id}/${id}` },
  { method: 'GET', path: '/api/task-setup' }, { method: 'GET', path: `/api/task-setup/${id}/scopes` }, { method: 'GET', path: `/api/task-setup/${id}/projects/${id}` }, { method: 'GET', path: `/api/task-sources/${id}/check` },
  { method: '*', path: '/api/tracker-connections' }, { method: '*', path: `/api/tracker-connections/${id}` }, { method: '*', path: `/api/tracker-connections/${id}/${id}` }, { method: '*', path: `/api/tracker-connections/${id}/sources/${id}` },
  { method: '*', path: '/api/refinements' }, { method: '*', path: `/api/refinements/${id}` }, { method: '*', path: `/api/refinements/${id}/${id}` }, { method: '*', path: `/api/refinements/${id}/${id}/${id}` }, { method: '*', path: `/api/refinements/${id}/${id}/${id}/${id}` }, { method: '*', path: `/api/estimate-rules/${id}` },
  { method: '*', path: '/api/agents' }, { method: '*', path: `/api/agents/${id}` }, { method: 'PUT', path: '/api/agent-placements' }, { method: 'PUT', path: '/api/agent-placements/lines' }, { method: 'PUT', path: '/api/agent-placements/trials' }, { method: 'POST', path: '/api/agent-placements/lists' }, { method: '*', path: '/api/client-projects' }, { method: '*', path: `/api/client-projects/${id}` }, { method: '*', path: `/api/client-projects/${id}/${id}` }, { method: '*', path: `/api/client-projects/${id}/${id}/${id}` },
  { method: 'POST', path: '/api/ploeg/work-items' }, { method: 'POST', path: '/api/cockpits/opens' }, { method: 'GET', path: `/api/cockpits/work-items/${id}` },
  { method: 'GET', path: '/api/ploeg/agents' }, { method: 'GET', path: `/api/ploeg/work-items/${id}/context/${id}/picture` }, { method: 'GET', path: `/api/ploeg/work-items/${id}/runs/${id}/logs` }, { method: 'GET', path: `/api/ploeg/work-items/${id}/runs/${id}/transcript` }, { method: 'GET', path: `/api/ploeg/work-items/${id}/runs/${id}/steps` }, { method: 'POST', path: `/api/ploeg/work-items/${id}/runs/${id}/health/judgements/${id}/wrong` }, { method: 'POST', path: `/api/ploeg/work-items/${id}/tripwire/${id}/verdict` }, { method: 'POST', path: `/api/ploeg/work-items/${id}/runs/${id}/course/verdict` }, { method: 'POST', path: `/api/ploeg/work-items/${id}/correction` },
  { method: 'POST', path: '/api/ploeg/own-work' }, { method: 'GET', path: '/api/ploeg/own-work/options' }, { method: 'POST', path: `/api/ploeg/work-items/${id}/own-work/${id}` }, { method: 'POST', path: `/api/ploeg/work-items/${id}/computer-run/to-cluster` },
  { method: 'POST', path: `/api/ploeg/work-items/${id}/${id}` }, { method: 'POST', path: `/api/ploeg/work-items/${id}/cracks/${id}/${id}` }, { method: 'POST', path: `/api/ploeg/work-items/${id}/questions/${id}/answer` },
  { method: 'GET', path: `/api/sessions/${id}/delivery` }, { method: '*', path: `/api/sessions/${id}/${id}` }, { method: '*', path: `/api/sessions/${id}/${id}/${id}` },
]);

const compiled = new Map();
function pattern(path) {
  if (!compiled.has(path)) compiled.set(path, new RegExp(`^${path}$`));
  return compiled.get(path);
}

/**
 * The first route in `routes` that a request matches, or `null`.
 * @param {ReadonlyArray<{ method: string, path: string }>} routes
 * @param {string} method
 * @param {string} pathname
 */
export function findRoute(routes, method, pathname) {
  return routes.find(route => (route.method === '*' || route.method === method.toUpperCase()) && pattern(route.path).test(pathname)) ?? null;
}
