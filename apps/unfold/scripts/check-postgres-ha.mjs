import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { userInfo } from 'node:os';
import pg from 'pg';
import { archiveRecoveryPoint, restoreAfterLoss } from './check-postgres-recovery.mjs';
import { failover } from './check-postgres-failover.mjs';

const root = mkdtempSync('/tmp/unfold-ha-');
const env = { PATH: process.env.PATH, HOME: root, PGUSER: userInfo().username, PGHOST: root, PGPORT: '54801', PGDATABASE: 'postgres', LC_ALL: 'C' };
const run = (binary, ...args) => execFileSync(binary, args, { env, timeout: 90000, stdio: ['ignore', 'inherit', 'inherit'] });
const path = index => join(root, 'node-' + index);
const port = index => 54801 + index;
const clients = [];
const running = new Set();
const stop = index => {
  run('pg_ctl', '-D', path(index), '-w', 'stop', '-m', 'fast');
  running.delete(index);
};
async function start(index) {
  appendFileSync(join(path(index), 'postgresql.conf'), "\nlisten_addresses=''\nunix_socket_directories='" + root + "'\nport=" + port(index) + "\n");
  if (index) appendFileSync(join(path(index), 'postgresql.auto.conf'), "primary_conninfo='host=" + root + " port=54801 application_name=replica" + index + "'\n");
  appendFileSync(join(path(index), 'postgresql.conf'), "\nsynchronous_commit='remote_apply'\n");
  if (index === 1) appendFileSync(join(path(index), 'postgresql.auto.conf'), "synchronous_standby_names='ANY 1 (replica2)'\n");
  run('pg_ctl', '-D', path(index), '-w', '-l', join(root, index + '.log'), 'start');
  running.add(index);
  const client = new pg.Client({ database: 'postgres', host: root, port: port(index), ssl: false, statement_timeout: 10000 });
  await client.connect();
  clients[index] = client;
  return client;
}
async function eventually(check, reason = 'Replication did not catch up') {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (await check()) return;
    await wait(100);
  }
  throw new Error(reason);
}
try {
  run('initdb', '-D', path(0), '--no-locale', '-E', 'UTF8', '--auth-host=reject', '--auth-local=trust');
  mkdirSync(join(root, 'archive'));
  const destination = join(root, 'archive', '%f');
  const archive = 'if test -e ' + destination + '; then cmp -s %p ' + destination + '; else cp %p ' + destination + '.tmp && mv ' + destination + '.tmp ' + destination + '; fi';
  appendFileSync(join(path(0), 'postgresql.conf'), "\narchive_mode=on\narchive_command='" + archive + "'\n");
  const primary = await start(0);
  for (const index of [1, 2]) {
    run('pg_basebackup', '-D', path(index), '-X', 'stream', '-R', '-c', 'fast');
    await start(index);
  }
  await primary.query("ALTER SYSTEM SET synchronous_standby_names='ANY 1 (replica1,replica2)'");
  await primary.query('SELECT pg_reload_conf()');
  await eventually(async () => (await primary.query("SELECT count(*) FROM pg_stat_replication WHERE sync_state='quorum' AND state='streaming'")).rows[0].count === '2');
  const gateway = {};
  if (process.env.UNFOLD_TEST_ENVOY_IMAGE) {
    gateway.DOCKER_HOST = execFileSync('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim();
    assert.ok(gateway.DOCKER_HOST.startsWith('unix:///'));
    gateway.UNFOLD_TEST_ENVOY_IMAGE = process.env.UNFOLD_TEST_ENVOY_IMAGE;
  }
  execFileSync(process.execPath, ['--test', '--test-force-exit', 'test/postgres-ha.test.ts', 'test/postgres-migration.test.ts'], {
    env: { ...env, ...gateway, UNFOLD_TEST_POSTGRES: '1' }, stdio: 'inherit', timeout: 90000
  });
  if (gateway.UNFOLD_TEST_ENVOY_IMAGE) {
    await primary.query('CREATE DATABASE mcp_gateway');
    const result = execFileSync(process.execPath, ['--test', '--test-force-exit', '--test-name-pattern=^MCP gateway', 'test/mcp-http.test.ts'], {
      env: { ...env, ...gateway, PGDATABASE: 'mcp_gateway', UNFOLD_TEST_POSTGRES: '1' }, encoding: 'utf8', timeout: 60000
    });
    assert.ok(result.includes('mcp.gateway.verified'), 'The MCP gateway test did not run');
    process.stdout.write(result);
  }
  await primary.query('CREATE TABLE acknowledged (id int PRIMARY KEY); INSERT INTO acknowledged VALUES (1)');
  await clients[2].end();
  stop(2);
  await primary.query('INSERT INTO acknowledged VALUES (2)');
  const lsn = (await primary.query('SELECT pg_current_wal_flush_lsn() AS lsn')).rows[0].lsn;
  await eventually(async () => (await clients[1].query('SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn AS ready', [lsn])).rows[0].ready);
  await start(2);
  const projectIds = await failover(env, primary, async () => {
    await primary.end();
    stop(0);
  }, async () => {
    run('pg_ctl', '-D', path(1), '-w', 'promote');
    appendFileSync(join(path(2), 'postgresql.auto.conf'), "primary_conninfo='host=" + root + " port=54802 application_name=replica2'\n");
    run('pg_ctl', '-D', path(2), 'reload');
  }, eventually);
  for (const id of projectIds) {
    const audit = await clients[1].query('SELECT count(*) FROM unfold.audit_records WHERE strpos(event, $1) > 0', [id]);
    assert.equal(audit.rows[0].count, '1');
    const actions = await clients[1].query('SELECT count(*) FROM unfold.action_records WHERE target_id=$1', [id]);
    assert.equal(actions.rows[0].count, '1');
  }
  assert.deepEqual((await clients[1].query('SELECT id FROM acknowledged ORDER BY id')).rows, [{ id: 1 }, { id: 2 }]);
  await clients[1].query('INSERT INTO acknowledged VALUES (3)');
  console.log('A synchronized standby retained both committed writes and accepted a write after promotion.');
  await archiveRecoveryPoint(root, run, clients[1], eventually);
  for (const index of [2, 1]) {
    await clients[index].end();
    stop(index);
  }
  assert.equal(running.size, 0);
  await restoreAfterLoss(root, run, projectIds, eventually);
} finally {
  for (const client of clients) if (running.has(client.port - port(0))) await client.end();
  for (const index of [...running].reverse()) stop(index);
  rmSync(root, { recursive: true, force: true });
}
