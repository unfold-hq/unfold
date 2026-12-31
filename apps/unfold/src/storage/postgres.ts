import { setTimeout as wait } from 'node:timers/promises';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import type { Database, Parameter, Row } from './database.ts';
import { postgresQuery } from './sql.ts';

export class Postgres implements Database {
  private channel = new MessageChannel();
  private signal = new Int32Array(new SharedArrayBuffer(4));
  private worker = new Worker(new URL('./postgres-worker.ts', import.meta.url), {
    workerData: { port: this.channel.port2, signal: this.signal },
    transferList: [this.channel.port2]
  });
  private importing = false;
  private closed = false;
  private leadership: (() => void)[] = [];
  private heartbeat?: NodeJS.Timeout;
  private elected = false;
  private activeLocks = 0;
  private ready = false;
  private readonly role = process.env.UNFOLD_ROLLOUT_ROLE;
  get leader() { return this.elected && !this.closed; }
  acquire(key: string) {
    const acquired = this.query('SELECT pg_try_advisory_lock(840108, hashtext($1))::int AS held', [key]);
    if (acquired.rows[0]?.held !== 1) return undefined;
    this.activeLocks++;
    let released = false;
    return () => {
      if (!released && !this.closed) this.query('SELECT pg_advisory_unlock(840108, hashtext($1))', [key]);
      if (!released) this.activeLocks--;
      released = true;
    };
  }
  onLeadership(start: () => void) {
    if (this.leader) start();
    else this.leadership.push(start);
  }
  private discarded = false;
  isTransaction = false;
  constructor(importing = false, recovering?: string) {
    this.worker.unref();
    this.worker.on('error', () => this.abort());
    try {
      this.request('open');
      this.query('SELECT pg_advisory_lock(840107, 1)');
      this.importing = importing;
      if (importing) {
        this.query("CREATE SCHEMA unfold; COMMENT ON SCHEMA unfold IS 'importing'");
      } else {
        const status = this.query("SELECT obj_description(oid,'pg_namespace') AS marker FROM pg_namespace WHERE nspname='unfold'").rows[0];
        if (recovering) {
          if (!/^[0-9a-f-]{36}$/.test(recovering) || ![`sealed-${recovering}`, `unfold-v1:${recovering}`].includes(String(status?.marker))) throw new Error('SQLite ownership changed');
          this.importing = true;
        } else if (!status && process.env.UNFOLD_POSTGRES_BOOTSTRAP === 'empty') {
          this.query("CREATE SCHEMA unfold; COMMENT ON SCHEMA unfold IS 'unfold-v1'");
        } else if (!/^unfold-v1(?::[0-9a-f-]{36})?$/.test(String(status?.marker))) throw new Error('PostgreSQL requires a verified import or explicit empty bootstrap');
      }
    } catch (error) { this.abort(); throw error; }
  }

  beginImport() {
    if (!this.importing || this.isTransaction) throw new Error('Import requires a new schema');
    this.exec('BEGIN IMMEDIATE');
  }
  finishImport(id?: string) {
    if (!this.importing || !this.isTransaction) throw new Error('No import in progress');
    if (id && !/^[0-9a-f-]{36}$/.test(id)) throw new Error('SQLite ownership changed');
    this.query("COMMENT ON SCHEMA unfold IS 'unfold-v1" + (id ? ':' + id : '') + "'");
    this.exec('COMMIT');
    this.importing = false;
  }
  initialized(onLoss: () => void) {
    this.query('SELECT pg_advisory_unlock(840107, 1)');
    this.ready = true;
    const tick = () => {
      const probe = this.probe();
      if (probe.recovering || Date.now() < (probe.electionAfter ?? 0)) return;
      if (probe.rows[0]?.ok !== 1) throw new Error('PostgreSQL primary unavailable');
      if (this.elected || (this.role !== undefined && !this.role.endsWith('-primary'))) return;
      if (this.query('SELECT pg_try_advisory_lock(840107, 2)::int AS elected').rows[0]?.elected !== 1) return;
      this.elected = true;
      for (const start of this.leadership.splice(0)) start();
    };
    tick();
    this.heartbeat = setInterval(() => {
      try { tick(); }
      catch { clearInterval(this.heartbeat); onLoss(); }
    }, 1000).unref();
  }
  private replicatedUntil = 0;
  replicationReady() { return !this.closed && Date.now() < this.replicatedUntil; }
  private probe() {
    this.replicatedUntil = 0;
    const result = this.request('probe', 'SELECT 1 AS ok WHERE NOT pg_is_in_recovery()');
    if (result.replicated) this.replicatedUntil = Date.now() + 3000;
    return result;
  }
  healthy() {
    try { return this.probe().rows[0]?.ok === 1; }
    catch { return false; }
  }
  readable() {
    try { return this.request('read', "SELECT 1 AS ok FROM pg_namespace WHERE nspname='unfold' AND obj_description(oid,'pg_namespace') ~ '^unfold-v1(:[0-9a-f-]{36})?$'").rows[0]?.ok === 1; }
    catch { return false; }
  }
  private waiting?: Promise<boolean>;
  private queued = 0;
  async waitForWriter() {
    if (this.closed || this.queued >= 256) return false;
    this.queued++;
    try {
      if (!this.waiting) this.waiting = this.waitUntilWritable().finally(() => { this.waiting = undefined; });
      return await this.waiting;
    } finally { this.queued--; }
  }
  private async waitUntilWritable() {
    const deadline = Date.now() + 8500;
    while (!this.closed && Date.now() < deadline) {
      if (this.healthy()) return true;
      await wait(80);
    }
    return false;
  }
  location() { return null; }
  private abort() {
    this.closed = true;
    this.channel.port1.close();
    void this.worker.terminate();
  }
  close() {
    clearInterval(this.heartbeat);
    if (this.closed) return;
    try { this.request('close'); } finally { this.abort(); }
  }
  private request(command: string, text?: string, values?: unknown[]): { rows: Row[]; changes: number; recovering?: boolean; replicated?: boolean; electionAfter?: number } {
    if (this.closed) throw new Error('PostgreSQL connection is closed');
    if (this.discarded) throw Object.assign(new Error('PostgreSQL connection is closed'), { code: 'TRANSACTION_LOST' });
    Atomics.store(this.signal, 0, 0);
    const reconnect = this.ready && !this.isTransaction && !this.activeLocks;
    const transaction = this.ready && this.isTransaction && !this.activeLocks;
    this.channel.port1.postMessage({ command, text, values, reconnect, transaction, elected: this.elected });
    if (Atomics.wait(this.signal, 0, 0, 20000) === 'timed-out') {
      this.abort();
      throw new Error('PostgreSQL connection timed out');
    }
    const result = receiveMessageOnPort(this.channel.port1)?.message;
    if (result?.discarded) this.discarded = true;
    if (!result || result.lost) this.abort();
    if (!result || result.error) {
      const code = this.discarded ? 'TRANSACTION_LOST' : result?.error ?? 'connection';
      throw Object.assign(new Error(`PostgreSQL ${code} at ${result?.position ?? '-'} in ${text?.split(/\s+/).slice(0, 3).join(' ') ?? command}`), { code });
    }
    return result;
  }

  query(text: string, values: unknown[] = []) { return this.request('query', text, values); }

  exec(sql: string) {
    const statements = sql.replace(/(CREATE TRIGGER [^;]+); END;/g, '$1;');
    for (const statement of statements.split(';').map(part => part.trim()).filter(Boolean)) {
      if (/^PRAGMA (journal_mode|synchronous|foreign_keys|busy_timeout|optimize|wal_checkpoint)\b/i.test(statement)) continue;
      if (/^DROP TRIGGER IF EXISTS outbound_sign_off_(recorded|ended)$/.test(statement)) continue;
      if (statement.startsWith('CREATE TRIGGER')) {
        const match = /^CREATE TRIGGER IF NOT EXISTS (audit_\w+) BEFORE (DELETE|UPDATE) ON (audit_\w+)(?: WHEN (.*?))? BEGIN SELECT RAISE\(ABORT, '([^']+)'\)$/.exec(statement);
        if (!match) throw new Error('Unknown audit trigger');
        const [, name, action, table, condition, message] = match;
        const when = condition?.replaceAll('IS NOT OLD.', 'IS DISTINCT FROM OLD.') ?? 'true';
        this.query(`CREATE OR REPLACE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF ${when} THEN RAISE EXCEPTION '${message}'; END IF;
            RETURN ${action === 'DELETE' ? 'OLD' : 'NEW'};
          END $$;
          CREATE OR REPLACE TRIGGER ${name} BEFORE ${action} ON ${table} FOR EACH ROW EXECUTE FUNCTION ${name}()`);
        continue;
      }
      if (this.discarded && /^ROLLBACK$/i.test(statement)) {
        this.isTransaction = false;
        this.discarded = false;
        continue;
      }
      if (/^BEGIN( IMMEDIATE)?$/i.test(statement)) {
        this.query('BEGIN');
        this.isTransaction = true;
        try { this.query('SELECT pg_advisory_xact_lock(840107, 3)'); }
        catch (error) { this.exec('ROLLBACK'); throw error; }
      } else {
        this.prepare(statement).run();
        if (statement.startsWith('CREATE TABLE IF NOT EXISTS users (')) this.query('CREATE UNIQUE INDEX IF NOT EXISTS users_name_folded ON users(lower(name))');
        if (/^(ROLLBACK|COMMIT)$/i.test(statement)) this.isTransaction = false;
      }
    }
  }

  prepare(sql: string) {
    const execute = (args: Parameter[]) => {
      const { text, values } = postgresQuery(sql, args);
      return /^SELECT\s/i.test(text) && !/;|\b(?:pg_\w+|nextval|setval)\s*\(|\bFOR\s+(?:UPDATE|SHARE)\b/i.test(text)
        ? this.request('read', text, values) : this.query(text, values);
    };
    const all = (...args: Parameter[]) => execute(args).rows;
    return {
      get: (...args: Parameter[]) => all(...args)[0],
      all, iterate: all,
      run: (...args: Parameter[]) => {
        const { changes, rows } = execute(args);
        return { changes, lastInsertRowid: Number(rows[0]?.id ?? 0) };
      }
    };
  }
}
