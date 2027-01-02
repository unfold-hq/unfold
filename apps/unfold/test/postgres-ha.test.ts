import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { createApplication } from '../src/main.ts';
import { ClientProjects } from '../src/integration-store.ts';
import { JobQueue } from '../src/jobs/queue.ts';
import { Postgres } from '../src/storage/postgres.ts';
import { configuration } from './api-support.ts';

test('a verified PostgreSQL import serves three replicas and elects one scheduler without stealing live leases', {
  skip: process.env.UNFOLD_TEST_POSTGRES !== '1' && 'requires an isolated PostgreSQL server',
}, async t => {
  const host = process.env.PGHOST;
  assert.ok(host?.startsWith('/'), 'use a local PostgreSQL socket');
  const admin = new pg.Client({ database: 'postgres' });
  await admin.connect();
  const database = 'unfold_test_' + randomBytes(8).toString('hex');
  const root = await mkdtemp(join(tmpdir(), 'unfold-ha-'));
  const apps: Awaited<ReturnType<typeof createApplication>>[] = [];
  t.after(async () => {
    for (const app of apps) await app.close();
    await admin.query('DROP DATABASE IF EXISTS ' + database + ' WITH (FORCE)');
    await admin.end();
    await rm(root, { force: true, recursive: true });
  });
  await admin.query('CREATE DATABASE ' + database);
  process.env.PGDATABASE = database;
  process.env.UNFOLD_STORAGE = 'sqlite';
  process.env.UNFOLD_STORE_KEY = randomBytes(32).toString('base64');
  const config = configuration(root, 'live');
  const source = await createApplication(config);
  source.store.setSecret('ha-test', { verified: true });
  source.store.addUser({ id: 'alice', name: 'Alice', role: 'operator', passwordHash: '' });
  const projects = new ClientProjects(source.store.db, config);
  const at = new Date().toISOString();
  const project = projects.create('default', 'Shared files', { brief: 'Always read this.' }, 'Alice', at);
  const bytes = Buffer.from([0, 1, 2, 255, 0, 254]);
  const document = projects.putFile(project.id, 'sample.bin', bytes, 'Alice', at, true);
  await source.close();
  process.env.UNFOLD_STORAGE = 'postgres';
  const file = join(root, 'unfold.sqlite');
  await assert.rejects(createApplication(config), /verified import/);
  const migration = await createApplication(config, file);
  await migration.close();
  await assert.rejects(createApplication(config, file), /42P06/);
  async function replica() {
    const app = await createApplication(configuration(await mkdtemp(join(root, 'replica-')), 'live'));
    apps.push(app);
    await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const address = app.server.address();
    assert.ok(address && typeof address !== 'string');
    const base = 'http://127.0.0.1:' + address.port;
    assert.equal((await fetch(base + '/readyz')).status, 200);
    assert.deepEqual(app.store.getSecret('ha-test'), { verified: true });
    assert.equal(app.store.getUserByName('ALICE')?.id, 'alice');
    const replicaProjects = new ClientProjects(app.store.db, config);
    assert.equal(replicaProjects.project(project.id)?.brief, 'Always read this.');
    assert.equal(replicaProjects.files(project.id)[0]?.onDemand, true);
    assert.deepEqual(replicaProjects.filesForTenant('default').get(project.id), [document]);
    assert.equal(replicaProjects.filesForTenant('other').size, 0);
    assert.deepEqual(replicaProjects.content(project.id, document.id), bytes);
    assert.ok(app.store.db instanceof Postgres);
    return { app, db: app.store.db, base };
  }
  process.env.UNFOLD_ROLLOUT_ROLE = 'candidate';
  const candidate = await replica();
  assert.equal(candidate.db.leader, false);
  const writable = candidate.db.healthy;
  const readable = candidate.db.readable;
  const waitForWriter = candidate.db.waitForWriter;
  try {
    candidate.db.healthy = () => false;
    candidate.db.readable = () => true;
    const ready = await fetch(candidate.base + '/readyz');
    assert.equal(ready.status, 200);
    assert.equal((await ready.json()).status, 'read_only');
    candidate.db.readable = () => false;
    assert.equal((await fetch(candidate.base + '/readyz')).status, 503);
    candidate.db.waitForWriter = async () => false;
    const blocked = await fetch(candidate.base + '/api/client-projects', { method: 'POST' });
    assert.equal(blocked.status, 503);
    assert.equal(blocked.headers.get('retry-after'), '1');
    assert.equal((await fetch(candidate.base + '/healthz')).status, 200);
  } finally {
    candidate.db.healthy = writable;
    candidate.db.readable = readable;
    candidate.db.waitForWriter = waitForWriter;
  }
  process.env.UNFOLD_ROLLOUT_ROLE = 'candidate-primary';
  const first = await replica();
  first.app.resumeRefinements();
  const credentials = { name: config.auth.bootstrapName, password: config.auth.bootstrapPassword };
  const headers = { 'x-unfold-request': '1', 'content-type': 'application/json' };
  const login = await fetch(candidate.base + '/api/login', { method: 'POST', headers, body: JSON.stringify(credentials) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  for (const phase of ['before', 'after', 'both']) {
    const record = candidate.app.store.recordAction.bind(candidate.app.store);
    const exec = candidate.db.exec.bind(candidate.db);
    let interrupted = false;
    let attempted = false;
    let receiptLost = false;
    candidate.app.store.recordAction = input => {
      attempted = true;
      if (!interrupted && phase !== 'after') {
        interrupted = true;
        candidate.db.query('SELECT pg_terminate_backend(pg_backend_pid())');
      }
      record(input);
    };
    candidate.db.exec = sql => {
      exec(sql);
      if (attempted && !receiptLost && sql === 'COMMIT' && phase !== 'before') {
        receiptLost = true;
        throw Object.assign(new Error('Lost commit response'), { code: 'TRANSACTION_LOST' });
      }
    };
    try {
      const name = 'Interrupted ' + phase + ' commit';
      const response = await fetch(candidate.base + '/api/client-projects', { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify({ name }) });
      assert.equal(interrupted, phase !== 'after');
      assert.equal(receiptLost, phase !== 'before');
      assert.equal(response.status, 201);
      const { project: { id } } = await response.json();
      const stored = first.db.query("SELECT id FROM client_projects WHERE body::json->>'name'=$1", [name]);
      assert.deepEqual(stored.rows, [{ id }]);
      assert.equal(first.db.query('SELECT count(*) AS n FROM action_records WHERE target_id=$1', [id]).rows[0]?.n, 1);
      assert.equal(first.db.query('SELECT count(*) AS n FROM audit_records WHERE strpos(event,$1)>0', [id]).rows[0]?.n, 1);
    } finally {
      candidate.db.exec = exec;
      candidate.app.store.recordAction = record;
    }
  }
  const session = first.db.query('SELECT pg_backend_pid() AS pid').rows[0]!.pid;
  await admin.query('SELECT pg_terminate_backend($1)', [session]);
  await delay(150);
  assert.equal(first.db.healthy(), true);
  assert.notEqual(first.db.query('SELECT pg_backend_pid() AS pid').rows[0]!.pid, session);
  assert.equal(first.db.leader, true);
  assert.equal(first.db.query('SELECT count(*) AS n FROM pg_locks WHERE locktype=\'advisory\' AND pid=pg_backend_pid() AND classid=840107 AND objid=2').rows[0]?.n, 1);
  const blocker = new pg.Client({ database });
  await blocker.connect();
  try {
    for (const operation of ['read', 'write']) {
      const pid = first.db.query('SELECT pg_backend_pid() AS pid').rows[0]!.pid;
      assert.equal(typeof pid, 'number');
      await blocker.query('BEGIN; LOCK TABLE unfold.users IN ACCESS EXCLUSIVE MODE');
      const interrupted = blocker.query('SELECT pg_sleep(0.12); SELECT pg_terminate_backend(' + pid + '); COMMIT');
      if (operation === 'read') assert.equal(first.app.store.getUserByName('Alice')?.id, 'alice');
      else assert.throws(() => first.db.prepare("UPDATE users SET name='Retry' WHERE id='alice'").run(), /PostgreSQL/);
      await interrupted;
      assert.equal(first.app.store.getUserByName('Alice')?.id, 'alice');
      assert.notEqual(first.db.query('SELECT pg_backend_pid() AS pid').rows[0]!.pid, pid);
    }
  } finally { await blocker.end(); }
  for (const active of ['transaction', 'chat']) {
    const busy = new Postgres();
    try {
      busy.initialized(() => assert.fail('Unexpected heartbeat'));
      const pid = busy.query('SELECT pg_backend_pid() AS pid').rows[0]!.pid;
      if (active === 'transaction') {
        busy.exec('BEGIN IMMEDIATE');
        busy.query("UPDATE users SET name='Pending' WHERE id='alice'");
      } else assert.ok(busy.acquire('owned-chat'));
      await admin.query('SELECT pg_terminate_backend($1)', [pid]);
      await delay(100);
      assert.throws(() => busy.query('SELECT 1'), /PostgreSQL/);
      if (active === 'transaction') {
        assert.throws(() => busy.exec('COMMIT'), /PostgreSQL/);
        busy.exec('ROLLBACK');
        assert.equal(busy.healthy(), true);
        assert.equal(busy.query("SELECT name FROM users WHERE id='alice'").rows[0]?.name, 'Alice');
      } else assert.equal(busy.healthy(), false);
      assert.equal(first.app.store.getUserByName('Alice')?.id, 'alice');
    } finally { busy.close(); }
  }
  const queue = new JobQueue(first.app.store);
  const now = Date.now();
  queue.enqueue('test', 'one', {}, now, { guarantee: 'at_most_once' });
  assert.equal(queue.lease('test', now, 1).length, 1);
  const second = await replica();
  const third = await replica();
  const release = second.db.acquire('chat');
  assert.ok(release);
  assert.equal(third.db.acquire('chat'), undefined);
  release();
  const takeover = third.db.acquire('chat');
  assert.ok(takeover);
  takeover();
  const standby = new JobQueue(second.app.store);
  assert.equal(standby.get('test', 'one')?.state, 'running');
  assert.equal(standby.lease('test', now, 1).length, 0);
  assert.deepEqual([first.db.leader, second.db.leader, third.db.leader], [true, false, false]);
  first.app.store.setSecret('shared', 42);
  assert.equal(third.app.store.getSecret('shared'), 42);
  await first.app.close();
  for (let turn = 0; turn < 30 && !second.db.leader && !third.db.leader; turn++) {
    assert.equal((await fetch(second.base + '/readyz')).status, 200);
    await delay(100);
  }
  assert.notEqual(second.db.leader, third.db.leader);
  assert.equal(candidate.db.leader, false);
  assert.equal(standby.get('test', 'one')?.state, 'running');
  assert.equal(third.app.store.getSecret('shared'), 42);
});
