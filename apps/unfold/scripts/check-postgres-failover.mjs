import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parentPort, Worker } from 'node:worker_threads';
import { gateway, member } from './check-postgres-gateway.mjs';
import { configuration } from '../test/api-support.ts';

if (parentPort) {
  const { createApplication } = await import('../src/main.ts');
  const app = await createApplication(configuration(process.env.HOME, 'live'));
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  parentPort.postMessage(app.server.address().port);
  parentPort.once('message', async () => { await app.close(); parentPort.postMessage('closed'); });
}

export async function failover(env, primary, stopWriter, promote, eventually) {
  const sockets = new Set();
  const servers = [];
  let writer = 0;
  let reader = 0;
  let readerCount = 2;
  const readerSockets = new Set();
  async function route(name, target) {
    const directory = join(env.HOME, name);
    mkdirSync(directory);
    const server = createServer(socket => {
      if (name === 'readers') {
        readerSockets.add(socket);
        socket.on('close', () => readerSockets.delete(socket));
      }
      const index = target();
      if (index === null) return socket.destroy();
      const peer = createConnection(join(env.HOME, '.s.PGSQL.' + (Number(env.PGPORT) + index)));
      for (const stream of [peer, socket]) {
        sockets.add(stream);
        stream.on('error', () => stream.destroy());
        stream.on('close', () => {
          sockets.delete(stream);
          peer.destroy();
          socket.destroy();
        });
      }
      peer.pipe(socket).pipe(peer);
    });
    servers.push(server);
    server.listen(join(directory, '.s.PGSQL.' + env.PGPORT));
    await once(server, 'listening');
    return directory;
  }
  const workers = new Map();
  let proxy;
  async function close(port) {
    const worker = workers.get(port);
    const done = once(worker, 'message', { signal: AbortSignal.timeout(10000) });
    worker.postMessage('close');
    assert.deepEqual(await done, ['closed']);
    await worker.terminate();
    workers.delete(port);
  }
  try {
    const settings = {
      ...env, PGHOST: await route('writer', () => writer),
      UNFOLD_POSTGRES_STANDBY: await route('readers', () => 1 + reader++ % readerCount),
      UNFOLD_STORAGE: 'postgres', UNFOLD_POSTGRES_BOOTSTRAP: 'empty',
      UNFOLD_STORE_KEY: randomBytes(32).toString('base64')
    };
    const count = process.env.UNFOLD_TEST_ENVOY_IMAGE ? 3 : 1;
    for (let index = 0; index < count; index++) {
      const worker = new Worker(new URL(import.meta.url), { env: settings });
      workers.set(0, worker);
      const [port] = await once(worker, 'message', { signal: AbortSignal.timeout(30000) });
      workers.delete(0);
      workers.set(port, worker);
      delete settings.UNFOLD_POSTGRES_BOOTSTRAP;
    }
    const ports = [...workers.keys()];
    if (count > 1) proxy = await gateway(ports);
    const origin = proxy?.origin ?? 'http://127.0.0.1:' + ports[0];
    const seen = new Set();
    const { bootstrapName: name, bootstrapPassword: password } = configuration(env.HOME, 'live').auth;
    const headers = { 'content-type': 'application/json', 'x-unfold-request': '1', connection: 'close' };
    const request = async (path, status, cookie, body, timeout = 1500) => {
      const response = await fetch(origin + path, {
        method: body ? 'POST' : 'GET', headers: cookie ? { ...headers, cookie } : headers,
        body: body && JSON.stringify(body), signal: AbortSignal.timeout(timeout)
      });
      assert.equal(response.status, status);
      if (proxy) {
        const port = member(response);
        assert.ok(workers.has(port));
        if (cookie && !body) seen.add(port);
      }
      const data = await response.json();
      return path === '/api/login' ? response.headers.get('set-cookie').split(';')[0] : data;
    };
    const active = await request('/api/login', 200, null, { name, password }, 10000);
    const revoked = await request('/api/login', 200, null, { name, password }, 10000);
    await request('/api/logout', 200, revoked, {});
    const path = '/api/client-projects';
    const before = await request(path, 201, active, { name: 'Before promotion' });
    await eventually(async () => (await primary.query("SELECT count(*) FROM pg_stat_replication WHERE replay_lsn >= pg_current_wal_flush_lsn()")).rows[0].count === '2');
    console.log('Both replicas caught up before primary shutdown.');
    const pollStarted = Date.now();
    const poll = request('/api/cockpits/opens?app=orca&machine=sample&wait=4', 200, active, null, 8000).then(result => {
      assert.ok(Date.now() - pollStarted >= 3800);
      assert.deepEqual(result.opens, []);
    });
    poll.catch(() => {});
    await wait(100);
    writer = null;
    await stopWriter();
    readerCount = 1;
    for (const socket of readerSockets) socket.destroy();
    await wait(50);
    const blocked = request(path, 200, active);
    const first = await Promise.race([blocked.then(() => 'answered'), wait(250, 'waiting')]);
    assert.equal(first, 'waiting');
    readerCount = 2;
    const caughtUp = await blocked;
    assert.ok(caughtUp.tenants.some(t => t.projects.some(p => p.id === before.project.id)));
    assert.equal((await request('/readyz', 200)).status, 'read_only');
    let settled = false;
    const started = Date.now();
    const queued = request(path, 201, active, { name: 'During promotion' }, 10000).finally(() => { settled = true; });
    queued.catch(() => {});
    await assert.rejects(request(path, 201, active, { name: 'Abandoned request' }, 150), { name: 'TimeoutError' });
    for (let i = 0; i < 10; i++) {
      const [list] = await Promise.all([request(path, 200, active), request(path, 401, revoked)]);
      assert.ok(list.tenants.some(t => t.projects.some(p => p.id === before.project.id)));
      await wait(100);
    }
    console.log('Read-only checks passed while the primary was stopped.');
    assert.equal(settled, false);
    await promote();
    writer = 1;
    const after = await queued;
    const elapsed = Date.now() - started;
    await poll;
    assert.equal((await request('/readyz', 200)).status, 'ok');
    const projects = (await request(path, 200, active)).tenants.flatMap(t => t.projects);
    assert.deepEqual(projects.filter(p => p.name === 'During promotion').map(p => p.id), [after.project.id]);
    assert.ok(projects.some(p => p.id === before.project.id));
    assert.equal(projects.some(p => p.name === 'Abandoned request'), false);
    console.log(JSON.stringify({ event: 'failover.verified', active: 10, revoked: 10, queuedWriteMs: elapsed }));
    if (proxy) {
      seen.clear();
      await eventually(async () => {
        await request(path, 200, active);
        return seen.size === count;
      }, 'Not all replicas served authenticated traffic');
      const retiring = ports.at(-1);
      const remaining = ports.slice(0, -1);
      proxy.route(remaining);
      await eventually(async () => {
        seen.clear();
        for (let i = 0; i < 8; i++) await request(path, 200, active);
        return seen.size === remaining.length && !seen.has(retiring);
      }, 'Traffic still reaches the retiring replica');
      await close(retiring);
      for (const [status, cookie] of [[200, active], [401, revoked]]) {
        seen.clear();
        for (let i = 0; i < 20; i++) await request(path, status, cookie);
        assert.deepEqual(seen, new Set(remaining));
      }
      console.log(JSON.stringify({ event: 'gateway.verified', replicas: count, drained: 1 }));
    }
    for (const port of workers.keys()) await close(port);
    return [before.project.id, after.project.id];
  } finally {
    await Promise.all([...workers.values()].map(worker => worker.terminate()));
    for (const server of servers) server.close();
    for (const socket of sockets) socket.destroy();
    proxy?.close();
  }
}
