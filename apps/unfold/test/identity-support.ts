import type test from 'node:test';
import { application } from './api-support.ts';
import { provider } from './oidc-support.ts';
import type { AppConfig } from '../src/types.ts';

export const scimToken = 'scim-test-token-0123456789abcdef0123456789';
process.env.UNFOLD_SCIM_TEST_TOKEN = scimToken;

/** A live workbench with single sign-on and SCIM configured. */
export async function identityBench(t: test.TestContext, options: { scim?: boolean; linkBy?: 'externalId' | 'userName' | 'email'; userIdClaim?: string; groups?: string[]; claims?: Record<string, unknown>; configure?: (config: AppConfig) => void } = {}) {
  const idp = await provider({ groups: options.groups ?? ['unfold-operators'], ...(options.claims ? { claims: options.claims } : {}) });
  const server = await application('live', config => {
    config.baseUrl = undefined;
    config.auth.oidc = { issuer: idp.issuer, clientId: 'unfold', scopes: ['openid', 'email', 'profile'], displayName: 'Authentik', roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } };
    config.identity = { ...(options.scim === false ? {} : { scim: { tokenEnv: 'UNFOLD_SCIM_TEST_TOKEN', linkBy: options.linkBy ?? 'externalId', ...(options.userIdClaim ? { userIdClaim: options.userIdClaim } : {}) } }) };
    options.configure?.(config);
  });
  t.after(async () => { await server.close(); await idp.close(); });
  return { server, idp };
}

/** Sends one SCIM request with the bearer token. */
export async function scim(url: string, path: string, options: { method?: string; body?: unknown; token?: string | null } = {}) {
  const headers: Record<string, string> = { accept: 'application/scim+json', ...(options.body === undefined ? {} : { 'content-type': 'application/scim+json' }), ...(options.token === null ? {} : { authorization: `Bearer ${options.token ?? scimToken}` }) };
  const response = await fetch(`${url}/scim/v2${path}`, { method: options.method ?? 'GET', headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
  const text = await response.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: response.status, body, headers: response.headers };
}
