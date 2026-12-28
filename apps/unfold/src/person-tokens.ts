import type { PersonGrant, Store } from './store.ts';

/** Where Unfold exchanges a person's access token for a token of another audience (RFC 8693), such as `ploeg.personTokens`. */
export type PersonTokenSettings = { tokenUrl: string; clientId: string; clientSecretEnv: string; audience: string };

/** Checks a block of exchange settings; `at` is where it stands in the configuration. */
export function personTokenSettings(raw: unknown, at: string): PersonTokenSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${at} must be an object`);
  const data = raw as Record<string, unknown>;
  if (Object.keys(data).some(key => !['tokenUrl', 'clientId', 'clientSecretEnv', 'audience'].includes(key))) throw new Error(`Unknown ${at} field; it takes tokenUrl, clientId, clientSecretEnv and audience`);
  let tokenUrl: URL;
  try { tokenUrl = new URL(typeof data.tokenUrl === 'string' && data.tokenUrl.length <= 2048 ? data.tokenUrl : ''); } catch { throw new Error(`${at}.tokenUrl must be the identity provider token endpoint URL`); }
  if (!['http:', 'https:'].includes(tokenUrl.protocol) || tokenUrl.username || tokenUrl.password || tokenUrl.hash) throw new Error(`${at}.tokenUrl must use HTTP(S) without credentials or fragment`);
  if (typeof data.clientId !== 'string' || !/^[A-Za-z0-9_.:-]{1,200}$/.test(data.clientId)) throw new Error(`${at}.clientId must be the exchange client id`);
  if (typeof data.clientSecretEnv !== 'string' || !/^[A-Z][A-Z0-9_]{0,127}$/.test(data.clientSecretEnv)) throw new Error(`${at}.clientSecretEnv must name an environment variable`);
  if (typeof data.audience !== 'string' || !/^[A-Za-z0-9_.:/-]{1,200}$/.test(data.audience)) throw new Error(`${at}.audience must be the target provider audience, without spaces`);
  return { tokenUrl: tokenUrl.href, clientId: data.clientId, clientSecretEnv: data.clientSecretEnv, audience: data.audience };
}

/** The tokens the identity provider returned at sign-in or at a refresh. */
export type SignInTokens = { accessToken: string; refreshToken?: string; expiresInSeconds?: number };

/** Refreshes a person's access token at the sign-in provider. */
export type RefreshTokens = (refreshToken: string) => Promise<SignInTokens>;

/** Why no token can be had for a person, or why whoever got one did not take it. */
export type TokenGap = 'no_grant' | 'expired' | 'refused' | 'unreachable' | 'unconfigured' | 'rejected' | 'mismatch';

const exchangeGrant = 'urn:ietf:params:oauth:grant-type:token-exchange';
const accessTokenType = 'urn:ietf:params:oauth:token-type:access_token';
const jwtTokenType = 'urn:ietf:params:oauth:token-type:jwt';
export const earlyMs = 30_000;
const fallbackLifetimeSeconds = 300;
const maxTokenBytes = 8192;
const requestTimeoutMs = 5_000;

const renewing = new WeakMap<Store, Map<string, Promise<PersonGrant>>>();
function renewalsOf(store: Store): Map<string, Promise<PersonGrant>> {
  const known = renewing.get(store) ?? new Map<string, Promise<PersonGrant>>();
  renewing.set(store, known);
  return known;
}

function jwtShaped(value: unknown): value is string {
  return typeof value === 'string' && value.length <= maxTokenBytes && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(value);
}

function opaque(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !jwtShaped(value);
}

function claimsOf(token: string): Record<string, unknown> {
  try { const value = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); return value && typeof value === 'object' ? value : {}; } catch { return {}; }
}

/** When a token stops working: its `exp` when it is a JWT, otherwise `expiresInSeconds` from now, otherwise five minutes. */
export function tokenExpiry(token: string, expiresInSeconds: number | undefined, now: number): number {
  const exp = jwtShaped(token) ? claimsOf(token).exp : undefined;
  const fromResponse = typeof expiresInSeconds === 'number' && Number.isFinite(expiresInSeconds) && expiresInSeconds > 0 ? now + expiresInSeconds * 1000 : undefined;
  const fromToken = typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : undefined;
  const candidates = [fromResponse, fromToken].filter((value): value is number => value !== undefined);
  return candidates.length ? Math.min(...candidates) : now + fallbackLifetimeSeconds * 1000;
}

export class ExchangeFailure extends Error {
  readonly gap: TokenGap;
  constructor(gap: TokenGap) { super(gap); this.gap = gap; }
}

/** Keeps the tokens a person's single sign-on returned, encrypted and bound to the login `signIn` identifies. */
export function rememberSignIn(store: Store, signIn: string, userId: string, subject: string, tokens: SignInTokens, now = Date.now()): void {
  if (!/^[!-~]{1,8192}$/.test(tokens.accessToken)) return;
  store.setPersonGrant(signIn, { userId, subject, accessToken: tokens.accessToken, accessExpiresAt: tokenExpiry(tokens.accessToken, tokens.expiresInSeconds, now), ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}) });
}

type PersonTokenOptions = { refresh?: RefreshTokens; fetch?: typeof fetch; now?: () => number; sameSubject?: boolean; event?: string };

/**
 * Trades the sign-in a person already has for short-lived tokens of one audience. `sameSubject` refuses a token whose
 * subject differs from the sign-in's; leave it off for a provider that names the same person differently per audience.
 * Tokens never reach logs, errors or the browser.
 */
export class PersonTokens {
  readonly gaps = new Map<string, { gap: TokenGap; at: number }>();
  private readonly settings: PersonTokenSettings;
  private readonly store: Store;
  private readonly refresh: RefreshTokens | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly sameSubject: boolean;
  private readonly event: string;
  private readonly cache = new Map<string, { token: string; until: number }>();
  private readonly inflight = new Map<string, Promise<string | undefined>>();
  private asksForJwt = false;

  constructor(settings: PersonTokenSettings, store: Store, { refresh, fetch: send = fetch, now = Date.now, sameSubject = true, event = 'person_tokens.degraded' }: PersonTokenOptions = {}) {
    this.settings = settings; this.store = store; this.refresh = refresh; this.fetchImpl = send; this.now = now; this.sameSubject = sameSubject; this.event = event;
  }

  /** Why the last try for this login of this person gave no token. */
  gap(signIn: string, userId: string): TokenGap | undefined { return this.store.personGrant(signIn)?.userId === userId ? this.gaps.get(signIn)?.gap : 'no_grant'; }

  /** Forgets the token held for a login, so that the next one is new. */
  drop(signIn: string): void { this.cache.delete(signIn); }

  /** A token of the audience for the person who signed in with `signIn`, or undefined when none can be had; {@link gap} then says why. */
  async token(signIn: string): Promise<string | undefined> {
    const cached = this.cache.get(signIn);
    if (cached && cached.until > this.now() && this.store.getLogin(signIn)) return cached.token;
    this.cache.delete(signIn);
    const running = this.inflight.get(signIn);
    if (running) return running;
    const work = this.mint(signIn).finally(() => this.inflight.delete(signIn));
    this.inflight.set(signIn, work);
    return work;
  }

  private async mint(signIn: string): Promise<string | undefined> {
    let grant = this.store.personGrant(signIn);
    if (!grant) return undefined;
    let refreshed = false;
    try {
      if (grant.accessExpiresAt - earlyMs <= this.now()) {
        grant = await this.renew(signIn, grant);
        refreshed = true;
      }
      let issued: { token: string; until: number };
      try { issued = await this.exchange(grant); }
      catch (error) {
        if (!(error instanceof ExchangeFailure) || error.gap !== 'refused' || refreshed || !grant.refreshToken) throw error;
        grant = await this.renew(signIn, grant);
        issued = await this.exchange(grant);
      }
      if (issued.until > this.now()) this.cache.set(signIn, issued);
      this.gaps.delete(signIn);
      return issued.token;
    } catch (error) {
      this.note(signIn, error instanceof ExchangeFailure ? error.gap : 'unreachable');
      return undefined;
    }
  }

  /** Renews a sign-in once for everyone who needs it at the same moment, because a provider refuses a refresh token the second time. */
  private renew(signIn: string, used: PersonGrant): Promise<PersonGrant> {
    const renewals = renewalsOf(this.store);
    const running = renewals.get(signIn);
    if (running) return running;
    const kept = this.store.personGrant(signIn);
    if (kept && kept.accessToken !== used.accessToken) return Promise.resolve(kept);
    const work = this.renewed(signIn, used).finally(() => renewals.delete(signIn));
    renewals.set(signIn, work);
    return work;
  }

  private async renewed(signIn: string, grant: PersonGrant): Promise<PersonGrant> {
    if (!grant.refreshToken || !this.refresh) throw new ExchangeFailure('expired');
    let tokens: SignInTokens;
    try { tokens = await this.refresh(grant.refreshToken); }
    catch (error) { throw new ExchangeFailure((error as { status?: number })?.status === 400 || (error as { status?: number })?.status === 401 ? 'expired' : 'unreachable'); }
    const renewed: PersonGrant = { ...grant, accessToken: tokens.accessToken, accessExpiresAt: tokenExpiry(tokens.accessToken, tokens.expiresInSeconds, this.now()), ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}) };
    if (!this.store.getLogin(signIn)) throw new ExchangeFailure('expired');
    this.store.setPersonGrant(signIn, renewed);
    return renewed;
  }

  /**
   * Trades a person's access token for one of the audience. Whoever checks it there verifies a JWT, and a provider may answer a
   * plain exchange with an opaque token: Zitadel does unless the request names the JWT token type, which other
   * providers refuse. So the first opaque answer is asked again as a JWT, and once that works every later exchange asks
   * for a JWT at once.
   */
  async exchange(grant: { accessToken: string; subject: string }): Promise<{ token: string; until: number }> {
    let data = await this.requestExchange(grant.accessToken, this.asksForJwt);
    if (!this.asksForJwt && opaque(data.access_token)) {
      data = await this.requestExchange(grant.accessToken, true);
      this.asksForJwt = jwtShaped(data.access_token);
    }
    const token = data.access_token;
    if (opaque(token)) throw new ExchangeFailure('unconfigured');
    if (!jwtShaped(token)) throw new ExchangeFailure('unreachable');
    if (this.sameSubject && claimsOf(token).sub !== grant.subject) throw new ExchangeFailure('mismatch');
    const now = this.now();
    return { token, until: tokenExpiry(token, typeof data.expires_in === 'number' ? data.expires_in : undefined, now) - earlyMs };
  }

  private async requestExchange(accessToken: string, asJwt: boolean): Promise<Record<string, unknown>> {
    const secret = process.env[this.settings.clientSecretEnv];
    if (!secret) throw new ExchangeFailure('unconfigured');
    const body = new URLSearchParams({ grant_type: exchangeGrant, client_id: this.settings.clientId, client_secret: secret, subject_token: accessToken, subject_token_type: accessTokenType, audience: this.settings.audience, ...(asJwt ? { requested_token_type: jwtTokenType } : {}) });
    let response: Response;
    try { response = await this.fetchImpl(this.settings.tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: body.toString(), signal: AbortSignal.timeout(requestTimeoutMs), redirect: 'error' }); }
    catch { throw new ExchangeFailure('unreachable'); }
    if (response.status === 400 || response.status === 401 || response.status === 403) { await response.body?.cancel().catch(() => undefined); throw new ExchangeFailure('refused'); }
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new ExchangeFailure('unreachable'); }
    try { return (await response.json() as Record<string, unknown> | null) ?? {}; } catch { throw new ExchangeFailure('unreachable'); }
  }

  /** Records why no token could be had. */
  note(signIn: string, gap: TokenGap): void {
    const known = this.gaps.get(signIn);
    if (known?.gap !== gap) {
      this.gaps.set(signIn, { gap, at: this.now() });
      console.error(JSON.stringify({ level: 'warn', event: this.event, gap }));
    }
  }
}
