import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { application } from './api-support.ts';
import { mcpHttpSettings } from '../src/mcp-auth.ts';
import { AutoConnect, GrantRefused } from '../src/mcp-auto-connect.ts';
import { subjectUserId } from '../src/oidc.ts';
import type { User } from '../src/types.ts';

const browserIssuer = 'https://sso.example.test/application/o/unfold/';
const inside = 'https://unfold.example.test/mcp';
const outside = 'https://unfold-mcp.example.test/mcp';
const issuer = 'https://unfold-mcp.example.test';
const client = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const jwtBearer = 'urn:ietf:params:oauth:grant-type:jwt-bearer';
const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });

function assertion(claims: Record<string, unknown>, header: Record<string, unknown> = {}, key = keys.privateKey): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signed = `${part({ alg: 'ES256', typ: 'oauth-id-jag+jwt', kid: 'claude-1', ...header })}.${part(claims)}`;
  return `${signed}.${sign('sha256', Buffer.from(signed), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

function claimsFrom(claudeIssuer: string, extra: Record<string, unknown> = {}, at = Date.now()): Record<string, unknown> {
  const now = Math.floor(at / 1000);
  return { iss: claudeIssuer, sub: 'opaque', email: 'Person@Example.com', aud: [issuer], client_id: client, resource: outside, scope: 'unfold:mcp', iat: now, exp: now + 45, jti: randomUUID(), ...extra };
}

async function claude(t: TestContext): Promise<string> {
  let url = '';
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/issuers/org-1/.well-known/openid-configuration') return res.end(JSON.stringify({ issuer: url, jwks_uri: `${url}/jwks` }));
    if (req.url === '/issuers/org-1/jwks') return res.end(JSON.stringify({ keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'claude-1', use: 'sig' }] }));
    res.statusCode = 404; res.end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>(done => server.close(() => done())));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/issuers/org-1`;
  return url;
}

function ask(url: string, host: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; headers: Record<string, any>; json: any }> {
  return new Promise((resolve, reject) => {
    const sent = httpRequest(url, { method: options.method ?? 'GET', headers: { host, ...(options.body ? { 'content-length': String(Buffer.byteLength(options.body)) } : {}), ...options.headers } }, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, json: text ? JSON.parse(text) : null }));
    });
    sent.on('error', reject);
    sent.end(options.body);
  });
}

async function served(t: TestContext, people?: string[]) {
  const claudeIssuer = await claude(t);
  const unfold = await application('live', config => {
    config.baseUrl = undefined;
    (config.auth as any).oidc = { issuer: browserIssuer, clientId: 'unfold', scopes: ['openid'], displayName: 'Authentik', roleClaim: 'unfold_role', groupsClaim: 'groups', roles: { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'] } };
    config.mcp = { resource: inside, issuer: 'https://sso.example.test/application/o/unfold-mcp/', additionalResources: [{ resource: outside, issuer: 'https://sso.example.test/application/o/unfold-mcp/' }], clientIds: ['unfold-mcp'], audience: 'resource', scope: 'unfold:mcp', requestScopes: ['openid', 'unfold:mcp'], maxLifetimeMs: 600_000, autoConnect: { resource: outside, issuers: [claudeIssuer], domains: ['example.com'], ...(people ? { people } : {}) } };
  });
  t.after(() => unfold.close());
  const account = (subject: string, name: string, passwordHash = '') => {
    const user = { id: subject.startsWith('local') ? subject : subjectUserId(browserIssuer, subject), name, role: 'operator' as const, passwordHash, memberships: [] };
    unfold.app.store.addUser(user);
    return user;
  };
  const token = (fields: Record<string, string>, host = 'unfold-mcp.example.test') => ask(`${unfold.url}/mcp/token`, host, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
  const connect = (claims: Record<string, unknown> = {}) => token({ grant_type: jwtBearer, assertion: assertion(claimsFrom(claudeIssuer, claims)), client_id: client, scope: 'unfold:mcp', resource: outside });
  const list = (bearer: string, host = 'unfold-mcp.example.test') => ask(`${unfold.url}/mcp`, host, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${bearer}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  return { unfold, claudeIssuer, account, token, connect, list };
}

test('the Auto-connect URL names Unfold as its authorization server and the other URL keeps its provider', async t => {
  const { unfold } = await served(t);
  const at = (path: string, host: string) => ask(`${unfold.url}${path}`, host);
  assert.deepEqual((await at('/.well-known/oauth-protected-resource/mcp', 'unfold-mcp.example.test')).json, { resource: outside, authorization_servers: [issuer], scopes_supported: ['unfold:mcp'], bearer_methods_supported: ['header'], resource_name: 'Unfold' });
  assert.deepEqual((await at('/.well-known/oauth-protected-resource/mcp', 'unfold.example.test')).json.authorization_servers, ['https://sso.example.test/application/o/unfold-mcp/']);
  const metadata = (await at('/.well-known/oauth-authorization-server', 'unfold-mcp.example.test')).json;
  assert.equal(metadata.issuer, issuer);
  assert.equal(metadata.token_endpoint, `${issuer}/mcp/token`);
  assert.deepEqual(metadata.grant_types_supported, [jwtBearer]);
  assert.ok(['http:', 'https:'].includes(new URL(metadata.authorization_endpoint).protocol), 'MCP clients refuse metadata without an authorization endpoint');
  assert.deepEqual(metadata.response_types_supported, ['code']);
  assert.deepEqual(metadata.code_challenge_methods_supported, ['S256']);
  assert.equal((await at('/.well-known/oauth-authorization-server', 'unfold.example.test')).status, 404);
});

test('a member whose email holds an account gets a one-hour token that calls tools as that account', async t => {
  const { unfold, account, connect, list } = await served(t);
  const person = account('person-sub', 'person@example.com');
  const granted = await connect();
  assert.equal(granted.status, 200);
  assert.equal(granted.headers['cache-control'], 'no-store');
  assert.equal(granted.json.token_type, 'Bearer');
  assert.equal(granted.json.expires_in, 3600);
  assert.equal('refresh_token' in granted.json, false);
  const listed = await list(granted.json.access_token);
  assert.equal(listed.status, 200);
  assert.ok(listed.json.result.tools.length > 0);
  assert.equal((await list(granted.json.access_token, 'unfold.example.test')).status, 401, 'the token works at the Auto-connect URL only');
  assert.equal((await list(`vac_${'a'.repeat(43)}`)).status, 401);

  unfold.app.store.upsertUser({ ...person, name: 'renamed@example.com' });
  assert.equal((await list(granted.json.access_token)).status, 200, 'the token is bound to the account, not to its name');
});

test('nobody without a recent company sign-in under that address is connected, and no account is created', async t => {
  const { unfold, account, connect } = await served(t);
  const refused = async (email: string, why: string) => {
    const answer = await connect({ email });
    assert.deepEqual([answer.status, answer.json.error], [400, 'access_denied'], why);
    return answer.json.error_description as string;
  };
  assert.match(await refused('nobody@example.com', 'no account'), /Sign in once at/);
  account('local-1', 'local@example.com', 'hash');
  await refused('local@example.com', 'a local account');
  account('other-sub', 'person@elsewhere.example');
  await refused('person@elsewhere.example', 'a domain nobody vouched for');
  const old = account('old-sub', 'old@example.com');
  unfold.app.store.db.prepare('UPDATE user_memberships SET updated_at=? WHERE user_id=?').run(new Date(Date.now() - 91 * 86_400_000).toISOString(), old.id);
  await refused('old@example.com', 'a sign-in of 91 days ago');
  assert.equal(unfold.app.store.getUserByName('nobody@example.com'), undefined);
});

test('a list of people connects them and refuses everyone else, with an account or without one', async t => {
  const { account, connect } = await served(t, ['person@example.com']);
  account('person-sub', 'person@example.com');
  account('colleague-sub', 'colleague@example.com');
  assert.equal((await connect()).status, 200);
  for (const email of ['colleague@example.com', 'nobody@example.com']) {
    const refused = await connect({ email });
    assert.deepEqual([refused.status, refused.json.error], [400, 'access_denied'], email);
    assert.match(refused.json.error_description, /limited to a list of people/);
  }
});

test('the token endpoint grants nothing but one unused assertion for this resource', async t => {
  const { claudeIssuer, account, token } = await served(t);
  account('person-sub', 'person@example.com');
  const once = { grant_type: jwtBearer, assertion: assertion(claimsFrom(claudeIssuer)), client_id: client, resource: outside };
  assert.equal((await token({ ...once, resource: inside })).json.error, 'invalid_target');
  assert.equal((await token({ ...once, client_id: 'someone-else' })).json.error, 'invalid_grant');
  assert.equal((await token(once, 'unfold.example.test')).status, 404);
  assert.equal((await token(once)).status, 200);
  assert.match((await token(once)).json.error_description, /used before/);
  assert.equal((await token({ grant_type: 'authorization_code', code: 'x', client_id: client })).json.error, 'unsupported_grant_type');
  assert.equal((await token({ grant_type: jwtBearer, client_id: client })).json.error, 'invalid_request');
});

test('each assertion rule refuses on its own', async t => {
  const claudeIssuer = await claude(t);
  const user: User = { id: 'oidc-person', name: 'person@example.com', role: 'operator' };
  let now = Date.now();
  const server = new AutoConnect({ resource: outside, issuers: [claudeIssuer], domains: ['example.com'] }, { scope: 'unfold:mcp', signInUrl: 'https://unfold.example.test', findUserByEmail: email => email === user.name ? user : undefined, now: () => now });
  const grant = (value: string) => server.grant(new URLSearchParams({ grant_type: jwtBearer, assertion: value, client_id: client }));
  const seconds = Math.floor(now / 1000);
  const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  const cases: [string, string][] = [
    ['another issuer', assertion(claimsFrom(`${claudeIssuer}/`))],
    ['another key', assertion(claimsFrom(claudeIssuer), {}, stranger)],
    ['an unknown key id', assertion(claimsFrom(claudeIssuer), { kid: 'claude-2' })],
    ['an access token', assertion(claimsFrom(claudeIssuer), { typ: 'JWT' })],
    ['no signature', assertion(claimsFrom(claudeIssuer), { alg: 'none' })],
    ['another audience', assertion(claimsFrom(claudeIssuer, { aud: 'https://elsewhere.example.test' }))],
    ['two audiences', assertion(claimsFrom(claudeIssuer, { aud: [issuer, 'https://elsewhere.example.test'] }))],
    ['another client', assertion(claimsFrom(claudeIssuer, { client_id: 'someone-else' }))],
    ['another resource', assertion(claimsFrom(claudeIssuer, { resource: inside }))],
    ['no resource', assertion(claimsFrom(claudeIssuer, { resource: undefined }))],
    ['no subject', assertion(claimsFrom(claudeIssuer, { sub: undefined }))],
    ['no jti', assertion(claimsFrom(claudeIssuer, { jti: undefined }))],
    ['no email', assertion(claimsFrom(claudeIssuer, { email: undefined }))],
    ['expired', assertion(claimsFrom(claudeIssuer, { iat: seconds, exp: seconds - 61 }))],
    ['from the future', assertion(claimsFrom(claudeIssuer, { iat: seconds + 120, exp: seconds + 150 }))],
    ['a long life', assertion(claimsFrom(claudeIssuer, { exp: seconds + 3600 }))],
    ['before the last start', assertion(claimsFrom(claudeIssuer, { iat: seconds - 30 }))],
  ];
  for (const [name, value] of cases) await assert.rejects(grant(value), (error: unknown) => error instanceof GrantRefused && error.code === 'invalid_grant', name);

  const { answer } = await grant(assertion(claimsFrom(claudeIssuer, { aud: issuer })));
  const token = String(answer.access_token);
  assert.equal(server.connection(token).userId, user.id);
  now += 3_600_001;
  assert.throws(() => server.connection(token), /expired/);
});

test('UNFOLD_MCP_AUTO_CONNECT_*: a Claude issuer, the domains it may name and one of the served URLs', () => {
  const env = { UNFOLD_MCP_RESOURCE: inside, UNFOLD_MCP_ISSUER: 'https://sso.example.test/application/o/a/', UNFOLD_MCP_ADDITIONAL_RESOURCES: outside };
  const on = { UNFOLD_MCP_AUTO_CONNECT_ISSUERS: 'https://identity.anthropic.com/issuers/org-1', UNFOLD_MCP_AUTO_CONNECT_DOMAINS: 'Example.com' };
  const read = (extra: Record<string, string>) => mcpHttpSettings({ ...env, ...extra })?.autoConnect;
  assert.equal(read({}), undefined);
  assert.deepEqual(read(on), { resource: inside, issuers: ['https://identity.anthropic.com/issuers/org-1'], domains: ['example.com'] });
  assert.equal(read({ ...on, UNFOLD_MCP_AUTO_CONNECT_RESOURCE: outside })?.resource, outside);
  assert.throws(() => read({ ...on, UNFOLD_MCP_AUTO_CONNECT_RESOURCE: 'https://third.example.test/mcp' }), /must be UNFOLD_MCP_RESOURCE or one of/);
  assert.throws(() => read({ ...on, UNFOLD_MCP_AUTO_CONNECT_DOMAINS: '' }), /needs UNFOLD_MCP_AUTO_CONNECT_DOMAINS/);
  assert.throws(() => read({ ...on, UNFOLD_MCP_AUTO_CONNECT_DOMAINS: '*' }), /must list email domains/);
  assert.throws(() => read({ ...on, UNFOLD_MCP_AUTO_CONNECT_ISSUERS: 'https://identity.example.test/issuers/org-1' }), /issuer URLs Claude shows/);
  assert.deepEqual(read({ ...on, UNFOLD_MCP_AUTO_CONNECT_PEOPLE: 'A@Example.com, b@example.com' })?.people, ['a@example.com', 'b@example.com']);
  assert.throws(() => read({ ...on, UNFOLD_MCP_AUTO_CONNECT_PEOPLE: ' ' }), /PEOPLE is empty/, 'an empty list must not open it to everyone');
  assert.throws(() => read({ ...on, UNFOLD_MCP_AUTO_CONNECT_PEOPLE: 'a@elsewhere.example' }), /addresses in UNFOLD_MCP_AUTO_CONNECT_DOMAINS/);
  assert.throws(() => read({ UNFOLD_MCP_AUTO_CONNECT_PEOPLE: 'a@example.com' }), /need UNFOLD_MCP_AUTO_CONNECT_ISSUERS/);
  assert.throws(() => read({ UNFOLD_MCP_AUTO_CONNECT_DOMAINS: 'example.com' }), /need UNFOLD_MCP_AUTO_CONNECT_ISSUERS/);
});
