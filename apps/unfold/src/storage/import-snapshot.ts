import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import type { Store } from '../store.ts';
import type { Postgres } from './postgres.ts';
import type { Row } from './database.ts';

export function identifier(name: string) {
  if (!/^[a-z][a-z0-9_]*$/i.test(name)) throw new Error('Unsupported database identifier');
  return '"' + name + '"';
}

export function copy(source: DatabaseSync, target: Postgres, table: string, withoutRowid: boolean) {
  const name = identifier(table);
  const fields = source.prepare('PRAGMA table_info(' + name + ')').all().map(row => String(row.name));
  if (!withoutRowid) fields.push('rowid');
  const columns = fields.map(identifier).join(',');
  const read = source.prepare('SELECT ' + fields.map(key => identifier(key) + ' AS ' + identifier(key)).join(',') + ' FROM ' + name);
  const batch: Row[] = [];
  let count = 0;
  let bytes = 0;
  function flush() {
    if (!batch.length) return;
    const values: unknown[] = [];
    const marks = batch.map(row => '(' + fields.map(key => '$' + values.push(row[key])).join(',') + ')');
    const inserted = target.query('INSERT INTO ' + name + '(' + columns + ') VALUES ' + marks.join(',') + ' RETURNING ' + columns, values).rows;
    if (inserted.length !== batch.length || inserted.some((row, i) => fields.some(key => !isDeepStrictEqual(row[key], batch[i]![key])))) {
      throw new Error('Row verification failed for ' + table);
    }
    count += batch.length;
    bytes = 0;
    batch.length = 0;
  }
  for (const row of read.iterate()) {
    batch.push(row);
    for (const value of Object.values(row)) bytes += typeof value === 'string' ? Buffer.byteLength(value) : value instanceof Uint8Array ? value.byteLength : 8;
    if (batch.length >= 100 || bytes >= 1024 * 1024) flush();
  }
  flush();
  if (target.query('SELECT count(*) AS total FROM ' + name).rows[0]?.total !== count) throw new Error('Count mismatch for ' + table);
  const identities = target.query("SELECT column_name FROM information_schema.columns WHERE table_schema='unfold' AND table_name=$1 AND is_identity='YES'", [table]);
  for (const { column_name } of identities.rows) {
    const field = identifier(String(column_name));
    const previous = source.prepare("SELECT 1 FROM sqlite_schema WHERE name='sqlite_sequence'").get() ?
      source.prepare('SELECT seq FROM sqlite_sequence WHERE name=?').get(table)?.seq ?? 0 : 0;
    target.query('SELECT setval(pg_get_serial_sequence($1,$2), greatest(1,coalesce(max(' + field + '),0),$3::bigint), count(*)>0 OR $3::bigint>0) FROM ' + name, [table, column_name, previous]);
  }
  return count;
}

export function importSnapshot(path: string, store: Store, target: Postgres) {
  const source = new DatabaseSync(path, { readOnly: true });
  try {
    source.exec('BEGIN');
    const version = source.prepare('PRAGMA data_version').get()?.data_version;
    if (source.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' || source.prepare('PRAGMA foreign_key_check').get()) throw new Error('Invalid SQLite snapshot');
    const tables = source.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'").all();
    const destination = target.query("SELECT tablename FROM pg_tables WHERE schemaname='unfold'").rows.map(row => String(row.tablename));
    if (!tables.some(row => row.name === 'users') || !tables.some(row => row.name === 'internal_state')) throw new Error('Expected an Unfold snapshot');
    for (const table of tables) if (!destination.includes(String(table.name))) throw new Error('Unmapped snapshot table ' + table.name);
    target.beginImport();
    try {
      target.query('SET CONSTRAINTS ALL DEFERRED');
      target.query('TRUNCATE ' + destination.map(identifier).join(',') + ' RESTART IDENTITY');
      let rows = 0;
      for (const table of tables) rows += copy(source, target, String(table.name), /WITHOUT ROWID/i.test(String(table.sql)));
      store.checkEncryptionKey();
      source.exec('COMMIT');
      if (source.prepare('PRAGMA data_version').get()?.data_version !== version) throw new Error('Source changed during copy');
      target.query('SET CONSTRAINTS ALL IMMEDIATE');
      target.finishImport();
      console.log(JSON.stringify({ event: 'postgres.snapshot_verified', tables: tables.length, rows }));
    } catch (error) { target.exec('ROLLBACK'); throw error; }
  } finally { source.close(); }
}
