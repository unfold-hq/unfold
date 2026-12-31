import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { copy, identifier } from './import-snapshot.ts';
import type { Postgres } from './postgres.ts';
import type { Store } from '../store.ts';

const events = ['INSERT', 'UPDATE', 'DELETE'];
const trigger = (table: string, event: string) => identifier('unfold_capture_' + table + '_' + event);
const revision = (source: DatabaseSync) => source.prepare('PRAGMA schema_version').get()!.schema_version;

export function sealedSource(path: string) {
  const source = new DatabaseSync(path, { readOnly: true });
  try {
    if (!source.prepare("SELECT 1 FROM sqlite_schema WHERE name='unfold_handoff'").get()) return;
    const owner = source.prepare('SELECT id,fenced FROM unfold_handoff').get();
    if (!owner || !owner.fenced) throw new Error('Migration already in progress');
    return String(owner.id);
  } finally { source.close(); }
}

export class OnlineCopy {
  private source: DatabaseSync;
  private target: Postgres;
  private store: Store;
  private tables = new Map<string, boolean>();
  private versions = new Map<string, number>();
  private dependents = new Map<string, string[]>();
  private generation: unknown;
  private id = randomUUID();
  private fenced = false;
  private idle = false;

  constructor(path: string, store: Store, target: Postgres) {
    if (!existsSync(path)) throw new Error('Expected an Unfold snapshot');
    this.store = store;
    this.target = target;
    this.source = new DatabaseSync(path, { timeout: 500 });
    try { this.install(); }
    catch (error) { this.source.close(); throw error; }
  }

  private install() {
    const source = this.source;
    if (source.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'wal') throw new Error('Online migration requires SQLite WAL');
    source.exec('PRAGMA synchronous=FULL');
    const destination = this.target.query("SELECT tablename FROM pg_tables WHERE schemaname='unfold'").rows.map(row => String(row.tablename));
    const edges = this.target.query(`SELECT confrelid::regclass::text AS parent, conrelid::regclass::text AS child
      FROM pg_constraint WHERE contype='f' AND connamespace='unfold'::regnamespace`);
    for (const edge of edges.rows) {
      const parent = String(edge.parent);
      this.dependents.set(parent, [...this.dependents.get(parent) ?? [], String(edge.child)]);
    }
    source.exec('BEGIN IMMEDIATE');
    const originals = source.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'").all();
    if (!['users', 'internal_state', 'jobs', 'chat_turns', 'refinements'].every(key => originals.some(row => row.name === key))) throw new Error('Expected an Unfold snapshot');
    source.exec('CREATE TABLE unfold_handoff (id TEXT PRIMARY KEY, fenced INTEGER NOT NULL); CREATE TABLE unfold_changes (name TEXT PRIMARY KEY, revision INTEGER NOT NULL)');
    source.prepare('INSERT INTO unfold_handoff VALUES (?,0)').run(this.id);
    for (const row of originals) {
      const table = String(row.name);
      if (!destination.includes(table)) throw new Error('Unmapped snapshot table ' + table);
      this.tables.set(table, /WITHOUT ROWID/i.test(String(row.sql)));
      source.prepare('INSERT INTO unfold_changes VALUES (?,0)').run(table);
      for (const event of events) source.exec(`CREATE TRIGGER ${trigger(table, event)} BEFORE ${event} ON ${identifier(table)}
        BEGIN
          SELECT RAISE(ABORT,'SQLite writer retired') WHERE (SELECT fenced FROM unfold_handoff) IS NOT 0;
          UPDATE unfold_changes SET revision=revision+1 WHERE name='${table}';
        END`);
    }
    this.generation = revision(source);
    source.exec('COMMIT');
  }

  private current() {
    if (revision(this.source) !== this.generation) throw new Error('SQLite schema changed during migration');
    const rows = this.source.prepare('SELECT name,revision FROM unfold_changes').all();
    if (rows.length !== this.tables.size) throw new Error('Incomplete change journal');
    return new Map(rows.map(row => [String(row.name), Number(row.revision)]));
  }

  sync() {
    const { source, target } = this;
    source.exec('BEGIN');
    try {
      const versions = this.current();
      const initial = !this.versions.size;
      if (initial && (source.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' || source.prepare('PRAGMA foreign_key_check').get())) throw new Error('Invalid SQLite snapshot');
      const dirty = new Set([...this.tables.keys()].filter(name => this.versions.get(name) !== versions.get(name)));
      if (!dirty.size) return 0;
      if (initial) {
        for (const row of target.query("SELECT tablename FROM pg_tables WHERE schemaname='unfold'").rows) dirty.add(String(row.tablename));
      }
      for (const name of dirty) for (const child of this.dependents.get(name) ?? []) dirty.add(child);
      this.idle = !(source.prepare("SELECT 1 FROM jobs WHERE state='running' LIMIT 1").get()
        || source.prepare("SELECT 1 FROM chat_turns WHERE json_extract(body,'$.state')='active' LIMIT 1").get()
        || source.prepare("SELECT 1 FROM refinements WHERE json_type(body,'$.work')='object' LIMIT 1").get());
      target.beginImport();
      target.query('SET CONSTRAINTS ALL DEFERRED');
      target.query('TRUNCATE ' + [...dirty].map(identifier).join(',') + ' RESTART IDENTITY');
      for (const name of dirty) if (this.tables.has(name)) copy(source, target, name, this.tables.get(name)!);
      this.store.checkEncryptionKey();
      target.query('SET CONSTRAINTS ALL IMMEDIATE');
      if (initial) target.query("COMMENT ON SCHEMA unfold IS 'sealed-" + this.id + "'");
      target.exec('COMMIT');
      this.versions = versions;
      return dirty.size;
    } catch (error) {
      if (target.isTransaction) target.exec('ROLLBACK');
      throw error;
    } finally { source.exec('ROLLBACK'); }
  }

  seal() {
    const { source, target } = this;
    if (!this.versions.size || this.fenced) throw new Error('No import in progress');
    if (!this.idle) return false;
    source.exec('BEGIN IMMEDIATE');
    try {
      for (const [table, version] of this.current()) if (this.versions.get(table) !== version) return false;
      if (source.prepare('UPDATE unfold_handoff SET fenced=1 WHERE id=? AND fenced=0').run(this.id).changes !== 1) throw new Error('SQLite ownership changed');
      source.exec('COMMIT');
      this.fenced = true;
      target.beginImport();
      target.finishImport(this.id);
      return true;
    } finally {
      if (source.isTransaction) source.exec('ROLLBACK');
    }
  }

  close() {
    try {
      if (this.fenced) return;
      this.source.exec('BEGIN IMMEDIATE');
      if (!this.source.prepare('SELECT 1 FROM unfold_handoff WHERE id=? AND fenced=0').get(this.id)) throw new Error('SQLite ownership changed');
      for (const name of this.tables.keys()) for (const event of events) this.source.exec('DROP TRIGGER ' + trigger(name, event));
      this.source.exec('DROP TABLE unfold_changes; DROP TABLE unfold_handoff; COMMIT');
    } finally { this.source.close(); }
  }
}
