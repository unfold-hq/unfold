import { createHash, createPublicKey, randomBytes, verify as verifySignature, type KeyObject } from 'node:crypto';
import type { AppConfig, UserRole } from './types.ts';
import type { SignInTokens } from './person-tokens.ts';
import { membershipsFromGroups, type Membership } from './tenancy.ts';

/** Which identity-provider tokens an editor may trade for an editor credential, how their person is found, and whether a person without an account gets one. */
export type OidcExchange = { audiences: string[]; match: 'subject' | 'email'; provision: boolean };
export type OidcSettings = { issuer: string; subjectNamespace?: string; clientId: string; clientSecret?: string; scopes: string[]; displayName: string; roleClaim: string; groupsClaim: string; roles: Record<UserRole, string[]>; exchange?: OidcExchange };
export type OidcIdentity = { id: string; name: string; role: UserRole; subject: string; email?: string; idpUserId?: string; memberships: Membership[] };
type Discovery = { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string; authorization_response_iss_parameter_supported?: boolean };
type Pending = { verifier: string; nonce: string; createdAt: number; browserBinding: string; editor?: string };

const pendingTtlMs = 10 * 60_000;
const maxPending = 1000;
const clockSkewMs = 60_000;
/** The longest lifetime, `exp` minus `iat`, of a token Unfold trades for an editor credential. */
export const maxExchangedTokenSeconds = 86_400;

export class OidcError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

/** The Unfold account id of an identity-provider subject: the same for browser sign-in and `unfold-mcp` over HTTP. */
export function subjectUserId(namespace: string, subject: string): string {
  return 'oidc-' + createHash('sha256').update(`${namespace.replace(/\/$/, '')}|${subject}`).digest('hex').slice(0, 32);
}

/**
 * Whether one `auth.oidc.roles` entry matches the claims: a group name the groups claim lists, `email:<address>` for a
 * verified email address, or `hd:<domain>` for a Google Workspace hosted domain. Identity providers such as Google put
 * no groups in their tokens, so the last two let an installation admit named people or one Workspace without a broker.
 */
function roleEntryMatches(entry: string, groups: readonly string[], claims: Record<string, unknown>): boolean {
  if (entry.startsWith('email:')) return claims.email_verified === true && typeof claims.email === 'string' && claims.email.toLowerCase() === entry.slice('email:'.length).toLowerCase();
  if (entry.startsWith('hd:')) return typeof claims.hd === 'string' && claims.hd.toLowerCase() === entry.slice('hd:'.length).toLowerCase();
  return groups.includes(entry);
}

/**
 * The role a set of identity-provider claims entitles: the role claim, or the highest role one of whose entries the
 * claims match. Undefined when they entitle none. Browser sign-in and `unfold-mcp` over HTTP both decide with it.
 */
export function entitledRole(settings: Pick<OidcSettings, 'roleClaim' | 'groupsClaim' | 'roles'>, claims: Record<string, unknown>): UserRole | undefined {
  const claimed = claims[settings.roleClaim];
  const groups = Array.isArray(claims[settings.groupsClaim]) ? (claims[settings.groupsClaim] as unknown[]).filter((group): group is string => typeof group === 'string') : [];
  for (const candidate of ['admin', 'operator', 'viewer'] as const) {
    if (claimed === candidate) return candidate;
    if (settings.roles[candidate].some(entry => roleEntryMatches(entry, groups, claims))) return candidate;
  }
  return undefined;
}

/** The id of the single sign-on account that holds this email address as its name; a local account never matches. */
export function signedInAccountNamed(email: string, byName: (name: string) => { id: string; passwordHash: string } | undefined): string | undefined {
  const account = byName(email.toLowerCase());
  return account && account.passwordHash === '' && account.id.startsWith('oidc-') ? account.id : undefined;
}

/**
 * The Unfold account a token offered in exchange names, or undefined when it names none. Under `subject` it is the
 * account browser sign-in derives from the same `sub`; under `email` it is the single sign-on account whose name is
 * the token's verified email address, for an identity provider that gives each client its own `sub`.
 */
export function exchangedAccountId(settings: Pick<OidcSettings, 'issuer' | 'subjectNamespace'> & { exchange?: OidcExchange }, claims: Record<string, unknown>, byName: (name: string) => { id: string; passwordHash: string } | undefined): string | undefined {
  if (settings.exchange?.match === 'email') {
    if (claims.email_verified !== true || typeof claims.email !== 'string' || !/^[^\s@]{1,200}@[^\s@]{1,200}$/.test(claims.email)) return undefined;
    return signedInAccountNamed(claims.email, byName);
  }
  return typeof claims.sub === 'string' && claims.sub ? subjectUserId(settings.subjectNamespace ?? settings.issuer, claims.sub) : undefined;
}

/** The lower of two roles: viewer below operator below admin. */
export function lowerRole(left: UserRole, right: UserRole): UserRole {
  const order: UserRole[] = ['viewer', 'operator', 'admin'];
  return order[Math.min(order.indexOf(left), order.indexOf(right))];
}

function base64url(bytes: Buffer): string { return bytes.toString('base64url'); }
function signInTokens(data: any): SignInTokens | undefined {
  const token = (value: unknown) => typeof value === 'string' && /^[!-~]{1,8192}$/.test(value) ? value : undefined;
  const accessToken = token(data?.access_token);
  if (!accessToken) return undefined;
  const refreshToken = token(data?.refresh_token);
  const expiresInSeconds = typeof data?.expires_in === 'number' && Number.isFinite(data.expires_in) && data.expires_in > 0 ? data.expires_in : undefined;
  return { accessToken, ...(refreshToken ? { refreshToken } : {}), ...(expiresInSeconds ? { expiresInSeconds } : {}) };
}
function decodeSegment(segment: string): any {
  try { return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')); } catch { throw new OidcError(502, 'oidc_token', 'The identity provider returned an unreadable token.'); }
}

export class Oidc {
  private readonly config: AppConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly pending = new Map<string, Pending>();
  private discovery?: { at: number; value: Discovery };
  private keys?: { at: number; value: Map<string, KeyObject> };
  /** Whether a person whose claims entitle no role was provisioned through a Tenant's SCIM token, which entitles them to `viewer`. */
  provisioned?: (person: { id: string; email?: string; idpUserId?: string }) => boolean;

  constructor(config: AppConfig, fetchImpl: typeof fetch = fetch) { this.config = config; this.fetchImpl = fetchImpl; }

  settings(): OidcSettings | undefined { return this.config.auth.oidc; }
  configured(): boolean { return Boolean(this.config.auth.oidc); }
  redirectUri(): string { return `${this.config.baseUrl ?? `http://${this.config.host}:${this.config.port}`}/api/auth/oidc/callback`; }

  private required(): OidcSettings {
    const settings = this.settings();
    if (!settings) throw new OidcError(404, 'oidc_unconfigured', 'Single sign-on is not configured on this workbench.');
    return settings;
  }

  private async discover(): Promise<Discovery> {
    if (this.discovery && Date.now() - this.discovery.at < 3_600_000) return this.discovery.value;
    const { issuer } = this.required();
    let response: Response;
    try { response = await this.fetchImpl(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000), redirect: 'error' }); }
    catch { throw new OidcError(502, 'oidc_discovery', 'The identity provider could not be reached.'); }
    if (!response.ok) throw new OidcError(502, 'oidc_discovery', `The identity provider answered HTTP ${response.status} to discovery.`);
    let data: any;
    try { data = await response.json(); } catch { throw new OidcError(502, 'oidc_discovery', 'The identity provider returned invalid discovery data.'); }
    for (const key of ['issuer', 'authorization_endpoint', 'token_endpoint', 'jwks_uri']) if (typeof data?.[key] !== 'string' || !/^https?:\/\//.test(data[key])) throw new OidcError(502, 'oidc_discovery', `Discovery is missing ${key}.`);
    if (data.issuer.replace(/\/$/, '') !== issuer.replace(/\/$/, '')) throw new OidcError(502, 'oidc_discovery', 'The identity provider names a different issuer than configured.');
    this.discovery = { at: Date.now(), value: data };
    return data;
  }

  private async signingKeys(refresh = false): Promise<Map<string, KeyObject>> {
    if (!refresh && this.keys && Date.now() - this.keys.at < 600_000) return this.keys.value;
    const discovery = await this.discover();
    let response: Response;
    try { response = await this.fetchImpl(discovery.jwks_uri, { signal: AbortSignal.timeout(10_000), redirect: 'error' }); }
    catch { throw new OidcError(502, 'oidc_keys', 'The identity provider signing keys could not be fetched.'); }
    if (!response.ok) throw new OidcError(502, 'oidc_keys', `The identity provider answered HTTP ${response.status} for its signing keys.`);
    let data: any;
    try { data = await response.json(); } catch { throw new OidcError(502, 'oidc_keys', 'The identity provider returned invalid signing keys.'); }
    const keys = new Map<string, KeyObject>();
    for (const jwk of Array.isArray(data?.keys) ? data.keys : []) {
      if (typeof jwk?.kid !== 'string' || (jwk.use && jwk.use !== 'sig')) continue;
      try { keys.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' })); } catch {}
    }
    this.keys = { at: Date.now(), value: keys };
    return keys;
  }

  async begin(browserBinding: string, editor?: string): Promise<string> {
    const settings = this.required();
    if (!browserBinding) throw new OidcError(400, 'oidc_state', 'Start sign-in from this browser.');
    const discovery = await this.discover();
    const now = Date.now();
    for (const [state, item] of this.pending) if (now - item.createdAt > pendingTtlMs) this.pending.delete(state);
    if (this.pending.size >= maxPending) throw new OidcError(429, 'oidc_busy', 'Too many sign-in attempts are waiting. Try again in a few minutes.');
    const verifier = base64url(randomBytes(48));
    const state = base64url(randomBytes(24));
    const nonce = base64url(randomBytes(24));
    this.pending.set(state, { verifier, nonce, createdAt: now, browserBinding, ...(editor ? { editor } : {}) });
    const url = new URL(discovery.authorization_endpoint);
    url.searchParams.set('client_id', settings.clientId);
    url.searchParams.set('redirect_uri', this.redirectUri());
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', settings.scopes.join(' '));
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('code_challenge', base64url(createHash('sha256').update(verifier).digest()));
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  /**
   * Completes a sign-in: the person's identity, the editor sign-in it was for, and the tokens the provider returned, which only the server ever holds.
   * `issuer` is the authorization response's `iss` parameter (RFC 9207), undefined when the response carries none.
   */
  async complete(code: string, state: string, browserBinding: string, issuer?: string): Promise<OidcIdentity & { editor?: string; tokens?: SignInTokens }> {
    const settings = this.required();
    const pending = this.pending.get(state);
    if (!browserBinding || pending?.browserBinding !== browserBinding) throw new OidcError(400, 'oidc_state', 'The sign-in attempt was not started in this browser. Start again.');
    if (pending) this.pending.delete(state);
    if (!pending || Date.now() - pending.createdAt > pendingTtlMs) throw new OidcError(400, 'oidc_state', 'The sign-in attempt expired or was not started here. Start again.');
    if (!/^[A-Za-z0-9._~-]{1,2048}$/.test(code)) throw new OidcError(400, 'oidc_code', 'The identity provider returned an invalid authorization code.');
    const discovery = await this.discover();
    if (issuer !== undefined && issuer !== discovery.issuer) throw new OidcError(400, 'oidc_issuer', 'The sign-in answer came from another identity provider than the one it was started at. Start again.');
    if (issuer === undefined && discovery.authorization_response_iss_parameter_supported === true) throw new OidcError(400, 'oidc_issuer', 'The identity provider promises to name itself in its sign-in answer, and this answer does not. Start again.');
    const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri(), client_id: settings.clientId, code_verifier: pending.verifier });
    if (settings.clientSecret) body.set('client_secret', settings.clientSecret);
    let response: Response;
    try { response = await this.fetchImpl(discovery.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: body.toString(), signal: AbortSignal.timeout(10_000), redirect: 'error' }); }
    catch { throw new OidcError(502, 'oidc_exchange', 'The identity provider could not be reached to complete sign-in.'); }
    if (!response.ok) throw new OidcError(502, 'oidc_exchange', `The identity provider refused the sign-in exchange with HTTP ${response.status}.`);
    let data: any;
    try { data = await response.json(); } catch { throw new OidcError(502, 'oidc_exchange', 'The identity provider returned an invalid token response.'); }
    if (typeof data?.id_token !== 'string') throw new OidcError(502, 'oidc_exchange', 'The identity provider returned no identity token.');
    const claims = await this.validate(data.id_token, pending.nonce);
    const tokens = signInTokens(data);
    return { ...this.identity(claims), ...(pending.editor ? { editor: pending.editor } : {}), ...(tokens ? { tokens } : {}) };
  }

  /** Trades a person's refresh token for a new access token at the provider's token endpoint. */
  async refresh(refreshToken: string): Promise<SignInTokens> {
    const settings = this.required();
    const discovery = await this.discover();
    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: settings.clientId });
    if (settings.clientSecret) body.set('client_secret', settings.clientSecret);
    let response: Response;
    try { response = await this.fetchImpl(discovery.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: body.toString(), signal: AbortSignal.timeout(10_000), redirect: 'error' }); }
    catch { throw new OidcError(502, 'oidc_refresh', 'The identity provider could not be reached to refresh a sign-in.'); }
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new OidcError(response.status === 400 || response.status === 401 ? response.status : 502, 'oidc_refresh', `The identity provider refused the refresh with HTTP ${response.status}.`); }
    let data: unknown;
    try { data = await response.json(); } catch { throw new OidcError(502, 'oidc_refresh', 'The identity provider returned an invalid refresh response.'); }
    const tokens = signInTokens(data);
    if (!tokens) throw new OidcError(502, 'oidc_refresh', 'The identity provider returned no access token.');
    return tokens;
  }

  private async validate(token: string, nonce: string): Promise<Record<string, unknown>> {
    const claims = await this.signedClaims(token, [this.required().clientId]);
    if (claims.nonce !== nonce) throw new OidcError(502, 'oidc_token', 'The identity token does not match this sign-in.');
    return claims;
  }

  /**
   * The claims of a token an editor offers in exchange for an editor credential: signed by a key of the configured
   * issuer, issued by it, for one of `auth.oidc.exchange.audiences`, unexpired, with an `iat` and a lifetime of at most
   * `maxExchangedTokenSeconds`. Throws OidcError `invalid_grant` (400) for any token Unfold must not accept.
   */
  async exchangeClaims(token: string): Promise<Record<string, unknown>> {
    const exchange = this.required().exchange;
    if (!exchange) throw new OidcError(404, 'exchange_off', 'This Unfold does not trade identity-provider tokens for editor credentials.');
    if (token.length > 16_384) throw new OidcError(400, 'invalid_grant', 'The token is longer than Unfold accepts.');
    let claims: Record<string, unknown>;
    try { claims = await this.signedClaims(token, exchange.audiences); }
    catch (error) {
      if (error instanceof OidcError && error.code === 'oidc_token') throw new OidcError(400, 'invalid_grant', error.message);
      throw error;
    }
    if (typeof claims.iat !== 'number' || typeof claims.exp !== 'number' || claims.exp - claims.iat > maxExchangedTokenSeconds) throw new OidcError(400, 'invalid_grant', `The token must carry iat and live at most ${maxExchangedTokenSeconds / 3600} hours.`);
    return claims;
  }

  private async signedClaims(token: string, audiences: readonly string[]): Promise<Record<string, unknown>> {
    const discovery = await this.discover();
    const parts = token.split('.');
    if (parts.length !== 3) throw new OidcError(502, 'oidc_token', 'The identity token is malformed.');
    const header = decodeSegment(parts[0]);
    const claims = decodeSegment(parts[1]);
    const algorithms: Record<string, string | null> = { RS256: 'sha256', RS384: 'sha384', RS512: 'sha512', ES256: 'sha256', ES384: 'sha384', ES512: 'sha512', PS256: 'sha256' };
    if (typeof header?.alg !== 'string' || !(header.alg in algorithms) || typeof header.kid !== 'string') throw new OidcError(502, 'oidc_token', 'The identity token uses an unsupported signature.');
    const key = (await this.signingKeys()).get(header.kid) ?? (await this.signingKeys(true)).get(header.kid);
    if (!key) throw new OidcError(502, 'oidc_token', 'The identity token was signed with an unknown key.');
    const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
    const signature = Buffer.from(parts[2], 'base64url');
    const options = header.alg.startsWith('PS') ? { key, padding: 6, saltLength: 32 } : header.alg.startsWith('ES') ? { key, dsaEncoding: 'ieee-p1363' as const } : { key };
    let valid = false;
    try { valid = verifySignature(algorithms[header.alg]!, signed, options as any, signature); } catch {}
    if (!valid) throw new OidcError(502, 'oidc_token', 'The identity token signature is invalid.');
    const now = Date.now();
    if (typeof claims?.iss !== 'string' || claims.iss.replace(/\/$/, '') !== discovery.issuer.replace(/\/$/, '')) throw new OidcError(502, 'oidc_token', 'The identity token names another issuer.');
    const audience: unknown[] = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audience.some(entry => typeof entry === 'string' && audiences.includes(entry))) throw new OidcError(502, 'oidc_token', 'The identity token is for another application.');
    if (typeof claims.exp !== 'number' || claims.exp * 1000 < now - clockSkewMs) throw new OidcError(502, 'oidc_token', 'The identity token has expired.');
    if ((typeof claims.iat === 'number' && claims.iat * 1000 > now + clockSkewMs) || (typeof claims.nbf === 'number' && claims.nbf * 1000 > now + clockSkewMs)) throw new OidcError(502, 'oidc_token', 'The identity token is from the future.');
    if (typeof claims.sub !== 'string' || !claims.sub) throw new OidcError(502, 'oidc_token', 'The identity token names no subject.');
    return claims;
  }

  identity(claims: Record<string, unknown>): OidcIdentity {
    const settings = this.required();
    const subject = String(claims.sub);
    const email = typeof claims.email === 'string' && /^[^\s@]{1,200}@[^\s@]{1,200}$/.test(claims.email) ? claims.email.toLowerCase() : undefined;
    const id = subjectUserId(settings.subjectNamespace ?? settings.issuer, subject);
    const userIdClaim = this.config.identity?.scim?.userIdClaim;
    const idpUserId = userIdClaim && typeof claims[userIdClaim] === 'string' && /^[!-~]{1,256}$/.test(claims[userIdClaim] as string) ? claims[userIdClaim] as string : undefined;
    const role = entitledRole(settings, claims) ?? (this.provisioned?.({ id, ...(email ? { email } : {}), ...(idpUserId ? { idpUserId } : {}) }) ? 'viewer' as const : undefined);
    if (!role) throw new OidcError(403, 'oidc_not_entitled', `${email ?? subject} signed in, but holds none of the groups this workbench admits.`);
    const preferred = [claims.preferred_username, claims.name, email, subject].find((value): value is string => typeof value === 'string' && value.trim().length > 0)!;
    const name = preferred.trim().slice(0, 100);
    return { id, name, role, subject, ...(email ? { email } : {}), ...(idpUserId ? { idpUserId } : {}), memberships: membershipsFromGroups(claims[settings.groupsClaim]) };
  }
}
