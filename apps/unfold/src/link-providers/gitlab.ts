import type { AppConfig } from '../types.ts';
import { RuntimeFailure } from '../failures.ts';
import type { DeviceApplication } from '../device-approvals.ts';
import type { ChangeReads, LinkContext, LinkProviderAdapter, LinkRecord, MaintainerReads } from './registry.ts';
import { LinkError } from './shared.ts';

const refreshWindowMs = 5 * 60_000;
const maintainerLevel = 40;
const pageSize = 100;
const maintainedPages = 20;
const changedPages = 5;
const readTimeoutMs = 5_000;
const settings = (config: AppConfig) => config.links?.gitlab;
const gitlabCom = 'https://gitlab.com';
const baseUrl = (config: AppConfig) => settings(config)?.baseUrl ?? gitlabCom;
const unfoldOnGitlabCom = 'dd732aebe1a5f88f8cbf3011531c53333b8dccfbbcf60c90320fa6b9f3917b57';
const ownApplication = (config: AppConfig) => new URL(baseUrl(config)).origin === gitlabCom ? unfoldOnGitlabCom : undefined;
const applicationId = (config: AppConfig) => settings(config)?.clientId ?? ownApplication(config);
const deviceApplication = (config: AppConfig, clientId: string | undefined, scope: string): DeviceApplication | undefined =>
  clientId ? { name: 'GitLab', origin: baseUrl(config).replace(/\/+$/, ''), clientId, scope } : undefined;

/** The public OAuth application an Owner approves to connect a group: Unfold's own on gitlab.com, because one an installation registered to link accounts there need not allow this, and the configured one at any other GitLab. */
export const connectionApplication = (config: AppConfig): DeviceApplication | undefined => deviceApplication(config, ownApplication(config) ?? settings(config)?.clientId, 'api');

async function exchangeToken(context: LinkContext, url: string, params: Record<string, string>): Promise<{ accessToken: string; refreshToken?: string; expiresAt?: string; scopes: string[] }> {
  let response: Response;
  try {
    response = await context.fetch(`${url}/oauth/token`, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(params), signal: AbortSignal.timeout(10_000), redirect: 'error',
    });
  } catch { throw new RuntimeFailure('connectivity', 'workspace', 'not_submitted', undefined, 'GitLab could not be reached to exchange the link token.'); }
  if (!response.ok) throw new RuntimeFailure(response.status >= 500 ? 'connectivity' : 'workspace_setup', 'workspace', 'not_submitted', response.status, `The GitLab OAuth exchange answered HTTP ${response.status}`);
  let data: any;
  try { data = await response.json(); } catch { throw new RuntimeFailure('workspace_setup', 'workspace', 'not_submitted', undefined, 'GitLab returned an invalid token response.'); }
  if (typeof data?.access_token !== 'string' || !data.access_token) throw new RuntimeFailure('workspace_setup', 'workspace', 'not_submitted', undefined, 'GitLab returned no access token.');
  const issued = typeof data.created_at === 'number' ? data.created_at * 1000 : Date.now();
  const expiresAt = typeof data.expires_in === 'number' && data.expires_in > 0 ? new Date(issued + data.expires_in * 1000).toISOString() : undefined;
  const scopes = typeof data.scope === 'string' ? data.scope.split(/\s+/).filter(Boolean) : [];
  return { accessToken: data.access_token, refreshToken: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : undefined, expiresAt, scopes };
}

const renewals = new Map<string, ReturnType<typeof exchangeToken>>();

/** Uses a refresh token once: GitLab refuses it the second time, so everyone who needs it at the same moment shares one answer. */
function renewed(refreshToken: string, exchange: () => ReturnType<typeof exchangeToken>): ReturnType<typeof exchangeToken> {
  const running = renewals.get(refreshToken);
  if (running) return running;
  const exchanged = exchange().finally(() => renewals.delete(refreshToken));
  renewals.set(refreshToken, exchanged);
  return exchanged;
}

async function profile(context: LinkContext, url: string, accessToken: string, header: 'Bearer' | 'PRIVATE-TOKEN' = 'Bearer'): Promise<{ login: string; webUrl: string }> {
  let response: Response;
  try {
    response = await context.fetch(`${url}/api/v4/user`, { headers: { ...(header === 'Bearer' ? { authorization: `Bearer ${accessToken}` } : { 'private-token': accessToken }), accept: 'application/json' }, signal: AbortSignal.timeout(10_000), redirect: 'error' });
  } catch { throw new LinkError(502, 'link_profile', 'GitLab could not be reached to confirm the linked account.'); }
  if (!response.ok) throw new LinkError(502, 'link_profile', `GitLab refused the linked account lookup with HTTP ${response.status}.`);
  let data: any;
  try { data = await response.json(); } catch { throw new LinkError(502, 'link_profile', 'GitLab returned an invalid account response.'); }
  if (typeof data?.username !== 'string' || !/^[A-Za-z0-9._-]{1,255}$/.test(data.username)) throw new LinkError(502, 'link_profile', 'GitLab returned no account name.');
  const webUrl = typeof data.web_url === 'string' && /^https?:\/\//.test(data.web_url) ? data.web_url.slice(0, 500) : `${url}/${data.username}`;
  return { login: data.username, webUrl };
}

const linkAgain = () => new LinkError(409, 'link_rejected', 'GitLab no longer accepts your linked account. Link it again under Settings › Connections.');
const unreachable = () => new LinkError(503, 'link_unreachable', 'GitLab did not answer, so Unfold cannot see which repositories you maintain. Try again in a minute.');

/** Reads GitLab's API as the linked person, with one token for every read; a read answers undefined when GitLab shows them no such thing. */
async function readerFor(context: LinkContext, record: LinkRecord, save: (record: LinkRecord) => void): Promise<(path: string) => Promise<unknown>> {
  let held: Awaited<ReturnType<LinkProviderAdapter['token']>>;
  try { held = await gitlabLinks.token(context, record, save); }
  catch (error) { throw error instanceof RuntimeFailure && error.category !== 'connectivity' ? linkAgain() : unreachable(); }
  if (!held) throw linkAgain();
  const headers: Record<string, string> = { ...(held.type === 'bearer' ? { authorization: `Bearer ${held.token}` } : { 'private-token': held.token }), accept: 'application/json' };
  return path => read(context, path, headers);
}

async function read(context: LinkContext, path: string, headers: Record<string, string>): Promise<unknown> {
  let response: Response;
  try { response = await context.fetch(`${baseUrl(context.config)}/api/v4/${path}`, { headers, signal: AbortSignal.timeout(readTimeoutMs), redirect: 'error' }); }
  catch { throw unreachable(); }
  if (response.ok) { try { return await response.json(); } catch { throw unreachable(); } }
  await response.body?.cancel().catch(() => undefined);
  if (response.status === 404) return undefined;
  if (response.status === 401) throw linkAgain();
  if (response.status === 403) throw new LinkError(409, 'link_scope', 'The GitLab token you linked may not read your projects. Link GitLab again with a token that has read_api.');
  throw unreachable();
}

/** Reads what GitLab calls Maintainer or Owner, inherited from a group or given through a shared one included. */
const maintainer: MaintainerReads = {
  async all(context, record, save) {
    const ask = await readerFor(context, record, save);
    const found: string[] = [];
    for (let page = 1; page <= maintainedPages; page += 1) {
      const answer = await ask(`projects?min_access_level=${maintainerLevel}&archived=false&simple=true&order_by=id&sort=desc&per_page=${pageSize}&page=${page}`);
      const projects = Array.isArray(answer) ? answer as { path_with_namespace?: unknown }[] : [];
      found.push(...projects.flatMap(project => typeof project?.path_with_namespace === 'string' ? [project.path_with_namespace] : []));
      if (projects.length < pageSize) break;
    }
    return found;
  },
  async has(context, record, save, path) {
    const ask = await readerFor(context, record, save);
    const person = await ask('user') as { id?: unknown } | undefined;
    if (!Number.isSafeInteger(person?.id)) throw unreachable();
    const member = await ask(`projects/${encodeURIComponent(path)}/members/all/${person!.id}`) as { id?: unknown; access_level?: unknown; state?: unknown } | undefined;
    return member?.id === person!.id && typeof member?.access_level === 'number' && member.access_level >= maintainerLevel && member.state === 'active';
  },
};

type MergeRequestFile = { new_path?: unknown; old_path?: unknown; diff?: unknown; too_large?: unknown; collapsed?: unknown; deleted_file?: unknown; generated_file?: unknown };

/** Reads what a merge request changes. GitLab leaves the diff of a very large file out and says so. */
const changes: ChangeReads = {
  async files(context, record, save, path, number) {
    const ask = await readerFor(context, record, save);
    const found: Awaited<ReturnType<ChangeReads['files']>> = { files: [], complete: true };
    for (let page = 1; page <= changedPages; page += 1) {
      const answer = await ask(`projects/${encodeURIComponent(path)}/merge_requests/${number}/diffs?per_page=${pageSize}&page=${page}`);
      if (answer === undefined) return undefined;
      const files = Array.isArray(answer) ? answer as MergeRequestFile[] : [];
      found.files.push(...files.filter(file => file?.generated_file !== true).flatMap(file => {
        const name = file?.deleted_file === true ? file.old_path : file?.new_path;
        return typeof name === 'string' ? [{ path: name, diff: typeof file.diff === 'string' && file.too_large !== true && file.collapsed !== true ? file.diff : null }] : [];
      }));
      if (files.length < pageSize) return found;
    }
    return { ...found, complete: false };
  },
};

/** GitLab links: OAuth with PKCE when the installation names an application, an approval with a code when Unfold's own is known at this address, otherwise a pasted personal token. A link also clones private repositories on the GitLab host and refreshes an OAuth token five minutes before it expires. */
export const gitlabLinks: LinkProviderAdapter = {
  name: 'gitlab',
  label: 'GitLab',
  listed: config => Boolean(settings(config)),
  configured: config => Boolean(settings(config)?.clientId) || Boolean(settings(config)),
  oauth: config => Boolean(settings(config)?.clientId),
  application: config => settings(config) && deviceApplication(config, applicationId(config), settings(config)!.scopes.join(' ')),
  host: config => new URL(baseUrl(config)).host,
  repositoryOrigin: config => { const configured = settings(config); return configured ? new URL(configured.baseUrl).origin : undefined; },
  authorizeUrl(context, state, challenge) {
    const { baseUrl: url, clientId, scopes } = settings(context.config)!;
    const authorize = new URL(`${url}/oauth/authorize`);
    authorize.searchParams.set('client_id', clientId!);
    authorize.searchParams.set('redirect_uri', context.redirectUri);
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('state', state);
    authorize.searchParams.set('scope', scopes.join(' '));
    authorize.searchParams.set('code_challenge', challenge);
    authorize.searchParams.set('code_challenge_method', 'S256');
    return authorize.toString();
  },
  async exchange(context, code, verifier): Promise<LinkRecord> {
    const { baseUrl: url, clientId } = settings(context.config)!;
    const token = await exchangeToken(context, url, { client_id: clientId!, grant_type: 'authorization_code', code, redirect_uri: context.redirectUri, code_verifier: verifier });
    const account = await profile(context, url, token.accessToken);
    return { ...token, verifier, login: account.login, webUrl: account.webUrl, linkedAt: new Date().toISOString(), method: 'oauth' };
  },
  async approved(context, tokens): Promise<LinkRecord> {
    const account = await profile(context, baseUrl(context.config), tokens.accessToken);
    return { ...tokens, login: account.login, webUrl: account.webUrl, linkedAt: new Date().toISOString(), method: 'oauth' };
  },
  async paste(context, token) {
    const account = await profile(context, baseUrl(context.config), token, 'PRIVATE-TOKEN');
    return { accessToken: token, scopes: [], login: account.login, webUrl: account.webUrl, linkedAt: new Date().toISOString(), method: 'token' };
  },
  async revoke(context, record, log) {
    const clientId = applicationId(context.config);
    if (!clientId) { log('info', 'link.revoke_unsupported', {}, 'GitLab has no OAuth application configured; the token stays valid until the person removes the app at the provider.'); return; }
    const url = baseUrl(context.config);
    for (const [kind, token] of [['access', record.accessToken], ['refresh', record.refreshToken]] as const) {
      if (!token) continue;
      let status: number | undefined;
      let reason: string | undefined;
      try {
        const response = await context.fetch(`${url}/oauth/revoke`, {
          method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ client_id: clientId, token }), signal: AbortSignal.timeout(10_000), redirect: 'error',
        });
        await response.body?.cancel().catch(() => {});
        if (!response.ok) status = response.status;
      } catch (error) { reason = (error as { cause?: { code?: string } })?.cause?.code ?? (error as Error)?.name ?? 'error'; }
      if (status !== undefined || reason !== undefined) log('warn', 'link.revoke_failed', { token: kind, ...(status !== undefined ? { status } : { reason }) }, `GitLab did not confirm revoking the ${kind} token; it may stay valid until it expires.`);
    }
  },
  async token(context, record, save) {
    if (record.method === 'token') return { token: record.accessToken, type: 'private' };
    const access = await gitlabLinks.repositoryAccess!(context, baseUrl(context.config), record, save);
    return access ? { token: access.password, type: 'bearer' } : undefined;
  },
  async repositoryAccess(context, repositoryUrl, stored, save) {
    const url = baseUrl(context.config);
    const clientId = applicationId(context.config);
    let origin: string;
    try { origin = new URL(repositoryUrl).origin; } catch { return undefined; }
    if (origin !== new URL(url).origin) return undefined;
    let record = stored;
    if (!record) return undefined;
    if (record.method === 'token') return { username: 'oauth2', password: record.accessToken };
    if (!clientId) return undefined;
    if (record.expiresAt && Date.parse(record.expiresAt) - Date.now() < refreshWindowMs) {
      if (!record.refreshToken) throw new RuntimeFailure('workspace_setup', 'workspace', 'not_submitted', undefined, 'The GitLab link expired and cannot be refreshed. Link GitLab again.');
      const renewal = { client_id: clientId, grant_type: 'refresh_token', refresh_token: record.refreshToken, ...(record.verifier ? { redirect_uri: context.redirectUri, code_verifier: record.verifier } : {}) };
      const refreshed = await renewed(record.refreshToken, () => exchangeToken(context, url, renewal));
      record = { ...record, ...refreshed };
      save(record);
    }
    return { username: 'oauth2', password: record.accessToken };
  },
  tokenPage: config => `${baseUrl(config)}/-/user_settings/personal_access_tokens?${new URLSearchParams({ name: 'Unfold', scopes: (settings(config)?.scopes ?? ['read_api']).join(',') })}`,
  maintainer,
  changes,
};
