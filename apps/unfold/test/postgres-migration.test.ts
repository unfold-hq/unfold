import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';
import { createApplication } from '../src/main.ts';
import { OnlineCopy, sealedSource } from '../src/storage/online-copy.ts';
import { gateway } from '../scripts/check-postgres-gateway.mjs';
import { configuration } from './api-support.ts';

function assertFenced(file: string) {
  const stale = new DatabaseSync(file);
  try { assert.throws(() => stale.exec('UPDATE users SET name=name'), /SQLite writer retired/); }
  finally { stale.close(); }
}

test('live handoff preserves concurrent project writes and browser sessions and fences SQLite across restart', {
  skip: process.env.UNFOLD_TEST_POSTGRES !== '1' && 'requires an isolated PostgreSQL server',
  timeout: 45000
}, async t => {
  assert.ok(process.env.PGHOST?.startsWith('/'));
  const root = await mkdtemp(join(tmpdir(), 'unfold-live-copy-'));
  const file = join(root, 'unfold.sqlite');
  const admin = new pg.Client({ database: 'postgres' });
  await admin.connect();
  const name = 'handoff_' + randomBytes(10).toString('hex');
  let child: ChildProcess | undefined;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    const deadline = setTimeout(() => child?.kill('SIGKILL'), 3000);
    await exited;
    clearTimeout(deadline);
  }
  t.after(async () => {
    await stop();
    await admin.query('DROP DATABASE IF EXISTS ' + name + ' WITH (FORCE)');
    await admin.end();
    await rm(root, { force: true, recursive: true });
  });
  await admin.query('CREATE DATABASE ' + name);
  process.env.UNFOLD_STORAGE = 'sqlite';
  process.env.UNFOLD_STORE_KEY = randomBytes(32).toString('base64');
  const config = configuration(root, 'live');
  const old = await createApplication(config);
  t.after(() => old.close());
  old.server.listen(0, '127.0.0.1');
  await once(old.server, 'listening');
  const address = old.server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  let active = false;
  let started = false;
  let failed = false;
  let base = '';
  async function launch() {
    started = active = failed = false;
    child = spawn(process.execPath, ['scripts/migrate-postgres.ts', file, origin], {
      env: {
        ...process.env, UNFOLD_STORAGE: 'postgres', PGDATABASE: name, UNFOLD_MODE: 'live',
        UNFOLD_DATA_DIR: join(root, 'new'), UNFOLD_PORT: '0', UNFOLD_HOST: '127.0.0.1',
      }, stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    child.stdout!.on('data', chunk => {
      logs += String(chunk);
      const port = /migration.listening (\d+)/.exec(logs)?.[1];
      if (port && !started) base = 'http://127.0.0.1:' + port;
      active = logs.includes('migration.postgres_active');
      started = Boolean(port) && (active || logs.includes('migration.sqlite_active'));
    });
    child.stderr!.on('data', chunk => {
      if (/migration.worker_failed|^Error: /m.test(String(chunk))) failed = true;
    });
    child.once('exit', () => { failed = true; });
    for (let i = 0; i < 400 && !started && !failed; i++) await wait(25);
    assert.ok(started && !failed, 'migration listener failed');
  }
  await launch();
  if (process.env.UNFOLD_TEST_ENVOY_IMAGE) {
    const proxy = await gateway([Number(new URL(base).port)], { handoff: true });
    t.after(() => proxy.close());
    base = proxy.origin;
  }
  const headers: Record<string, string> = { 'x-unfold-request': '1', 'content-type': 'application/json', connection: 'close' };
  const request = async (path: string, body?: object, timeout = 1500) => {
    const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
    assert.equal(response.status, !body || path === '/api/login' ? 200 : 201);
    if (path === '/api/login') headers.cookie = response.headers.get('set-cookie')!.split(';')[0]!;
    return response.json();
  };
  await request('/api/login', { name: config.auth.bootstrapName, password: config.auth.bootstrapPassword });
  const ids = new Set<string>();
  const write = async () => {
    const result = await request('/api/client-projects', { name: 'Migration ' + ids.size });
    assert.ok(!ids.has(result.project.id));
    ids.add(result.project.id);
  };
  await write();
  const pollStarted = Date.now();
  const poll = request('/api/cockpits/opens?app=orca&machine=sample&wait=2', undefined, 5000).then(result => {
    assert.deepEqual(result.opens, []);
    assert.ok(Date.now() - pollStarted >= 1800);
  });
  poll.catch(() => {});
  await wait(100);
  child!.kill('SIGUSR2');
  let worst = 0;
  let reads = 0;
  for (let i = 0; i < 400 && !active && !failed; i++) {
    const before = Date.now();
    const data = await request('/api/client-projects');
    assert.ok(data.tenants.length);
    reads++;
    if (i % 5 === 0) await write();
    worst = Math.max(worst, Date.now() - before);
    await wait(25);
  }
  await poll;
  assert.ok(!failed && active, 'migration did not finish');
  assert.ok(sealedSource(file));
  assertFenced(file);
  for (let i = 0; i < 80 && old.server.listening; i++) await wait(25);
  assert.equal(old.server.listening, false, 'retire the fenced SQLite listener');
  await write();
  await stop();
  await launch();
  assert.equal(active, true);
  const projects = (await request('/api/client-projects')).tenants.flatMap((entry: { projects: { id: string }[] }) => entry.projects);
  assert.deepEqual(new Set(projects.map((project: { id: string }) => project.id).filter((id: string) => ids.has(id))), ids);
  console.log(JSON.stringify({ event: 'migration.verified', reads, projects: ids.size, longestIterationMs: worst }));
});

test('a changing source postpones the fence, and a crash after sealing recovers only the paired target', {
  skip: process.env.UNFOLD_TEST_POSTGRES !== '1' && 'requires an isolated PostgreSQL server',
}, async t => {
  assert.ok(process.env.PGHOST?.startsWith('/'));
  const root = await mkdtemp(join(tmpdir(), 'unfold-recovery-'));
  const path = join(root, 'unfold.sqlite');
  const admin = new pg.Client({ database: 'postgres' });
  await admin.connect();
  const databases = ['cancel_', 'seal_'].map(prefix => prefix + randomBytes(10).toString('hex'));
  t.after(async () => {
    for (const name of databases) await admin.query('DROP DATABASE IF EXISTS ' + name + ' WITH (FORCE)');
    await admin.end();
    await rm(root, { force: true, recursive: true });
  });
  for (const database of databases) await admin.query('CREATE DATABASE ' + database);
  process.env.UNFOLD_STORAGE = 'sqlite';
  process.env.UNFOLD_STORE_KEY = randomBytes(32).toString('base64');
  const config = configuration(root, 'live');
  const source = await createApplication(config);
  t.after(() => source.close());
  process.env.UNFOLD_STORAGE = 'postgres';
  process.env.PGDATABASE = databases[0]!;
  await assert.rejects(createApplication(config, async (store, target) => {
    const copy = new OnlineCopy(path, store, target);
    try {
      copy.sync();
      source.store.setSecret('sequence', 1);
      assert.equal(copy.seal(), false);
      throw new Error('Cancel before seal');
    } finally { copy.close(); }
  }), /Cancel before seal/);
  assert.equal(sealedSource(path), undefined);
  source.store.setSecret('sequence', 2);
  process.env.PGDATABASE = databases[1]!;
  await assert.rejects(createApplication(config, async (store, target) => {
    const copy = new OnlineCopy(path, store, target);
    try {
      copy.sync();
      source.store.setSecret('sequence', 3);
      assert.equal(copy.seal(), false);
      copy.sync();
      target.finishImport = () => { throw new Error('Crash after seal'); };
      copy.seal();
    } finally { copy.close(); }
  }), /Crash after seal/);
  const resume = sealedSource(path);
  assert.ok(resume);
  assertFenced(path);
  await assert.rejects(createApplication(config), /verified import/);
  process.env.PGDATABASE = databases[0]!;
  await assert.rejects(createApplication(config, { resume }), /ownership changed/);
  process.env.PGDATABASE = databases[1]!;
  const restored = await createApplication(config, { resume });
  assert.equal(restored.store.getSecret('sequence'), 3);
  await restored.close();
});
