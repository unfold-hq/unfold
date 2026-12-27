import type { AppConfig, KnowledgeSettings } from '../types.ts';
import type { LinkContext, LinkProviderAdapter, LinkRecord } from './registry.ts';
import { LinkError, renewed } from './shared.ts';

const refreshWindowMs = 30_000;
const discoveryTtlMs = 3_600_000;
const timeoutMs = 10_000;

type Endpoints = { authorization: string; token: string; revocation?: string };
type Tokens = Pick<LinkRecord, 'accessToken' | 'refreshToken' | 'expiresAt' | 'scopes'> & { login: string };

const discovered = new Map<string, { at: number; endpoints: Endpoints }>();
const settings = (config: AppConfig): KnowledgeSettings => {
  if (!config.knowledge) throw new LinkError(409, 'link_unconfigured', 'This workbench has no knowledge source.');
  return config.knowledge;
};
const unreachable = (name: string) => new LinkError(503, 'link_unreachable', `The sign-in of ${name} did not answer. Try again in a minute.`);
const linkAgain = (name: string) => new LinkError(409, 'link_rejected', `${name} no longer accepts your linked account. Link it again.`);
const address = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//.test(value);

const known = (issuer: string): Endpoints | undefined => { const found = discovered.get(issuer); return found && Date.now() - found.at < discoveryTtlMs ? found.endpoints : undefined; };

async function endpointsOf({ config, fetch }: LinkContext): Promise<Endpoints> {
  const { issuer, name } = settings(config);
  const before = known(issuer);
  if (before) return before;
  let data: Record<string, unknown>;
  try {
    const response = await fetch(`${issuer}/.well-known/openid-configuration`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json() as Record<string, unknown>;
  } catch { throw unreachable(name); }
  if (typeof data?.issuer !== 'string' || data.issuer.replace(/\/$/, '') !== issuer) throw new LinkError(502, 'link_discovery', `The sign-in of ${name} names another issuer than the settings of Unfold.`);
  if (!address(data.authorization_endpoint) || !address(data.token_endpoint)) throw new LinkError(502, 'link_discovery', `The sign-in of ${name} does not say where to sign in.`);
  const endpoints = { authorization: data.authorization_endpoint, token: data.token_endpoint, ...(address(data.revocation_endpoint) ? { revocation: data.revocation_endpoint } : {}) };
  discovered.set(issuer, { at: Date.now(), endpoints });
  return endpoints;
}

/** The name in the ID token, which came straight from the identity provider. It is only shown; the source itself decides who the person is. */
function loginOf(idToken: unknown): string {
  try {
    const claims = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8')) as Record<string, unknown>;
    const name = [claims.preferred_username, claims.email, claims.name].find(entry => typeof entry === 'string' && entry.trim());
    return typeof name === 'string' ? name.trim().slice(0, 255) : '';
  } catch { return ''; }
}

async function tokensFor(context: LinkContext, params: Record<string, string>): Promise<Tokens> {
  const { name, clientId, url } = settings(context.config);
  const { token } = await endpointsOf(context);
  let response: Response;
  try {
    response = await context.fetch(token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ ...params, client_id: clientId, resource: url }).toString(), signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
  } catch { throw unreachable(name); }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw response.status >= 500 || response.status === 429 ? unreachable(name) : linkAgain(name);
  }
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (typeof data?.access_token !== 'string' || !data.access_token) throw unreachable(name);
  return {
    accessToken: data.access_token,
    ...(typeof data.refresh_token === 'string' && data.refresh_token ? { refreshToken: data.refresh_token } : {}),
    ...(typeof data.expires_in === 'number' && data.expires_in > 0 ? { expiresAt: new Date(Date.now() + data.expires_in * 1000).toISOString() } : {}),
    scopes: typeof data.scope === 'string' ? data.scope.split(/\s+/).filter(Boolean) : settings(context.config).scopes, login: loginOf(data.id_token),
  };
}

/** Links for the knowledge source: each person signs in at its identity provider with PKCE, through a public client without a secret. Its tokens may live for a few minutes, so they are renewed when used. */
export const knowledgeLinks: LinkProviderAdapter = {
  name: 'knowledge',
  label: 'Knowledge source',
  signInOnly: true,
  named: config => config.knowledge?.name ?? 'Knowledge source',
  listed: config => Boolean(config.knowledge),
  configured: config => Boolean(config.knowledge),
  oauth: config => Boolean(config.knowledge),
  host: config => config.knowledge ? new URL(config.knowledge.url).host : '',
  async prepare(context) { await endpointsOf(context); },
  authorizeUrl(context, state, challenge) {
    const { clientId, scopes, url, issuer, name } = settings(context.config);
    const endpoints = known(issuer);
    if (!endpoints) throw unreachable(name);
    const authorize = new URL(endpoints.authorization);
    for (const [key, value] of Object.entries({ client_id: clientId, redirect_uri: context.redirectUri, response_type: 'code', state, scope: scopes.join(' '), code_challenge: challenge, code_challenge_method: 'S256', resource: url })) authorize.searchParams.set(key, value);
    return authorize.toString();
  },
  async exchange(context, code, verifier) {
    const tokens = await tokensFor(context, { grant_type: 'authorization_code', code, redirect_uri: context.redirectUri, code_verifier: verifier });
    return { ...tokens, webUrl: '', linkedAt: new Date().toISOString(), method: 'oauth' };
  },
  async paste(context) { throw new LinkError(400, 'link_token', `${settings(context.config).name} takes no pasted token. Sign in there instead.`); },
  async revoke(context, record, log) {
    try {
      const { revocation } = await endpointsOf(context);
      if (!revocation) { log('info', 'link.revoke_unsupported', {}, 'The identity provider has no address to revoke a token at; the tokens end by themselves.'); return; }
      const response = await context.fetch(revocation, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: settings(context.config).clientId, token: record.refreshToken ?? record.accessToken }).toString(), signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
      await response.body?.cancel().catch(() => undefined);
      if (!response.ok) throw new LinkError(502, `http_${response.status}`, '');
    } catch (error) { log('warn', 'link.revoke_failed', { reason: (error as { code?: string }).code ?? 'error' }, 'The identity provider did not confirm revoking the link; its tokens may stay valid until they expire.'); }
  },
  async token(context, record, save) {
    const { name } = settings(context.config);
    if (!record.expiresAt || Date.parse(record.expiresAt) - Date.now() >= refreshWindowMs) return { token: record.accessToken, type: 'bearer' };
    const { refreshToken } = record;
    if (!refreshToken) throw linkAgain(name);
    const { login, ...tokens } = await renewed(refreshToken, () => tokensFor(context, { grant_type: 'refresh_token', refresh_token: refreshToken }));
    save({ ...record, ...tokens, login: login || record.login });
    return { token: tokens.accessToken, type: 'bearer' };
  },
};
