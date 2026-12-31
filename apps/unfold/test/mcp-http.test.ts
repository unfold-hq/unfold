import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { createHash, createHmac, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { Auth } from '../src/auth.ts';
import { application, request } from './api-support.ts';
import { gateway, member } from '../scripts/check-postgres-gateway.mjs';
import type { AppConfig } from '../src/types.ts';
import { listedTools } from './mcp-tools-listed.ts';
import { AccessTokenVerifier, TokenRefused, mcpHttpSettings, metadataDocumentClientId, resourceMetadata, type McpHttpSettings } from '../src/mcp-auth.ts';
import { createMcpHttp } from '../src/mcp-http.ts';
import { createMcpServer } from '../src/mcp.ts';
import { startPermissionText } from '../public/core/start-permission.js';
import { unfoldMcpIcons, type McpIcon } from '../src/mcp-icons.ts';
import { entitledRole, subjectUserId } from '../src/oidc.ts';

const resource = 'https://unfold.example.test/mcp';
const metadataUrl = 'https://unfold.example.test/.well-known/oauth-protected-resource/mcp';
const browserIssuer = 'https://sso.example.test/application/o/unfold/';

type Signer = { alg: string; kid?: string; sign(data: Buffer): Buffer };

function rsaSigner(kid = 'rsa-1') {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { publicKey, signer: { alg: 'RS256', kid, sign: (data: Buffer) => sign('sha256', data, privateKey) } as Signer };
}

function ecSigner(kid = 'ec-1') {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { publicKey, signer: { alg: 'ES256', kid, sign: (data: Buffer) => sign('sha256', data, { key: privateKey, dsaEncoding: 'ieee-p1363' }) } as Signer };
}

function jwt(signer: Signer, claims: Record<string, unknown>, header: Record<string, unknown> = {}): string {
  const head = Buffer.from(JSON.stringify({ alg: signer.alg, typ: 'JWT', ...(signer.kid ? { kid: signer.kid } : {}), ...header })).toString('base64url');
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${head}.${body}.${signer.sign(Buffer.from(`${head}.${body}`)).toString('base64url')}`;
}

type PublishedKey = { publicKey: KeyObject; kid?: string; use?: string; alg?: string };

async function identityProvider(keys: PublishedKey[], options: { discoveryIssuer?: string; padKeySet?: number; chunked?: boolean } = {}) {
  let issuer = '';
  const fetched = { discovery: 0, jwks: 0 };
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/application/o/unfold-mcp/.well-known/openid-configuration') { fetched.discovery++; return res.end(JSON.stringify({ issuer: options.discoveryIssuer ?? issuer, jwks_uri: `${issuer}jwks/` })); }
    if (req.url === '/application/o/unfold-mcp/jwks/' && options.chunked) {
      fetched.jwks++;
      const text = JSON.stringify({ keys: [], padding: 'x'.repeat(options.padKeySet ?? 0) });
      for (let at = 0; at < text.length; at += 65_536) res.write(text.slice(at, at + 65_536));
      return res.end();
    }
    if (req.url === '/application/o/unfold-mcp/jwks/') { fetched.jwks++; return res.end(JSON.stringify({ keys: keys.map(({ publicKey, kid, use, alg }) => ({ ...(publicKey.export({ format: 'jwk' }) as object), ...(kid === undefined ? {} : { kid }), use: use ?? 'sig', ...(alg ? { alg } : {}) })), ...(options.padKeySet ? { padding: 'x'.repeat(options.padKeySet) } : {}) })); }
    res.statusCode = 404; res.end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  issuer = `http://127.0.0.1:${(server.address() as { port: number }).port}/application/o/unfold-mcp/`;
  return { issuer, fetched, close: () => new Promise<void>(done => server.close(() => done())) };
}

function settingsFor(issuer: string, extra: Partial<McpHttpSettings> = {}): McpHttpSettings {
  return { resource, issuer, clientIds: ['unfold-mcp'], audience: 'resource', ...extra, scope: 'unfold:mcp', requestScopes: ['openid', 'unfold:mcp', 'offline_access'], maxLifetimeMs: 600_000 };
}

function claimsFor(issuer: string, extra: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return { iss: issuer, aud: resource, azp: 'unfold-mcp', sub: 'person-sub', scope: 'openid unfold:mcp offline_access', iat: now, exp: now + 300, email: 'person@example.com', email_verified: true, preferred_username: 'person', groups: ['unfold-operators'], ...extra };
}

const meta = (capabilities: Record<string, unknown> = {}) => ({ 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': capabilities });

async function post(url: string, message: Record<string, any>, options: { token?: string; version?: string | null; headers?: Record<string, string>; method?: string } = {}) {
  const version = options.version === undefined ? '2026-07-28' : options.version;
  const modern = version === '2026-07-28';
  const body = modern && message.method ? { ...message, params: { ...(message.params ?? {}), _meta: message.params?._meta ?? meta() } } : message;
  const headers: Record<string, string> = {
    'content-type': 'application/json', accept: 'application/json, text/event-stream',
    ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    ...(version ? { 'mcp-protocol-version': version } : {}),
    ...(modern && message.method ? { 'mcp-method': message.method } : {}),
    ...(modern && message.method === 'tools/call' ? { 'mcp-name': message.params.name } : {}),
    ...options.headers,
  };
  const response = await fetch(`${url}/mcp`, { method: options.method ?? 'POST', headers, ...(options.method && options.method !== 'POST' ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: response.status, headers: response.headers, json, text };
}

async function served(t: test.TestContext, extra: Partial<McpHttpSettings> = {}, configure: (config: any) => void = () => undefined) {
  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  const unfold = await application('live', config => {
    configure(config);
    config.baseUrl = undefined;
    (config.auth as any).oidc = { issuer: browserIssuer, clientId: 'unfold', scopes: ['openid'], displayName: 'Authentik', roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } };
    config.mcp = settingsFor(idp.issuer, extra);
  });
  t.after(async () => { await unfold.close(); await idp.close(); });
  const person = { id: subjectUserId(browserIssuer, 'person-sub'), name: 'person@example.com', role: 'operator' as const, passwordHash: '' };
  unfold.app.store.addUser(person);
  return { unfold, idp, signer: rsa.signer, person, token: (extra: Record<string, unknown> = {}, signer: Signer = rsa.signer) => jwt(signer, claimsFor(idp.issuer, extra)) };
}

test('the protected resource metadata names the issuer and the exact resource, at both well-known paths', async t => {
  const { unfold, idp } = await served(t);
  for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
    const response = await fetch(`${unfold.url}${path}`);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await response.json(), { resource, authorization_servers: [idp.issuer], scopes_supported: ['openid', 'unfold:mcp', 'offline_access'], bearer_methods_supported: ['header'], resource_name: 'Unfold' });
  }
  assert.equal((await fetch(`${unfold.url}/.well-known/oauth-protected-resource/mcp`, { method: 'OPTIONS' })).status, 204);
});

test('a request without a token gets 401 with an RFC 6750 challenge that points at the metadata', async t => {
  const { unfold } = await served(t);
  const answer = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(answer.status, 401);
  assert.equal(answer.headers.get('www-authenticate'), `Bearer scope="openid unfold:mcp offline_access", resource_metadata="${metadataUrl}"`);
  const garbage = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: 'not-a-jwt' });
  assert.equal(garbage.status, 401);
  assert.match(garbage.headers.get('www-authenticate')!, /^Bearer error="invalid_token", error_description="the token is not a JWT", scope=".*", resource_metadata=".*"$/);
});

test('tokens for another audience or client, expired, long-lived, symmetric, ID tokens and missing scopes are refused', async t => {
  const { unfold, idp, token, signer } = await served(t);
  const now = Math.floor(Date.now() / 1000);
  const refused = async (value: string, reason: RegExp, status = 401) => {
    const answer = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: value });
    assert.equal(answer.status, status, `${reason}: ${answer.text}`);
    assert.match(answer.headers.get('www-authenticate') ?? '', reason);
    return answer;
  };
  await refused(token({ aud: 'someone-else' }), /error="invalid_token", error_description="the token is meant for another audience; its aud must be https:\/\/unfold\.example\.test\/mcp"/);
  await refused(token({ azp: 'other-client' }), /issued to a client this server does not accept/);
  await refused(token({ iss: idp.issuer.replace(/\/$/, '') }), /issued by another issuer/);
  await refused(token({ iat: now - 400, exp: now - 61 }), /the token has expired/);
  await refused(token({ exp: now + 3600 }), /lives longer than 600s/);
  await refused(token({ iat: undefined }), /the token has no iat/);
  await refused(token({ sub: '' }), /the token has no sub/);
  await refused(token({ azp: undefined, scope: undefined }), /an ID token is not an access token/);
  const hmac = { alg: 'HS256', kid: 'rsa-1', sign: (data: Buffer) => createHmac('sha256', 'shared-secret').update(data).digest() };
  await refused(jwt(hmac, claimsFor(idp.issuer)), /not signed with an accepted asymmetric algorithm/);
  await refused(jwt({ ...signer, alg: 'none', sign: () => Buffer.alloc(0) }, claimsFor(idp.issuer)), /not signed with an accepted asymmetric algorithm/);
  await refused(jwt({ ...signer, kid: 'rsa-1' }, claimsFor(idp.issuer), { alg: 'RS384' }), /signature does not verify/);
  const scopeless = await refused(token({ scope: 'openid profile' }), /^Bearer error="insufficient_scope", error_description="requires unfold:mcp"/, 403);
  assert.match(scopeless.json.error.message, /lacks the scope unfold:mcp/);
  const skewed = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: token({ iat: now - 330, exp: now - 30 }) });
  assert.equal(skewed.status, 200, 'up to 60 seconds of clock skew is tolerated');
});

test('a valid token runs the tools as the Unfold account its subject maps to; an unmapped subject gets 403', async t => {
  const { unfold, token, person } = await served(t);
  const listed = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: token() });
  assert.equal(listed.status, 200, listed.text);
  assert.equal(listed.json.result.resultType, 'complete');
  assert.deepEqual(listed.json.result.tools.map((tool: { name: string }) => tool.name), listedTools);
  assert.equal(listed.headers.get('mcp-session-id'), null, 'a stateless server mints no session');

  const linked = await post(unfold.url, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'unfold_linked_sessions', arguments: {} } }, { token: token() });
  assert.equal(linked.status, 200);
  assert.equal(linked.json.result.isError, undefined, linked.text);
  assert.equal(linked.json.result.structuredContent.summary, '0 linked sessions; 0 working or waiting.');

  const stranger = await post(unfold.url, { jsonrpc: '2.0', id: 3, method: 'tools/list' }, { token: token({ sub: 'someone-new', email: 'new@example.com' }) });
  assert.equal(stranger.status, 403);
  assert.match(stranger.json.error.message, /^Signed in as new@example\.com, but no Unfold account belongs to this identity/);
  assert.equal(stranger.headers.get('www-authenticate'), null);

  const borrowed = await post(unfold.url, { jsonrpc: '2.0', id: 4, method: 'tools/list' }, { token: token({ sub: 'unknown-sub', email: person.name, email_verified: true, preferred_username: person.name }) });
  assert.equal(borrowed.status, 403, 'another account\'s verified email never maps a token whose subject is unknown');
  assert.match(borrowed.json.error.message, /no Unfold account belongs to this identity/);

  const removed = await post(unfold.url, { jsonrpc: '2.0', id: 5, method: 'tools/list' }, { token: token({ groups: ['team-platform'] }) });
  assert.equal(removed.status, 403, 'a person removed from every admitted group is refused, whatever the stored account says');
  assert.match(removed.json.error.message, /holds none of the groups this workbench admits/);
  assert.equal((await post(unfold.url, { jsonrpc: '2.0', id: 6, method: 'tools/list' }, { token: token({ groups: undefined }) })).status, 403, 'a token without groups is refused');
});

test('server/discover and the stateless 2026-07-28 rules: headers must match the body', async t => {
  const { unfold, token } = await served(t);
  const discovered = await post(unfold.url, { jsonrpc: '2.0', id: 'd', method: 'server/discover' }, { token: token() });
  assert.equal(discovered.status, 200, discovered.text);
  assert.deepEqual(discovered.json.result.supportedVersions, ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26']);
  assert.equal(discovered.json.result._meta['io.modelcontextprotocol/serverInfo'].name, 'unfold-mcp');

  const mismatch = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: token(), headers: { 'mcp-method': 'tools/call' } });
  assert.equal(mismatch.status, 400);
  assert.equal(mismatch.json.error.code, -32020);
  const wrongName = await post(unfold.url, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'unfold_now', arguments: {} } }, { token: token(), headers: { 'mcp-name': 'unfold_ask' } });
  assert.equal(wrongName.json.error.code, -32020);
  const encodedName = await post(unfold.url, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'unfold_linked_sessions', arguments: {} } }, { token: token(), headers: { 'mcp-name': `=?base64?${Buffer.from('unfold_linked_sessions').toString('base64')}?=` } });
  assert.equal(encodedName.status, 200, 'a Base64-encoded Mcp-Name is decoded before it is compared');
  const unsupported = await post(unfold.url, { jsonrpc: '2.0', id: 4, method: 'tools/list' }, { token: token(), version: '1900-01-01' });
  assert.equal(unsupported.status, 400);
  assert.equal(unsupported.json.error.code, -32022);
  const unknown = await post(unfold.url, { jsonrpc: '2.0', id: 5, method: 'logging/setLevel', params: { level: 'info' } }, { token: token() });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.error.code, -32601);
  assert.equal((await post(unfold.url, {}, { token: token(), method: 'GET' })).status, 405);
  assert.equal((await post(unfold.url, { jsonrpc: '2.0', id: 6, method: 'tools/list' }, { token: token(), headers: { origin: 'https://evil.example.test' } })).status, 403);
});

test('a 2025-11-25 client initializes over HTTP and lists tools without a session', async t => {
  const { unfold, token } = await served(t);
  const init = await post(unfold.url, { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: { elicitation: {} }, clientInfo: { name: 'vscode', version: '1.142' } } }, { token: token(), version: null });
  assert.equal(init.status, 200, init.text);
  assert.equal(init.json.result.protocolVersion, '2025-11-25');
  assert.equal(init.json.result.serverInfo.name, 'unfold-mcp');
  assert.equal(init.headers.get('mcp-session-id'), null);
  const initialized = await post(unfold.url, { jsonrpc: '2.0', method: 'notifications/initialized' }, { token: token(), version: '2025-11-25' });
  assert.equal(initialized.status, 202);
  const listed = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: token(), version: '2025-11-25' });
  assert.equal(listed.json.result.tools.length, listedTools.length);
  assert.equal(listed.json.result.resultType, undefined);
});

const markIcons = [
  { src: 'https://unfold.example.test/favicon-32x32.png', mimeType: 'image/png', sizes: ['32x32'], theme: 'light' },
  { src: 'https://unfold.example.test/favicon-dark-32x32.png', mimeType: 'image/png', sizes: ['32x32'], theme: 'dark' },
];

test('the server and every tool carry Unfold\'s mark for light and dark themes, served by the MCP server\'s own origin', async t => {
  const { unfold, token } = await served(t);
  const init = await post(unfold.url, { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'vscode', version: '1.147' } } }, { token: token(), version: null });
  assert.deepEqual(init.json.result.serverInfo.icons, markIcons);
  const discovered = await post(unfold.url, { jsonrpc: '2.0', id: 'd', method: 'server/discover' }, { token: token() });
  assert.deepEqual(discovered.json.result._meta['io.modelcontextprotocol/serverInfo'].icons, markIcons);
  for (const version of ['2026-07-28', '2025-11-25']) {
    const listed = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: token(), version });
    assert.equal(listed.json.result.tools.length, listedTools.length, version);
    for (const tool of listed.json.result.tools) assert.deepEqual(tool.icons, markIcons, `${version} ${tool.name}`);
  }
  for (const icon of markIcons) {
    assert.equal(new URL(icon.src).origin, new URL(resource).origin, 'VS Code fetches an http(s) icon only from the authority of the MCP server');
    const served = await fetch(`${unfold.url}${new URL(icon.src).pathname}`);
    assert.equal(served.status, 200, `${icon.src} is served without a sign-in`);
    assert.equal(served.headers.get('content-type'), 'image/png');
    const png = Buffer.from(await served.arrayBuffer());
    assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [32, 32], `${icon.src} is 32 by 32`);
  }
});

test('icons only add to tools/list: a client that ignores them gets the same answer, at less than 8 KB more', async () => {
  const listing = async (icons?: typeof markIcons) => {
    const server = createMcpServer({ url: 'https://unfold.example.test', version: 'test', ...(icons ? { icons: icons as McpIcon[] } : {}) });
    return await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta() } }) as Record<string, any>;
  };
  const plain = await listing();
  const marked = await listing(unfoldMcpIcons(new URL(resource).origin));
  const withoutIcons = (value: any): any => Array.isArray(value) ? value.map(withoutIcons) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'icons').map(([key, item]) => [key, withoutIcons(item)])) : value;
  assert.deepEqual(withoutIcons(marked), plain);
  assert.equal(plain.result.tools.some((tool: Record<string, unknown>) => 'icons' in tool), false, 'without icons configured no tool carries any');
  const growth = Buffer.byteLength(JSON.stringify(marked)) - Buffer.byteLength(JSON.stringify(plain));
  assert.ok(growth > 0 && growth < 8 * 1024, `tools/list grows by ${growth} bytes`);
});

test('unfold_ask over HTTP refuses to spend when the client cannot confirm', async t => {
  const { unfold, token } = await served(t);
  const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'unfold_ask', arguments: { id: '184', question: 'Is Firefox affected?', use_model: true } } };
  const legacy = await post(unfold.url, call, { token: token(), version: '2025-11-25' });
  assert.equal(legacy.json.result.isError, true);
  assert.match(legacy.json.result.content[0].text, /cannot ask you to confirm a spend, so no model was asked/);
  const modern = await post(unfold.url, call, { token: token() });
  assert.equal(modern.json.result.isError, true);
  assert.match(modern.json.result.content[0].text, /cannot ask you to confirm a spend, so no model was asked/);
});

test('the tools call Unfold with a short-lived credential of their own, never the caller\'s access token', async t => {
  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  const seen: string[] = [];
  const api = createServer((req: IncomingMessage, res) => { seen.push(String(req.headers.authorization)); res.setHeader('content-type', 'application/json'); res.end('{}'); });
  api.listen(0, '127.0.0.1'); await once(api, 'listening');
  const revoked: string[] = [];
  const actedAs: string[] = [];
  let stored: 'admin' | 'operator' | 'viewer' = 'operator';
  const mcp = createMcpHttp({
    settings: settingsFor(idp.issuer), subjectNamespace: browserIssuer,
    findUser: id => id === subjectUserId(browserIssuer, 'person-sub') ? { id, name: 'person@example.com', role: stored } : undefined,
    entitle: claims => entitledRole({ roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } }, claims),
    delegate: user => { actedAs.push(user.role); const token = `vlm_${'x'.repeat(43)}`; return { token, revoke: () => { revoked.push(token); } }; },
    apiUrl: () => `http://127.0.0.1:${(api.address() as { port: number }).port}`, linkUrl: 'https://unfold.example.test', version: 'test',
  });
  const front = createServer((req, res) => { void mcp.handle(req, res, new URL(req.url!, 'http://x').pathname); });
  front.listen(0, '127.0.0.1'); await once(front, 'listening');
  t.after(async () => { front.close(); api.close(); await idp.close(); });
  const access = jwt(rsa.signer, claimsFor(idp.issuer));
  const answer = await post(`http://127.0.0.1:${(front.address() as { port: number }).port}`, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'unfold_linked_sessions', arguments: {} } }, { token: access });
  assert.equal(answer.json.result.structuredContent.summary, '0 linked sessions; 0 working or waiting.', answer.text);
  assert.deepEqual(seen, [`Bearer vlm_${'x'.repeat(43)}`]);
  assert(!seen.some(value => value.includes(access)));
  assert.deepEqual(revoked, [`vlm_${'x'.repeat(43)}`], 'the credential is revoked when the request ends');

  const frontUrl = `http://127.0.0.1:${(front.address() as { port: number }).port}`;
  const list = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'unfold_linked_sessions', arguments: {} } };
  actedAs.length = 0;
  stored = 'admin';
  await post(frontUrl, list, { token: jwt(rsa.signer, claimsFor(idp.issuer, { groups: ['unfold-viewers'] })) });
  stored = 'viewer';
  await post(frontUrl, list, { token: jwt(rsa.signer, claimsFor(idp.issuer, { groups: ['unfold-admins'] })) });
  await post(frontUrl, list, { token: jwt(rsa.signer, claimsFor(idp.issuer, { groups: [], unfold_role: 'admin' })) });
  assert.deepEqual(actedAs, ['viewer', 'viewer', 'viewer'], 'a demotion at the provider applies at once, and a token never raises the stored role');
});

test('the verifier accepts ES256, and refetches keys for an unknown key id at most once per 30 seconds', async t => {
  const ec = ecSigner('ec-1');
  const rotated = ecSigner('ec-2');
  const keys = [{ publicKey: ec.publicKey, kid: 'ec-1' }];
  const idp = await identityProvider(keys);
  t.after(() => idp.close());
  let clock = Date.now();
  const verifier = new AccessTokenVerifier(settingsFor(idp.issuer), { now: () => clock });
  const claims = () => claimsFor(idp.issuer, { iat: Math.floor(clock / 1000), exp: Math.floor(clock / 1000) + 300 });
  assert.equal((await verifier.verify(jwt(ec.signer, claims()))).subject, 'person-sub');
  assert.deepEqual(idp.fetched, { discovery: 1, jwks: 1 });
  keys.push({ publicKey: rotated.publicKey, kid: 'ec-2' });
  await assert.rejects(verifier.verify(jwt(rotated.signer, claims())), (error: unknown) => error instanceof TokenRefused && /key id is not among/.test(error.reason));
  await assert.rejects(verifier.verify(jwt(rotated.signer, claims())), TokenRefused);
  assert.equal(idp.fetched.jwks, 1, 'an unknown key id does not refetch within 30 seconds');
  clock += 31_000;
  assert.equal((await verifier.verify(jwt(rotated.signer, claims()))).subject, 'person-sub');
  assert.equal(idp.fetched.jwks, 2);
  const forged = { alg: 'RS256', kid: 'ec-1', sign: (data: Buffer) => ec.signer.sign(data) };
  await assert.rejects(verifier.verify(jwt(forged, claims())), /algorithm does not match its signing key/);
});

test('a token of an additional issuer is accepted, checked with the keys of the issuer it names, and clients hear of the first issuer only', async t => {
  const first = rsaSigner();
  const second = rsaSigner();
  const main = await identityProvider([{ publicKey: first.publicKey, kid: 'rsa-1' }]);
  const other = await identityProvider([{ publicKey: second.publicKey, kid: 'rsa-1' }]);
  t.after(async () => { await main.close(); await other.close(); });
  const settings = settingsFor(main.issuer, { additionalIssuers: [other.issuer], clientIds: ['unfold-mcp', 'unfold-mcp-chat'], audience: 'client-id' });
  const verifier = new AccessTokenVerifier(settings);
  assert.equal(await refusal(verifier, jwt(first.signer, claimsFor(main.issuer, { aud: 'unfold-mcp' }))), 'accepted');
  assert.equal(await refusal(verifier, jwt(second.signer, claimsFor(other.issuer, { aud: 'unfold-mcp-chat', azp: 'unfold-mcp-chat' }))), 'accepted');
  assert.match(await refusal(verifier, jwt(first.signer, claimsFor(other.issuer, { aud: 'unfold-mcp' }))), /signature does not verify/, 'one issuer cannot sign for another');
  assert.match(await refusal(verifier, jwt(first.signer, claimsFor('https://elsewhere.example.test/', { aud: 'unfold-mcp' }))), /another issuer/);
  assert.match(await refusal(new AccessTokenVerifier(settingsFor(main.issuer)), jwt(second.signer, claimsFor(other.issuer))), /another issuer/, 'off unless configured');
  assert.deepEqual(resourceMetadata(settings).authorization_servers, [main.issuer]);
});

function ask(url: string, host: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; headers: IncomingMessage['headers']; json: any }> {
  return new Promise((resolve, reject) => {
    const sent = httpRequest(url, { method: options.method ?? 'GET', headers: { ...options.headers, host } }, async response => {
      let text = '';
      for await (const chunk of response) text += chunk;
      resolve({ status: response.statusCode!, headers: response.headers, json: JSON.parse(text) });
    });
    sent.on('error', reject);
    sent.end(options.body);
  });
}

test('a client that connects at an additional resource hears that URL and its issuer, and its tokens work at either', async t => {
  const outside = 'https://unfold-mcp.example.test/mcp';
  const cloudIssuer = 'https://sso.example.test/application/o/unfold-mcp/';
  const { unfold, idp, token } = await served(t, { additionalIssuers: [cloudIssuer], additionalResources: [{ resource: outside, issuer: cloudIssuer }] });
  const metadataAt = async (host: string) => (await ask(`${unfold.url}/.well-known/oauth-protected-resource/mcp`, host)).json;
  assert.deepEqual([(await metadataAt('unfold-mcp.example.test')).resource, (await metadataAt('unfold-mcp.example.test')).authorization_servers], [outside, [cloudIssuer]]);
  for (const host of ['unfold.example.test', 'elsewhere.example.test']) assert.deepEqual([(await metadataAt(host)).resource, (await metadataAt(host)).authorization_servers], [resource, [idp.issuer]], host);

  const call = (host: string, headers: Record<string, string> = {}) => ask(`${unfold.url}/mcp`, host, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  const unsigned = await call('unfold-mcp.example.test');
  assert.equal(unsigned.status, 401);
  assert.match(unsigned.headers['www-authenticate']!, /resource_metadata="https:\/\/unfold-mcp\.example\.test\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.match((await call('unfold.example.test')).headers['www-authenticate']!, /resource_metadata="https:\/\/unfold\.example\.test\//);
  for (const aud of [resource, outside]) assert.equal((await call('unfold-mcp.example.test', { authorization: `Bearer ${token({ aud })}` })).status, 200, aud);
  assert.equal((await call('unfold-mcp.example.test', { authorization: `Bearer ${token({ aud: 'https://elsewhere.example.test/mcp' })}` })).status, 401);
  assert.equal((await call('unfold-mcp.example.test', { authorization: `Bearer ${token()}`, origin: 'https://unfold-mcp.example.test' })).status, 200);
  assert.equal((await call('unfold-mcp.example.test', { authorization: `Bearer ${token()}`, origin: 'https://unfold.example.test' })).status, 403, 'a page of the other URL is another origin');
});

test('UNFOLD_MCP_ADDITIONAL_RESOURCES: the same path, a host of its own and an accepted issuer', () => {
  const env = { UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/application/o/a/', UNFOLD_MCP_ADDITIONAL_ISSUERS: 'https://sso.example.test/application/o/b/' };
  const read = (value: string) => mcpHttpSettings({ ...env, UNFOLD_MCP_ADDITIONAL_RESOURCES: value })?.additionalResources;
  assert.deepEqual(read('https://out.example.test/mcp https://sso.example.test/application/o/b/, https://chat.example.test/mcp'), [{ resource: 'https://out.example.test/mcp', issuer: 'https://sso.example.test/application/o/b/' }, { resource: 'https://chat.example.test/mcp', issuer: env.UNFOLD_MCP_ISSUER }]);
  assert.equal(mcpHttpSettings(env)?.additionalResources, undefined);
  assert.throws(() => read('https://out.example.test/other'), /path of UNFOLD_MCP_RESOURCE, \/mcp/);
  assert.throws(() => read('https://unfold.example.test/mcp'), /host of its own/);
  assert.throws(() => read('https://out.example.test/mcp https://sso.example.test/application/o/c/'), /neither UNFOLD_MCP_ISSUER nor/);
  assert.throws(() => read('https://out.example.test/mcp https://sso.example.test/application/o/b/ extra'), /at most one issuer/);
  assert.throws(() => read('nonsense'), /http\(s\) URL/);
});

test('UNFOLD_MCP_ADDITIONAL_ISSUERS: same origin, not repeated, and not beside one key set', () => {
  const env = { UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/application/o/a/' };
  assert.deepEqual(mcpHttpSettings({ ...env, UNFOLD_MCP_ADDITIONAL_ISSUERS: 'https://sso.example.test/application/o/b/, https://sso.example.test/application/o/c/' })?.additionalIssuers, ['https://sso.example.test/application/o/b/', 'https://sso.example.test/application/o/c/']);
  assert.equal(mcpHttpSettings(env)?.additionalIssuers, undefined);
  assert.throws(() => mcpHttpSettings({ ...env, UNFOLD_MCP_ADDITIONAL_ISSUERS: 'https://other.example.test/application/o/b/' }), /same origin/);
  assert.throws(() => mcpHttpSettings({ ...env, UNFOLD_MCP_ADDITIONAL_ISSUERS: env.UNFOLD_MCP_ISSUER }), /repeats UNFOLD_MCP_ISSUER/);
  assert.throws(() => mcpHttpSettings({ ...env, UNFOLD_MCP_ADDITIONAL_ISSUERS: 'nonsense' }), /http\(s\) URL/);
  assert.throws(() => mcpHttpSettings({ ...env, UNFOLD_MCP_JWKS_URL: 'https://sso.example.test/jwks/', UNFOLD_MCP_ADDITIONAL_ISSUERS: 'https://sso.example.test/application/o/b/' }), /keys of one issuer/);
});

test('UNFOLD_MCP_* settings: off without a resource, no default domains, and strict about shape', () => {
  assert.equal(mcpHttpSettings({}), undefined);
  assert.throws(() => mcpHttpSettings({ UNFOLD_MCP_ISSUER: 'https://sso.example.test/' }), /UNFOLD_MCP_ISSUER is set, but UNFOLD_MCP_RESOURCE is not/);
  assert.throws(() => mcpHttpSettings({ UNFOLD_MCP_RESOURCE: resource }), /UNFOLD_MCP_ISSUER is required/);
  assert.deepEqual(mcpHttpSettings({ UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/' })?.clientIds, [], 'a resource audience needs no client list');
  assert.throws(() => mcpHttpSettings({ UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/', UNFOLD_MCP_TOKEN_AUDIENCE: 'client-id' }), /client-id needs UNFOLD_MCP_CLIENT_IDS/);
  assert.throws(() => mcpHttpSettings({ UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/', UNFOLD_MCP_TOKEN_AUDIENCE: 'client' }), /UNFOLD_MCP_TOKEN_AUDIENCE must be resource or client-id/);
  for (const bad of ['https://unfold.example.test/', 'https://unfold.example.test/api/mcp', 'https://unfold.example.test/mcp/', 'https://unfold.example.test/mcp?x=1']) assert.throws(() => mcpHttpSettings({ UNFOLD_MCP_RESOURCE: bad, UNFOLD_MCP_ISSUER: 'https://sso.example.test/', UNFOLD_MCP_CLIENT_IDS: 'unfold-mcp' }), /UNFOLD_MCP_RESOURCE/, bad);
  assert.deepEqual(mcpHttpSettings({ UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/', UNFOLD_MCP_CLIENT_IDS: 'unfold-mcp, unfold-mcp-vscode', UNFOLD_MCP_REQUEST_SCOPES: 'openid offline_access', UNFOLD_MCP_MAX_TOKEN_LIFETIME: '5m' }), { resource, issuer: 'https://sso.example.test/', clientIds: ['unfold-mcp', 'unfold-mcp-vscode'], audience: 'resource', scope: 'unfold:mcp', requestScopes: ['openid', 'offline_access', 'unfold:mcp'], maxLifetimeMs: 300_000 });
  assert.throws(() => mcpHttpSettings({ UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/', UNFOLD_MCP_CLIENT_IDS: 'unfold-mcp', UNFOLD_MCP_MAX_TOKEN_LIFETIME: '2d' }), /at most 24h/);
  assert.throws(() => mcpHttpSettings({ UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/', UNFOLD_MCP_CLIENT_IDS: 'unfold-mcp', UNFOLD_MCP_SCOPE: 'two scopes' }), /one scope/);
});

async function refusal(verifier: AccessTokenVerifier, token: string): Promise<string> {
  try { await verifier.verify(token); } catch (error) { return error instanceof TokenRefused ? error.reason : `${(error as Error).constructor.name}: ${(error as Error).message}`; }
  return 'accepted';
}

test('each token rule is pinned on its own: time claims, header, key type, curve, alg, size and use', async t => {
  const rsa = rsaSigner('rsa-1');
  const ec384 = (() => { const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-384' }); return { publicKey, signer: { alg: 'ES256', kid: 'p384', sign: (data: Buffer) => sign('sha256', data, { key: privateKey, dsaEncoding: 'ieee-p1363' }) } as Signer }; })();
  const small = (() => { const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 1024 }); return { publicKey, signer: { alg: 'RS256', kid: 'small', sign: (data: Buffer) => sign('sha256', data, privateKey) } as Signer }; })();
  const encryption = rsaSigner('enc');
  const pinned = rsaSigner('rs512-only');
  const idp = await identityProvider([
    { publicKey: rsa.publicKey, kid: 'rsa-1' }, { publicKey: ec384.publicKey, kid: 'p384' }, { publicKey: small.publicKey, kid: 'small' },
    { publicKey: encryption.publicKey, kid: 'enc', use: 'enc' }, { publicKey: pinned.publicKey, kid: 'rs512-only', alg: 'RS512' },
  ]);
  t.after(() => idp.close());
  const verifier = new AccessTokenVerifier(settingsFor(idp.issuer));
  const now = Math.floor(Date.now() / 1000);
  assert.equal(await refusal(verifier, jwt(rsa.signer, claimsFor(idp.issuer))), 'accepted');
  assert.equal(await refusal(verifier, jwt(rsa.signer, claimsFor(idp.issuer, { iat: now + 120, exp: now + 300 }))), 'the token is not valid yet', 'an iat in the future');
  assert.equal(await refusal(verifier, jwt(rsa.signer, claimsFor(idp.issuer, { nbf: now + 120 }))), 'the token is not valid yet', 'an nbf in the future');
  assert.equal(await refusal(verifier, jwt(rsa.signer, claimsFor(idp.issuer, { nbf: now + 30 }))), 'accepted', 'nbf within the skew');
  assert.equal(await refusal(verifier, jwt(rsa.signer, claimsFor(idp.issuer), { crit: ['exp'] })), 'the token names critical header parameters this server does not understand');
  assert.equal(await refusal(verifier, jwt(ec384.signer, claimsFor(idp.issuer))), 'the token\'s algorithm does not match its signing key', 'ES256 on a P-384 key');
  assert.equal(await refusal(verifier, jwt(pinned.signer, claimsFor(idp.issuer))), 'the token\'s algorithm does not match its signing key', 'RS256 on a key published for RS512 only');
  assert.equal(await refusal(verifier, jwt(small.signer, claimsFor(idp.issuer))), 'the token\'s key id is not among the issuer\'s signing keys', 'a 1024-bit RSA key is never loaded');
  assert.equal(await refusal(verifier, jwt(encryption.signer, claimsFor(idp.issuer))), 'the token\'s key id is not among the issuer\'s signing keys', 'an encryption key is never a signing key');
  assert.equal(await refusal(verifier, jwt({ ...rsa.signer, kid: undefined }, claimsFor(idp.issuer))), 'the token\'s key id is not among the issuer\'s signing keys', 'no kid with several keys');
  const valid = jwt(rsa.signer, claimsFor(idp.issuer));
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const last = valid.at(-1)!;
  const aliased = `${valid.slice(0, -1)}${alphabet[alphabet.indexOf(last) ^ 1]}`;
  assert.equal(await refusal(verifier, aliased), 'the token\'s signature does not verify', 'a non-canonical base64url signature that decodes to the same bytes');
  const [head, body, signature] = valid.split('.');
  assert.equal(await refusal(verifier, `${head}=.${body}.${signature}`), 'the token is not a JWT', 'padding in a segment');
});

test('a lone key needs no kid, a foreign discovery issuer loads no keys, and an oversized key set is refused', async t => {
  const rsa = rsaSigner('only');
  const lone = await identityProvider([{ publicKey: rsa.publicKey }]);
  const foreign = await identityProvider([{ publicKey: rsa.publicKey, kid: 'only' }], { discoveryIssuer: 'https://elsewhere.example.test/' });
  const huge = await identityProvider([{ publicKey: rsa.publicKey, kid: 'only' }], { padKeySet: 1_100_000 });
  const streamed = await identityProvider([], { padKeySet: 1_100_000, chunked: true });
  t.after(async () => { await lone.close(); await foreign.close(); await huge.close(); await streamed.close(); });
  assert.match(await refusal(new AccessTokenVerifier(settingsFor(streamed.issuer)), jwt(rsa.signer, claimsFor(streamed.issuer))), /^KeysUnavailable: .*more than 1 MiB/, 'a key set streamed without a length is cut off at 1 MiB');
  assert.equal(await refusal(new AccessTokenVerifier(settingsFor(lone.issuer)), jwt({ ...rsa.signer, kid: undefined }, claimsFor(lone.issuer))), 'accepted');
  assert.match(await refusal(new AccessTokenVerifier(settingsFor(foreign.issuer)), jwt(rsa.signer, claimsFor(foreign.issuer))), /^KeysUnavailable: discovery names issuer "https:\/\/elsewhere/);
  assert.match(await refusal(new AccessTokenVerifier(settingsFor(huge.issuer)), jwt(rsa.signer, claimsFor(huge.issuer))), /^KeysUnavailable: .*more than 1 MiB/);
});

test('the endpoint caps a message at 1 MiB, and checks origin and method before looking anyone up', async t => {
  const { unfold, token } = await served(t);
  const big = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { padding: 'x'.repeat(1_100_000) } }, { token: token() });
  assert.equal(big.status, 413);
  assert.equal(big.json.error.code, -32600);
  const payload = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta(), padding: 'x'.repeat(1_100_000) } }));
  const stream = new ReadableStream({ start(controller) { for (let at = 0; at < payload.length; at += 65_536) controller.enqueue(payload.subarray(at, at + 65_536)); controller.close(); } });
  const chunked = await fetch(`${unfold.url}/mcp`, { method: 'POST', body: stream, duplex: 'half', headers: { 'content-type': 'application/json', authorization: `Bearer ${token()}`, 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/list' } } as RequestInit);
  assert.equal(chunked.status, 413, 'a body streamed without a length is cut off at 1 MiB');
  const stranger = token({ sub: 'unknown-sub' });
  const foreign = await post(unfold.url, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, { token: stranger, headers: { origin: 'https://evil.example.test' } });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.json.error.message, 'This request came from another origin.');
  assert.equal((await post(unfold.url, {}, { token: stranger, method: 'GET' })).status, 405);
});

test('an ask through unfold-mcp over HTTPS is recorded as mcp:<client> with the confirmation the person agreed to; a decline records nothing', async t => {
  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  t.after(() => idp.close());
  const env = `UNFOLD_MCP_PLOEG_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  t.after(() => { delete process.env[env]; });
  const allowance = { purpose: 'ask', scopeKind: 'team', scopeId: 'delivery', periodStart: '2026-10-01T00:00:00Z', resetAt: '2026-11-01T00:00:00Z', limitUsd: 2, settledUsd: 0, heldUsd: 0, remainingUsd: 1.97, askCount: 0, askBudgetUsd: 0.02, asksEnabled: true };
  const admitted: { via: unknown; confirmation: unknown }[] = [];
  const listen = async (handler: Parameters<typeof createServer>[1]) => { const server = createServer(handler); server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => new Promise<void>(done => server.close(() => done()))); return `http://127.0.0.1:${(server.address() as { port: number }).port}`; };
  const ploegUrl = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const data = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    const url = new URL(req.url!, 'http://fixture.invalid');
    const send = (status: number, payload: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...payload }));
    const ask = (askId: string) => ({ askId, runId: '900', workItemId: '101', team: 'delivery', actor: 'x', askedBy: 'x', state: 'finished', budgetUsd: 0.02, questionSha256: 'a'.repeat(64), createdAt: '2026-10-16T10:00:00Z', expiresAt: '2026-10-16T10:02:00Z', finishedAt: null, spend: { costStatus: 'settled', usd: 0.0012, keyState: 'reconciled' } });
    if (url.pathname.endsWith('/teams')) return send(200, { teams: ploegDemo.teams });
    if (url.pathname.endsWith('/operator/allowances')) return send(200, { allowance });
    if (/\/work-items\/101\/asks$/.test(url.pathname) && req.method === 'POST') {
      admitted.push({ via: req.headers['x-ploeg-via'], confirmation: req.headers['x-ploeg-confirmation'] });
      return send(201, { created: true, ask: { ...ask(data.askId), state: 'open' }, credential: { key: 'sk-ask-capped', alias: 'ask-1', models: ['glm-5.3-flash'], budgetUsd: 0.02, expiresAt: '2026-10-16T10:02:00Z' }, allowance });
    }
    const one = /\/work-items\/101\/asks\/([^/]+)(\/finish)?$/.exec(url.pathname);
    if (one) return send(200, { ask: ask(decodeURIComponent(one[1])) });
    const detail = ploegDemo.details[url.pathname.split('/').at(-1)!];
    return detail ? send(200, detail) : send(404, { error: { code: 'not_found', message: 'no' } });
  });
  const gatewayUrl = await listen((_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: 'Firefox is not affected.' } }] })); });
  const personId = subjectUserId(browserIssuer, 'person-sub');
  const unfold = await application('live', config => {
    config.baseUrl = undefined;
    (config.auth as any).oidc = { issuer: browserIssuer, clientId: 'unfold', scopes: ['openid'], displayName: 'Authentik', roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } };
    config.mcp = settingsFor(idp.issuer);
    config.ploeg = { url: ploegUrl, tokenEnv: env, userTeams: { [personId]: ['delivery'] } };
    config.litellm = { baseUrl: gatewayUrl, adminUrl: gatewayUrl };
  });
  t.after(() => unfold.close());
  unfold.app.store.addUser({ id: personId, name: 'person@example.com', role: 'operator', passwordHash: '' });
  const access = jwt(rsa.signer, claimsFor(idp.issuer));
  const clientMeta = { ...meta({ elicitation: {} }), 'io.modelcontextprotocol/clientInfo': { name: 'Claude Code', version: '2.1.296' } };
  const ask = (id: number, extra: Record<string, unknown> = {}) => post(unfold.url, { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'unfold_ask', arguments: { id: '101', question: 'Is Firefox affected?', use_model: true }, _meta: clientMeta, ...extra } }, { token: access });
  const records = () => unfold.app.store.actionRecords({ userId: personId, limit: 50 });

  const declinedState = (await ask(1)).json.result.requestState;
  const declined = await ask(2, { inputResponses: { confirm_spend: { action: 'decline' } }, requestState: declinedState });
  assert.equal(declined.json.result.structuredContent.asked, false, declined.text);
  assert.deepEqual(records(), [], 'a declined confirmation records no action at all');
  assert.equal(admitted.length, 0);

  const pending = (await ask(3)).json.result;
  assert.equal(pending.resultType, 'input_required');
  const agreed = `:${createHash('sha256').update(pending.inputRequests.confirm_spend.params.message).digest('hex')}`;
  const answered = await ask(4, { inputResponses: { confirm_spend: { action: 'accept', content: { confirm: true } } }, requestState: pending.requestState });
  assert.equal(answered.json.result.structuredContent.asked, true, answered.text);
  const [record] = records();
  assert.equal(records().length, 1);
  assert.deepEqual({ action: record.action, channel: record.channel, outcome: record.outcome, user: record.userId, target: record.target }, { action: 'POST /api/ploeg/work-items/:id/asks', channel: 'mcp:Claude Code 2.1.296', outcome: 'done', user: personId, target: { kind: 'work-item', id: '101' } });
  assert.ok(record.confirmation?.endsWith(agreed), `the record carries the hash of the exact text agreed to: ${record.confirmation}`);
  assert.deepEqual(admitted, [{ via: 'mcp:Claude Code 2.1.296', confirmation: record.confirmation }], 'Ploeg receives the same channel and confirmation');
});

test('an action through unfold-mcp over HTTPS asks with input_required, acts once as the person when accepted, and refuses a viewer before asking', async t => {
  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  t.after(() => idp.close());
  const env = `UNFOLD_MCP_PLOEG_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  t.after(() => { delete process.env[env]; });
  const decided: { path: string; via: unknown; confirmation: unknown; actor: unknown }[] = [];
  const ploeg = createServer((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    const send = (status: number, payload: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...payload }));
    if (url.pathname.endsWith('/teams')) return send(200, { teams: ploegDemo.teams });
    if (req.method === 'POST' && url.pathname.endsWith('/work-items/106/approve')) {
      decided.push({ path: url.pathname, via: req.headers['x-ploeg-via'], confirmation: req.headers['x-ploeg-confirmation'], actor: req.headers['x-ploeg-actor'] });
      return send(200, { decision: { workItemId: '106', team: 'delivery', state: 'queued' } });
    }
    const detail = ploegDemo.details[url.pathname.split('/').at(-1)!];
    return detail ? send(200, detail) : send(404, { error: { code: 'not_found', message: 'no' } });
  });
  ploeg.listen(0, '127.0.0.1');
  await once(ploeg, 'listening');
  t.after(() => new Promise<void>(done => ploeg.close(() => done())));
  const personId = subjectUserId(browserIssuer, 'person-sub');
  const unfold = await application('live', config => {
    config.baseUrl = undefined;
    (config.auth as any).oidc = { issuer: browserIssuer, clientId: 'unfold', scopes: ['openid'], displayName: 'Authentik', roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } };
    config.mcp = settingsFor(idp.issuer);
    config.ploeg = { url: `http://127.0.0.1:${(ploeg.address() as { port: number }).port}`, tokenEnv: env, userTeams: { [personId]: ['delivery'] } };
  });
  t.after(() => unfold.close());
  unfold.app.store.addUser({ id: personId, name: 'person@example.com', role: 'operator', passwordHash: '' });
  const clientMeta = { ...meta({ elicitation: {} }), 'io.modelcontextprotocol/clientInfo': { name: 'Claude Code', version: '2.1.296' } };
  const approve = (id: number, extra: Record<string, unknown> = {}, claims: Record<string, unknown> = {}) => post(unfold.url, { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'unfold_approve_work', arguments: { id: '106' }, _meta: clientMeta, ...extra } }, { token: jwt(rsa.signer, claimsFor(idp.issuer, claims)) });
  const records = () => unfold.app.store.actionRecords({ userId: personId, limit: 50 });

  const viewer = await approve(1, {}, { groups: ['unfold-viewers'] });
  assert.equal(viewer.json.result.isError, true, viewer.text);
  assert.equal(viewer.json.result.content[0].text, 'Your Unfold role is viewer, which cannot change work. Nothing was changed.');
  assert.equal(viewer.json.result.resultType, 'complete', 'a viewer is never asked to confirm');

  const pending = (await approve(2)).json.result;
  assert.equal(pending.resultType, 'input_required');
  const message = pending.inputRequests.confirm_action.params.message;
  assert.match(message, /^Approve Work Item 106 ".*"\? Ploeg queues it for Team delivery/);
  assert.equal(decided.length, 0);
  const unanswered = (await approve(20, { requestState: pending.requestState })).json.result;
  assert.equal(unanswered.resultType, 'input_required', 'a retry without the answer is asked again, as MRTR says, instead of failing');
  assert.equal(unanswered.inputRequests.confirm_action.params.message, message);
  const malformed = (await approve(21, { requestState: pending.requestState, inputResponses: { confirm_action: { confirm: true } } })).json.result;
  assert.equal(malformed.resultType, 'input_required', 'an answer without an action is no answer');
  const closing = (await approve(22)).json.result;
  const cancelled = await approve(23, { inputResponses: { confirm_action: { action: 'cancel' } }, requestState: closing.requestState });
  assert.equal(cancelled.json.result.structuredContent.done, false, cancelled.text);
  assert.match(cancelled.json.result.structuredContent.summary, /^Not done: the confirmation was closed without an answer, so nothing was changed\. If your client never showed it to you, do it in Unfold: http.*#work\/106$/);
  assert.equal(decided.length, 0, 'a client that closes the form unseen, as the VS Code extension does, changes nothing');
  const accepted = { inputResponses: { confirm_action: { action: 'accept', content: { confirm: true } } }, requestState: pending.requestState };
  const done = await approve(3, accepted);
  assert.equal(done.json.result.structuredContent.done, true, done.text);
  const [record] = records();
  assert.deepEqual({ action: record.action, channel: record.channel, outcome: record.outcome, target: record.target }, { action: 'POST /api/ploeg/work-items/:id/approve', channel: 'mcp:Claude Code 2.1.296', outcome: 'done', target: { kind: 'work-item', id: '106' } });
  assert.ok(record.confirmation?.endsWith(`:${createHash('sha256').update(message).digest('hex')}`), String(record.confirmation));
  assert.deepEqual(decided, [{ path: '/api/v1/operator/work-items/106/approve', via: 'mcp:Claude Code 2.1.296', confirmation: record.confirmation, actor: personId }]);
  const replayed = await approve(4, accepted);
  assert.match(replayed.json.result.content[0].text, /already used\. Nothing was changed/);
  assert.equal(decided.length, 1, 'a sealed confirmation acts at most once');
  assert.equal(records().length, 1);
});

async function startingOverHttps(t: TestContext) {
  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  t.after(() => idp.close());
  const env = `UNFOLD_MCP_PLOEG_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  t.after(() => { delete process.env[env]; });
  const admitted: { body: Record<string, unknown>; actor: unknown; via: unknown; confirmation: unknown }[] = [];
  const example = ploegDemo.details['106'];
  const item = { ...example.item, id: '109', team: 'delivery', state: 'queued' as string, title: 'Round half up' };
  const ploeg = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const path = new URL(req.url!, 'http://fixture.invalid').pathname.replace('/api/v1/operator/', '');
    const send = (status: number, payload: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...payload }));
    if (path === 'teams') return send(200, { teams: ploegDemo.teams });
    if (path === 'connections') return send(200, { generatedAt: '2026-12-25T10:00:00Z', checkedAt: null, eventWindowDays: 30, repositories: [{ key: 'order-service', label: 'order-service', forge: 'forgejo', owner: 'example', repo: 'order-service', baseBranch: 'main', readiness: 'ready', reason: '', lastForgeEventAt: null, boards: [] }], boards: [] });
    if (path === 'work-items' && req.method === 'POST') {
      admitted.push({ body: JSON.parse(Buffer.concat(chunks).toString('utf8')), actor: req.headers['x-ploeg-actor'], via: req.headers['x-ploeg-via'], confirmation: req.headers['x-ploeg-confirmation'] });
      return send(201, { workItem: { id: '109', team: 'delivery', state: 'queued', shiftId: null, budgetUsd: 3, poolUsd: null }, created: true, replayed: false });
    }
    return path === 'work-items/109' ? send(200, { ...example, item, shifts: [], runs: [], checkpoints: [], events: [] }) : send(404, { error: { code: 'not_found', message: 'no' } });
  });
  ploeg.listen(0, '127.0.0.1');
  await once(ploeg, 'listening');
  t.after(() => new Promise<void>(done => ploeg.close(() => done())));
  const personId = subjectUserId(browserIssuer, 'person-sub');
  const unfold = await application('live', config => {
    config.baseUrl = undefined;
    (config.auth as any).oidc = { issuer: browserIssuer, clientId: 'unfold', scopes: ['openid'], displayName: 'Authentik', roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } };
    config.mcp = settingsFor(idp.issuer);
    config.flags = { document: { flags: { 'mcp.tasks': { defaultVariant: 'on' } } }, unknown: [] };
    config.ploeg = { url: `http://127.0.0.1:${(ploeg.address() as { port: number }).port}`, tokenEnv: env, userTeams: { [personId]: ['delivery'] } };
  });
  t.after(() => unfold.close());
  const person = { id: personId, name: 'Robin', role: 'operator' as const };
  unfold.app.store.addUser({ ...person, passwordHash: '' });
  const cookie = new Auth(unfold.app.store, unfold.config).issue(person).cookie.split(';')[0];
  const { project } = (await request(unfold.url, '/api/client-projects', { method: 'POST', cookie, body: { name: 'Checkout', brief: 'Amounts are cents.', targets: ['order-service'], team: 'delivery', budgetUsd: 3 } })).body;

  const clientMeta = { ...meta({ elicitation: {}, extensions: { 'io.modelcontextprotocol/tasks': {} } }), 'io.modelcontextprotocol/clientInfo': { name: 'Claude', version: '1.0' } };
  const start = (id: number, extra: Record<string, unknown> = {}, input: Record<string, unknown> = {}) => post(unfold.url, { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'unfold_start_work', arguments: { project: 'Checkout', title: 'Round half up', brief: 'Make totals round half up.', ...input }, _meta: clientMeta, ...extra } }, { token: jwt(rsa.signer, claimsFor(idp.issuer)) });
  const follow = (taskId: string, subject = 'person-sub') => post(unfold.url, { jsonrpc: '2.0', id: 9, method: 'tasks/get', params: { taskId, _meta: clientMeta } }, { token: jwt(rsa.signer, claimsFor(idp.issuer, { sub: subject })) });
  return { unfold, personId, cookie, project, admitted, item, clientMeta, start, follow };
}

test('work started from a project over HTTPS is the person\'s, carries what the project gives, and tells the client how it ended', async t => {
  const { unfold, personId, cookie, project, admitted, item, start, follow } = await startingOverHttps(t);
  const pending = (await start(1)).json.result;
  assert.equal(admitted.length, 0);
  const created = (await start(2, { inputResponses: { confirm_action: { action: 'accept', content: { confirm: true } } }, requestState: pending.requestState })).json.result;
  assert.equal(created.resultType, 'task', JSON.stringify(created));
  assert.match(created.statusMessage, /^Started Work Item 109 "Round half up" in example\/order-service with Team delivery; it is queued\. Follow it in Unfold: .*#work\/109$/);
  const [record] = unfold.app.store.actionRecords({ userId: personId, limit: 1 });
  assert.deepEqual([record.action, record.channel, record.outcome], ['POST /api/ploeg/work-items', 'mcp:Claude 1.0', 'done']);
  assert.ok(record.confirmation?.endsWith(`:${createHash('sha256').update(pending.inputRequests.confirm_action.params.message).digest('hex')}`));
  assert.deepEqual({ ...admitted[0], body: { ...admitted[0].body, requestId: undefined } }, { body: { requestId: undefined, team: 'delivery', target: 'order-service', title: 'Round half up', description: 'Make totals round half up.\n\n## Project: Checkout\n\nAmounts are cents.\n\nThis section comes from the project in Unfold and goes with all work started there. Where it and the task above disagree, follow the task.', budgetUsd: 3 }, actor: personId, via: 'mcp:Claude 1.0', confirmation: record.confirmation });
  const shown = (await request(unfold.url, `/api/client-projects/${project.id}`, { cookie })).body;
  assert.deepEqual(shown.work.map((entry: any) => [entry.id, entry.startedBy]), [['109', 'Robin, through Claude']]);

  assert.equal((await follow(created.taskId)).json.result.status, 'working');
  unfold.app.store.addUser({ id: subjectUserId(browserIssuer, 'other-sub'), name: 'Kim', role: 'operator', passwordHash: '' });
  assert.equal((await follow(created.taskId, 'other-sub')).json.error.code, -32602, 'a task id is worth nothing to someone else');
  item.state = 'withdrawn';
  const later = new Date(Date.now() + 60_000);
  t.mock.timers.enable({ apis: ['Date'], now: later });
  const ended = (await follow(created.taskId)).json.result;
  assert.equal(ended.status, 'completed', JSON.stringify(ended));
  assert.match(ended.result.structuredContent.summary, /^Work Item 109, started for Team delivery, was withdrawn, so nothing more runs/);
  assert.equal(ended.result.isError, true);
});

test('under a permission the person gave in the browser, a client that cannot ask starts work, and the record names what they agreed to', async t => {
  const { unfold, personId, cookie, project, admitted, clientMeta, start } = await startingOverHttps(t);
  const { elicitation: _unable, ...able } = clientMeta['io.modelcontextprotocol/clientCapabilities'] as Record<string, unknown>;
  const cannotAsk = { _meta: { ...clientMeta, 'io.modelcontextprotocol/clientCapabilities': able } };
  const page = `/api/client-projects/${project.id}`;
  const prepared = (await start(1, cannotAsk)).json.result;
  assert.equal(prepared.structuredContent?.done, false, JSON.stringify(prepared));
  assert.match(prepared.structuredContent.link, /\/#start\/ps-[0-9a-f]{12}$/);
  assert.ok(prepared.content[0].text.includes(`choose Start without asking on ${resource.replace('/mcp', '')}/#projects/${project.id}/settings`), prepared.content[0].text);
  assert.equal(admitted.length, 0, 'nothing reaches Ploeg before the person presses Start work');

  const { offer } = (await request(unfold.url, `${page}/start-permissions`, { cookie })).body;
  const limits = { perDay: 1, budgetUsd: 2, until: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) };
  const statement = startPermissionText({ ...offer, ...limits });
  const given = await request(unfold.url, `${page}/start-permissions`, { method: 'POST', cookie, body: { ...limits, statement } });
  assert.equal(given.status, 201, JSON.stringify(given.body));
  const [permission] = given.body.permissions;
  assert.equal(unfold.app.store.actionRecords({ userId: personId, limit: 1 })[0].inputs.statement, statement, 'the record holds the text the person agreed to');

  const started = (await start(2, cannotAsk)).json.result;
  assert.equal(started.resultType, 'task', JSON.stringify(started));
  const confirmation = `${permission.id}:${createHash('sha256').update(statement).digest('hex')}`;
  const [record] = unfold.app.store.actionRecords({ userId: personId, limit: 1 });
  assert.deepEqual([record.action, record.channel, record.outcome, record.confirmation], ['POST /api/ploeg/work-items', 'mcp:Claude 1.0', 'done', confirmation]);
  assert.deepEqual([admitted[0].actor, admitted[0].via, admitted[0].confirmation, admitted[0].body.budgetUsd], [personId, 'mcp:Claude 1.0', confirmation, 2]);

  const next = (await start(3, {}, { title: 'Round half down' })).json.result;
  assert.match(next.inputRequests.confirm_action.params.message, /^Start "Round half down" in example\/order-service/, 'after the last start of the day the person is asked again');
  assert.equal(admitted.length, 1);
  const shown = (await request(unfold.url, page, { cookie })).body.permissions;
  assert.deepEqual(shown.map((entry: any) => [entry.person, entry.startedToday, entry.perDay]), [['Robin', 1, 1]]);

  assert.deepEqual((await request(unfold.url, `${page}/start-permissions/${permission.id}`, { method: 'DELETE', cookie })).body.permissions, []);
  assert.equal((await start(4, cannotAsk)).json.result.structuredContent.done, false);
  assert.equal(admitted.length, 1);
});

test('an action through unfold-mcp over HTTPS proves the person to Ploeg with a token exchanged from that request\'s access token', async t => {
  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  t.after(() => idp.close());
  const ploegEnv = `UNFOLD_MCP_PLOEG_${randomBytes(6).toString('hex').toUpperCase()}`;
  const exchangeEnv = `UNFOLD_MCP_EXCHANGE_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[ploegEnv] = randomBytes(24).toString('hex');
  process.env[exchangeEnv] = randomBytes(24).toString('hex');
  t.after(() => { delete process.env[ploegEnv]; delete process.env[exchangeEnv]; });
  const exchanged: Record<string, string>[] = [];
  const issuedFor = (sub: string) => { const now = Math.floor(Date.now() / 1000); return jwt(rsa.signer, { iss: 'https://sso.example.test/', sub, aud: 'ploeg-for-unfold', azp: 'ploeg-for-unfold', iat: now, exp: now + 300 }); };
  const exchange = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    exchanged.push(Object.fromEntries(new URLSearchParams(body)));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ access_token: issuedFor('person-sub'), token_type: 'Bearer', expires_in: 300 }));
  });
  exchange.listen(0, '127.0.0.1');
  await once(exchange, 'listening');
  t.after(() => new Promise<void>(done => exchange.close(() => done())));
  const posted: { method: string; personToken: unknown }[] = [];
  const ploeg = createServer((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    const send = (status: number, payload: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...payload }));
    posted.push({ method: req.method!, personToken: req.headers['x-ploeg-person-token'] });
    if (url.pathname.endsWith('/teams')) return send(200, { teams: ploegDemo.teams });
    if (req.method === 'POST' && url.pathname.endsWith('/work-items/106/approve')) return send(200, { decision: { workItemId: '106', team: 'delivery', state: 'queued' } });
    const detail = ploegDemo.details[url.pathname.split('/').at(-1)!];
    return detail ? send(200, detail) : send(404, { error: { code: 'not_found', message: 'no' } });
  });
  ploeg.listen(0, '127.0.0.1');
  await once(ploeg, 'listening');
  t.after(() => new Promise<void>(done => ploeg.close(() => done())));
  const personId = subjectUserId(browserIssuer, 'person-sub');
  const unfold = await application('live', config => {
    config.baseUrl = undefined;
    (config.auth as any).oidc = { issuer: browserIssuer, clientId: 'unfold', scopes: ['openid'], displayName: 'Authentik', roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } };
    config.mcp = settingsFor(idp.issuer);
    config.ploeg = { url: `http://127.0.0.1:${(ploeg.address() as { port: number }).port}`, tokenEnv: ploegEnv, userTeams: { [personId]: ['delivery'] }, personTokens: { tokenUrl: `http://127.0.0.1:${(exchange.address() as { port: number }).port}/application/o/token/`, clientId: 'unfold-exchange', clientSecretEnv: exchangeEnv, audience: 'ploeg-for-unfold' } };
  });
  t.after(() => unfold.close());
  unfold.app.store.addUser({ id: personId, name: 'person@example.com', role: 'operator', passwordHash: '' });
  const clientMeta = { ...meta({ elicitation: {} }), 'io.modelcontextprotocol/clientInfo': { name: 'Claude Code', version: '2.1.296' } };
  const access = jwt(rsa.signer, claimsFor(idp.issuer));
  const approve = (id: number, extra: Record<string, unknown> = {}) => post(unfold.url, { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'unfold_approve_work', arguments: { id: '106' }, _meta: clientMeta, ...extra } }, { token: access });
  const pending = await approve(1);
  assert.equal(pending.json.result.resultType, 'input_required', pending.text);
  assert.equal(exchanged.length, 0, 'asking to confirm changes nothing and exchanges nothing');
  const done = await approve(2, { inputResponses: { confirm_action: { action: 'accept', content: { confirm: true } } }, requestState: pending.json.result.requestState });
  assert.equal(done.json.result.structuredContent.done, true, done.text);
  assert.deepEqual(exchanged.map(form => ({ subject_token: form.subject_token, client_id: form.client_id, audience: form.audience })), [{ subject_token: access, client_id: 'unfold-exchange', audience: 'ploeg-for-unfold' }]);
  const [change] = posted.filter(call => call.method === 'POST');
  assert.ok(typeof change.personToken === 'string' && change.personToken.split('.').length === 3, 'the approval carries the exchanged person token');
  assert.notEqual(change.personToken, access, 'the caller\'s own token is never forwarded');
  assert.ok(posted.filter(call => call.method === 'GET').every(call => call.personToken === undefined), 'reads carry no person token');
  for (const text of [pending.text, done.text]) assert.ok(!text.includes(String(change.personToken)), 'the person token never reaches the MCP client');
  assert.equal(unfold.app.store.personGrantLogins(personId).length, 0, 'nothing of the request is kept');
});

test('the audience must name the resource (RFC 8707, RFC 9728); client-id is the transition for a provider that puts the client id in aud', async t => {
  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  t.after(() => idp.close());
  const strict = new AccessTokenVerifier(settingsFor(idp.issuer));
  const transition = new AccessTokenVerifier(settingsFor(idp.issuer, { audience: 'client-id' }));
  const with_ = (claims: Record<string, unknown>) => jwt(rsa.signer, claimsFor(idp.issuer, claims));
  assert.equal(await refusal(strict, with_({ aud: resource })), 'accepted');
  assert.equal(await refusal(strict, with_({ aud: ['https://other.example.test/api', resource] })), 'accepted', 'one of several audiences');
  assert.equal(await refusal(strict, with_({ aud: 'HTTPS://UNFOLD.example.test/mcp' })), 'accepted', 'an uppercase scheme and host are the same resource');
  for (const aud of ['unfold-mcp', `${resource}/`, `${resource}#x`, 'https://unfold.example.test/', 'https://unfold.example.test/mcp2', 'https://evil.example.test/mcp', undefined, [42]]) {
    assert.equal(await refusal(strict, with_({ aud })), `the token is meant for another audience; its aud must be ${resource}`, JSON.stringify(aud));
  }
  assert.equal((await strict.verify(with_({}))).audience, 'resource');
  const viaClient = await transition.verify(with_({ aud: 'unfold-mcp' }));
  assert.equal(viaClient.audience, 'client', 'the transition setting accepts the client id in aud, and says so');
  assert.equal((await transition.verify(with_({ aud: [resource, 'unfold-mcp'] }))).audience, 'resource');
  assert.equal(await refusal(transition, with_({ aud: 'unfold' })), 'the token is meant for another audience', 'a token for Unfold\'s browser client is still refused');

  const { unfold, token } = await served(t, { audience: 'client-id' });
  const logged: string[] = [];
  const log = console.log;
  console.log = (line: unknown) => { logged.push(String(line)); };
  try {
    assert.equal((await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: token({ aud: 'unfold-mcp' }) })).status, 200);
    assert.equal((await post(unfold.url, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, { token: token() })).status, 200);
  } finally { console.log = log; }
  const requests = logged.filter(line => line.includes('"mcp.request"')).map(line => JSON.parse(line));
  assert.deepEqual(requests.map(entry => entry.audience ?? 'resource'), ['client', 'resource'], 'a request that relied on the transition is visible in the log');
});

test('the issuer is compared as an exact string: no case folding, port, slash or percent-encoding normalization', async t => {
  const { unfold, idp, token } = await served(t);
  const port = new URL(idp.issuer).port;
  for (const iss of [idp.issuer.toUpperCase(), idp.issuer.replace('http://', 'HTTP://'), idp.issuer.replace('/application/', '/%61pplication/'), `${idp.issuer}/`, idp.issuer.replace(/\/$/, ''), idp.issuer.replace(`:${port}`, `:0${port}`)]) {
    const answer = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: token({ iss }) });
    assert.equal(answer.status, 401, iss);
    assert.match(answer.headers.get('www-authenticate') ?? '', /error_description="the token was issued by another issuer"/, iss);
  }
  const metadata = await (await fetch(`${unfold.url}/.well-known/oauth-protected-resource/mcp`)).json();
  assert.deepEqual(metadata.authorization_servers, [idp.issuer], 'clients record exactly this issuer to compare the authorization response\'s iss against');
});

test('a client that signs in with a Client ID Metadata Document URL is accepted by its URL, or as any client when none are listed', async t => {
  const cimd = 'https://client.example.test/oauth/client-metadata.json';
  for (const good of [cimd, 'https://vscode.dev/oauth/client.json']) assert.equal(metadataDocumentClientId(good), true, good);
  for (const bad of ['http://client.example.test/oauth/client.json', 'https://client.example.test', 'https://client.example.test/', 'https://client.example.test/a.json#x', 'https://client.example.test/a.json?x=1', 'https://user:pw@client.example.test/a.json', 'https://client.example.test/a/../b.json', 'https://CLIENT.example.test/a.json']) assert.equal(metadataDocumentClientId(bad), false, bad);
  assert.deepEqual(mcpHttpSettings({ UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/', UNFOLD_MCP_CLIENT_IDS: `unfold-mcp,${cimd}` })?.clientIds, ['unfold-mcp', cimd]);
  assert.throws(() => mcpHttpSettings({ UNFOLD_MCP_RESOURCE: resource, UNFOLD_MCP_ISSUER: 'https://sso.example.test/', UNFOLD_MCP_CLIENT_IDS: 'http://client.example.test/a.json' }), /client ids or Client ID Metadata Document URLs/);

  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  t.after(() => idp.close());
  const listed = new AccessTokenVerifier(settingsFor(idp.issuer, { clientIds: [cimd] }));
  const open = new AccessTokenVerifier(settingsFor(idp.issuer, { clientIds: [] }));
  const issuedTo = (claims: Record<string, unknown>) => jwt(rsa.signer, claimsFor(idp.issuer, { azp: undefined, ...claims }));
  assert.equal((await listed.verify(issuedTo({ client_id: cimd }))).client, cimd, 'RFC 9068 names the client in client_id');
  assert.equal((await listed.verify(issuedTo({ azp: cimd }))).client, cimd);
  assert.equal(await refusal(listed, issuedTo({ client_id: 'https://other.example.test/client.json' })), 'the token was issued to a client this server does not accept');
  assert.equal((await open.verify(issuedTo({ client_id: 'https://other.example.test/client.json' }))).client, 'https://other.example.test/client.json', 'with no list, any client the issuer gave a token for this resource');
  assert.equal(await refusal(open, issuedTo({ aud: 'https://other.example.test/client.json', client_id: 'https://other.example.test/client.json' })), `the token is meant for another audience; its aud must be ${resource}`, 'an open client list never opens the audience');
  assert.equal(await refusal(open, issuedTo({ scope: undefined })), 'the token has no azp, client_id or scope; an ID token is not an access token');
});

test('ping belongs to the 2025 revisions: a 2025-11-25 client pings, a 2026-07-28 request for ping is an unknown method', async t => {
  const { unfold, token } = await served(t);
  const legacy = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'ping' }, { token: token(), version: '2025-11-25' });
  assert.equal(legacy.status, 200);
  assert.deepEqual(legacy.json.result, {});
  const modern = await post(unfold.url, { jsonrpc: '2.0', id: 2, method: 'ping' }, { token: token() });
  assert.equal(modern.status, 404);
  assert.equal(modern.json.error.code, -32601);
  const both = await post(unfold.url, { jsonrpc: '2.0', id: 3, method: 'tools/list' }, { token: token(), headers: { 'mcp-session-id': 'stale-session' } });
  assert.equal(both.status, 200, 'a leftover Mcp-Session-Id is ignored');
  assert.equal(both.headers.get('mcp-session-id'), null);
  assert.equal((await post(unfold.url, {}, { token: token(), method: 'DELETE' })).status, 405, 'there is no session to delete');
});

test('over HTTP, unfold-mcp offers its prompts, and with no Ploeg to read a completion is empty while the prompt still works', async t => {
  const { unfold, token } = await served(t);
  const discovered = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'server/discover' }, { token: token() });
  assert.deepEqual(discovered.json.result.capabilities.prompts, {});
  assert.deepEqual(discovered.json.result.capabilities.completions, {});
  const init = await post(unfold.url, { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'Visual Studio Code', version: '1.147.0' } } }, { token: token(), version: null });
  assert.deepEqual(init.json.result.capabilities.prompts, { listChanged: false });
  const listed = await post(unfold.url, { jsonrpc: '2.0', id: 3, method: 'prompts/list' }, { token: token() });
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(listed.json.result.prompts.map((prompt: { name: string }) => prompt.name), ['now', 'handoff', 'takeover']);
  const completed = await post(unfold.url, { jsonrpc: '2.0', id: 4, method: 'completion/complete', params: { ref: { type: 'ref/prompt', name: 'takeover' }, argument: { name: 'work_item', value: '' } } }, { token: token() });
  assert.equal(completed.status, 200, completed.text);
  assert.deepEqual(completed.json.result.completion, { values: [], total: 0, hasMore: false });
  const shown = await post(unfold.url, { jsonrpc: '2.0', id: 5, method: 'prompts/get', params: { name: 'takeover', arguments: { work_item: '184' } } }, { token: token() });
  assert.equal(shown.status, 200, shown.text);
  assert.match(shown.json.result.messages[0].content.text, /unfold_take_over tool, with id "184"/);
});

test('over HTTP, MCP Apps reaches only clients that declare it: per request for 2026-07-28, and remembered from initialize for 2025', async t => {
  const { unfold, token } = await served(t);
  const ui = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } };
  const viewOf = (answer: { json: any }) => answer.json.result.tools.find((tool: { name: string }) => tool.name === 'unfold_get_work')._meta?.ui?.resourceUri;

  const discovered = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: meta(ui) } }, { token: token() });
  assert.deepEqual(discovered.json.result.capabilities.extensions, { 'io.modelcontextprotocol/ui': {} });
  assert.equal(viewOf(await post(unfold.url, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: meta(ui) } }, { token: token() })), 'ui://unfold/work-item');
  assert.equal(viewOf(await post(unfold.url, { jsonrpc: '2.0', id: 3, method: 'tools/list' }, { token: token() })), undefined);
  const read = { jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'ui://unfold/work-item', _meta: meta(ui) } };
  const unnamed = await post(unfold.url, read, { token: token() });
  assert.equal(unnamed.status, 400);
  assert.equal(unnamed.json.error.code, -32020, 'resources/read names its URI in Mcp-Name');
  const named = await post(unfold.url, read, { token: token(), headers: { 'mcp-name': 'ui://unfold/work-item' } });
  assert.equal(named.status, 200, named.text);
  assert.equal(named.json.result.contents[0].mimeType, 'text/html;profile=mcp-app');

  const legacy = (id: number, method: string, agent: string, params?: Record<string, unknown>) => post(unfold.url, { jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }, { token: token(), version: '2025-11-25', headers: { 'user-agent': agent } });
  assert.equal(viewOf(await legacy(5, 'tools/list', 'host-a')), undefined, 'nothing is assumed before initialize');
  const init = await legacy(6, 'initialize', 'host-a', { protocolVersion: '2025-11-25', capabilities: ui, clientInfo: { name: 'host-a', version: '1' } });
  assert.deepEqual(init.json.result.capabilities.extensions, { 'io.modelcontextprotocol/ui': {} });
  assert.equal(viewOf(await legacy(7, 'tools/list', 'host-a')), 'ui://unfold/work-item', 'a later stateless request of the same client gets the view');
  assert.deepEqual((await legacy(8, 'resources/list', 'host-a')).json.result.resources.map((resource: { uri: string }) => resource.uri.split(':')[0]), ['unfold', 'ui', 'ui']);
  assert.equal(viewOf(await legacy(9, 'tools/list', 'host-b')), undefined, 'another client of the same person does not');
  await legacy(10, 'initialize', 'host-a', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'host-a', version: '1' } });
  assert.equal(viewOf(await legacy(11, 'tools/list', 'host-a')), undefined, 'initializing without the extension forgets it');
  assert.deepEqual((await legacy(12, 'resources/list', 'host-a')).json.result.resources.map((resource: { uri: string }) => resource.uri), ['unfold://now'], 'the card resources go with the extension; the context resource stays');
});

test('over HTTP, the Tasks extension follows the person\'s mcp.tasks flag, and a task request must name its task in Mcp-Name', async t => {
  const tasks = { extensions: { 'io.modelcontextprotocol/tasks': {} } };
  const off = await served(t);
  const hidden = await post(off.unfold.url, { jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: meta(tasks) } }, { token: off.token() });
  assert.equal(hidden.json.result.capabilities.extensions, undefined, 'off by default');
  const unserved = await post(off.unfold.url, { jsonrpc: '2.0', id: 2, method: 'tasks/get', params: { taskId: 'abc', _meta: meta(tasks) } }, { token: off.token() });
  assert.equal(unserved.status, 404);
  assert.equal(unserved.json.error.code, -32601);

  const on = await served(t, {}, config => { config.flags = { document: { flags: { 'mcp.tasks': { defaultVariant: 'on' } } }, unknown: [] }; });
  const shown = await post(on.unfold.url, { jsonrpc: '2.0', id: 3, method: 'server/discover', params: { _meta: meta(tasks) } }, { token: on.token() });
  assert.deepEqual(shown.json.result.capabilities.extensions, { 'io.modelcontextprotocol/tasks': {} });
  const unknown = await post(on.unfold.url, { jsonrpc: '2.0', id: 4, method: 'tasks/get', params: { taskId: 'abc', _meta: meta(tasks) } }, { token: on.token(), headers: { 'mcp-name': 'abc' } });
  assert.equal(unknown.status, 400);
  assert.equal(unknown.json.error.code, -32602);
  assert.ok(on.unfold.app.store.getSecret('mcp:task-keys'), 'the key ring lives in Unfold\'s encrypted state');
  const mismatched = await post(on.unfold.url, { jsonrpc: '2.0', id: 5, method: 'tasks/cancel', params: { taskId: 'abc', _meta: meta(tasks) } }, { token: on.token(), headers: { 'mcp-name': 'other' } });
  assert.equal(mismatched.json.error.code, -32020);
  const undeclared = await post(on.unfold.url, { jsonrpc: '2.0', id: 6, method: 'tasks/get', params: { taskId: 'abc', _meta: meta() } }, { token: on.token() });
  assert.equal(undeclared.json.error.code, -32021);
  assert.deepEqual(undeclared.json.error.data, { requiredCapabilities: { extensions: { 'io.modelcontextprotocol/tasks': {} } } });
});

test('over HTTP, a 2025-11-25 client\'s core tasks are remembered from initialize and follow the person\'s mcp.tasks flag', async t => {
  const declared = { elicitation: { form: {} }, tasks: { list: {}, cancel: {}, requests: { elicitation: { create: {} } } } };
  const handOffOf = (answer: { json: any }) => answer.json.result.tools.find((tool: { name: string }) => tool.name === 'unfold_hand_off');
  const on = await served(t, {}, config => { config.flags = { document: { flags: { 'mcp.tasks': { defaultVariant: 'on' } } }, unknown: [] }; });
  const legacy = (id: number, method: string, agent: string, params?: Record<string, unknown>) => post(on.unfold.url, { jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }, { token: on.token(), version: '2025-11-25', headers: { 'user-agent': agent } });
  assert.equal(handOffOf(await legacy(1, 'tools/list', 'vscode')).execution, undefined, 'nothing is assumed before initialize');
  const init = await legacy(2, 'initialize', 'vscode', { protocolVersion: '2025-11-25', capabilities: declared, clientInfo: { name: 'Visual Studio Code', version: '1.147.0' } });
  assert.deepEqual(init.json.result.capabilities.tasks, { cancel: {}, requests: { tools: { call: {} } } });
  assert.deepEqual(handOffOf(await legacy(3, 'tools/list', 'vscode')).execution, { taskSupport: 'optional' }, 'a later stateless request of the same client');
  const unknown = await legacy(4, 'tasks/get', 'vscode', { taskId: 'abc' });
  assert.equal(unknown.status, 200);
  assert.equal(unknown.json.error.code, -32602);
  assert.equal((await legacy(5, 'tasks/get', 'other-client', { taskId: 'abc' })).json.error.code, -32601, 'another client of the same person declared nothing');

  const off = await served(t);
  const offInit = await post(off.unfold.url, { jsonrpc: '2.0', id: 6, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: declared, clientInfo: { name: 'Visual Studio Code', version: '1.147.0' } } }, { token: off.token(), version: '2025-11-25', headers: { 'user-agent': 'vscode' } });
  assert.equal(offInit.json.result.capabilities.tasks, undefined, 'off by default');
  assert.equal((await post(off.unfold.url, { jsonrpc: '2.0', id: 7, method: 'tasks/get', params: { taskId: 'abc' } }, { token: off.token(), version: '2025-11-25', headers: { 'user-agent': 'vscode' } })).json.error.code, -32601);
});

async function streamedCall(url: string, message: Record<string, any>, access: string, agent: string) {
  const controller = new AbortController();
  const response = await fetch(`${url}/mcp`, { method: 'POST', signal: controller.signal, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${access}`, 'mcp-protocol-version': '2025-11-25', 'user-agent': agent }, body: JSON.stringify(message) });
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  const next = async (): Promise<any> => {
    for (;;) {
      const at = buffered.indexOf('\n\n');
      if (at >= 0) {
        const event = buffered.slice(0, at);
        buffered = buffered.slice(at + 2);
        const data = event.split('\n').filter(line => line.startsWith('data: ')).map(line => line.slice(6)).join('\n');
        if (data) return JSON.parse(data);
        continue;
      }
      const { value, done } = await reader.read();
      if (done) return undefined;
      buffered += decoder.decode(value, { stream: true });
    }
  };
  return { status: response.status, contentType: response.headers.get('content-type'), next, abort: () => controller.abort() };
}

async function confirmationFixture(t: TestContext) {
  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  t.after(() => idp.close());
  const env = `UNFOLD_MCP_PLOEG_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  t.after(() => { delete process.env[env]; });
  const decided: { confirmation: unknown; actor: unknown }[] = [];
  const ploeg = createServer((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    const send = (status: number, payload: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...payload }));
    if (url.pathname.endsWith('/teams')) return send(200, { teams: ploegDemo.teams });
    if (req.method === 'POST' && url.pathname.endsWith('/work-items/106/approve')) {
      decided.push({ confirmation: req.headers['x-ploeg-confirmation'], actor: req.headers['x-ploeg-actor'] });
      return send(200, { decision: { workItemId: '106', team: 'delivery', state: 'queued' } });
    }
    const detail = ploegDemo.details[url.pathname.split('/').at(-1)!];
    return detail ? send(200, detail) : send(404, { error: { code: 'not_found', message: 'no' } });
  });
  ploeg.listen(0, '127.0.0.1');
  await once(ploeg, 'listening');
  t.after(() => new Promise<void>(done => { ploeg.closeAllConnections(); ploeg.close(() => done()); }));
  const personId = subjectUserId(browserIssuer, 'person-sub');
  const otherId = subjectUserId(browserIssuer, 'other-sub');
  const configure = (config: AppConfig) => {
    config.baseUrl = undefined;
    (config.auth as any).oidc = { issuer: browserIssuer, clientId: 'unfold', scopes: ['openid'], displayName: 'Authentik', roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } };
    config.mcp = settingsFor(idp.issuer);
    config.ploeg = { url: `http://127.0.0.1:${(ploeg.address() as { port: number }).port}`, tokenEnv: env, userTeams: { [personId]: ['delivery'], [otherId]: ['delivery'] } };
  };
  const unfold = await application('live', configure);
  t.after(() => unfold.close());
  const addPeople = () => {
    if (!unfold.app.store.getUser(personId)) unfold.app.store.addUser({ id: personId, name: 'person@example.com', role: 'operator', passwordHash: '' });
    if (!unfold.app.store.getUser(otherId)) unfold.app.store.addUser({ id: otherId, name: 'other@example.com', role: 'operator', passwordHash: '' });
  };
  addPeople();
  const access = (claims: Record<string, unknown> = {}) => jwt(rsa.signer, claimsFor(idp.issuer, claims));
  return { unfold, configure, decided, addPeople, access, personId };
}

test('MCP gateway keeps a streamed confirmation with its replica and accepts exactly one matching answer', {
  skip: process.env.UNFOLD_TEST_POSTGRES !== '1' || !process.env.UNFOLD_TEST_ENVOY_IMAGE,
  timeout: 45000
}, async t => {
  assert.ok(process.env.PGHOST?.startsWith('/'));
  assert.equal(process.env.PGDATABASE, 'mcp_gateway');
  process.env.UNFOLD_STORAGE = 'postgres';
  process.env.UNFOLD_STORE_KEY = randomBytes(32).toString('base64');
  process.env.UNFOLD_POSTGRES_BOOTSTRAP = 'empty';
  const { unfold, configure, decided, access } = await confirmationFixture(t);
  delete process.env.UNFOLD_POSTGRES_BOOTSTRAP;
  const ports = [Number(new URL(unfold.url).port)];
  for (let i = 0; i < 2; i++) {
    const replica = await application('live', configure);
    t.after(() => replica.close());
    ports.push(Number(new URL(replica.url).port));
  }
  const proxy = await gateway(ports, { mcp: true });
  t.after(() => proxy.close());
  const agent = 'MCP gateway test';
  const token = access();
  const version = '2025-11-25';
  const headers = { 'user-agent': agent };
  const start = await post(proxy.origin, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {
    protocolVersion: version, capabilities: { elicitation: { form: {} } }, clientInfo: { name: agent, version: '1' }
  } }, { token, version: null, headers });
  assert.equal(start.status, 200);
  const owner = member(start);
  assert.ok(ports.includes(owner));
  for (let id = 3; id <= 8; id++) {
    const list = await post(proxy.origin, { jsonrpc: '2.0', id, method: 'tools/list' }, { token, version, headers });
    assert.equal(list.status, 200);
    assert.equal(member(list), owner);
  }
  const pending = await streamedCall(proxy.origin, { jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'unfold_approve_work', arguments: { id: '106' } }
  }, token, agent);
  t.after(() => pending.abort());
  assert.match(pending.contentType ?? '', /^text\/event-stream/);
  const question = await pending.next();
  assert.equal(question.method, 'elicitation/create');
  const reply = (bearer: string) => post(proxy.origin, { jsonrpc: '2.0', id: question.id,
    result: { action: 'accept', content: { confirm: true } }
  }, { token: bearer, version, headers });
  const other = access({ sub: 'other-sub', email: 'other@example.com' });
  assert.equal((await reply(other)).status, 400);
  assert.equal(decided.length, 0);
  const accepted = await reply(token);
  assert.equal(member(accepted), owner);
  assert.equal(accepted.status, 202);
  assert.equal((await pending.next()).result.structuredContent.done, true);
  assert.equal(await pending.next(), undefined);
  assert.equal((await reply(token)).status, 400);
  assert.equal(decided.length, 1);
  console.log(JSON.stringify({ event: 'mcp.gateway.verified', replicas: ports.length, actions: decided.length }));
});

test('a 2025-11-25 client that declared elicitation confirms an action on a stream of its tools/call, and acts once only after it accepts', async t => {
  const { unfold, decided, addPeople, access, personId } = await confirmationFixture(t);
  const other = () => access({ sub: 'other-sub', email: 'other@example.com' });
  const agent = 'Code/1.147.0 (vscode)';
  const initialize = (capabilities: Record<string, unknown>) => post(unfold.url, { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities, clientInfo: { name: 'Visual Studio Code', version: '1.147.0' } } }, { token: access(), version: null, headers: { 'user-agent': agent } });
  const approve = (id: number, token = access()) => streamedCall(unfold.url, { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'unfold_approve_work', arguments: { id: '106' } } }, token, agent);
  const reply = (id: unknown, result: Record<string, unknown>, token = access()) => post(unfold.url, { jsonrpc: '2.0', id, result }, { token, version: '2025-11-25', headers: { 'user-agent': agent } });
  const records = () => unfold.app.store.actionRecords({ userId: personId, limit: 50 });

  const undeclared = await post(unfold.url, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'unfold_approve_work', arguments: { id: '106' } } }, { token: access(), version: '2025-11-25', headers: { 'user-agent': agent } });
  assert.match(undeclared.json.result.content[0].text, /^This client cannot ask you to confirm, so nothing was changed\. Do it in Unfold instead: http.*#work\/106$/, 'nothing is assumed before initialize');
  await initialize({ elicitation: { form: {}, url: {} } });
  const listed = await post(unfold.url, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, { token: access(), version: '2025-11-25', headers: { 'user-agent': agent } });
  assert.match(listed.headers.get('content-type') ?? '', /^application\/json/, 'every other method stays plain JSON');
  const reading = await post(unfold.url, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'unfold_linked_sessions', arguments: {} } }, { token: access(), version: '2025-11-25', headers: { 'user-agent': agent } });
  assert.match(reading.headers.get('content-type') ?? '', /^application\/json/, 'a tool that confirms nothing stays plain JSON');
  const jsonOnly = await post(unfold.url, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'unfold_approve_work', arguments: { id: '106' } } }, { token: access(), version: '2025-11-25', headers: { 'user-agent': agent, accept: 'application/json' } });
  assert.match(jsonOnly.json.result.content[0].text, /cannot ask you to confirm/, 'a request that does not accept a stream is refused as before');

  const declining = await approve(5);
  assert.equal(declining.status, 200);
  assert.match(declining.contentType ?? '', /^text\/event-stream/);
  const asked = await declining.next();
  assert.equal(asked.method, 'elicitation/create');
  assert.match(asked.id, /^unfold-[A-Za-z0-9_-]{24}$/);
  assert.match(asked.params.message, /^Approve Work Item 106 ".*"\? Ploeg queues it for Team delivery/);
  assert.deepEqual(asked.params.requestedSchema.required, ['confirm']);
  assert.equal((await reply(asked.id, { action: 'accept', content: { confirm: true } }, other())).status, 400, 'another person cannot answer it');
  assert.equal((await reply(asked.id, { action: 'decline' })).status, 202);
  const declined = await declining.next();
  assert.equal(declined.id, 5);
  assert.equal(declined.result.structuredContent.done, false);
  assert.equal(await declining.next(), undefined, 'the stream closes with the result');
  assert.equal((await reply(asked.id, { action: 'accept', content: { confirm: true } })).status, 400, 'an answer is used at most once');

  const dismissing = await approve(6);
  const dismissed = await dismissing.next();
  assert.equal((await reply(dismissed.id, { action: 'cancel' })).status, 202);
  assert.match((await dismissing.next()).result.structuredContent.summary, /^Not done: the confirmation was closed without an answer, so nothing was changed\. If your client never showed it to you, do it in Unfold: http.*#work\/106$/);
  assert.equal(decided.length, 0, 'a declined or dismissed confirmation changes nothing');
  assert.equal(records().length, 0);

  const accepting = await approve(7);
  const confirming = await accepting.next();
  assert.equal(decided.length, 0, 'asking changes nothing');
  assert.equal((await reply(confirming.id, { action: 'accept', content: { confirm: true } })).status, 202);
  const done = await accepting.next();
  assert.equal(done.id, 7);
  assert.equal(done.result.structuredContent.done, true, JSON.stringify(done));
  assert.equal(decided.length, 1);
  const [record] = records();
  assert.equal(record.action, 'POST /api/ploeg/work-items/:id/approve');
  assert.ok(record.confirmation?.endsWith(`:${createHash('sha256').update(confirming.params.message).digest('hex')}`), String(record.confirmation));
  assert.deepEqual(decided, [{ confirmation: record.confirmation, actor: personId }]);
  assert.equal((await reply(confirming.id, { action: 'accept', content: { confirm: true } })).status, 400, 'a repeated answer is refused and applies nothing');
  assert.equal(decided.length, 1);

  const closing = await approve(8);
  const abandoned = await closing.next();
  closing.abort();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await reply(abandoned.id, { action: 'accept', content: { confirm: true } })).status, 400, 'once the stream is gone, its answer is refused');

  const restarting = await approve(9);
  const beforeRestart = await restarting.next();
  await unfold.restart();
  addPeople();
  const shutDown = await restarting.next();
  assert.equal(shutDown.id, 9);
  assert.match(shutDown.result.content[0].text, /^The confirmation did not come back, so nothing was changed\. Do it in Unfold instead: /, 'shutting down ends the waiting call without acting');
  assert.equal((await reply(beforeRestart.id, { action: 'accept', content: { confirm: true } })).status, 400, 'a restarted process refuses an answer to a question it did not ask');
  await initialize({ elicitation: {} });
  const expiring = await approve(10, access({ exp: Math.floor(Date.now() / 1000) + 7 }));
  const unanswered = await expiring.next();
  assert.equal(unanswered.method, 'elicitation/create', 'after a restart the person is asked again');
  const timedOut = await expiring.next();
  assert.equal(timedOut.id, 10);
  assert.equal(timedOut.result.isError, true);
  assert.match(timedOut.result.content[0].text, /^The confirmation did not come back, so nothing was changed\. Do it in Unfold instead: http.*#work\/106$/, 'the wait never outlives the access token, and the refusal names the Unfold page');
  assert.equal((await reply(unanswered.id, { action: 'accept', content: { confirm: true } })).status, 400);
  assert.equal(decided.length, 1, 'nothing timed out, closed or restarted was ever applied');
});

test('unfold_ask over a 2025-11-25 stream shows what it may spend before any model is called', async t => {
  const rsa = rsaSigner();
  const idp = await identityProvider([{ publicKey: rsa.publicKey, kid: 'rsa-1' }]);
  t.after(() => idp.close());
  const env = `UNFOLD_MCP_PLOEG_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  t.after(() => { delete process.env[env]; });
  const allowance = { purpose: 'ask', scopeKind: 'team', scopeId: 'delivery', periodStart: '2026-10-01T00:00:00Z', resetAt: '2026-11-01T00:00:00Z', limitUsd: 2, settledUsd: 0, heldUsd: 0, remainingUsd: 1.97, askCount: 0, askBudgetUsd: 0.02, asksEnabled: true };
  const admitted: unknown[] = [];
  const completions: unknown[] = [];
  const listen = async (handler: Parameters<typeof createServer>[1]) => { const server = createServer(handler); server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); })); return `http://127.0.0.1:${(server.address() as { port: number }).port}`; };
  const ploegUrl = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const data = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    const url = new URL(req.url!, 'http://fixture.invalid');
    const send = (status: number, payload: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...payload }));
    const ask = (askId: string) => ({ askId, runId: '900', workItemId: '101', team: 'delivery', actor: 'x', askedBy: 'x', state: 'finished', budgetUsd: 0.02, questionSha256: 'a'.repeat(64), createdAt: '2026-10-16T10:00:00Z', expiresAt: '2026-10-16T10:02:00Z', finishedAt: null, spend: { costStatus: 'settled', usd: 0.0012, keyState: 'reconciled' } });
    if (url.pathname.endsWith('/teams')) return send(200, { teams: ploegDemo.teams });
    if (url.pathname.endsWith('/operator/allowances')) return send(200, { allowance });
    if (/\/work-items\/101\/asks$/.test(url.pathname) && req.method === 'POST') {
      admitted.push(req.headers['x-ploeg-confirmation']);
      return send(201, { created: true, ask: { ...ask(data.askId), state: 'open' }, credential: { key: 'sk-ask-capped', alias: 'ask-1', models: ['glm-5.3-flash'], budgetUsd: 0.02, expiresAt: '2026-10-16T10:02:00Z' }, allowance });
    }
    const one = /\/work-items\/101\/asks\/([^/]+)(\/finish)?$/.exec(url.pathname);
    if (one) return send(200, { ask: ask(decodeURIComponent(one[1])) });
    const detail = ploegDemo.details[url.pathname.split('/').at(-1)!];
    return detail ? send(200, detail) : send(404, { error: { code: 'not_found', message: 'no' } });
  });
  const gatewayUrl = await listen((_req, res) => { completions.push(1); res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: 'Firefox is not affected.' } }] })); });
  const personId = subjectUserId(browserIssuer, 'person-sub');
  const unfold = await application('live', config => {
    config.baseUrl = undefined;
    (config.auth as any).oidc = { issuer: browserIssuer, clientId: 'unfold', scopes: ['openid'], displayName: 'Authentik', roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } };
    config.mcp = settingsFor(idp.issuer);
    config.ploeg = { url: ploegUrl, tokenEnv: env, userTeams: { [personId]: ['delivery'] } };
    config.litellm = { baseUrl: gatewayUrl, adminUrl: gatewayUrl };
  });
  t.after(() => unfold.close());
  unfold.app.store.addUser({ id: personId, name: 'person@example.com', role: 'operator', passwordHash: '' });
  const access = jwt(rsa.signer, claimsFor(idp.issuer));
  const agent = 'Code/1.147.0 (vscode)';
  await post(unfold.url, { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: { elicitation: { form: {} } }, clientInfo: { name: 'Visual Studio Code', version: '1.147.0' } } }, { token: access, version: null, headers: { 'user-agent': agent } });
  const ask = (id: number) => streamedCall(unfold.url, { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'unfold_ask', arguments: { id: '101', question: 'Is Firefox affected?', use_model: true } } }, access, agent);
  const reply = (id: unknown, result: Record<string, unknown>) => post(unfold.url, { jsonrpc: '2.0', id, result }, { token: access, version: '2025-11-25', headers: { 'user-agent': agent } });

  const declining = await ask(1);
  const shown = await declining.next();
  assert.match(shown.params.message, /^Ask a model about Work Item 101\? One answer spends up to \$0\.02 from the Team's Ask Allowance \(\$1\.97 left until 2026-11-01\)\. Question: Is Firefox affected\?$/);
  assert.deepEqual([admitted.length, completions.length], [0, 0], 'the spend is shown before any model is called');
  await reply(shown.id, { action: 'decline' });
  assert.equal((await declining.next()).result.structuredContent.asked, false);
  assert.deepEqual([admitted.length, completions.length], [0, 0], 'a decline spends nothing');

  const accepting = await ask(2);
  const confirming = await accepting.next();
  await reply(confirming.id, { action: 'accept', content: { confirm: true } });
  const answered = await accepting.next();
  assert.equal(answered.result.structuredContent.asked, true, JSON.stringify(answered));
  assert.equal(admitted.length, 1);
  assert.ok(String(admitted[0]).endsWith(`:${createHash('sha256').update(confirming.params.message).digest('hex')}`));
});
