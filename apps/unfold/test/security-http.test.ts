import test from 'node:test';
import assert from 'node:assert/strict';
import { application, login, request } from './api-support.ts';
import { testTimeout } from './timeframes.ts';

test('live HTTP login requires credentials, same-origin mutation protection, and a revocable cookie', { timeout: testTimeout(15_000) }, async t => {
  const server = await application('live');
  t.after(() => server.close());
  for (const path of ['/api/bootstrap', '/api/sessions', '/api/ploeg']) {
    const unauthenticated = await request(server.url, path);
    assert.equal(unauthenticated.status, 401, `${path}: ${unauthenticated.text}`);
    assert.equal(typeof unauthenticated.body.error.code, 'string');
  }
  const missingHeader = await request(server.url, '/api/login', { method: 'POST', csrf: false, body: { name: 'admin', password: 'test-admin-password-314159' } });
  assert.equal(missingHeader.status, 403, missingHeader.text);
  const foreignOrigin = await request(server.url, '/api/login', { method: 'POST', headers: { origin: 'https://attacker.invalid' }, body: { name: 'admin', password: 'test-admin-password-314159' } });
  assert.equal(foreignOrigin.status, 403, foreignOrigin.text);
  const invalidPassword = await request(server.url, '/api/login', { method: 'POST', body: { name: 'admin', password: 'wrong-password' } });
  assert.equal(invalidPassword.status, 401, invalidPassword.text);
  const credentials = await login(server.url);
  assert.match(credentials.setCookie, /HttpOnly/i);
  assert.match(credentials.setCookie, /SameSite=(Lax|Strict)/i);
  assert.match(credentials.setCookie, /Path=\//i);
  assert(!credentials.setCookie.includes('test-admin-password-314159'));
  assert.equal((await request(server.url, '/api/bootstrap', { cookie: credentials.cookie })).status, 200);
  const blockedMutation = await request(server.url, '/api/ploeg/work-items', { method: 'POST', cookie: credentials.cookie, csrf: false, body: {} });
  assert.equal(blockedMutation.status, 403, blockedMutation.text);
  const blockedCrossSite = await request(server.url, '/api/ploeg/work-items', { method: 'POST', cookie: credentials.cookie, headers: { origin: 'https://attacker.invalid' }, body: {} });
  assert.equal(blockedCrossSite.status, 403, blockedCrossSite.text);
  const logout = await request(server.url, '/api/logout', { method: 'POST', cookie: credentials.cookie });
  assert([200, 204].includes(logout.status), logout.text);
  assert.equal((await request(server.url, '/api/bootstrap', { cookie: credentials.cookie })).status, 401, 'logout must revoke the server-side session, not merely clear a browser cookie');
});

test('the API hides what Unfold signs in with, and a malformed body answers without showing the server', { timeout: testTimeout(15_000) }, async t => {
  const ploegToken = 'ploeg-operator-token-987654';
  process.env.SECURITY_HTTP_PLOEG_TOKEN = ploegToken;
  const server = await application('live', config => { config.ploeg = { url: 'http://127.0.0.1:1', tokenEnv: 'SECURITY_HTTP_PLOEG_TOKEN' }; });
  t.after(() => { delete process.env.SECURITY_HTTP_PLOEG_TOKEN; return server.close(); });
  const user = await login(server.url);
  for (const path of ['/api/bootstrap', '/api/status', '/api/health']) {
    const response = await request(server.url, path, { cookie: user.cookie });
    assert.equal(response.status, 200, response.text);
    for (const secret of [ploegToken, 'test-admin-password-314159']) assert(!response.text.includes(secret), `${path} exposed a control-plane credential`);
    assert(!response.text.includes('passwordHash'));
  }
  const malformed = await fetch(`${server.url}/api/ploeg/work-items`, { method: 'POST', headers: { cookie: user.cookie, 'x-unfold-request': '1', 'content-type': 'application/json' }, body: '{"objective":' });
  assert.equal(malformed.status, 400);
  const malformedText = await malformed.text();
  assert(!malformedText.includes('SyntaxError'));
  assert(!malformedText.includes(repositoryRootForLeakCheck()));
});

function repositoryRootForLeakCheck() {
  return new URL('../src/', import.meta.url).pathname;
}

test('local sign-in attempts are counted per forwarded client behind a trusted proxy, and per socket without one', { timeout: testTimeout(15_000) }, async t => {
  const attempt = (url: string, client: string) => request(url, '/api/login', { method: 'POST', headers: { 'x-forwarded-for': client }, body: { name: 'admin', password: 'wrong-password' } });
  const trusted = await application('live', config => { config.trustedProxies = ['127.0.0.1', '::1']; });
  t.after(() => trusted.close());
  for (let index = 0; index < 10; index++) assert.equal((await attempt(trusted.url, '203.0.113.9')).status, 401);
  assert.equal((await attempt(trusted.url, '203.0.113.9')).status, 429);
  assert.equal((await attempt(trusted.url, '198.51.100.7')).status, 401, 'another client behind the same proxy keeps its own count');
  await login(trusted.url);
  const untrusted = await application('live');
  t.after(() => untrusted.close());
  for (let index = 0; index < 10; index++) assert.equal((await attempt(untrusted.url, `203.0.113.${index}`)).status, 401);
  assert.equal((await attempt(untrusted.url, '198.51.100.7')).status, 429, 'without trustedProxies X-Forwarded-For is ignored');
});

const everyResponse: { method?: string; path: string; csrf?: boolean; body?: unknown }[] = [
  { path: '/' }, { path: '/healthz' }, { path: '/readyz' }, { path: '/api/bootstrap' }, { path: '/api/auth/methods' }, { path: '/api/openapi.yaml' },
  { path: '/api/does-not-exist' }, { path: '/does-not-exist.js' }, { method: 'POST', path: '/api/sessions', csrf: false }, { method: 'POST', path: '/api/login', body: { name: 'admin', password: 'wrong' } }, { method: 'DELETE', path: '/healthz' },
];

test('every response carries the security headers, and Strict-Transport-Security only for an https baseUrl', { timeout: testTimeout(15_000) }, async t => {
  const https = await application('live', config => { config.baseUrl = 'https://unfold.example'; config.hsts = { maxAge: 63_072_000, includeSubDomains: true, preload: false }; });
  t.after(() => https.close());
  const plain = await application('live');
  t.after(() => plain.close());
  for (const [server, hsts] of [[https, 'max-age=63072000; includeSubDomains'], [plain, null]] as const) {
    for (const { method, path, csrf, body } of everyResponse) {
      const { response } = await request(server.url, path, { ...(method ? { method } : {}), ...(csrf === false ? { csrf } : {}), ...(body ? { body } : {}) });
      const label = `${method ?? 'GET'} ${path} ${response.status}`;
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff', label);
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer', label);
      assert.equal(response.headers.get('x-frame-options'), 'DENY', label);
      assert.match(response.headers.get('content-security-policy') ?? '', /default-src '(self|none)'/, label);
      assert.equal(response.headers.get('strict-transport-security'), hsts, label);
    }
  }
});
