import { actionContext } from './action-records.ts';
import { earlyMs, ExchangeFailure, PersonTokens, rememberSignIn, type PersonTokenSettings, type RefreshTokens, type SignInTokens, type TokenGap } from './person-tokens.ts';
import type { Store } from './store.ts';
import type { AppConfig } from './types.ts';
import type { PloegLink } from './ploegs.ts';
import { PloegAttribution, ploegReason } from './ploeg-attribution.ts';

/** The header that carries a person token next to Unfold's own operator credential (Ploeg ADR-0150). */
export const personTokenHeader = 'X-Ploeg-Person-Token';

/**
 * What a credential delegated for one request carries to prove its person, for as long as that credential lives:
 * `request`, the access token `unfold-mcp` over HTTP verified for that request and its facts; `sign_in`, the person's
 * kept sign-in, for the Agents-window chat's tools and for a client Claude's Auto-connect connected.
 */
export type DelegatedProof =
  | { source: 'request'; userId: string; accessToken: string; subject: string; expiresAt: number }
  | { source: 'sign_in'; userId: string };

type RequestProof = Extract<DelegatedProof, { source: 'request' }>;

/** Why a person's actions reach Ploeg as asserted instead of proven. */
export type ProofGap = TokenGap | 'required';

/** What the Status page tells a person about how Ploeg records their actions. */
export type PersonProofStatus = { state: 'proven' | 'degraded'; gap?: ProofGap; summary: string; since?: string };

const summaries: Record<ProofGap, string> = {
  no_grant: 'This sign-in holds no proof of who you are, so Ploeg records your actions as named by Unfold, not proven. Sign out and sign in with single sign-on to restore the proof.',
  expired: 'Your sign-in’s proof ran out, so Ploeg records your actions as named by Unfold, not proven. Sign out and sign in again to restore it.',
  refused: 'The identity provider no longer vouches for your sign-in, so Ploeg records your actions as named by Unfold, not proven. Sign out and sign in again to restore it.',
  unreachable: 'The identity provider did not answer at your last action, so Ploeg recorded it as named by Unfold, not proven. Unfold tries again at your next action.',
  unconfigured: 'Unfold cannot ask the identity provider for proof of who you are, so Ploeg records your actions as named by Unfold, not proven. An administrator should check the person-token settings.',
  rejected: 'Ploeg did not accept the proof Unfold sent for your last action, so it recorded the action as named by Unfold, not proven. An administrator should check the person-token settings of Unfold and Ploeg.',
  mismatch: 'The identity provider returned proof for someone other than you, so Unfold did not send it and Ploeg recorded your action as named by Unfold. An administrator should check the token exchange settings.',
  required: 'Ploeg refused your last change because it needs proof it is you, so nothing changed. Sign out and sign in again with single sign-on.',
};

/**
 * Proves to Ploeg which person an operator change is for. At single sign-on Unfold keeps the person's access token
 * (and refresh token) encrypted in its store, bound to that login; before a Ploeg change made for that person it
 * exchanges the access token at the identity provider for a short-lived Ploeg-audience token and sends it as
 * `X-Ploeg-Person-Token` (RFC-0011 section 2). Whenever no token can be had, the change goes out as before, with the
 * person only named in headers, and the Status page says so. Tokens never reach logs, errors or the browser.
 */
export class PersonProof {
  private readonly tokens: PersonTokens;
  private readonly store: Store;
  private readonly now: () => number;
  private readonly carriedTokens = new WeakMap<RequestProof, Promise<string | undefined>>();
  private readonly rejections = new WeakMap<Response, { reason?: string }>();
  private readonly attribution: PloegAttribution | undefined;

  constructor(settings: PersonTokenSettings, store: Store, options: { refresh?: RefreshTokens; fetch?: typeof fetch; now?: () => number; attribution?: PloegAttribution } = {}) {
    this.store = store;
    this.attribution = options.attribution;
    this.now = options.now ?? Date.now;
    this.tokens = new PersonTokens(settings, store, { ...options, event: 'person_proof.degraded' });
  }

  /** Keeps the tokens a person's single sign-on returned, encrypted and bound to the login `signIn` identifies. */
  remember(signIn: string, userId: string, subject: string, tokens: SignInTokens): void {
    rememberSignIn(this.store, signIn, userId, subject, tokens, this.now());
    this.tokens.drop(signIn);
    this.tokens.gaps.delete(signIn);
  }

  /** Drops everything held for the login `signIn` identifies; the store drops the grant with the login itself. */
  forget(signIn: string): void {
    this.tokens.drop(signIn);
    this.tokens.gaps.delete(signIn);
    this.store.deletePersonGrant(signIn);
  }

  /**
   * Sends a Ploeg operator change for `person`: with their person token when one can be had and `actingUser` is the
   * same person, otherwise as before. A request through a delegated credential uses only the proof that credential
   * carries for that same person: `unfold-mcp` over HTTP exchanges the access token of that request, the chat uses the
   * person's kept sign-in. A change Ploeg refuses for the person token alone (HTTP 401) is sent once more without it;
   * Ploeg refuses such a request before acting on it, so the retry never repeats work. Once Ploeg has shown it refuses
   * every change without a person token, a rejected token (`invalid_token`) is answered as it is, without the retry.
   * Either way {@link rejection} then names the rejected token's cause on the response the caller receives.
   */
  async send(person: string, actingUser: string | undefined, call: (headers: Record<string, string>) => Promise<Response>): Promise<Response> {
    if (actingUser !== undefined && actingUser !== person) return call({});
    const context = actionContext.getStore();
    if (context?.scope === 'mcp') {
      const carried = context.proof;
      if (carried?.userId !== person) return call({});
      if (carried.source === 'request') return this.sendWith(`mcp:${person}`, () => this.carried(carried), () => this.carriedTokens.delete(carried), call);
    }
    const signIn = this.loginFor(person, context?.signIn);
    if (!signIn) return call({});
    return this.sendWith(signIn, () => this.tokens.token(signIn), () => this.tokens.drop(signIn), call);
  }

  /**
   * Sends a change that must carry `person`'s person token or not be sent at all, such as one whose body holds a
   * secret: answers null, without calling, when no token can be had, and never repeats the call without the token
   * after Ploeg refused it (HTTP 401); that answer is returned as it came.
   */
  async sendProven(person: string, call: (headers: Record<string, string>) => Promise<Response>): Promise<Response | null> {
    const context = actionContext.getStore();
    let value: string | undefined;
    if (context?.scope === 'mcp') value = context.proof?.userId === person && context.proof.source === 'request' ? await this.carried(context.proof) : undefined;
    else { const signIn = this.loginFor(person, context?.signIn); value = signIn ? await this.tokens.token(signIn) : undefined; }
    if (!value) return null;
    const response = await call({ [personTokenHeader]: value });
    if (response.status === 401) { if (context?.scope === 'mcp' && context.proof?.source === 'request') this.carriedTokens.delete(context.proof); else { const signIn = this.loginFor(person, context?.signIn); if (signIn) this.tokens.drop(signIn); } }
    return response;
  }

  private async sendWith(key: string, token: () => Promise<string | undefined>, drop: () => void, call: (headers: Record<string, string>) => Promise<Response>): Promise<Response> {
    const value = await token();
    if (!value) return call({});
    const response = await call({ [personTokenHeader]: value });
    if (response.status !== 401) return response;
    const refusal = await refusalOf(response);
    drop();
    this.tokens.note(key, 'rejected');
    const rejection = refusal.reason ? { reason: refusal.reason } : {};
    if (refusal.code === 'invalid_token' && this.attribution?.requiresProof) {
      this.rejections.set(response, rejection);
      return response;
    }
    await response.body?.cancel().catch(() => undefined);
    const retried = await call({});
    this.rejections.set(retried, rejection);
    return retried;
  }

  /** Whether `response` answers a change whose person token Ploeg rejected with HTTP 401, and Ploeg's words for why. */
  rejection(response: Response): { reason?: string } | undefined { return this.rejections.get(response); }

  /**
   * What the Status page says to a person about how Ploeg records their actions: for the browser login `browserSignIn`
   * when they read it in a browser, otherwise for their newest live login.
   */
  status(userId: string, browserSignIn?: string): PersonProofStatus {
    const signIn = browserSignIn ?? this.store.personGrantLogins(userId)[0];
    const grant = signIn ? this.store.personGrant(signIn) : undefined;
    if (!signIn || !grant || grant.userId !== userId) return { state: 'degraded', gap: 'no_grant', summary: summaries.no_grant };
    const gap = this.tokens.gaps.get(signIn);
    if (gap) return { state: 'degraded', gap: gap.gap, summary: summaries[gap.gap], since: new Date(gap.at).toISOString() };
    if (!grant.refreshToken && grant.accessExpiresAt - earlyMs <= this.now()) return { state: 'degraded', gap: 'expired', summary: summaries.expired, since: new Date(grant.accessExpiresAt).toISOString() };
    return { state: 'proven', summary: 'Ploeg records what you do here as proven by your sign-in.' };
  }

  private loginFor(person: string, requestSignIn: string | undefined): string | undefined {
    if (requestSignIn) {
      const own = this.store.personGrant(requestSignIn);
      if (own?.userId === person) return requestSignIn;
    }
    return this.store.personGrantLogins(person)[0];
  }

  private carried(proof: RequestProof): Promise<string | undefined> {
    let work = this.carriedTokens.get(proof);
    if (!work) {
      work = this.exchangeCarried(proof);
      this.carriedTokens.set(proof, work);
    }
    return work;
  }

  private async exchangeCarried(proof: RequestProof): Promise<string | undefined> {
    const key = `mcp:${proof.userId}`;
    try {
      if (proof.expiresAt <= this.now()) throw new ExchangeFailure('expired');
      const issued = await this.tokens.exchange(proof);
      this.tokens.gaps.delete(key);
      return issued.token;
    } catch (error) {
      this.tokens.note(key, error instanceof ExchangeFailure ? error.gap : 'unreachable');
      return undefined;
    }
  }

}

async function refusalOf(response: Response): Promise<{ code?: string; reason?: string }> {
  if (Number(response.headers.get('content-length') ?? 0) > 65_536) return {};
  try {
    const data = await response.clone().json() as { error?: { code?: unknown; message?: unknown } };
    return { ...(typeof data?.error?.code === 'string' ? { code: data.error.code } : {}), ...(ploegReason(data?.error?.message) ? { reason: ploegReason(data?.error?.message) } : {}) };
  } catch { return {}; }
}

/** The person-proof service a configuration asks for, or undefined when `ploeg.personTokens` or single sign-on is absent. */
export function personProof(config: AppConfig, store: Store, refresh?: RefreshTokens, attribution?: PloegAttribution): PersonProof | undefined {
  const settings = config.ploeg?.personTokens;
  return settings && config.auth.oidc && !config.ploeg?.demo ? new PersonProof(settings, store, { refresh, attribution }) : undefined;
}

type Proofs = { proof?: PersonProof; attribution: PloegAttribution };

/** The proof of a person for every connected Ploeg: each has its own identity provider client, and its own say in what it accepts. */
export class PersonProofs {
  private readonly config: AppConfig;
  private readonly store: Store;
  private readonly refresh: RefreshTokens | undefined;
  private readonly held = new WeakMap<PloegLink, Proofs>();
  private readonly links: () => readonly PloegLink[];
  constructor(config: AppConfig, store: Store, links: () => readonly PloegLink[], refresh?: RefreshTokens) { this.config = config; this.store = store; this.links = links; this.refresh = refresh; }

  /** What Unfold proves a person with to one Ploeg, and what that Ploeg made of it. */
  of(link: PloegLink): Proofs {
    const held = this.held.get(link);
    if (held) return held;
    const attribution = new PloegAttribution(Date.now, { personTokensConfigured: Boolean(link.settings.personTokens) });
    const made = { proof: personProof({ ...this.config, ploeg: link.settings }, this.store, this.refresh, attribution), attribution };
    this.held.set(link, made);
    return made;
  }
  private get all(): Proofs[] { return this.links().map(link => this.of(link)); }
  /** Whether a connected Ploeg gets a person's own token. */
  get configured(): boolean { return this.all.some(({ proof }) => proof); }
  /** Drops everything held for the login `signIn` identifies. */
  forget(signIn: string): void {
    for (const { proof } of this.all) proof?.forget(signIn);
    this.store.deletePersonGrant(signIn);
  }
  /** The Status page's line about how Ploeg records what a person does: the first Ploeg with which something is wrong. */
  status(userId: string, browserSignIn?: string): PersonProofStatus | undefined {
    const lines = this.all.map(({ proof, attribution }) => attribution.status(userId, proof?.status(userId, browserSignIn)));
    return lines.find(line => line?.state === 'degraded') ?? lines.find(line => line);
  }
}
