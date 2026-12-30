import { randomBytes } from 'node:crypto';
import { LinkError } from './link-providers/shared.ts';

/** An OAuth application at a GitLab address that a person approves in their own browser with a code (RFC 8628). It has no secret and no return address, so every installation can share one. */
export type DeviceApplication = { name: string; origin: string; clientId: string; scope: string };
/** What the approved application may use, as the authorization server issued it. */
export type ApprovedTokens = { accessToken: string; refreshToken?: string; expiresAt?: string; scopes: string[] };
/** What a person needs to approve: the page to open, the code that page shows, and when the request runs out. */
export type ApprovalRequest = { id: string; url: string; code: string; expiresAt: string };
/** Where an approval stands: nobody approved yet, approved with its tokens, or over without any. */
export type ApprovalState = { state: 'waiting' } | { state: 'approved'; tokens: ApprovedTokens } | { state: 'over'; reason: 'expired' | 'denied' };

type Held = {
  id: string; application: DeviceApplication; deviceCode: string; expires: number; interval: number; nextAsk: number;
  asking?: Promise<ApprovalState>; tokens?: ApprovedTokens; forget?: NodeJS.Timeout;
};
type Options = { fetch?: typeof fetch; now?: () => number; keepMs?: number };

const requestMs = 10_000;
const defaultKeepMs = 15 * 60_000;
const deviceGrant = 'urn:ietf:params:oauth:grant-type:device_code';
const stillWaiting = new Set(['authorization_pending', 'slow_down']);
const text = (value: unknown, max: number): string => typeof value === 'string' && value.length <= max ? value : '';
const seconds = (value: unknown, fallback: number): number => typeof value === 'number' && value > 0 ? value : fallback;

const unusable: Record<string, string> = {
  invalid_client: 'it does not know the application ID this installation uses',
  invalid_scope: 'the application lacks a scope Unfold needs',
  access_denied: 'the application does not allow the device authorization grant',
  unauthorized_client: 'the application does not allow the device authorization grant',
};

/**
 * The approvals people are giving right now, one per person, in memory only. A token that was issued is handed out while
 * the person finishes what they came for, and is revoked and forgotten when they are done, cancel, or leave it for a
 * quarter of an hour. The authorization server is asked only while the person's page asks, so one that was closed never
 * leads to a token.
 */
export class DeviceApprovals {
  private readonly held = new Map<string, Held>();
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly keepMs: number;

  constructor({ fetch: fetchImpl = fetch, now = Date.now, keepMs = defaultKeepMs }: Options = {}) { this.fetchImpl = fetchImpl; this.now = now; this.keepMs = keepMs; }

  private async post(application: DeviceApplication, path: string, body: Record<string, string>): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
    const response = await this.fetchImpl(`${application.origin}${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ client_id: application.clientId, ...body }), signal: AbortSignal.timeout(requestMs), redirect: 'error',
    });
    const data: unknown = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, data: data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : {} };
  }

  /** Asks for a new approval by `person` and drops the one they had. Refused as `approval_unavailable` where the server does not offer it to this application. */
  async start(person: string, application: DeviceApplication): Promise<ApprovalRequest> {
    await this.end(person);
    const answer = await this.post(application, '/oauth/authorize_device', { scope: application.scope })
      .catch(() => { throw new LinkError(503, 'approval_unreachable', `${application.name} did not answer. Try again in a minute.`); });
    if (answer.status >= 500 || answer.status === 429) throw new LinkError(503, 'approval_unreachable', `${application.name} did not answer. Try again in a minute.`);
    if (!answer.ok) throw new LinkError(409, 'approval_unavailable', `You cannot approve Unfold at this ${application.name}: ${unusable[text(answer.data.error, 64)] ?? `it answered HTTP ${answer.status}`}.`);
    const deviceCode = text(answer.data.device_code, 512);
    const code = text(answer.data.user_code, 64);
    if (!deviceCode || !/^[A-Za-z0-9-]{4,64}$/.test(code)) throw new LinkError(502, 'approval_unreachable', `${application.name} answered the request for an approval in a form this Unfold cannot read.`);
    const id = randomBytes(18).toString('base64url');
    const expires = this.now() + seconds(answer.data.expires_in, 300) * 1000;
    const interval = seconds(answer.data.interval, 5) * 1000;
    this.held.set(person, { id, application, deviceCode, expires, interval, nextAsk: this.now() + interval });
    return { id, url: `${application.origin}/oauth/device?user_code=${encodeURIComponent(code)}`, code, expiresAt: new Date(expires).toISOString() };
  }

  /** Where the approval `id` of `person` stands, asked of the server no more often than it allows. */
  async state(person: string, id: string): Promise<ApprovalState> {
    const held = this.held.get(person);
    if (held?.id !== id) return { state: 'over', reason: 'expired' };
    if (held.tokens) return { state: 'approved', tokens: held.tokens };
    if (this.now() >= held.expires) return this.over(person, 'expired');
    if (held.asking) return held.asking;
    if (this.now() < held.nextAsk) return { state: 'waiting' };
    held.asking = this.ask(person, held).finally(() => { held.asking = undefined; });
    return held.asking;
  }

  private over(person: string, reason: 'expired' | 'denied'): ApprovalState {
    this.held.delete(person);
    return { state: 'over', reason };
  }

  private async ask(person: string, held: Held): Promise<ApprovalState> {
    const answer = await this.post(held.application, '/oauth/token', { grant_type: deviceGrant, device_code: held.deviceCode }).catch(() => undefined);
    held.nextAsk = this.now() + held.interval;
    if (!answer || answer.status >= 500 || answer.status === 429) return { state: 'waiting' };
    const error = text(answer.data.error, 64);
    if (stillWaiting.has(error)) {
      if (error === 'slow_down') held.nextAsk += held.interval;
      return { state: 'waiting' };
    }
    const accessToken = text(answer.data.access_token, 4096);
    if (!answer.ok || !accessToken) return this.over(person, error === 'access_denied' ? 'denied' : 'expired');
    const refreshToken = text(answer.data.refresh_token, 4096);
    const lifetime = seconds(answer.data.expires_in, 0);
    const tokens: ApprovedTokens = { accessToken, ...(refreshToken ? { refreshToken } : {}), ...(lifetime ? { expiresAt: new Date(this.now() + lifetime * 1000).toISOString() } : {}), scopes: text(answer.data.scope, 1000).split(/\s+/).filter(Boolean) };
    if (this.held.get(person) !== held) { await this.revoke(held.application, tokens); return { state: 'over', reason: 'expired' }; }
    held.tokens = tokens;
    held.forget = setTimeout(() => { void this.end(person, held.id); }, this.keepMs);
    held.forget.unref();
    return { state: 'approved', tokens };
  }

  /** Hands over the tokens of an approved request for good: whoever takes them revokes them. */
  take(person: string, id: string): ApprovedTokens | undefined {
    const held = this.held.get(person);
    if (held?.id !== id || !held.tokens) return undefined;
    clearTimeout(held.forget);
    this.held.delete(person);
    return held.tokens;
  }

  /** Ends the approval of `person`, or only the one named `id`, and revokes its tokens. Answers whether nothing of it is left at the server. */
  async end(person: string, id?: string): Promise<boolean> {
    const held = this.held.get(person);
    if (!held || id !== undefined && held.id !== id) return true;
    clearTimeout(held.forget);
    this.held.delete(person);
    return !held.tokens || this.revoke(held.application, held.tokens);
  }

  private async revoke(application: DeviceApplication, tokens: ApprovedTokens): Promise<boolean> {
    const revoked = await Promise.all([tokens.accessToken, tokens.refreshToken].filter(token => token !== undefined)
      .map(token => this.post(application, '/oauth/revoke', { token }).then(answer => answer.ok, () => false)));
    return revoked.every(Boolean);
  }
}
