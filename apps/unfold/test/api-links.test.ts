import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { application, login, request } from './api-support.ts';
import { approvingGitlab, nextLook } from './approving-gitlab.ts';

async function gitlab() {
  const revoked: string[] = [];
  const exchanges: string[] = [];
  let base = '';
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const data = body ? JSON.parse(body) : {};
    res.setHeader('content-type', 'application/json');
    if (req.method === 'POST' && req.url === '/oauth/token') { exchanges.push(String(data.code)); res.end(JSON.stringify({ access_token: 'access-secret-1', refresh_token: 'refresh-secret-1', expires_in: 7200, scope: 'read_api read_repository' })); return; }
    if (req.method === 'GET' && req.url === '/api/v4/user') { res.end(JSON.stringify({ username: 'ryan', web_url: `${base}/ryan` })); return; }
    if (req.method === 'POST' && req.url === '/oauth/revoke') { revoked.push(String(data.token)); res.end('{}'); return; }
    res.writeHead(404); res.end('{}');
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { base, revoked, exchanges, close: () => new Promise<void>(done => server.close(() => done())) };
}

test('links are absent until configured and a start is refused without an application id', async t => {
  const app = await application('live', config => { config.links = { gitlab: { baseUrl: 'https://gitlab.example', scopes: ['read_api'] } }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const listed = await request(app.url, '/api/links', { cookie });
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.links, [{ provider: 'gitlab', host: 'gitlab.example', configured: true, oauth: false, approval: false, linked: false, tokenPage: 'https://gitlab.example/-/user_settings/personal_access_tokens?name=Unfold&scopes=read_api' }]);
  const started = await request(app.url, '/api/links/gitlab', { method: 'POST', body: {}, cookie, csrf: true });
  assert.equal(started.status, 409);
  assert.equal(started.body.error.code, 'link_unconfigured');
});

test('a person links GitLab through the browser, sees the account without its tokens, and can unlink', async t => {
  const fake = await gitlab();
  const app = await application('live', config => { config.links = { gitlab: { baseUrl: fake.base, clientId: 'application-id-1234', scopes: ['read_api', 'read_repository'] } }; });
  t.after(async () => { await app.close(); await fake.close(); });
  const { cookie } = await login(app.url);
  const anonymous = await request(app.url, '/api/links');
  assert.equal(anonymous.status, 401);
  const started = await request(app.url, '/api/links/gitlab', { method: 'POST', body: {}, cookie, csrf: true });
  assert.equal(started.status, 200);
  const authorize = new URL(started.body.url);
  assert.equal(authorize.origin, fake.base);
  const state = authorize.searchParams.get('state')!;
  const browserCookie = started.response.headers.get('set-cookie')!.split(';')[0];
  const callback = await fetch(`${app.url}/api/links/gitlab/callback?code=good-code&state=${encodeURIComponent(state)}`, { redirect: 'manual', headers: { cookie: browserCookie } });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), '/?linked=gitlab');
  const replay = await fetch(`${app.url}/api/links/gitlab/callback?code=good-code&state=${encodeURIComponent(state)}`, { redirect: 'manual' });
  assert.equal(replay.headers.get('location'), '/?link_error=link_state');
  const denied = await fetch(`${app.url}/api/links/gitlab/callback?error=access_denied&state=x`, { redirect: 'manual' });
  assert.equal(denied.headers.get('location'), '/?link_error=access_denied');
  const listed = await request(app.url, '/api/links', { cookie });
  assert.equal(listed.body.links[0].linked, true);
  assert.equal(listed.body.links[0].login, 'ryan');
  assert.equal(JSON.stringify(listed.body).includes('secret-1'), false);
  const removed = await request(app.url, '/api/links/gitlab', { method: 'DELETE', cookie, csrf: true });
  assert.equal(removed.status, 200);
  assert.deepEqual(fake.revoked.sort(), ['access-secret-1', 'refresh-secret-1']);
  const after = await request(app.url, '/api/links', { cookie });
  assert.equal(after.body.links[0].linked, false);
});

test('a person links GitLab by approving it there, and the browser never sees a token', async t => {
  const fake = await approvingGitlab(t);
  const app = await application('live', config => { config.links = { gitlab: { baseUrl: fake.base, clientId: 'application-id-1234', scopes: ['read_api'] } }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  assert.equal((await request(app.url, '/api/links', { cookie })).body.links[0].approval, true);
  const started = await request(app.url, '/api/links/gitlab/approvals', { method: 'POST', body: {}, cookie, csrf: true });
  assert.equal(started.status, 201, started.text);
  const at = `/api/links/gitlab/approvals/${started.body.id}`;
  await nextLook();
  assert.deepEqual((await request(app.url, at, { cookie })).body, { state: 'waiting' });
  fake.approve('access-secret-1');
  await nextLook();
  const given = await request(app.url, at, { cookie });
  assert.equal(given.body.state, 'approved');
  assert.equal(given.body.link.login, 'ada');
  assert.doesNotMatch(given.text, /secret/);
  assert.equal((await request(app.url, at, { method: 'DELETE', cookie, csrf: true })).status, 200);
  assert.equal((await request(app.url, '/api/links', { cookie })).body.links[0].linked, true, 'a link that stands is not taken back');
  assert.equal((await request(app.url, '/api/links/clickup/approvals', { method: 'POST', body: {}, cookie, csrf: true })).body.error.code, 'link_unconfigured');
});

test('a task connection without its own token uses the person\'s link and says so when there is none', async t => {
  const app = await application('live', config => {
    config.links = { clickup: { clientId: 'cu-app', clientSecret: 'cu-secret', apiUrl: 'https://api.clickup.example', appUrl: 'https://app.clickup.example' } };
    config.taskSources = [{ id: 'board', name: 'Board', provider: 'clickup', baseUrl: 'https://api.clickup.example/api/v2', project: '123', repositoryId: 'order-service', executionOwner: 'interactive' }];
  });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const sources = await request(app.url, '/api/task-sources', { cookie });
  assert.equal(sources.body[0].needsLink, 'clickup');
  const tasks = await request(app.url, '/api/task-sources/board/tasks', { cookie });
  assert.equal(tasks.status, 409);
  assert.equal(tasks.body.error.code, 'source_unlinked');
  const listed = await request(app.url, '/api/links', { cookie });
  assert.deepEqual(listed.body.links.map((link: any) => link.provider), ['clickup']);
  const pasted = await request(app.url, '/api/links/clickup', { method: 'PUT', body: { token: '' }, cookie, csrf: true });
  assert.equal(pasted.status, 400);
  assert.equal(pasted.body.error.code, 'link_token');
});

test('a link callback requires the initiating browser before exchanging a provider token', async t => {
  const fake = await gitlab();
  const app = await application('live', config => { config.links = { gitlab: { baseUrl: fake.base, clientId: 'application-id-1234', scopes: ['read_api'] } }; });
  t.after(async () => { await app.close(); await fake.close(); });
  const attacker = await login(app.url);
  const victim = await login(app.url);
  const start = async (cookie: string) => request(app.url, '/api/links/gitlab', { method: 'POST', cookie });
  const attackerStart = await start(attacker.cookie);
  const victimStart = await start(victim.cookie);
  const state = new URL(attackerStart.body.url).searchParams.get('state')!;
  const callbackUrl = `${app.url}/api/links/gitlab/callback?code=good-code&state=${encodeURIComponent(state)}`;
  const attackerBrowser = attackerStart.response.headers.get('set-cookie')!;
  const victimBrowser = victimStart.response.headers.get('set-cookie')!.split(';')[0];
  assert.match(attackerBrowser, /^unfold-oauth=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600$/);
  for (const cookie of ['', victim.cookie, victimBrowser]) {
    const denied = await fetch(callbackUrl, { redirect: 'manual', headers: { cookie } });
    assert.equal(denied.headers.get('location'), '/?link_error=link_state');
    assert.equal(fake.exchanges.length, 0);
  }
  const completed = await fetch(callbackUrl, { redirect: 'manual', headers: { cookie: attackerBrowser.split(';')[0] } });
  assert.equal(completed.headers.get('location'), '/?linked=gitlab');
  assert.equal(fake.exchanges.length, 1);
});
