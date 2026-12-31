import { createPublicKey, verify as verifySignature, constants, type KeyObject } from 'node:crypto';

/**
 * Which `aud` an access token must carry. `resource` accepts only a token issued for this server's resource URL
 * (RFC 8707, RFC 9728). `client-id` is the transition setting for an identity provider that ignores the
 * `resource` parameter and puts the client id in `aud`: it also accepts an `aud` naming one of `clientIds`.
 */
export type McpAudience = 'resource' | 'client-id';

/**
 * What `unfold-mcp` over HTTP accepts as an access token, and where its clients learn how to get one. An empty
 * `clientIds` accepts every client the issuer gave a token for this resource, such as one that signs in with a
 * Client ID Metadata Document URL. Clients are told about `issuer` only; tokens of `additionalIssuers` are accepted on
 * the same terms, for a provider that gives every client an issuer of its own. `additionalResources` are further URLs
 * of the same endpoint, such as one for callers outside the network, each telling its clients about its own issuer.
 * `autoConnect` names the one of these URLs where Claude connects an organisation's members without a sign-in.
 */
export type McpHttpSettings = { resource: string; issuer: string; additionalIssuers?: string[]; additionalResources?: { resource: string; issuer: string }[]; jwksUrl?: string; clientIds: string[]; audience: McpAudience; scope: string; requestScopes: string[]; maxLifetimeMs: number; subjectNamespace?: string; autoConnect?: AutoConnectSettings };

/**
 * Claude's Auto-connect: `issuers` are the trusted issuers of Claude organisations, matched as exact strings, and
 * `domains` the email domains whose addresses name the same person at Claude and at Unfold's identity provider.
 */
export type AutoConnectSettings = { resource: string; issuers: string[]; domains: string[]; people?: string[] };

/**
 * The verified facts of an access token that an MCP request carries, with its verified claims for entitlement.
 * `audience` says whether `aud` named the resource or, under `client-id`, only a client id.
 */
export type AccessToken = { subject: string; client: string; audience: 'resource' | 'client'; scopes: string[]; expiresAt: number; email?: string; username?: string; claims: Record<string, unknown> };

/** Clock skew tolerated on `exp`, `nbf` and `iat`. */
export const maxLeewayMs = 60_000;
/** Longest accepted `exp` minus `iat`, unless `UNFOLD_MCP_MAX_TOKEN_LIFETIME` says otherwise. */
export const defaultMaxLifetimeMs = 600_000;

const keySetMaxAgeMs = 3_600_000;
const unknownKeyPauseMs = 30_000;
const failedFetchPauseMs = 2_000;
const maxDocumentBytes = 1_048_576;
const algorithms: Record<string, { hash: string; kty: 'RSA' | 'EC'; pss?: number; curve?: string; size?: number }> = {
  RS256: { hash: 'sha256', kty: 'RSA' }, RS384: { hash: 'sha384', kty: 'RSA' }, RS512: { hash: 'sha512', kty: 'RSA' },
  PS256: { hash: 'sha256', kty: 'RSA', pss: 32 }, PS384: { hash: 'sha384', kty: 'RSA', pss: 48 }, PS512: { hash: 'sha512', kty: 'RSA', pss: 64 },
  ES256: { hash: 'sha256', kty: 'EC', curve: 'P-256', size: 32 }, ES384: { hash: 'sha384', kty: 'EC', curve: 'P-384', size: 48 }, ES512: { hash: 'sha512', kty: 'EC', curve: 'P-521', size: 66 },
};

/** A token that is not acceptable; `reason` is safe to show the client. */
export class TokenRefused extends Error {
  readonly reason: string;
  constructor(reason: string) { super(reason); this.reason = reason; }
}

/** The issuer's signing keys could not be fetched, so no token can be judged either way. */
export class KeysUnavailable extends Error {}

function httpUrl(value: string, name: string, extra = ''): URL {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error(`${name} must be an http(s) URL${extra}`); }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.host || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error(`${name} must be an http(s) URL without credentials, query or fragment${extra}`);
  return parsed;
}

/**
 * Whether a client id is a Client ID Metadata Document URL: https, with a path, and no credentials, query, fragment
 * or dot segments, in canonical form.
 */
export function metadataDocumentClientId(value: string): boolean {
  if (value.length > 512 || !value.startsWith('https://')) return false;
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  return url.href === value && !url.username && !url.password && !url.search && !url.hash && url.pathname.length > 1;
}

/**
 * Reads the `UNFOLD_MCP_*` variables. Without `UNFOLD_MCP_RESOURCE` the HTTP transport is off and this returns
 * undefined; with it, the issuer is required, and `UNFOLD_MCP_TOKEN_AUDIENCE=client-id` also needs at least one
 * client id. There are no default domains.
 */
export function mcpHttpSettings(env: Record<string, string | undefined> = process.env): McpHttpSettings | undefined {
  const resourceValue = env.UNFOLD_MCP_RESOURCE?.trim();
  if (!resourceValue) {
    const stray = Object.keys(env).filter(key => key.startsWith('UNFOLD_MCP_') && env[key]?.trim());
    if (stray.length) throw new Error(`${stray.sort().join(', ')} ${stray.length === 1 ? 'is' : 'are'} set, but UNFOLD_MCP_RESOURCE is not; set it to the exact public URL clients connect to, or unset the others`);
    return undefined;
  }
  const resource = httpUrl(resourceValue, 'UNFOLD_MCP_RESOURCE', ', the exact public URL clients connect to');
  if (!/^\/[A-Za-z0-9][A-Za-z0-9._~/-]{0,199}$/.test(resource.pathname) || resource.pathname.endsWith('/') || /^\/(?:api|\.well-known|healthz|readyz)(?:\/|$)/.test(resource.pathname)) throw new Error('UNFOLD_MCP_RESOURCE must name its own path, such as /mcp, outside /api/ and /.well-known/');
  const issuer = env.UNFOLD_MCP_ISSUER?.trim() ?? '';
  if (!issuer) throw new Error('UNFOLD_MCP_ISSUER is required when UNFOLD_MCP_RESOURCE is set');
  httpUrl(issuer, 'UNFOLD_MCP_ISSUER');
  const additionalIssuers = [...new Set((env.UNFOLD_MCP_ADDITIONAL_ISSUERS ?? '').split(',').map(item => item.trim()).filter(Boolean))];
  for (const item of additionalIssuers) {
    if (httpUrl(item, 'UNFOLD_MCP_ADDITIONAL_ISSUERS').origin !== new URL(issuer).origin) throw new Error('UNFOLD_MCP_ADDITIONAL_ISSUERS must be on the same origin as UNFOLD_MCP_ISSUER: the subjects of another identity provider may not be the same people');
    if (item === issuer) throw new Error('UNFOLD_MCP_ADDITIONAL_ISSUERS repeats UNFOLD_MCP_ISSUER');
  }
  const jwksUrl = env.UNFOLD_MCP_JWKS_URL?.trim() || undefined;
  if (jwksUrl) httpUrl(jwksUrl, 'UNFOLD_MCP_JWKS_URL');
  if (jwksUrl && additionalIssuers.length) throw new Error('UNFOLD_MCP_JWKS_URL names the keys of one issuer; unset it to use UNFOLD_MCP_ADDITIONAL_ISSUERS');
  const additionalResources = (env.UNFOLD_MCP_ADDITIONAL_RESOURCES ?? '').split(',').map(item => item.trim()).filter(Boolean).map(item => {
    const [url, itsIssuer = issuer, ...rest] = item.split(/\s+/);
    const parsed = httpUrl(url, 'UNFOLD_MCP_ADDITIONAL_RESOURCES');
    if (rest.length) throw new Error('UNFOLD_MCP_ADDITIONAL_RESOURCES lists a URL and at most one issuer per entry, entries separated by commas');
    if (parsed.pathname !== resource.pathname) throw new Error(`UNFOLD_MCP_ADDITIONAL_RESOURCES must use the path of UNFOLD_MCP_RESOURCE, ${resource.pathname}`);
    if (itsIssuer !== issuer && !additionalIssuers.includes(itsIssuer)) throw new Error('UNFOLD_MCP_ADDITIONAL_RESOURCES names an issuer that is neither UNFOLD_MCP_ISSUER nor in UNFOLD_MCP_ADDITIONAL_ISSUERS');
    return { resource: parsed.href, issuer: itsIssuer };
  });
  const hosts = [resource, ...additionalResources.map(item => new URL(item.resource))].map(url => url.host);
  if (new Set(hosts).size !== hosts.length) throw new Error('UNFOLD_MCP_ADDITIONAL_RESOURCES needs a host of its own for every URL: the request\'s Host header tells them apart');
  const audience = env.UNFOLD_MCP_TOKEN_AUDIENCE?.trim() || 'resource';
  if (audience !== 'resource' && audience !== 'client-id') throw new Error('UNFOLD_MCP_TOKEN_AUDIENCE must be resource or client-id');
  const clientIds = [...new Set((env.UNFOLD_MCP_CLIENT_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean))];
  if (clientIds.some(id => !/^[A-Za-z0-9_.:-]{1,200}$/.test(id) && !metadataDocumentClientId(id))) throw new Error('UNFOLD_MCP_CLIENT_IDS must list client ids or Client ID Metadata Document URLs, separated by commas');
  if (audience === 'client-id' && !clientIds.length) throw new Error('UNFOLD_MCP_TOKEN_AUDIENCE=client-id needs UNFOLD_MCP_CLIENT_IDS: the client ids a token\'s aud may name');
  const scope = env.UNFOLD_MCP_SCOPE?.trim() || 'unfold:mcp';
  if (!/^[!#-[\]-~]{1,64}$/.test(scope)) throw new Error('UNFOLD_MCP_SCOPE must be one scope');
  const requestScopes = (env.UNFOLD_MCP_REQUEST_SCOPES ?? '').split(/\s+/).filter(Boolean);
  if (requestScopes.some(item => !/^[!#-[\]-~]{1,64}$/.test(item)) || requestScopes.length > 20) throw new Error('UNFOLD_MCP_REQUEST_SCOPES holds an invalid scope');
  if (!requestScopes.includes(scope)) requestScopes.push(scope);
  const lifetime = env.UNFOLD_MCP_MAX_TOKEN_LIFETIME?.trim();
  let maxLifetimeMs = defaultMaxLifetimeMs;
  if (lifetime) {
    const match = /^(\d{1,5})(s|m|h)$/.exec(lifetime);
    maxLifetimeMs = match ? Number(match[1]) * { s: 1000, m: 60_000, h: 3_600_000 }[match[2] as 's' | 'm' | 'h'] : NaN;
    if (!(maxLifetimeMs > 0 && maxLifetimeMs <= 86_400_000)) throw new Error('UNFOLD_MCP_MAX_TOKEN_LIFETIME must be a duration such as 10m, at most 24h');
  }
  const subjectNamespace = env.UNFOLD_MCP_SUBJECT_NAMESPACE?.trim() || undefined;
  if (subjectNamespace && subjectNamespace.length > 300) throw new Error('UNFOLD_MCP_SUBJECT_NAMESPACE must be at most 300 characters');
  const autoConnect = autoConnectSettings(env, [resource.href, ...additionalResources.map(item => item.resource)]);
  return { resource: resource.href, issuer, ...(autoConnect ? { autoConnect } : {}), ...(additionalIssuers.length ? { additionalIssuers } : {}), ...(additionalResources.length ? { additionalResources } : {}), ...(jwksUrl ? { jwksUrl } : {}), clientIds, audience, scope, requestScopes, maxLifetimeMs, ...(subjectNamespace ? { subjectNamespace: subjectNamespace.replace(/\/$/, '') } : {}) };
}

function listed(value: string | undefined): string[] {
  return [...new Set((value ?? '').split(',').map(item => item.trim()).filter(Boolean))];
}

function autoConnectSettings(env: Record<string, string | undefined>, resources: string[]): AutoConnectSettings | undefined {
  const issuers = listed(env.UNFOLD_MCP_AUTO_CONNECT_ISSUERS);
  const domains = listed(env.UNFOLD_MCP_AUTO_CONNECT_DOMAINS).map(domain => domain.toLowerCase());
  const people = listed(env.UNFOLD_MCP_AUTO_CONNECT_PEOPLE).map(email => email.toLowerCase());
  const named = env.UNFOLD_MCP_AUTO_CONNECT_RESOURCE?.trim();
  if (!issuers.length) {
    if (named || domains.length || people.length) throw new Error('UNFOLD_MCP_AUTO_CONNECT_RESOURCE, UNFOLD_MCP_AUTO_CONNECT_DOMAINS and UNFOLD_MCP_AUTO_CONNECT_PEOPLE need UNFOLD_MCP_AUTO_CONNECT_ISSUERS');
    return undefined;
  }
  if (issuers.some(issuer => !/^https:\/\/identity\.anthropic\.com\/issuers\/[A-Za-z0-9_-]{1,200}$/.test(issuer))) throw new Error('UNFOLD_MCP_AUTO_CONNECT_ISSUERS must list the issuer URLs Claude shows, such as https://identity.anthropic.com/issuers/<id>');
  if (!domains.length) throw new Error('UNFOLD_MCP_AUTO_CONNECT_ISSUERS needs UNFOLD_MCP_AUTO_CONNECT_DOMAINS: the email domains whose addresses your identity provider vouches for');
  if (domains.some(domain => !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))) throw new Error('UNFOLD_MCP_AUTO_CONNECT_DOMAINS must list email domains, such as example.com, separated by commas');
  const limited = env.UNFOLD_MCP_AUTO_CONNECT_PEOPLE !== undefined;
  if (limited && !people.length) throw new Error('UNFOLD_MCP_AUTO_CONNECT_PEOPLE is empty: list the email addresses Auto-connect is limited to, or remove it to connect everyone in UNFOLD_MCP_AUTO_CONNECT_DOMAINS');
  if (people.some(email => !/^[^\s@]+@[^\s@]+$/.test(email) || !domains.includes(email.slice(email.indexOf('@') + 1)))) throw new Error('UNFOLD_MCP_AUTO_CONNECT_PEOPLE must list email addresses in UNFOLD_MCP_AUTO_CONNECT_DOMAINS, separated by commas');
  const resource = named ? httpUrl(named, 'UNFOLD_MCP_AUTO_CONNECT_RESOURCE').href : resources[0];
  if (!resources.includes(resource)) throw new Error('UNFOLD_MCP_AUTO_CONNECT_RESOURCE must be UNFOLD_MCP_RESOURCE or one of UNFOLD_MCP_ADDITIONAL_RESOURCES');
  if (!resource.startsWith('https://')) throw new Error('UNFOLD_MCP_AUTO_CONNECT_RESOURCE must be an https URL');
  return { resource, issuers, domains, ...(limited ? { people } : {}) };
}

/** The well-known path of a resource's protected resource metadata, with the resource's path inserted (RFC 9728 section 3.1). */
export function metadataPath(resourcePath: string): string {
  return `/.well-known/oauth-protected-resource${resourcePath.replace(/\/+$/, '')}`;
}

/**
 * The settings as clients of the URL with this `Host` see them; an unknown or absent host gets the main resource. At
 * the Auto-connect URL the issuer is Unfold itself, on that URL's origin.
 */
export function settingsAtHost(settings: McpHttpSettings, host: string | undefined): McpHttpSettings {
  const named = settings.additionalResources?.find(item => new URL(item.resource).host === host?.toLowerCase());
  const reached = named ? { ...settings, ...named } : settings;
  return settings.autoConnect?.resource === reached.resource ? { ...reached, issuer: new URL(reached.resource).origin, requestScopes: [settings.scope] } : reached;
}

/** The RFC 9728 protected resource metadata document for these settings. */
export function resourceMetadata(settings: McpHttpSettings): Record<string, unknown> {
  return { resource: settings.resource, authorization_servers: [settings.issuer], scopes_supported: settings.requestScopes, bearer_methods_supported: ['header'], resource_name: 'Unfold' };
}

/** Decodes strict, canonical base64url: no padding, no other alphabet, and no unused trailing bits. */
export function strictBase64url(value: string): Buffer | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return undefined;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.toString('base64url') === value ? bytes : undefined;
}

function segment(value: string): any {
  const bytes = value ? strictBase64url(value) : undefined;
  if (!bytes) throw new TokenRefused('the token is not a JWT');
  try { return JSON.parse(bytes.toString('utf8')); } catch { throw new TokenRefused('the token is not a JWT'); }
}

type Key = { key: KeyObject; kty: string; curve?: string; alg?: string };

/** One issuer's signing keys, found through its discovery document or `jwksUrl` and refetched for an unknown key id. */
export class KeySet {
  private readonly issuer: string;
  private readonly jwksUrl?: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private keys?: Map<string, Key>;
  private fetchedAt = 0;
  private triedAt = 0;
  private inflight?: Promise<void>;

  constructor(issuer: string, jwksUrl: string | undefined, fetcher: typeof fetch, now: () => number) { this.issuer = issuer; this.jwksUrl = jwksUrl; this.fetcher = fetcher; this.now = now; }

  async key(kid: string | undefined): Promise<Key> {
    const now = this.now();
    const stale = !this.keys || now - this.fetchedAt > keySetMaxAgeMs;
    const known = this.lookup(kid);
    const pause = this.keys ? unknownKeyPauseMs : failedFetchPauseMs;
    if ((stale || !known) && (!this.triedAt || now - this.triedAt >= pause)) {
      this.triedAt = now;
      this.inflight ??= this.fetch().then(keys => { this.keys = keys; this.fetchedAt = this.now(); }, error => { if (!this.keys) throw new KeysUnavailable(String(error?.message ?? error)); }).finally(() => { this.inflight = undefined; });
    }
    if (this.inflight) await this.inflight;
    if (!this.keys) throw new KeysUnavailable('the issuer\'s signing keys have not been fetched');
    const key = this.lookup(kid);
    if (!key) throw new TokenRefused('the token\'s key id is not among the issuer\'s signing keys');
    return key;
  }

  private lookup(kid: string | undefined): Key | undefined {
    if (!this.keys) return undefined;
    if (kid === undefined) return this.keys.size === 1 ? [...this.keys.values()][0] : undefined;
    return this.keys.get(kid);
  }

  private async fetch(): Promise<Map<string, Key>> {
    let jwksUrl = this.jwksUrl;
    if (!jwksUrl) {
      const discovery = await this.json(`${this.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`);
      if (discovery?.issuer !== this.issuer) throw new Error(`discovery names issuer ${JSON.stringify(discovery?.issuer)}, not the configured one`);
      if (typeof discovery.jwks_uri !== 'string' || !/^https?:\/\//.test(discovery.jwks_uri)) throw new Error('discovery has no http(s) jwks_uri');
      jwksUrl = discovery.jwks_uri as string;
    }
    const document = await this.json(jwksUrl);
    const keys = new Map<string, Key>();
    for (const jwk of Array.isArray(document?.keys) ? document.keys : []) {
      if (!jwk || typeof jwk !== 'object' || (jwk.use !== undefined && jwk.use !== 'sig') || !['RSA', 'EC'].includes(jwk.kty)) continue;
      try {
        const key = createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e, crv: jwk.crv, x: jwk.x, y: jwk.y }, format: 'jwk' });
        if (jwk.kty === 'RSA' && (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) continue;
        keys.set(typeof jwk.kid === 'string' ? jwk.kid : '', { key, kty: jwk.kty, ...(jwk.kty === 'EC' ? { curve: String(jwk.crv) } : {}), ...(typeof jwk.alg === 'string' ? { alg: jwk.alg } : {}) });
      } catch {}
    }
    if (!keys.size) throw new Error('the key set holds no usable signing key');
    return keys;
  }

  private async json(url: string): Promise<any> {
    const response = await this.fetcher(url, { headers: { accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(5000) });
    if (response.status !== 200) throw new Error(`${url} answered ${response.status}`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (response.body) for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > maxDocumentBytes) { await response.body.cancel().catch(() => undefined); throw new Error(`${url} answered more than 1 MiB`); }
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
}

/** The header and claims of a JWT whose signature verifies with a key of the accepted issuer it names; nothing else is checked. */
export async function signedClaims(token: string, keysOf: (issuer: string) => KeySet | undefined): Promise<{ header: Record<string, unknown>; claims: Record<string, unknown> }> {
  const parts = token.split('.');
  if (parts.length !== 3 || token.length > 16_384) throw new TokenRefused('the token is not a JWT');
  const header = segment(parts[0]);
  const claims = segment(parts[1]);
  if (!header || typeof header !== 'object' || !claims || typeof claims !== 'object' || Array.isArray(claims)) throw new TokenRefused('the token is not a JWT');
  const algorithm = typeof header.alg === 'string' && Object.hasOwn(algorithms, header.alg) ? algorithms[header.alg] : undefined;
  if (!algorithm) throw new TokenRefused('the token is not signed with an accepted asymmetric algorithm');
  if (header.crit !== undefined) throw new TokenRefused('the token names critical header parameters this server does not understand');
  if (header.kid !== undefined && typeof header.kid !== 'string') throw new TokenRefused('the token\'s key id is not a string');
  const keys = typeof claims.iss === 'string' ? keysOf(claims.iss) : undefined;
  if (!keys) throw new TokenRefused('the token was issued by another issuer');
  const key = await keys.key(header.kid);
  if (key.kty !== algorithm.kty || (algorithm.curve && key.curve !== algorithm.curve) || (key.alg && key.alg !== header.alg)) throw new TokenRefused('the token\'s algorithm does not match its signing key');
  const signature = parts[2] ? strictBase64url(parts[2]) : undefined;
  if (!signature) throw new TokenRefused('the token\'s signature does not verify');
  if (algorithm.size && signature.length !== algorithm.size * 2) throw new TokenRefused('the token\'s signature does not verify');
  const options = algorithm.pss ? { key: key.key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: algorithm.pss } : algorithm.size ? { key: key.key, dsaEncoding: 'ieee-p1363' as const } : { key: key.key };
  let valid = false;
  try { valid = verifySignature(algorithm.hash, Buffer.from(`${parts[0]}.${parts[1]}`), options, signature); } catch {}
  if (!valid) throw new TokenRefused('the token\'s signature does not verify');
  return { header, claims };
}

/**
 * Checks JWT access tokens for the accepted issuers, each with its own signing keys: asymmetric signatures only, the
 * issuer compared as an exact string, an audience naming the resource, the accepted clients and short lifetimes.
 */
export class AccessTokenVerifier {
  private readonly settings: McpHttpSettings;
  private readonly keys: Map<string, KeySet>;
  private readonly now: () => number;

  constructor(settings: McpHttpSettings, options: { fetch?: typeof fetch; now?: () => number } = {}) {
    this.settings = settings;
    this.now = options.now ?? Date.now;
    this.keys = new Map([settings.issuer, ...(settings.additionalIssuers ?? [])].map(issuer => [issuer, new KeySet(issuer, issuer === settings.issuer ? settings.jwksUrl : undefined, options.fetch ?? fetch, this.now)]));
  }

  /** Verifies one access token; throws TokenRefused for any token this server must not accept. */
  async verify(token: string): Promise<AccessToken> {
    const { claims } = await signedClaims(token, issuer => this.keys.get(issuer));
    return this.check(claims);
  }

  private check(claims: Record<string, unknown>): AccessToken {
    const now = this.now();
    const audiences = (Array.isArray(claims.aud) ? claims.aud : [claims.aud]).filter((entry): entry is string => typeof entry === 'string');
    const forResource = audiences.some(entry => [this.settings, ...(this.settings.additionalResources ?? [])].some(item => sameResource(entry, item.resource)));
    const forClient = !forResource && this.settings.audience === 'client-id' && audiences.some(entry => this.settings.clientIds.includes(entry));
    if (!forResource && !forClient) throw new TokenRefused(this.settings.audience === 'resource' ? `the token is meant for another audience; its aud must be ${this.settings.resource}` : 'the token is meant for another audience');
    if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)) throw new TokenRefused('the token has no exp');
    if (typeof claims.iat !== 'number' || !Number.isFinite(claims.iat)) throw new TokenRefused('the token has no iat');
    if (claims.exp * 1000 <= now - maxLeewayMs) throw new TokenRefused('the token has expired');
    if (claims.iat * 1000 > now + maxLeewayMs || (typeof claims.nbf === 'number' && claims.nbf * 1000 > now + maxLeewayMs)) throw new TokenRefused('the token is not valid yet');
    if ((claims.exp - claims.iat) * 1000 > this.settings.maxLifetimeMs) throw new TokenRefused(`the token lives longer than ${Math.round(this.settings.maxLifetimeMs / 1000)}s`);
    if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw new TokenRefused('the token has no sub');
    const client = typeof claims.client_id === 'string' && claims.client_id ? claims.client_id : claims.azp;
    if (typeof client !== 'string' || !client || typeof claims.scope !== 'string' || !claims.scope.trim()) throw new TokenRefused('the token has no azp, client_id or scope; an ID token is not an access token');
    if (this.settings.clientIds.length && !this.settings.clientIds.includes(client)) throw new TokenRefused('the token was issued to a client this server does not accept');
    const email = typeof claims.email === 'string' && /^[^\s@]{1,200}@[^\s@]{1,200}$/.test(claims.email) ? claims.email.toLowerCase() : undefined;
    const username = typeof claims.preferred_username === 'string' && claims.preferred_username.trim() ? claims.preferred_username.trim().slice(0, 100) : undefined;
    return { subject: claims.sub, client, audience: forResource ? 'resource' : 'client', scopes: claims.scope.split(/\s+/).filter(Boolean), expiresAt: claims.exp * 1000, ...(email ? { email } : {}), ...(username ? { username } : {}), claims };
  }
}

/** Whether an audience or resource value names `resource`, compared after URL parsing. */
export function sameResource(audience: string, resource: string): boolean {
  if (!/^https?:\/\//i.test(audience) || audience.includes('#')) return false;
  try { return new URL(audience).href === resource; } catch { return false; }
}

/** An RFC 6750 `WWW-Authenticate` challenge pointing at the resource metadata. */
export function challenge(settings: McpHttpSettings, error?: { code: string; description: string }): string {
  const quote = (value: string) => `"${value.replace(/["\\]/g, '\'').replace(/[^\x20-\x7e]/g, '')}"`;
  const parts = [
    ...(error ? [`error=${quote(error.code)}`, `error_description=${quote(error.description)}`] : []),
    `scope=${quote(settings.requestScopes.join(' '))}`,
    `resource_metadata=${quote(new URL(metadataPath(new URL(settings.resource).pathname), settings.resource).href)}`,
  ];
  return `Bearer ${parts.join(', ')}`;
}
