import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword } from '../src/auth.ts';
import { agentHostAuthority } from '../public/core/agents-window.js';
import { application, login, request } from './api-support.ts';
import { connect, vscodeAgentsWindow } from './ahp-support.ts';

const password = 'agents-window-link-271828';

async function workbench(t: test.TestContext) {
  const server = await application('live');
  t.after(() => server.close());
  server.app.store.addUser({ id: 'owner-1', name: 'owner-1', role: 'operator', passwordHash: await hashPassword(password) });
  const owner = await login(server.url, 'owner-1', password);
  const address: string = (await request(server.url, '/api/agent-host', { cookie: owner.cookie })).body.address;
  const socket = server.url.replace(/^http/, 'ws');
  const attach = async (meta?: Record<string, unknown>) => {
    const { token } = (await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: owner.cookie, body: { label: 'link test' } })).body;
    const client = connect(`${socket}/?tkn=${token}`);
    t.after(() => client.close());
    await client.open;
    await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['1.0.0', '0.9.0'], clientId: `window-${Math.random().toString(36).slice(2)}`, clientInfo: vscodeAgentsWindow, initialSubscriptions: [], ...(meta ? { _meta: meta } : {}) });
    return client;
  };
  return { server, owner, address, attach };
}

test('the host names itself by the connection authority an Agents window link needs', async t => {
  const w = await workbench(t);
  const authority = agentHostAuthority(w.address);
  assert.match(w.address, /^ws:\/\/[a-z0-9.]+:\d+$/);
  assert.equal(authority, w.address.replace(/^ws:\/\//, '').replaceAll(':', '__'), 'a ws:// host loses its scheme and its port colon');
  const info = (await request(w.server.url, '/api/agent-host', { cookie: w.owner.cookie })).body;
  assert.equal(info.connectionAuthority, authority);
});

test('a Work Item link needs a live Ploeg: without one there is no Work Item session to open', async t => {
  const w = await workbench(t);
  const result = await request(w.server.url, '/api/agent-host/work-items/205/link', { cookie: w.owner.cookie });
  assert.equal(result.status, 404, result.text);
  assert.equal((await request(w.server.url, '/api/agent-host/work-items/not-a-number/link', { cookie: w.owner.cookie })).status, 404);
});

test('the host names each repository\'s folder, which the folder picker resolves, so an editor can start a session there', async t => {
  const w = await workbench(t);
  const { folders } = (await request(w.server.url, '/api/agent-host', { cookie: w.owner.cookie })).body;
  assert.ok(folders.length >= 1);
  assert.deepEqual(folders.map((folder: { repositoryId: string }) => folder.repositoryId), w.server.config.repositories.map(repo => repo.id));
  const client = await w.attach();
  for (const folder of folders) {
    assert.match(folder.path, /^\/unfold-repositories\/[^/]+$/);
    assert.equal((await client.rpc('resourceResolve', { channel: 'ahp-root://', uri: `file://${folder.path}` })).type, 'directory', `${folder.path} is a folder the picker offers`);
  }
});
