import { createHash, randomBytes } from 'node:crypto';
import { KeySet, TokenRefused, maxLeewayMs, sameResource, signedClaims, type AccessToken, type AutoConnectSettings } from './mcp-auth.ts';
import type { User } from './types.ts';

/** How long after a person's last company sign-in to Unfold their Claude organisation may still connect them. */
export const autoConnectSignInDays = 90;
/** The shape of the access tokens Auto-connect issues, which no JWT has. */
export const autoConnectTokenPattern = /^vac_[A-Za-z0-9_-]{43}$/;

const jwtBearer = 'urn:ietf:params:oauth:grant-type:jwt-bearer';
const assertionType = 'oauth-id-jag+jwt';
const tokenLifetimeMs = 3_600_000;
const maxAssertionLifetimeMs = 600_000;

/** A token request that is not granted, as an OAuth error; `description` is safe to show the administrator who tests the connection. */
export class GrantRefused extends Error {
  readonly code: 'invalid_request' | 'unsupported_grant_type' | 'invalid_grant' | 'invalid_target' | 'access_denied';
  readonly description: string;
  constructor(code: GrantRefused['code'], description: string) { super(description); this.code = code; this.description = description; }
}

/** The person and the token facts behind one Auto-connect access token. */
export type AutoConnection = { userId: string; token: AccessToken };

export type AutoConnectOptions = {
  scope: string;
  /** Where a person without an account signs in first. */
  signInUrl: string;
  findUserByEmail(email: string): User | undefined;
  fetch?: typeof fetch;
  now?: () => number;
};

function single(form: URLSearchParams, name: string): string | undefined {
  const values = form.getAll(name);
  if (values.length > 1) throw new GrantRefused('invalid_request', `The parameter ${name} is repeated.`);
  return values[0] || undefined;
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * The authorization server Claude's Auto-connect asks for access tokens, on the origin of one MCP URL. It has one
 * grant: an identity assertion (ID-JAG) signed by a trusted Claude organisation, exchanged for a one-hour access token
 * of the Unfold account whose company sign-in holds the same email address. It never creates an account. Issued tokens
 * and used assertions live in this process: after a restart Claude asks again, and an assertion from before it is refused.
 */
export class AutoConnect {
  readonly issuer: string;
  readonly tokenPath: string;
  private readonly settings: AutoConnectSettings;
  private readonly options: AutoConnectOptions;
  private readonly keys: Map<string, KeySet>;
  private readonly now: () => number;
  private readonly startedAt: number;
  private readonly used = new Map<string, number>();
  private readonly connections = new Map<string, AutoConnection>();

  constructor(settings: AutoConnectSettings, options: AutoConnectOptions) {
    const resource = new URL(settings.resource);
    this.settings = settings;
    this.options = options;
    this.issuer = resource.origin;
    this.tokenPath = `${resource.pathname}/token`;
    this.now = options.now ?? Date.now;
    this.startedAt = this.now();
    this.keys = new Map(settings.issuers.map(issuer => [issuer, new KeySet(issuer, undefined, options.fetch ?? fetch, this.now)]));
  }

  handles(path: string): boolean { return path === this.tokenPath || path === '/.well-known/oauth-authorization-server'; }

  /**
   * The RFC 8414 metadata document. MCP clients refuse one that lacks what a browser sign-in needs, and then fall back
   * to an issuer they knew before, so it names Unfold's own sign-in page: whoever Claude sends there gets the account
   * Auto-connect looks for. `grant_types_supported` keeps telling that no code can be redeemed here.
   */
  metadata(): Record<string, unknown> {
    return { issuer: this.issuer, authorization_endpoint: this.options.signInUrl, token_endpoint: `${this.issuer}${this.tokenPath}`, grant_types_supported: [jwtBearer], response_types_supported: ['code'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], client_id_metadata_document_supported: true, scopes_supported: [this.options.scope] };
  }

  /** Answers one token request, or throws GrantRefused. */
  async grant(form: URLSearchParams): Promise<{ user: User; client: string; answer: Record<string, unknown> }> {
    const grantType = single(form, 'grant_type');
    if (!grantType) throw new GrantRefused('invalid_request', 'The parameter grant_type is missing.');
    if (grantType !== jwtBearer) throw new GrantRefused('unsupported_grant_type', 'This address serves Claude\'s Auto-connect only.');
    const assertion = single(form, 'assertion');
    const client = single(form, 'client_id');
    const resource = single(form, 'resource');
    if (!assertion || !client) throw new GrantRefused('invalid_request', 'The parameters assertion and client_id are required.');
    if (resource && !this.names(resource)) throw new GrantRefused('invalid_target', `The resource must be ${this.settings.resource}.`);
    const email = await this.person(assertion, client);
    if (this.settings.people && !this.settings.people.includes(email)) throw new GrantRefused('access_denied', 'Auto-connect is limited to a list of people, and this email address is not on it. Whoever runs Unfold can add it.');
    const user = this.settings.domains.includes(email.slice(email.lastIndexOf('@') + 1)) ? this.options.findUserByEmail(email) : undefined;
    if (!user) throw new GrantRefused('access_denied', `No Unfold account signed in as this email address in the last ${autoConnectSignInDays} days. Sign in once at ${this.options.signInUrl}, then connect again.`);
    return { user, client, answer: { access_token: this.issue(user, client, email), token_type: 'Bearer', expires_in: tokenLifetimeMs / 1000, scope: this.options.scope } };
  }

  /** The person an access token of this class belongs to; throws TokenRefused when it is unknown or expired. */
  connection(token: string): AutoConnection {
    const found = this.connections.get(digest(token));
    if (!found || found.token.expiresAt <= this.now()) throw new TokenRefused('the token is unknown or has expired');
    return found;
  }

  private names(value: unknown): boolean { return typeof value === 'string' && sameResource(value.replace(/\/$/, ''), this.settings.resource); }

  private issue(user: User, client: string, email: string): string {
    const now = this.now();
    for (const [key, entry] of this.connections) if (entry.token.expiresAt <= now) this.connections.delete(key);
    const token = `vac_${randomBytes(32).toString('base64url')}`;
    this.connections.set(digest(token), { userId: user.id, token: { subject: user.id, client, audience: 'resource', scopes: [this.options.scope], expiresAt: now + tokenLifetimeMs, email, claims: {} } });
    return token;
  }

  private async person(assertion: string, client: string): Promise<string> {
    let signed: Awaited<ReturnType<typeof signedClaims>>;
    try { signed = await signedClaims(assertion, issuer => this.keys.get(issuer)); }
    catch (error) {
      if (error instanceof TokenRefused) throw new GrantRefused('invalid_grant', `The assertion was refused: ${error.reason}.`);
      throw error;
    }
    const { header, claims } = signed;
    const refuse = (reason: string): never => { throw new GrantRefused('invalid_grant', `The assertion was refused: ${reason}.`); };
    if (header.alg !== 'ES256' && header.alg !== 'RS256') refuse('its algorithm must be ES256 or RS256');
    if (header.typ !== assertionType) refuse(`its typ must be ${assertionType}`);
    const audience = Array.isArray(claims.aud) && claims.aud.length === 1 ? claims.aud[0] : claims.aud;
    if (audience !== this.issuer) refuse(`its aud must be ${this.issuer}`);
    if (claims.client_id !== client) refuse('it was made for another client');
    if (typeof claims.sub !== 'string' || !claims.sub) refuse('it has no sub');
    if (!this.names(claims.resource)) refuse(`its resource must be ${this.settings.resource}`);
    const { exp, iat, nbf, jti, email } = claims;
    const now = this.now();
    if (typeof exp !== 'number' || !Number.isFinite(exp) || typeof iat !== 'number' || !Number.isFinite(iat)) return refuse('it has no exp or iat');
    if (exp * 1000 <= now - maxLeewayMs) refuse('it has expired');
    if (iat * 1000 > now + maxLeewayMs || (typeof nbf === 'number' && nbf * 1000 > now + maxLeewayMs)) refuse('it is not valid yet');
    if ((exp - iat) * 1000 > maxAssertionLifetimeMs) refuse('it lives longer than 10 minutes');
    if (iat * 1000 < this.startedAt - 1000) refuse('it was made before Unfold last started');
    if (typeof jti !== 'string' || !jti || jti.length > 512) return refuse('it has no jti');
    if (typeof email !== 'string' || !/^[^\s@]{1,200}@[^\s@]{1,200}$/.test(email)) return refuse('it names no email address');
    this.useOnce(`${claims.iss}\n${jti}`, exp * 1000 + maxLeewayMs, now, () => refuse('it was used before'));
    return email.toLowerCase();
  }

  private useOnce(id: string, until: number, now: number, refuse: () => never): void {
    for (const [key, expires] of this.used) if (expires <= now) this.used.delete(key);
    if (this.used.has(id)) refuse();
    this.used.set(id, until);
  }
}
