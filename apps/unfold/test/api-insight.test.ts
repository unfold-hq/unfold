import { desktopMetrics, grafanaIdentity } from '../src/desktop-insight.ts';
import { subjectUserId } from '../src/oidc.ts';
import { provider } from './oidc-support.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { application, login, request } from './api-support.ts';
import { hashPassword } from '../src/auth.ts';
import { defaultTenant, maxEventsPerMinute } from '../src/insight.ts';
import { deadlineAfter } from './timeframes.ts';

async function collector(): Promise<{ url: string; received: () => Record<string, any>[]; close: () => Promise<void> }> {
  const bodies: Record<string, any>[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk as Buffer));
    req.on('end', () => {
      try { bodies.push(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { bodies.push({}); }
      res.writeHead(202, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return {
    url: `http://127.0.0.1:${address.port}/collect`,
    received: () => bodies,
    close: () => new Promise<void>((done) => { server.close(() => done()); server.closeIdleConnections(); }),
  };
}

test('POST /api/insight/events stores the catalogue\u2019s events and forwards a Faro payload to the collector', async t => {
  const sink = await collector();
  t.after(() => sink.close());
  const app = await application('live', config => { config.insight = { export: 'faro', url: sink.url, level: 'events' }; });
  t.after(() => app.close());
  const { cookie, user } = await login(app.url);

  const posted = await request(app.url, '/api/insight/events', {
    method: 'POST', cookie,
    body: { events: [
      { name: 'needs_you.command_sent', at: '2026-10-05T10:00:00.000Z', screen: 'needs-you', workItemId: 42, shiftId: 7, props: { command: 'approve', path: 'A', suggested: true, batch_size: 3, secret: 'must not travel' } },
      { name: 'not.in.the.catalogue', at: '2026-10-05T10:00:01.000Z', screen: 'now', props: { anything: 1 } },
    ] },
  });
  assert.equal(posted.status, 202, posted.text);
  assert.equal(posted.body.accepted, 1, 'the unknown name is dropped');
  assert.equal(posted.body.dropped, 1, 'the dropped event is counted');

  const rows = app.app.store.db.prepare('SELECT * FROM product_event ORDER BY id').all() as Record<string, unknown>[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].tenant_id, defaultTenant);
  assert.equal(rows[0].work_item_id, 42);
  assert.match(String(rows[0].actor), /^[a-z2-7]{16}$/);
  assert.notEqual(rows[0].actor, user.id);
  assert.deepEqual(JSON.parse(String(rows[0].props)), { command: 'approve', path: 'A', suggested: true, batch_size: 3 }, 'an unlisted property never travels');

  const deadline = deadlineAfter(5000);
  while (!sink.received().length && Date.now() < deadline) await new Promise(done => setTimeout(done, 20));
  const body = sink.received()[0];
  assert(body, 'the collector received a payload');
  assert.equal(body.events[0].name, 'needs_you.command_sent');
  assert.equal(body.events[0].attributes['tenant.id'], defaultTenant);
  assert.equal(body.events[0].attributes.command, 'approve');
  assert.equal(body.events[0].attributes['work_item.id'], '42', 'Faro attributes are strings');
  assert.equal(body.events[0].attributes.secret, undefined, 'the browser cannot smuggle an unlisted property to the collector');
});

test('a batch over 32 KB is refused and a viewer cannot post', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const huge = await request(app.url, '/api/insight/events', { method: 'POST', cookie, body: { events: Array.from({ length: 60 }, (_, index) => ({ name: 'screen.viewed', at: '2026-10-05T10:00:00.000Z', screen: 'now', props: { pad: 'x'.repeat(1000) }, index })) } });
  assert.equal(huge.status, 413, huge.text);
  assert.equal(huge.body.error.code, 'insight_batch_too_large');

  app.app.store.addUser({ id: 'viewer-iris', name: 'iris@example.test', role: 'viewer', passwordHash: await hashPassword('viewer-password-1414') });
  const viewer = await login(app.url, 'iris@example.test', 'viewer-password-1414');
  const denied = await request(app.url, '/api/insight/events', { method: 'POST', cookie: viewer.cookie, body: { events: [{ name: 'screen.viewed', at: '2026-10-05T10:00:00.000Z', screen: 'now', props: {} }] } });
  assert.equal(denied.status, 403, denied.text);
  assert.equal(denied.body.error.code, 'forbidden');
});

test('with product events switched off the route stores nothing and answers 204, and bootstrap tells the browser not to post', async t => {
  const app = await application('live', config => { config.productEvents = false; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const bootstrap = await request(app.url, '/api/bootstrap', { cookie });
  assert.deepEqual(bootstrap.body.insight, { events: false });
  const posted = await request(app.url, '/api/insight/events', { method: 'POST', cookie, body: { events: [{ name: 'screen.viewed', at: '2026-10-06T08:00:00.000Z', screen: 'now' }] } });
  assert.equal(posted.status, 204, posted.text);
  assert.equal((app.app.store.db.prepare('SELECT COUNT(*) AS n FROM product_event').get() as { n: number }).n, 0);
});

test('bootstrap switches posting on for an operator and off for a viewer', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  assert.deepEqual((await request(app.url, '/api/bootstrap', { cookie })).body.insight, { events: true });
  app.app.store.addUser({ id: 'viewer-vera', name: 'vera@example.test', role: 'viewer', passwordHash: await hashPassword('viewer-password-2718') });
  const viewer = await login(app.url, 'vera@example.test', 'viewer-password-2718');
  assert.deepEqual((await request(app.url, '/api/bootstrap', { cookie: viewer.cookie })).body.insight, { events: false });
});

test('a person posting faster than the per-minute rate gets 429', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const events = Array.from({ length: 50 }, () => ({ name: 'screen.viewed', screen: 'now' }));
  for (let call = 0; call < maxEventsPerMinute / events.length; call++) {
    const accepted = await request(app.url, '/api/insight/events', { method: 'POST', cookie, body: { events } });
    assert.equal(accepted.status, 202, accepted.text);
  }
  const limited = await request(app.url, '/api/insight/events', { method: 'POST', cookie, body: { events } });
  assert.equal(limited.status, 429, limited.text);
  assert.equal(limited.body.error.code, 'rate_limited');
});

test('desktop measurements require current consent, reject arbitrary fields and stay out of product exports', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const path = '/api/insight/desktop';
  const post = (body: Record<string, unknown>) => request(app.url, path, { cookie, method: 'POST', body });
  const initial = await request(app.url, path, { cookie });
  assert.equal(initial.body.enabled, false);
  const samples = [{ action: 'session', outcome: 'ok', ms: 80 }];
  assert.equal((await post({ revision: initial.body.revision, samples })).status, 403);
  const choice = await post({ revision: initial.body.revision, enabled: true });
  const revision = choice.body.revision;
  assert.equal(choice.body.enabled, true);
  for (const bad of [{ text: 'private' }, { action: '/home' }, { ms: -1 }, { outcome: 'unknown' }]) {
    assert.equal((await post({ revision, samples: [{ ...samples[0], ...bad }] })).status, 400);
  }
  assert.equal((await post({ revision, samples })).body.accepted, 1);
  const db = app.app.store.db;
  assert.equal(db.prepare('SELECT count(*) n FROM product_event').get()?.n, 0);
  assert.equal(db.prepare('SELECT sum(n) n FROM desktop_sample').get()?.n, 1);
  assert.equal((await request(app.url, path + '/mine/api/v1/query?query=desktop_count', { cookie })).status, 403);
  assert.equal((await post({ revision, enabled: false })).body.enabled, false);
  assert.equal((await post({ revision, samples })).status, 403);
  assert.equal(db.prepare('SELECT count(*) n FROM desktop_sample').get()?.n, 0);
});

test('private queries isolate each person and shared cells require five people for the same action and outcome', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const store = app.app.store;
  const now = 100 * 86400000;
  const add = store.db.prepare('INSERT INTO desktop_sample VALUES(?,?,?,?,?,?)');
  for (let i = 1; i <= 4; i++) add.run(99, String(i), 'session', 'ok', 10 * i, 10);
  add.run(99, '5', 'session', 'failed', 90, 1);
  add.run(100, '5', 'session', 'ok', 80, 5);
  add.run(92, '5', 'session', 'ok', 120, 10);
  assert.deepEqual(desktopMetrics(store, null, now).data.result, []);
  add.run(99, '5', 'session', 'ok', 50, 1);
  const values = (actor: string | null) => desktopMetrics(store, actor, now).data.result.map(row => row.value[1]);
  assert.deepEqual(values(null), ['41', '40']);
  assert.deepEqual(values('1'), ['10', '10']);
  assert.deepEqual(values('2'), ['10', '20']);
  assert.deepEqual(values('nobody'), []);
});

test('Grafana resolves only the configured signed subject and never trusts a claimed account name', async t => {
  const idp = await provider();
  t.after(() => idp.close());
  const app = await application('live');
  t.after(() => app.close());
  const primary = 'https://id.example.test/app/';
  const issuer = 'https://id.example.test/dashboards/';
  app.config.auth.oidc = { issuer: primary, clientId: 'app', scopes: ['openid'], displayName: 'SSO', groupsClaim: 'groups', roleClaim: 'role', roles: { admin: [], operator: [], viewer: [] } };
  const id = subjectUserId(primary, 'a');
  app.app.store.addUser({ id, name: 'first', passwordHash: '', role: 'operator' });
  const read = grafanaIdentity(app.config, app.app.store, issuer, 'dashboards', async url => {
    if (String(url).endsWith('/.well-known/openid-configuration')) return Response.json({ issuer, jwks_uri: idp.issuer + '/jwks', authorization_endpoint: issuer, token_endpoint: issuer });
    return fetch(url);
  });
  assert.ok(read);
  const now = Math.floor(Date.now()/1000);
  const token = (sub: string, aud = 'dashboards') => 'Bearer ' + idp.mint({ sub, iss: issuer, aud, iat: now, exp: now + 60, name: 'first' });
  assert.equal((await read(token('a')))?.id, id);
  assert.equal(await read(token('b')), undefined);
  assert.equal(await read(token('a','app')), undefined);
  assert.equal(await read('Bearer invalid'), undefined);
});
