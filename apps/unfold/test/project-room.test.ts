import assert from 'node:assert/strict';
import test from 'node:test';
import { Auth } from '../src/auth.ts';
import { application, login, request } from './api-support.ts';

test('a project room only shares explicit messages with the assigned people who were shown', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const person = (name: string, role: 'operator' | 'viewer' = 'operator') => {
    const user = { id: name.toLowerCase(), name, role };
    app.app.store.addUser({ ...user, passwordHash: '' });
    return new Auth(app.app.store, app.config).issue(user).cookie.split(';')[0];
  };
  const ann = person('Ann'), vic = person('Vic', 'viewer');
  const create = async (name: string) => (await request(app.url, '/api/client-projects', { method: 'POST', cookie: ann, body: { name, ownerId: 'vic' } })).body.project.id;
  const id = await create('Exams'), other = await create('Books');
  const path = '/api/client-projects/' + id;
  const room = (who: string, method = 'GET', body?: object, project = id) => request(app.url, '/api/client-projects/' + project + '/room', { method, cookie: who, body });
  assert.equal((await room(ann)).status, 200);
  assert.equal((await room(cookie)).status, 403);
  assert.equal((await request(app.url, path, { cookie })).status, 200);
  const assign = (add: string) => room(ann, 'PUT', { add });
  assert.equal((await assign('Unknown')).status, 404);
  const first = (await assign('admin')).body;
  assert.deepEqual(first.people, ['Ann', 'admin']);
  assert.equal((await room(cookie, 'PUT', { add: 'Vic' })).status, 403);
  assert.equal((await room(cookie, 'GET', undefined, other)).status, 403);
  const send = (audience: string, text = 'Only for these people') => room(cookie, 'POST', { text, audience });
  assert.equal((await send(first.audience, '  ')).status, 400);
  assert.equal((await send(first.audience)).status, 201);
  assert.equal((await room(ann)).body.messages[0].text, 'Only for these people');
  const next = (await assign('Vic')).body;
  assert.equal((await room(vic)).body.messages.length, 0);
  assert.equal((await send(first.audience)).status, 409);
  assert.equal((await room(vic, 'POST', { audience: next.audience, text: 'Start a Run' })).status, 403);
  assert.equal((await send(next.audience, 'Welcome')).status, 201);
  assert.equal((await room(vic)).body.messages[0].text, 'Welcome');
  for (const suffix of ['', '/conversation', '/coordination']) {
    const read = await request(app.url, path + suffix, { cookie });
    assert.equal(read.status, 200);
    assert.doesNotMatch(JSON.stringify(read.body), /Only for these people/);
  }
  assert.equal((await room(ann, 'PUT', { remove: 'admin' })).status, 200);
  assert.equal((await room(cookie)).status, 403);
  assert.equal((await send(next.audience)).status, 403);
  assert.equal((await request(app.url, path, { cookie })).status, 200);
  assert.deepEqual((await assign('admin')).body.people, ['Ann', 'Vic', 'admin']);
  assert.deepEqual((await room(cookie)).body.messages, []);
  assert.equal((await request(app.url, path, { method: 'DELETE', cookie })).status, 200);
  assert.equal(app.app.store.db.prepare('SELECT count(*) AS n FROM project_rooms').get()?.n, 0);
});

test('tenant access is required at assignment and on subsequent reads and writes', async t => {
  const app = await application('live', config => { config.tenancy = { enforce: true }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const { project } = (await request(app.url, '/api/client-projects', { method: 'POST', cookie, body: { name: 'Team' } })).body;
  const path = '/api/client-projects/' + project.id + '/room';
  const member = { id: 'guest', name: 'Guest', role: 'operator' as const };
  const store = app.app.store;
  store.addUser({ ...member, passwordHash: '' });
  const add = () => request(app.url, path, { cookie, method: 'PUT', body: { add: member.name } });
  assert.equal((await add()).status, 404);
  store.setMemberships(member.id, [{ kind: 'tenant', tenant: project.tenant, role: 'developer' }]);
  assert.equal((await add()).status, 200);
  const guest = new Auth(store, app.config).issue(member).cookie.split(';')[0];
  const before = await request(app.url, path, { cookie: guest });
  assert.equal(before.status, 200);
  store.setMemberships(member.id, [{ kind: 'tenant', tenant: 'elsewhere', role: 'developer' }]);
  assert.equal((await request(app.url, path, { cookie: guest })).status, 404);
  const body = { text: 'Do not deliver', audience: before.body.audience };
  assert.equal((await request(app.url, path, { cookie: guest, method: 'POST', body })).status, 404);
  assert.equal((await request(app.url, path, { cookie, method: 'POST', body })).status, 409);
  assert.deepEqual((await request(app.url, path, { cookie })).body.messages, []);
});

test('a display name on an old project gives no ownership and an administrator can establish its room', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const { project } = (await request(app.url, '/api/client-projects', { method: 'POST', cookie, body: { name: 'Existing' } })).body;
  const path = '/api/client-projects/' + project.id + '/room';
  const user = { id: 'later', name: 'Old name', role: 'operator' as const };
  const store = app.app.store;
  store.db.prepare('UPDATE client_projects SET body=? WHERE id=?').run(JSON.stringify({ ...project, createdBy: user.name }), project.id);
  store.addUser({ ...user, passwordHash: '' });
  const guest = new Auth(store, app.config).issue(user).cookie.split(';')[0];
  assert.equal((await request(app.url, path, { cookie: guest })).status, 403);
  assert.equal((await request(app.url, path, { cookie, method: 'PUT', body: { add: user.name } })).status, 200);
  assert.equal((await request(app.url, path, { cookie: guest })).body.manage, false);
  await app.restart();
  assert.equal((await request(app.url, path, { cookie: guest })).body.manage, false);
});
