import assert from 'node:assert/strict';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

export async function archiveRecoveryPoint(root, run, primary, eventually) {
  const data = join(root, 'restore');
  run('pg_basebackup', '-p', String(primary.port), '-D', data, '-X', 'stream', '-c', 'fast');
  run('pg_verifybackup', data);
  await primary.query('INSERT INTO acknowledged VALUES (4)');
  await primary.query("SELECT pg_create_restore_point('unfold_before_loss')");
  await primary.query('INSERT INTO acknowledged VALUES (5)');
  const { rows } = await primary.query('SELECT pg_walfile_name(pg_switch_wal()) AS segment');
  await eventually(() => existsSync(join(root, 'archive', rows[0].segment)), 'The restore point was not archived');
}

export async function restoreAfterLoss(root, run, projectIds, eventually) {
  const data = join(root, 'restore');
  const port = 54804;
  appendFileSync(join(data, 'postgresql.auto.conf'), [
    '', "listen_addresses=''", "unix_socket_directories='" + root + "'", 'port=' + port,
    "synchronous_standby_names=''", "primary_conninfo=''", 'archive_mode=off',
    "restore_command='cp " + root + "/archive/%f %p'",
    "recovery_target_name='unfold_before_loss'", "recovery_target_action='promote'", ''
  ].join('\n'));
  writeFileSync(join(data, 'recovery.signal'), '');
  const client = new pg.Client({ database: 'postgres', host: root, port, ssl: false, statement_timeout: 10000 });
  run('pg_ctl', '-D', data, '-w', '-l', join(root, 'recovery.log'), 'start');
  try {
    await client.connect();
    await eventually(async () => !(await client.query('SELECT pg_is_in_recovery() AS recovering')).rows[0].recovering, 'Recovery did not reach the restore point');
    assert.deepEqual((await client.query('SELECT id FROM acknowledged ORDER BY id')).rows.map(row => row.id), [1, 2, 3, 4]);
    const projects = await client.query(`SELECT c.id,
      (SELECT count(*)::int FROM unfold.audit_records a WHERE strpos(a.event, c.id)>0) AS audits,
      (SELECT count(*)::int FROM unfold.action_records a WHERE a.target_id=c.id) AS actions
      FROM unfold.client_projects c ORDER BY c.id`);
    assert.deepEqual(projects.rows, [...projectIds].sort().map(id => ({ id, audits: 1, actions: 1 })));
    await client.query('INSERT INTO acknowledged VALUES (6)');
    console.log(JSON.stringify({ event: 'recovery.verified', projects: projects.rowCount, writable: true }));
  } finally {
    await client.end().finally(() => run('pg_ctl', '-D', data, '-w', 'stop', '-m', 'fast'));
  }
}
