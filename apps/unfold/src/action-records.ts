import { AsyncLocalStorage } from 'node:async_hooks';
import type { DelegatedProof } from './person-proof.ts';

/** One state-changing call a person made, whatever channel it came through (system ADR-0037). */
export type ActionRecord = {
  id: number;
  at: string;
  userId: string;
  userName: string;
  role: string;
  channel: string;
  action: string;
  method: string;
  target: ActionTarget | null;
  inputs: Record<string, unknown>;
  confirmation: string | null;
  status: number;
  outcome: 'done' | 'refused' | 'failed';
};

/** What an action was about, such as a Ploeg Work Item, a tracker task, a person or a project. */
export type ActionTarget = { kind: 'work-item' | 'session' | 'task' | 'group' | (typeof changeable)[number][1]; id: string };

/**
 * The channel and confirmation of the request being served, which the Ploeg client forwards as `X-Ploeg-Via` and
 * `X-Ploeg-Confirmation`, the credential kind that authenticated it, for a browser session the hash of its login,
 * whose kept sign-in tokens prove the person to Ploeg, for a delegated credential the proof it carries, and what the
 * action made when its path cannot name it.
 */
export type ActionContext = { via: string; confirmation: string | null; scope?: 'browser' | 'editor' | 'mcp'; signIn?: string; proof?: DelegatedProof; target?: ActionTarget };

/** Holds the {@link ActionContext} of the request being served. */
export const actionContext = new AsyncLocalStorage<ActionContext>();

/** Names what the person agreed to earlier as the confirmation of the request being served, for its Action Record and for Ploeg. */
export function confirmedEarlier(confirmation: string): void {
  const context = actionContext.getStore();
  if (context) context.confirmation = confirmation;
}

/** The action that starts work, whose Work Item Ploeg names only in its answer. */
export const startWorkAction = 'POST /api/ploeg/work-items';
/** The action that lets an agent write the guide of a repository from its project. */
export const writeGuideAction = 'POST /api/client-projects/:id/guide';
/** The actions whose Work Item only Ploeg's answer names: {@link startedWorkItem} makes it their target. */
export const startActions: readonly string[] = [startWorkAction, writeGuideAction, 'POST /api/onboarding/prepare'];

/** Names the Work Item the request being served started as the target of its Action Record. */
export function startedWorkItem(id: string): void {
  const context = actionContext.getStore();
  if (context) context.target = { kind: 'work-item', id };
}

const untracked = [/^\/api\/desktop-chats$/, /^\/api\/login$/, /^\/api\/auth\//, /^\/api\/insight\//, /^\/api\/linked-sessions\/events$/, /^\/api\/linked-sessions\/[^/]+\/traces$/, /^\/api\/linked-sessions\/[^/]+\/inbox$/, /^\/api\/linked-sessions\/[^/]+\/conversation(?:\/.*)?$/, /^\/api\/linked-sessions\/conversation\/wants$/, /^\/api\/linked-sessions\/[^/]+\/permissions$/, /^\/api\/linked-sessions\/[^/]+\/permissions\/[^/]+\/(?:collect|withdraw)$/, /^\/api\/linked-sessions\/[^/]+\/handoff\/confirmations$/, /^\/api\/cockpits\//, /^\/api\/client-projects\/[^/]+\/conversation(?:\/stop)?$/];
const identifier = /^(?:\d{1,19}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?:cp|pf|pn|of|ps|ag)-[0-9a-f]{12}|[0-9a-f]{12,128}|[A-Za-z0-9_-]{20,128})$/;
const secretKey = /token|secret|password|passphrase|credential|authorization|api[-_]?key|cookie/i;
const confirmationPattern = /^[A-Za-z0-9_.-]{1,100}:[0-9a-f]{64}$/;

/** Whether a request is an action to record: a state-changing method on an API route that is not sign-in or telemetry. */
export function isAction(method: string, path: string): boolean {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && path.startsWith('/api/') && !untracked.some(pattern => pattern.test(path));
}

const changeable = [
  [/^\/api\/admin\/people\/([^/]+)/, 'person'],
  [/^\/api\/client-projects\/(?!setup$)([^/]+)/, 'project'],
  [/^\/api\/agents\/([^/]+)/, 'agent'],
  [/^\/api\/refinements\/([^/]+)/, 'refinement'],
  [/^\/api\/estimate-rules\/([^/]+)/, 'tenant'],
  [/^\/api\/repositories\/([^/]+)/, 'repository'],
  [/^\/api\/onboarding\/[^/]+\/targets\/([^/]+)/, 'repository'],
  [/^\/api\/onboarding\/[^/]+\/connections\/([^/]+)/, 'connection'],
  [/^\/api\/onboarding\/clickup\/(?:connections|unrecorded)\/([^/]+)/, 'connection'],
  [/^\/api\/onboarding\/clickup\/bindings\/([^/]+)/, 'list'],
  [/^\/api\/tracker-connections\/([^/]+)/, 'connection'],
  [/^\/api\/ploegs\/(?!check$)([^/]+)/, 'ploeg'],
  [/^\/api\/links\/([^/]+)/, 'account'],
  [/^\/api\/claude-routines\/([^/]+)/, 'team'],
  [/^\/api\/linked-sessions\/([^/]+)/, 'linked-session'],
  [/^\/api\/reports\/(?!seen$)([^/]+)/, 'report'],
  [/^\/api\/(?:admin\/)?flags\/([^/]+)/, 'flag'],
  [/^\/api\/admin\/webhooks\/([^/]+)/, 'webhook'],
  [/^\/api\/admin\/scim\/tenants\/([^/]+)/, 'tenant'],
  [/^\/api\/admin\/tenant-exports\/([^/]+)/, 'export'],
  [/^\/api\/billing\/lines\/([^/]+)/, 'billing-line'],
  [/^\/api\/editor-credentials\/([^/]+)/, 'credential'],
] as const satisfies readonly (readonly [RegExp, string])[];

const signInCode = /^\/api\/editor-requests\//;

function decoded(segment: string): string {
  try { return decodeURIComponent(segment); } catch { return segment; }
}

/** What the address of an action names as its target, with the place of that name among the parts of the address. */
function targetOf(path: string): { target: ActionTarget; part: number } | null {
  const about = (kind: ActionTarget['kind'], match: RegExpExecArray, id = match[1]): { target: ActionTarget; part: number } => ({ target: { kind, id: decoded(id).slice(0, 200) }, part: match[0].split('/').length - 1 });
  const workItem = /^\/api\/ploeg\/work-items\/([^/]+)/.exec(path) ?? /^\/api\/linked-sessions\/[^/]+\/work-items\/([^/]+)/.exec(path);
  if (workItem) return about('work-item', workItem);
  const session = /^\/api\/sessions\/([^/]+)/.exec(path);
  if (session) return about('session', session);
  const task = /^\/api\/task-sources\/([^/]+)\/tasks\/([^/]+)/.exec(path);
  if (task) return about('task', task, `${task[1]}:${task[2]}`);
  for (const [pattern, kind] of changeable) {
    const match = pattern.exec(path);
    if (match) return about(kind, match);
  }
  return null;
}

/**
 * The route of an action with its identifiers replaced by `:id`, such as `POST /api/ploeg/work-items/:id/approve`, what
 * it targets, and the other identifiers of the address, so that nothing the address named is lost. The code of an
 * editor sign-in is left out.
 */
export function describeAction(method: string, path: string): { action: string; target: ActionTarget | null; alsoNamed: string[] } {
  const about = targetOf(path);
  const alsoNamed: string[] = [];
  const template = path.split('/').map((part, index) => {
    if (index === about?.part) return ':id';
    if (index < 2 || !identifier.test(part)) return part;
    if (!signInCode.test(path)) alsoNamed.push(decoded(part));
    return ':id';
  }).join('/');
  return { action: `${method} ${template}`, target: about?.target ?? null, alsoNamed };
}

/** The inputs of an action as recorded: secrets dropped, text clipped to 500 characters, at most 20 items and three levels deep. */
export function recordedInputs(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  if (depth >= 3) return '[omitted]';
  if (Array.isArray(value)) return value.slice(0, 20).map(item => recordedInputs(item, depth + 1));
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 40).map(([key, item]) => [key, secretKey.test(key) ? '[redacted]' : recordedInputs(item, depth + 1)]));
  return '[omitted]';
}

/**
 * The channel a request came through: `browser`, the editor credential's name with the client the caller names in
 * `X-Unfold-Client`, or `mcp:<client name and version>` for `unfold-mcp` served over HTTP.
 */
export function channelOf(scope: 'browser' | 'editor' | 'mcp' | undefined, credentialLabel: string | undefined, client: unknown): string {
  const named = typeof client === 'string' ? client.replace(/[^ -~]/g, '').trim().slice(0, 80) : '';
  if (scope === 'mcp') return `mcp:${named || 'unnamed client'}`;
  const base = scope === 'editor' ? credentialLabel || 'editor' : 'browser';
  return named ? `${base} (${named})` : base;
}

/** The confirmation an MCP client sends in `X-Unfold-Confirmation`, `<id>:<sha256 of the agreed text>`, or null when absent or malformed. */
export function confirmationOf(value: unknown): string | null {
  return typeof value === 'string' && confirmationPattern.test(value) ? value : null;
}

/** How a response status reads in the record: 2xx done, 4xx refused, anything else failed. */
export function outcomeOf(status: number): ActionRecord['outcome'] {
  return status >= 200 && status < 300 ? 'done' : status >= 400 && status < 500 ? 'refused' : 'failed';
}

/** The `X-Ploeg-Via` and `X-Ploeg-Confirmation` headers for a Ploeg call made while serving a person's request (Ploeg ADR-0108); empty outside a request. */
export function ploegAttribution(): Record<string, string> {
  const context = actionContext.getStore();
  if (!context) return {};
  return { 'X-Ploeg-Via': context.via.replace(/[^ -~]/g, '').slice(0, 120), ...(context.confirmation ? { 'X-Ploeg-Confirmation': context.confirmation } : {}) };
}
