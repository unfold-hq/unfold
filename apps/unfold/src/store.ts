import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync, existsSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import type { Session, Event, PermissionRequest, User } from './types.ts';
import type { Ask } from './ask/types.ts';
import type { RunJudgement } from './run-health/judge.ts';
import type { DeciderKindGuess, TripwireHit, TripwireRunState, TripwireVerdict } from './tripwire/reader.ts';
import { type ActionRecord, type ActionTarget, startActions } from './action-records.ts';
import type { IssueState } from './tasks.ts';
import type { FlagOverride } from './flags.ts';
import type { RolloutSpec, Segment } from './flag-rollouts.ts';
import { editorIdleDays, editorRotationGraceMs } from './auth.ts';
import type { NowSnooze } from './now-snoozes.ts';
import { storedMemberships, type Membership } from './tenancy.ts';

export type StoredUser = User & { passwordHash: string };
/** One write to a stored account: the account before (undefined for a new one) and after, inside the write's transaction. */
export type AccountChange = { before?: StoredUser; after: StoredUser };
/** One change to an administrator flag override. */
export type FlagAuditEntry = { flagKey: string; action: 'override_set' | 'override_cleared' | 'rollout_set' | 'rollout_cleared' | 'segment_set' | 'segment_deleted'; variant: string | null; reason: string; actor: string; at: string };
/** Distinct people who saw each variant of a flag, and who then did each tracked thing, with the summed values. */
export type FlagExperiment = { exposures: Record<string, number>; conversions: { event: string; variant: string; people: number; value: number }[] };
export type Login = { tokenHash: string; userId: string; expiresAt: string };
/** A person's sign-in tokens, kept encrypted and bound to one browser login so Unfold can prove that person to Ploeg. */
export type PersonGrant = { userId: string; subject: string; accessToken: string; accessExpiresAt: number; refreshToken?: string };
/** A credential issued to one editor after its person approved the sign-in in a browser. The token itself is never stored. */
/**
 * An editor credential. `familyId` and `familyExpiresAt` name the approval it descends from through rotations and the
 * moment no rotation reaches past; a credential approved before rotation existed is its own family. `rotatedAt` is set
 * once a newer credential replaced it.
 */
export type EditorCredential = { id: string; tokenHash: string; userId: string; label: string; scope: 'editor'; createdAt: string; expiresAt: string; lastUsedAt?: string; familyId?: string; familyExpiresAt?: string; rotatedAt?: string };
/** A note an administrator posts on the Status page while something affects the workbench. */
export type StatusNote = { id: string; severity: 'info' | 'degraded' | 'outage'; text: string; author: string; createdAt: string; resolvedAt?: string; resolvedBy?: string };

const retiredCostStatus = 'pending';
const userQuery = 'SELECT users.*, user_memberships.memberships AS memberships FROM users LEFT JOIN user_memberships ON user_memberships.user_id = users.id';

function parsedJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

function restoreAsk(body: string): Ask {
  const ask: Ask = JSON.parse(body);
  if ((ask.costStatus as string) === retiredCostStatus) ask.costStatus = 'provisional';
  return ask;
}

function eventFromRow(row: Record<string, unknown>): Event {
  return { id: Number(row.id), sessionId: String(row.session_id), type: String(row.type), at: String(row.at), actor: String(row.actor), ...(row.run_id ? { runId: String(row.run_id) } : {}), data: JSON.parse(String(row.data)) };
}

/**
 * The store key from `UNFOLD_STORE_KEY`: 32 bytes as base64, base64url or 64 hex characters, or `undefined` when unset.
 * A value that is set but malformed throws, so a workbench never silently falls back to a key file on its volume.
 */
export function storeKeyFromEnvironment(env: Record<string, string | undefined> = process.env): Buffer | undefined {
  return parsedStoreKey('UNFOLD_STORE_KEY', env.UNFOLD_STORE_KEY);
}

function parsedStoreKey(variable: string, text: string | undefined): Buffer | undefined {
  const value = text?.trim();
  if (!value) return undefined;
  const key = /^[0-9a-fA-F]{64}$/.test(value) ? Buffer.from(value, 'hex') : /^[A-Za-z0-9+/_-]{43}=?$/.test(value) ? Buffer.from(value.replace(/=$/, ''), 'base64url') : undefined;
  if (key?.length !== 32) throw new Error(`${variable} must be 32 bytes as base64 or 64 hex characters`);
  return key;
}

/** The keys a {@link Store} opens with: `UNFOLD_STORE_KEY` and, while the key is rotated, the one it replaces from `UNFOLD_STORE_KEY_PREVIOUS`. */
export function storeKeysFromEnvironment(env: Record<string, string | undefined> = process.env): StoreOptions {
  const key = storeKeyFromEnvironment(env);
  const previousKey = parsedStoreKey('UNFOLD_STORE_KEY_PREVIOUS', env.UNFOLD_STORE_KEY_PREVIOUS);
  if (previousKey && !key) throw new Error('UNFOLD_STORE_KEY_PREVIOUS is set without UNFOLD_STORE_KEY, the key that replaces it');
  return { ...(key ? { key } : {}), ...(previousKey ? { previousKey } : {}) };
}

function seal(key: Buffer, id: string, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(id));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

function open(key: Buffer, id: string, ciphertext: string): string {
  const bytes = Buffer.from(ciphertext, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}

function opens(key: Buffer, id: string, ciphertext: string): string | undefined {
  try { return open(key, id, ciphertext); } catch { return undefined; }
}

const storageGuide = 'https://github.com/unfold-hq/unfold/blob/development/apps/unfold/docs/operations/storage.md';

/** How a store gets the key that encrypts its internal state; without `key` it keeps one in a file next to the database. What only `previousKey` opens is sealed again under `key`. */
export type StoreOptions = { key?: Buffer; previousKey?: Buffer };

/**
 * Removes the internal secrets of the database at `path` that none of the keys open, for an installation whose store
 * key is lost, and returns how many of each kind. The kind is the part of a secret's id before its colon.
 */
export function forgetUnreadableSecrets(path: string, options: StoreOptions): Record<string, number> {
  const keyPath = `${path}.key`;
  const keys = [options.key, options.previousKey, existsSync(keyPath) ? readFileSync(keyPath) : undefined].filter(key => key?.length === 32) as Buffer[];
  if (!keys.length) throw new Error('No store key: set UNFOLD_STORE_KEY to the key Unfold uses from now on');
  if (!existsSync(path)) throw new Error(`No database at ${path}`);
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    const forgotten: Record<string, number> = {};
    for (const { id, ciphertext } of db.prepare('SELECT id, ciphertext FROM internal_state ORDER BY id').all() as { id: string; ciphertext: string }[]) {
      if (keys.some(key => opens(key, id, ciphertext) !== undefined)) continue;
      db.prepare('DELETE FROM internal_state WHERE id=?').run(id);
      const kind = id.split(':')[0]!;
      forgotten[kind] = (forgotten[kind] ?? 0) + 1;
    }
    db.exec('COMMIT');
    return forgotten;
  } finally { db.close(); }
}

export class Store {
  db: DatabaseSync;
  private encryptionKey: Buffer;

  constructor(path: string, options: StoreOptions = {}) {
    const keyPath = `${path}.key`;
    let fileKey: Buffer | undefined;
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      if (options.key) fileKey = existsSync(keyPath) ? readFileSync(keyPath) : undefined;
      else {
        if (!existsSync(keyPath)) writeFileSync(keyPath, randomBytes(32), { mode: 0o600, flag: 'wx' });
        chmodSync(keyPath, 0o600);
      }
    }
    this.encryptionKey = options.key ?? (path === ':memory:' ? randomBytes(32) : readFileSync(keyPath));
    if (this.encryptionKey.length !== 32) throw new Error('Invalid internal state encryption key');
    this.db = new DatabaseSync(path);
    if (path !== ':memory:') chmodSync(path, 0o600);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, updated_at TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner_id);
      CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL REFERENCES sessions(id), type TEXT NOT NULL, at TEXT NOT NULL, actor TEXT NOT NULL, run_id TEXT, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS events_session ON events(session_id,id);
      CREATE TABLE IF NOT EXISTS permissions (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, role TEXT NOT NULL, password_hash TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS user_memberships (user_id TEXT PRIMARY KEY REFERENCES users(id), memberships TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS logins (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS editor_credentials (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL REFERENCES users(id), label TEXT NOT NULL, scope TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, last_used_at TEXT);
      CREATE INDEX IF NOT EXISTS editor_credentials_user ON editor_credentials(user_id);
      CREATE TABLE IF NOT EXISTS internal_state (id TEXT PRIMARY KEY, ciphertext TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS card_identities (user_id TEXT PRIMARY KEY, logins TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS card_binders (user_id TEXT PRIMARY KEY, started_at TEXT NOT NULL, seen_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS card_seen (user_id TEXT NOT NULL, work_item_id TEXT NOT NULL, seen_at TEXT NOT NULL, snapshot TEXT NOT NULL, PRIMARY KEY (user_id, work_item_id));
      CREATE TABLE IF NOT EXISTS card_packs (user_id TEXT NOT NULL, pack_id TEXT NOT NULL, opened_at TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (user_id, pack_id));
      CREATE TABLE IF NOT EXISTS card_pulls (user_id TEXT NOT NULL, work_item_id TEXT NOT NULL, pack_id TEXT NOT NULL, pattern TEXT NOT NULL, alt_art INTEGER, full_art INTEGER NOT NULL, gold_signature INTEGER NOT NULL, odds_version TEXT NOT NULL, message TEXT NOT NULL, digest TEXT NOT NULL, pulled_at TEXT NOT NULL, PRIMARY KEY (user_id, work_item_id));
      CREATE TABLE IF NOT EXISTS card_worlds (user_id TEXT NOT NULL, work_item_id TEXT NOT NULL, updated_at TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (user_id, work_item_id));
      CREATE TABLE IF NOT EXISTS card_themes (id TEXT PRIMARY KEY, version INTEGER NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS card_theme_versions (theme_id TEXT NOT NULL, version INTEGER NOT NULL, saved_at TEXT NOT NULL, saved_by TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(theme_id, version));
      CREATE TABLE IF NOT EXISTS card_assets (id TEXT PRIMARY KEY, purpose TEXT NOT NULL, media_type TEXT NOT NULL, bytes INTEGER NOT NULL, created_at TEXT NOT NULL, created_by TEXT NOT NULL, content BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS status_notes (id TEXT PRIMARY KEY, severity TEXT NOT NULL, text TEXT NOT NULL, author TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT, resolved_by TEXT);
      CREATE TABLE IF NOT EXISTS product_event (id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL, actor TEXT NOT NULL, session TEXT NOT NULL, name TEXT NOT NULL, screen TEXT NOT NULL DEFAULT '', work_item_id INTEGER, shift_id INTEGER, props TEXT NOT NULL DEFAULT '{}', at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS product_event_at ON product_event(at);
      CREATE TABLE IF NOT EXISTS product_event_daily (tenant_id TEXT NOT NULL, day TEXT NOT NULL, name TEXT NOT NULL, screen TEXT NOT NULL DEFAULT '', count INTEGER NOT NULL, actors INTEGER NOT NULL, PRIMARY KEY (tenant_id, day, name, screen));
      CREATE TABLE IF NOT EXISTS asks (id TEXT PRIMARY KEY, work_item_id TEXT NOT NULL, asker_id TEXT NOT NULL, created_at TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS asks_work_item ON asks(work_item_id, created_at);
      CREATE INDEX IF NOT EXISTS asks_asker ON asks(asker_id, created_at);
      CREATE TABLE IF NOT EXISTS run_judgements (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, work_item_id TEXT NOT NULL, at TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS run_judgements_run ON run_judgements(run_id, at);
      CREATE TABLE IF NOT EXISTS tripwire_hits (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, work_item_id TEXT NOT NULL, team TEXT NOT NULL, seq INTEGER NOT NULL, at TEXT NOT NULL, check_name TEXT NOT NULL, score INTEGER NOT NULL, decider TEXT NOT NULL, model TEXT NOT NULL, excerpt TEXT NOT NULL, verdict TEXT, verdict_by TEXT, verdict_at TEXT);
      CREATE INDEX IF NOT EXISTS tripwire_hits_work_item ON tripwire_hits(work_item_id, at);
      CREATE TABLE IF NOT EXISTS tripwire_runs (run_id TEXT PRIMARY KEY, work_item_id TEXT NOT NULL, team TEXT NOT NULL, cursor INTEGER NOT NULL, screened INTEGER NOT NULL, missed INTEGER NOT NULL, transcript TEXT NOT NULL, seen TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS tripwire_runs_work_item ON tripwire_runs(work_item_id);
      CREATE TABLE IF NOT EXISTS decider_kinds (run_id TEXT PRIMARY KEY, work_item_id TEXT NOT NULL, kind TEXT, score INTEGER NOT NULL, decider TEXT NOT NULL, model TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS action_records (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT NOT NULL, user_name TEXT NOT NULL, role TEXT NOT NULL, channel TEXT NOT NULL, action TEXT NOT NULL, method TEXT NOT NULL, target_kind TEXT, target_id TEXT, inputs TEXT NOT NULL, confirmation TEXT, status INTEGER NOT NULL, outcome TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS action_records_user ON action_records(user_id, id);
      CREATE INDEX IF NOT EXISTS action_records_target ON action_records(target_kind, target_id, id);
      CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, status TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, last_error TEXT, url TEXT, filed_at TEXT, issue TEXT);
      CREATE INDEX IF NOT EXISTS reports_due ON reports(status, next_attempt_at);
      CREATE TABLE IF NOT EXISTS report_files (report_id TEXT NOT NULL REFERENCES reports(id), name TEXT NOT NULL, type TEXT NOT NULL, content BLOB NOT NULL, PRIMARY KEY (report_id, name));
      CREATE TABLE IF NOT EXISTS report_follow (report_id TEXT PRIMARY KEY REFERENCES reports(id), state TEXT, checked_at TEXT NOT NULL, seen_at TEXT);
      CREATE TABLE IF NOT EXISTS report_desk (report_id TEXT PRIMARY KEY REFERENCES reports(id), opened_at TEXT, opened_by TEXT, opened_name TEXT, work TEXT, outcome TEXT, closed_at TEXT);
      CREATE TABLE IF NOT EXISTS report_notes (report_id TEXT NOT NULL REFERENCES reports(id), user_id TEXT NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS report_notes_report ON report_notes(report_id, at);
      CREATE TABLE IF NOT EXISTS agent_host_views (user_id TEXT NOT NULL, session_id TEXT NOT NULL, session_flags INTEGER NOT NULL, chat_flags INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, session_id));
      CREATE TABLE IF NOT EXISTS changeset_reviews (user_id TEXT NOT NULL, session_id TEXT NOT NULL, file_id TEXT NOT NULL, digest TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, session_id, file_id));
      CREATE TABLE IF NOT EXISTS flag_choices (user_id TEXT NOT NULL, flag_key TEXT NOT NULL, enabled INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, flag_key));
      CREATE TABLE IF NOT EXISTS now_snoozes (user_id TEXT NOT NULL, key TEXT NOT NULL, fingerprint TEXT NOT NULL, kind TEXT NOT NULL, until_at TEXT, created_at TEXT NOT NULL, PRIMARY KEY (user_id, key));
      CREATE TABLE IF NOT EXISTS flag_overrides (flag_key TEXT PRIMARY KEY, variant TEXT NOT NULL, reason TEXT NOT NULL, set_by TEXT NOT NULL, set_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS flag_rollouts (flag_key TEXT PRIMARY KEY, spec TEXT NOT NULL, set_by TEXT NOT NULL, set_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS flag_segments (name TEXT PRIMARY KEY, spec TEXT NOT NULL, set_by TEXT NOT NULL, set_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS flag_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, flag_key TEXT NOT NULL, action TEXT NOT NULL, variant TEXT, reason TEXT NOT NULL, actor TEXT NOT NULL, at TEXT NOT NULL);
    `);
    this.addEditorFamilyColumns();
    this.db.exec('PRAGMA optimize=0x10002');
    if (options.key && path !== ':memory:') this.adoptKey(keyPath, fileKey, options.previousKey);
  }

  private addEditorFamilyColumns(): void {
    const columns = new Set((this.db.prepare("SELECT name FROM pragma_table_info('editor_credentials')").all() as { name: string }[]).map(row => row.name));
    for (const column of ['family_id', 'family_expires_at', 'rotated_at']) if (!columns.has(column)) this.db.exec(`ALTER TABLE editor_credentials ADD COLUMN ${column} TEXT`);
  }

  private adoptKey(keyPath: string, fileKey: Buffer | undefined, previousKey: Buffer | undefined): void {
    const formerKeys = [fileKey, previousKey].filter(key => key?.length === 32) as Buffer[];
    const rows = this.db.prepare('SELECT id, ciphertext FROM internal_state').all() as { id: string; ciphertext: string }[];
    const update = this.db.prepare('UPDATE internal_state SET ciphertext=? WHERE id=?');
    let resealed = 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        if (opens(this.encryptionKey, row.id, row.ciphertext) !== undefined) continue;
        const plaintext = formerKeys.map(key => opens(key, row.id, row.ciphertext)).find(text => text !== undefined);
        if (plaintext === undefined) throw new Error(`UNFOLD_STORE_KEY does not open the stored internal state${previousKey ? ', and neither does UNFOLD_STORE_KEY_PREVIOUS' : ''}${fileKey ? ', and neither does the key file' : ''}; start with the key this database was written with, or see "When the key is lost" in ${storageGuide}`);
        update.run(seal(this.encryptionKey, row.id, plaintext), row.id);
        resealed++;
      }
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    if (previousKey) console.error(JSON.stringify({ level: 'info', event: 'store.key_rotated', resealed, message: `Internal state is sealed with UNFOLD_STORE_KEY after resealing ${resealed} of ${rows.length} rows; UNFOLD_STORE_KEY_PREVIOUS is no longer needed.` }));
    if (!fileKey) return;
    this.db.exec('PRAGMA wal_checkpoint(FULL)');
    unlinkSync(keyPath);
    console.error(JSON.stringify({ level: 'info', event: 'store.key_adopted', resealed, message: `Internal state is now sealed with UNFOLD_STORE_KEY; removed the key file next to the database after resealing ${resealed} of ${rows.length} rows.` }));
  }

  close(): void { this.db.close(); }

  private readonly accountObservers: Array<(change: AccountChange) => void> = [];

  /** Calls `observer` after each account write by {@link Store.addUser}, {@link Store.upsertUser} or {@link Store.setMemberships}. */
  observeAccounts(observer: (change: AccountChange) => void): void { this.accountObservers.push(observer); }

  private accountWritten(before: StoredUser | undefined, id: string): void {
    if (!this.accountObservers.length) return;
    const after = this.getUser(id);
    if (after) for (const observer of this.accountObservers) observer({ ...(before ? { before } : {}), after });
  }

  /** Refreshes the query planner's statistics for tables whose contents changed enough to need it. */
  optimize(): void { this.db.exec('PRAGMA optimize'); }

  /** Runs SQLite's `quick_check` and returns each problem it reports; an empty list means the database is intact. */
  quickCheck(): string[] {
    const problems = this.db.prepare('PRAGMA quick_check').all().map(row => String(row.quick_check));
    return problems.length === 1 && problems[0] === 'ok' ? [] : problems;
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const value = fn(); this.db.exec('COMMIT'); return value; }
    catch (error) { if (this.db.isTransaction) this.db.exec('ROLLBACK'); throw error; }
  }

  saveSession(session: Session): void {
    const body = { ...session };
    if (body.workspace) this.setSecret(`workspace:${session.id}`, body.workspace);
    delete body.workspace;
    this.db.prepare('INSERT INTO sessions(id,owner_id,updated_at,body) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,updated_at=excluded.updated_at,body=excluded.body')
      .run(session.id, session.ownerId, session.updatedAt, JSON.stringify(body));
  }

  getSession(id: string): Session | undefined {
    const row = this.db.prepare('SELECT body FROM sessions WHERE id=?').get(id) as { body: string } | undefined;
    return row ? this.restoreSession(row.body) : undefined;
  }

  listSessions(): Session[] {
    return (this.db.prepare('SELECT body FROM sessions ORDER BY updated_at DESC,id').all() as { body: string }[]).map(row => this.restoreSession(row.body));
  }

  /** The owner of every session that is running, waiting for input or exporting its candidate, once per session. */
  activeSessionOwners(): string[] {
    return (this.db.prepare("SELECT owner_id AS owner FROM sessions WHERE json_extract(body,'$.status') IN ('running','waiting_input','exporting')").all() as { owner: string }[]).map(row => row.owner);
  }

  private restoreSession(body: string): Session {
    const session: Session = JSON.parse(body);
    if ((session.costStatus as string) === retiredCostStatus) session.costStatus = 'observed';
    if (!session.teamId && session.crewId) session.teamId = session.crewId;
    session.crewId = session.teamId;
    const workspace = this.getSecret<Session['workspace']>(`workspace:${session.id}`);
    if (workspace) session.workspace = workspace;
    return session;
  }

  appendEvent(sessionId: string, type: string, actor: string, data: Record<string, unknown>, runId?: string): Event {
    const at = new Date().toISOString();
    const result = this.db.prepare('INSERT INTO events(session_id,type,at,actor,run_id,data) VALUES(?,?,?,?,?,?)')
      .run(sessionId, type, at, actor, runId ?? null, JSON.stringify(data));
    return { id: Number(result.lastInsertRowid), sessionId, type, at, actor, ...(runId ? { runId } : {}), data };
  }

  /** Every event of a session after the `after` cursor, oldest first. */
  events(sessionId: string, after = 0): Event[] {
    const rows = this.db.prepare('SELECT * FROM events WHERE session_id=? AND id>? ORDER BY id').all(sessionId, after) as Record<string, unknown>[];
    return rows.map(eventFromRow);
  }

  /** At most `limit` events of a session after the `after` cursor, oldest first; a page shorter than `limit` is the last one. */
  eventPage(sessionId: string, after: number, limit: number): Event[] {
    const rows = this.db.prepare('SELECT * FROM events WHERE session_id=? AND id>? ORDER BY id LIMIT ?').all(sessionId, after, limit) as Record<string, unknown>[];
    return rows.map(eventFromRow);
  }

  /** Inserts or replaces one Ask. Asks live apart from Session events, so no Ask can become an instruction to an agent. */
  saveAsk(ask: Ask): void {
    this.db.prepare('INSERT INTO asks(id,work_item_id,asker_id,created_at,body) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body')
      .run(ask.id, ask.workItemId, ask.askerId, ask.createdAt, JSON.stringify(ask));
  }

  getAsk(id: string): Ask | undefined {
    const row = this.db.prepare('SELECT body FROM asks WHERE id=?').get(id) as { body: string } | undefined;
    return row ? restoreAsk(row.body) : undefined;
  }

  /** At most `limit` Asks about one Work Item, newest first. */
  /** Records one action a person took (system ADR-0037). */
  recordAction(record: Omit<ActionRecord, 'id'>): void {
    this.db.prepare('INSERT INTO action_records(at,user_id,user_name,role,channel,action,method,target_kind,target_id,inputs,confirmation,status,outcome) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(record.at, record.userId, record.userName, record.role, record.channel, record.action, record.method, record.target?.kind ?? null, record.target?.id ?? null, JSON.stringify(record.inputs), record.confirmation, record.status, record.outcome);
  }

  /**
   * Action records newest first, optionally of one person, about one target, with one outcome or through one channel,
   * taken from `from` up to and including `to` (ISO times), older than `before` (an id), at most `limit`. `handOffs` keeps only POSTs and DELETEs about a task or a Work Item
   * on a route ending in `/handoff`, hand-offs and take-backs, and the starts of work and of a guide in Unfold itself.
   */
  actionRecords(filter: { userId?: string; target?: ActionTarget; outcome?: ActionRecord['outcome']; channel?: string; from?: string; to?: string; before?: number; handOffs?: boolean; limit: number }): ActionRecord[] {
    const where: string[] = [];
    const values: (string | number)[] = [];
    if (filter.userId) { where.push('user_id=?'); values.push(filter.userId); }
    if (filter.handOffs) { where.push("method IN ('POST','DELETE') AND target_kind IN ('task','work-item') AND (action LIKE '%/handoff' OR action IN (" + startActions.map(() => '?').join(',') + '))'); values.push(...startActions); }
    if (filter.target) { where.push('target_kind=? AND target_id=?'); values.push(filter.target.kind, filter.target.id); }
    if (filter.outcome) { where.push('outcome=?'); values.push(filter.outcome); }
    if (filter.channel) { where.push('channel=?'); values.push(filter.channel); }
    if (filter.from) { where.push('at>=?'); values.push(filter.from); }
    if (filter.to) { where.push('at<=?'); values.push(filter.to); }
    if (filter.before) { where.push('id<?'); values.push(filter.before); }
    const rows = this.db.prepare(`SELECT * FROM action_records${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`).all(...values, filter.limit) as Record<string, any>[];
    return rows.map(row => ({ id: Number(row.id), at: String(row.at), userId: String(row.user_id), userName: String(row.user_name), role: String(row.role), channel: String(row.channel), action: String(row.action), method: String(row.method), target: row.target_kind ? { kind: row.target_kind, id: String(row.target_id) } : null, inputs: JSON.parse(String(row.inputs)), confirmation: row.confirmation ?? null, status: Number(row.status), outcome: row.outcome }));
  }

  /** The people and channels in the Action Records, optionally of one person: each person with their latest name and how many actions they took, and each channel, most used first. */
  actionFacets(userId?: string): { people: { userId: string; userName: string; count: number }[]; channels: { channel: string; count: number }[] } {
    const scope = userId ? ' WHERE user_id=?' : '';
    const values = userId ? [userId] : [];
    const people = this.db.prepare(`SELECT user_id, (SELECT user_name FROM action_records latest WHERE latest.user_id=records.user_id ORDER BY id DESC LIMIT 1) AS user_name, COUNT(*) AS total FROM action_records records${scope} GROUP BY user_id ORDER BY user_name COLLATE NOCASE LIMIT 500`).all(...values) as Record<string, any>[];
    const channels = this.db.prepare(`SELECT channel, COUNT(*) AS total FROM action_records${scope} GROUP BY channel ORDER BY total DESC, channel LIMIT 100`).all(...values) as Record<string, any>[];
    return { people: people.map(row => ({ userId: String(row.user_id), userName: String(row.user_name), count: Number(row.total) })), channels: channels.map(row => ({ channel: String(row.channel), count: Number(row.total) })) };
  }

  asksAbout(workItemId: string, limit: number): Ask[] {
    return (this.db.prepare('SELECT body FROM asks WHERE work_item_id=? ORDER BY created_at DESC, id DESC LIMIT ?').all(workItemId, limit) as { body: string }[]).map(row => restoreAsk(row.body));
  }

  /** Stores one judge verdict on a running Run (RFC-0007). Verdicts live apart from Session events, so none can become an instruction to an agent. */
  saveRunJudgement(judgement: RunJudgement): void {
    this.db.prepare('INSERT INTO run_judgements(id,run_id,work_item_id,at,body) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body')
      .run(judgement.id, judgement.runId, judgement.workItemId, judgement.at, JSON.stringify(judgement));
  }

  /** At most `limit` judge verdicts on one Run, newest first. */
  runJudgements(runId: string, limit = 20): RunJudgement[] {
    return (this.db.prepare('SELECT body FROM run_judgements WHERE run_id=? ORDER BY at DESC, id DESC LIMIT ?').all(runId, limit) as { body: string }[]).map(row => JSON.parse(row.body) as RunJudgement);
  }

  /** How many judge verdicts one Run has. */
  countRunJudgements(runId: string): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS count FROM run_judgements WHERE run_id=?').get(runId) as { count: number }).count);
  }

  /** One judge verdict by id. */
  getRunJudgement(id: string): RunJudgement | undefined {
    const row = this.db.prepare('SELECT body FROM run_judgements WHERE id=?').get(id) as { body: string } | undefined;
    return row ? JSON.parse(row.body) as RunJudgement : undefined;
  }

  /** The tripwire reader's state for one Run: its cursor, counts and the tool calls it already screened. */
  tripwireRun(runId: string): TripwireRunState | undefined {
    const row = this.db.prepare('SELECT * FROM tripwire_runs WHERE run_id=?').get(runId) as Record<string, any> | undefined;
    return row ? tripwireRunOf(row) : undefined;
  }

  /** The tripwire reader's state for every Run of one Work Item it has seen. */
  tripwireRunsOf(workItemId: string): TripwireRunState[] {
    return (this.db.prepare('SELECT * FROM tripwire_runs WHERE work_item_id=? ORDER BY run_id').all(workItemId) as Record<string, any>[]).map(tripwireRunOf);
  }

  /** Stores a Run's new tripwire state and the hits found since the last one in one transaction, so a restart never screens a tool call twice or loses a hit. */
  recordTripwire(state: TripwireRunState, hits: TripwireHit[]): void {
    this.transaction(() => {
      const insert = this.db.prepare('INSERT INTO tripwire_hits(id,run_id,work_item_id,team,seq,at,check_name,score,decider,model,excerpt) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING');
      for (const hit of hits) insert.run(hit.id, hit.runId, hit.workItemId, hit.team, hit.seq, hit.at, hit.check, hit.score, hit.decider.name, hit.decider.model, hit.excerpt);
      this.db.prepare('INSERT INTO tripwire_runs(run_id,work_item_id,team,cursor,screened,missed,transcript,seen,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(run_id) DO UPDATE SET cursor=excluded.cursor,screened=excluded.screened,missed=excluded.missed,transcript=excluded.transcript,seen=excluded.seen,updated_at=excluded.updated_at')
        .run(state.runId, state.workItemId, state.team, state.cursor, state.screened, state.missed, state.transcript, JSON.stringify(state.seen), state.updatedAt);
    });
  }

  /** Stores the decider's Work Kind guess for one Run (RFC-0009), or that it made none (`kind` null), once: a later guess for the same Run is ignored. */
  saveDeciderKind(guess: DeciderKindGuess): void {
    this.db.prepare('INSERT INTO decider_kinds(run_id,work_item_id,kind,score,decider,model,at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(run_id) DO NOTHING').run(guess.runId, guess.workItemId, guess.kind, guess.score, guess.decider.name, guess.decider.model, guess.at);
  }

  /** The decider's Work Kind guess for one Run, when it was asked. */
  deciderKind(runId: string): DeciderKindGuess | undefined {
    const row = this.db.prepare('SELECT * FROM decider_kinds WHERE run_id=?').get(runId) as Record<string, any> | undefined;
    return row ? { runId: String(row.run_id), workItemId: String(row.work_item_id), kind: row.kind ?? null, score: Number(row.score), decider: { name: String(row.decider), model: String(row.model) }, at: String(row.at) } : undefined;
  }

  /** At most `limit` tripwire hits on one Work Item's Runs, newest first. */
  tripwireHits(workItemId: string, limit = 200): TripwireHit[] {
    return (this.db.prepare('SELECT * FROM tripwire_hits WHERE work_item_id=? ORDER BY at DESC, seq DESC, check_name LIMIT ?').all(workItemId, limit) as Record<string, any>[]).map(tripwireHitOf);
  }

  /** One tripwire hit by id. */
  tripwireHit(id: string): TripwireHit | undefined {
    const row = this.db.prepare('SELECT * FROM tripwire_hits WHERE id=?').get(id) as Record<string, any> | undefined;
    return row ? tripwireHitOf(row) : undefined;
  }

  /** Records whether a person found one tripwire hit right or wrong; a later mark replaces an earlier one. */
  setTripwireVerdict(id: string, verdict: TripwireVerdict, by: string, at: string): void {
    this.db.prepare('UPDATE tripwire_hits SET verdict=?, verdict_by=?, verdict_at=? WHERE id=?').run(verdict, by, at, id);
  }

  /** At most `limit` Asks one person asked, newest first. */
  asksBy(askerId: string, limit: number): Ask[] {
    return (this.db.prepare('SELECT body FROM asks WHERE asker_id=? ORDER BY created_at DESC, id DESC LIMIT ?').all(askerId, limit) as { body: string }[]).map(row => restoreAsk(row.body));
  }

  /** At most `limit` Asks one person asked from `since` until `until`, newest first. */
  asksBetween(askerId: string, since: string, until: string, limit: number): Ask[] {
    return (this.db.prepare('SELECT body FROM asks WHERE asker_id=? AND created_at>=? AND created_at<? ORDER BY created_at DESC, id DESC LIMIT ?').all(askerId, since, until, limit) as { body: string }[]).map(row => restoreAsk(row.body));
  }

  /** The spend facts of at most `limit` sessions one person owns that changed from `since`, newest change first, without their workspace. */
  sessionSpendSince(ownerId: string, since: string, limit: number): Pick<Session, 'id' | 'budgetUsd' | 'spentUsd' | 'observedUsd' | 'costStatus' | 'createdAt' | 'updatedAt'>[] {
    return (this.db.prepare('SELECT body FROM sessions WHERE owner_id=? AND updated_at>=? ORDER BY updated_at DESC, id LIMIT ?').all(ownerId, since, limit) as { body: string }[]).map(row => {
      const { id, budgetUsd, spentUsd, observedUsd, costStatus, createdAt, updatedAt } = JSON.parse(row.body) as Session;
      return { id, budgetUsd, spentUsd, observedUsd, costStatus: (costStatus as string) === retiredCostStatus ? 'observed' : costStatus, createdAt, updatedAt };
    });
  }

  /** Runs one trivial query, proving the database answers without reading or decrypting any stored record. */
  ping(): void { this.db.prepare('SELECT 1').get(); }

  /** When an event of `type` was last recorded for any session. */
  lastEventAt(type: string): string | undefined {
    const row = this.db.prepare('SELECT at FROM events WHERE type=? ORDER BY id DESC LIMIT 1').get(type) as { at: string } | undefined;
    return row?.at;
  }

  addStatusNote(note: StatusNote): void {
    this.db.prepare('INSERT INTO status_notes(id,severity,text,author,created_at) VALUES(?,?,?,?,?)').run(note.id, note.severity, note.text, note.author, note.createdAt);
  }

  resolveStatusNote(id: string, by: string, at: string): StatusNote | undefined {
    this.db.prepare('UPDATE status_notes SET resolved_at=?, resolved_by=? WHERE id=? AND resolved_at IS NULL').run(at, by, id);
    return this.statusNote(this.db.prepare('SELECT * FROM status_notes WHERE id=?').get(id));
  }

  /** Open notes and the notes resolved after `resolvedSince`, newest first. */
  statusNotes(resolvedSince: string): StatusNote[] {
    return this.db.prepare('SELECT * FROM status_notes WHERE resolved_at IS NULL OR resolved_at>=? ORDER BY created_at DESC, id').all(resolvedSince).map(row => this.statusNote(row)!);
  }

  private statusNote(row: unknown): StatusNote | undefined {
    if (!row) return undefined;
    const value = row as Record<string, string | null>;
    return { id: value.id!, severity: value.severity as StatusNote['severity'], text: value.text!, author: value.author!, createdAt: value.created_at!, ...(value.resolved_at ? { resolvedAt: value.resolved_at } : {}), ...(value.resolved_by ? { resolvedBy: value.resolved_by } : {}) };
  }

  /** One person's view of an agent host session, by the id the host advertises for it. A view never set reads as zero. */
  agentHostView(userId: string, sessionId: string): AgentHostView {
    const row = this.db.prepare('SELECT session_flags, chat_flags FROM agent_host_views WHERE user_id=? AND session_id=?').get(userId, sessionId) as { session_flags: number; chat_flags: number } | undefined;
    return { session: Number(row?.session_flags ?? 0), chat: Number(row?.chat_flags ?? 0) };
  }

  setAgentHostView(userId: string, sessionId: string, view: AgentHostView, at: string): void {
    this.db.prepare('INSERT INTO agent_host_views(user_id,session_id,session_flags,chat_flags,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id, session_id) DO UPDATE SET session_flags=excluded.session_flags, chat_flags=excluded.chat_flags, updated_at=excluded.updated_at').run(userId, sessionId, view.session, view.chat, at);
  }

  /** Clears `flags` from every person's view of one agent host session and its chat, and answers the people whose view changed. */
  clearAgentHostFlags(sessionId: string, flags: number, at: string): string[] {
    const changed = (this.db.prepare('SELECT user_id FROM agent_host_views WHERE session_id=? AND ((session_flags & ?) != 0 OR (chat_flags & ?) != 0)').all(sessionId, flags, flags) as { user_id: string }[]).map(row => row.user_id);
    if (changed.length) this.db.prepare('UPDATE agent_host_views SET session_flags=session_flags & ~?, chat_flags=chat_flags & ~?, updated_at=? WHERE session_id=?').run(flags, flags, at, sessionId);
    return changed;
  }

  deleteAgentHostViews(sessionId: string): void { this.db.prepare('DELETE FROM agent_host_views WHERE session_id=?').run(sessionId); }

  /** The files one person marked as reviewed in a session's changeset whose content still has the digest it had when marked; a mark on changed content is dropped. */
  reviewedFiles(userId: string, sessionId: string, current: ReadonlyMap<string, string>): Set<string> {
    const rows = this.db.prepare('SELECT file_id, digest FROM changeset_reviews WHERE user_id=? AND session_id=?').all(userId, sessionId) as { file_id: string; digest: string }[];
    const stale = rows.filter(row => current.get(row.file_id) !== row.digest);
    for (const row of stale) this.db.prepare('DELETE FROM changeset_reviews WHERE user_id=? AND session_id=? AND file_id=?').run(userId, sessionId, row.file_id);
    return new Set(rows.filter(row => current.get(row.file_id) === row.digest).map(row => row.file_id));
  }

  setReviewedFiles(userId: string, sessionId: string, files: ReadonlyMap<string, string>, reviewed: boolean, at: string): void {
    this.transaction(() => {
      for (const [fileId, digest] of files) {
        if (reviewed) this.db.prepare('INSERT INTO changeset_reviews(user_id,session_id,file_id,digest,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id, session_id, file_id) DO UPDATE SET digest=excluded.digest, updated_at=excluded.updated_at').run(userId, sessionId, fileId, digest, at);
        else this.db.prepare('DELETE FROM changeset_reviews WHERE user_id=? AND session_id=? AND file_id=?').run(userId, sessionId, fileId);
      }
    });
  }

  savePermission(request: PermissionRequest): void {
    this.db.prepare('INSERT INTO permissions(id,session_id,body) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').run(request.id, request.sessionId, JSON.stringify(request));
  }

  permissions(sessionId: string): PermissionRequest[] {
    return (this.db.prepare('SELECT body FROM permissions WHERE session_id=? ORDER BY rowid').all(sessionId) as { body: string }[]).map(row => JSON.parse(row.body));
  }

  getPermission(id: string): PermissionRequest | undefined {
    const row = this.db.prepare('SELECT body FROM permissions WHERE id=?').get(id) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : undefined;
  }

  addUser(user: StoredUser): void {
    const insert = () => this.db.prepare('INSERT INTO users(id,name,role,password_hash) VALUES(?,?,?,?)').run(user.id, user.name, user.role, user.passwordHash);
    const memberships = user.memberships;
    const write = () => { insert(); if (memberships) this.writeMemberships(user.id, memberships); this.accountWritten(undefined, user.id); };
    if (this.db.isTransaction) write(); else this.transaction(write);
  }

  /** Stores a user by id and returns the name it holds: `user.name`, or a numbered variant when another account already holds that name. `memberships`, when given, replace the stored ones; otherwise they stay as they are. */
  upsertUser(user: StoredUser): string {
    return this.transaction(() => {
      const before = this.accountObservers.length ? this.getUser(user.id) : undefined;
      const name = this.nameFreeFor(user.id, user.name);
      this.db.prepare('INSERT INTO users(id,name,role,password_hash) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, role=excluded.role').run(user.id, name, user.role, user.passwordHash);
      if (user.memberships) this.writeMemberships(user.id, user.memberships);
      this.accountWritten(before, user.id);
      return name;
    });
  }

  private nameFreeFor(id: string, name: string): string {
    const holder = this.db.prepare('SELECT id FROM users WHERE name=? COLLATE NOCASE');
    for (let attempt = 1; ; attempt++) {
      const suffix = attempt === 1 ? '' : ` (${attempt})`;
      const candidate = name.slice(0, 100 - suffix.length) + suffix;
      const row = holder.get(candidate) as { id: string } | undefined;
      if (!row || row.id === id) return candidate;
    }
  }

  /** Every account, by name. */
  listUsers(): StoredUser[] { return this.db.prepare(`${userQuery} ORDER BY users.name COLLATE NOCASE`).all().map(row => this.user(row)!); }

  /** Gives an account another name and returns the one it got: `name`, or a numbered variant when another account holds it. */
  renameUser(userId: string, name: string): string {
    const free = this.nameFreeFor(userId, name);
    this.db.prepare('UPDATE users SET name=? WHERE id=?').run(free, userId);
    return free;
  }

  setPasswordHash(userId: string, passwordHash: string): void { this.db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHash, userId); }

  getUserByName(name: string): StoredUser | undefined {
    return this.user(this.db.prepare(`${userQuery} WHERE users.name=? COLLATE NOCASE`).get(name));
  }

  getUser(id: string): StoredUser | undefined { return this.user(this.db.prepare(`${userQuery} WHERE users.id=?`).get(id)); }

  /** Replaces the Tenant and Client memberships stored for an existing user. */
  setMemberships(userId: string, memberships: Membership[]): void {
    const before = this.accountObservers.length ? this.getUser(userId) : undefined;
    this.writeMemberships(userId, memberships);
    if (before) this.accountWritten(before, userId);
  }

  /** Whether the identity provider confirmed this account's access, by a sign-in or a directory update, at or after `since`. */
  accessConfirmedSince(userId: string, since: Date): boolean {
    const row = this.db.prepare('SELECT updated_at FROM user_memberships WHERE user_id=?').get(userId) as { updated_at: string } | undefined;
    return row !== undefined && row.updated_at >= since.toISOString();
  }

  private writeMemberships(userId: string, memberships: Membership[]): void {
    this.db.prepare('INSERT INTO user_memberships(user_id,memberships,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET memberships=excluded.memberships, updated_at=excluded.updated_at')
      .run(userId, JSON.stringify(storedMemberships(memberships) ?? []), new Date().toISOString());
  }

  private user(row: unknown): StoredUser | undefined {
    if (!row) return undefined;
    const value = row as Record<string, string | null>;
    const memberships = typeof value.memberships === 'string' ? storedMemberships(parsedJson(value.memberships)) : undefined;
    return { id: value.id!, name: value.name!, role: value.role as User['role'], passwordHash: value.password_hash!, ...(memberships ? { memberships } : {}) };
  }

  createLogin(tokenHash: string, userId: string, expiresAt: string): void {
    this.db.prepare('INSERT INTO logins(token_hash,user_id,expires_at) VALUES(?,?,?)').run(tokenHash, userId, expiresAt);
  }

  getLogin(tokenHash: string): Login | undefined {
    const row = this.db.prepare('SELECT * FROM logins WHERE token_hash=? AND expires_at>?').get(tokenHash, new Date().toISOString()) as Record<string, string> | undefined;
    return row ? { tokenHash: row.token_hash, userId: row.user_id, expiresAt: row.expires_at } : undefined;
  }

  deleteLogin(tokenHash: string): void {
    this.deletePersonGrant(tokenHash);
    this.db.prepare('DELETE FROM logins WHERE token_hash=?').run(tokenHash);
  }

  /** Keeps a person's sign-in tokens for the login `tokenHash` identifies, encrypted like every internal secret. */
  setPersonGrant(tokenHash: string, grant: PersonGrant): void { this.setSecret(`person-grant:${tokenHash}`, grant); }

  /** The sign-in tokens kept for a live login, or undefined once the login has ended or expired. */
  personGrant(tokenHash: string): PersonGrant | undefined {
    if (!this.getLogin(tokenHash)) return undefined;
    return this.getSecret<PersonGrant>(`person-grant:${tokenHash}`);
  }

  deletePersonGrant(tokenHash: string): void { this.deleteSecret(`person-grant:${tokenHash}`); }

  /** The live logins of `userId` that hold sign-in tokens, the one that lasts longest first. */
  personGrantLogins(userId: string): string[] {
    const rows = this.db.prepare("SELECT l.token_hash FROM logins l JOIN internal_state s ON s.id = 'person-grant:' || l.token_hash WHERE l.user_id=? AND l.expires_at>? ORDER BY l.expires_at DESC").all(userId, new Date().toISOString()) as { token_hash: string }[];
    return rows.map(row => row.token_hash);
  }

  /** Deletes the sign-in tokens of every login that has ended or expired, and returns how many it deleted. */
  prunePersonGrants(): number {
    const now = new Date().toISOString();
    return Number(this.db.prepare("DELETE FROM internal_state WHERE id LIKE 'person-grant:%' AND substr(id, 14) NOT IN (SELECT token_hash FROM logins WHERE expires_at>?)").run(now).changes);
  }

  createEditorCredential(credential: EditorCredential): void {
    this.db.prepare('INSERT INTO editor_credentials(id,token_hash,user_id,label,scope,created_at,expires_at,last_used_at,family_id,family_expires_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(credential.id, credential.tokenHash, credential.userId, credential.label, credential.scope, credential.createdAt, credential.expiresAt, credential.lastUsedAt ?? null, credential.familyId ?? null, credential.familyExpiresAt ?? null);
  }

  /**
   * The live editor credential whose token hashes to `tokenHash`: unexpired, used (or approved) within `editorIdleDays`,
   * and either not rotated or rotated less than `editorRotationGraceMs` ago.
   */
  getEditorCredential(tokenHash: string): EditorCredential | undefined {
    return this.editorCredential(this.db.prepare('SELECT * FROM editor_credentials WHERE token_hash=? AND expires_at>? AND COALESCE(last_used_at, created_at)>? AND (rotated_at IS NULL OR rotated_at>?)').get(tokenHash, ...this.editorCutoffs()));
  }

  /** The editor credential whose token hashes to `tokenHash`, whatever its state, or undefined when Unfold holds none. */
  anyEditorCredential(tokenHash: string): EditorCredential | undefined {
    return this.editorCredential(this.db.prepare('SELECT * FROM editor_credentials WHERE token_hash=?').get(tokenHash));
  }

  /** A person's live editor credentials that no rotation replaced, newest first. */
  editorCredentials(userId: string): EditorCredential[] {
    const [now, idle] = this.editorCutoffs();
    return (this.db.prepare('SELECT * FROM editor_credentials WHERE user_id=? AND expires_at>? AND COALESCE(last_used_at, created_at)>? AND rotated_at IS NULL ORDER BY created_at DESC, id').all(userId, now, idle)).map(row => this.editorCredential(row)!);
  }

  /** Marks `rotatedId` rotated at `at` and stores `next` in one transaction. False, storing nothing, when `rotatedId` was already rotated or is gone. */
  rotateEditorCredential(rotatedId: string, at: string, next: EditorCredential): boolean {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const marked = Number(this.db.prepare('UPDATE editor_credentials SET rotated_at=? WHERE id=? AND rotated_at IS NULL').run(at, rotatedId).changes);
      if (marked === 1) this.createEditorCredential(next);
      this.db.exec('COMMIT');
      return marked === 1;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Deletes every editor credential descended from the approval `familyId` names, rotated or not, and returns their token hashes. */
  deleteEditorFamily(familyId: string): string[] {
    const hashes = (this.db.prepare('SELECT token_hash FROM editor_credentials WHERE COALESCE(family_id, id)=?').all(familyId) as { token_hash: string }[]).map(row => row.token_hash);
    this.db.prepare('DELETE FROM editor_credentials WHERE COALESCE(family_id, id)=?').run(familyId);
    return hashes;
  }

  touchEditorCredential(id: string, at: string): void { this.db.prepare('UPDATE editor_credentials SET last_used_at=? WHERE id=?').run(at, id); }

  /** Records a use of the editor credential whose token hashes to `tokenHash`; does nothing for any other sign-in. */
  touchEditorSignIn(tokenHash: string, at: string): void { this.db.prepare('UPDATE editor_credentials SET last_used_at=? WHERE token_hash=?').run(at, tokenHash); }

  private editorCutoffs(): [string, string, string] {
    const now = Date.now();
    return [new Date(now).toISOString(), new Date(now - editorIdleDays * 86_400_000).toISOString(), new Date(now - editorRotationGraceMs).toISOString()];
  }

  /** Deletes one of a person's editor credentials and returns it, or undefined when that person holds no such credential. */
  deleteEditorCredential(userId: string, id: string): EditorCredential | undefined {
    const found = this.editorCredential(this.db.prepare('SELECT * FROM editor_credentials WHERE id=? AND user_id=?').get(id, userId));
    if (found) this.db.prepare('DELETE FROM editor_credentials WHERE id=?').run(id);
    return found;
  }

  deleteEditorCredentialByToken(tokenHash: string): void { this.db.prepare('DELETE FROM editor_credentials WHERE token_hash=?').run(tokenHash); }

  /** When each live browser sign-in of `userId` ends, the one that lasts longest first. */
  loginExpiries(userId: string): string[] {
    return (this.db.prepare('SELECT expires_at FROM logins WHERE user_id=? AND expires_at>? ORDER BY expires_at DESC').all(userId, new Date().toISOString()) as { expires_at: string }[]).map(row => row.expires_at);
  }

  /** The hashes of every browser login of `userId`, live or not. */
  loginHashes(userId: string): string[] { return (this.db.prepare('SELECT token_hash FROM logins WHERE user_id=?').all(userId) as { token_hash: string }[]).map(row => row.token_hash); }

  /** The token hashes of every editor credential of `userId`, live or not. */
  editorCredentialHashes(userId: string): string[] { return (this.db.prepare('SELECT token_hash FROM editor_credentials WHERE user_id=?').all(userId) as { token_hash: string }[]).map(row => row.token_hash); }

  /** The ids of the internal secrets whose id starts with `prefix`. */
  secretIds(prefix: string): string[] { return (this.db.prepare('SELECT id FROM internal_state WHERE substr(id, 1, ?)=?').all(prefix.length, prefix) as { id: string }[]).map(row => row.id); }

  /** Whether `tokenHash` identifies a live sign-in: an unexpired browser login, or an editor credential that is neither expired nor idle. */
  liveSignIn(tokenHash: string): boolean { return Boolean(this.getLogin(tokenHash) ?? this.getEditorCredential(tokenHash)); }

  /** The absolute expiry of the live sign-in `tokenHash` identifies, a browser login or an editor credential, or undefined when it is not live. */
  signInExpiresAt(tokenHash: string): string | undefined { return (this.getLogin(tokenHash) ?? this.getEditorCredential(tokenHash))?.expiresAt; }

  private editorCredential(row: unknown): EditorCredential | undefined {
    if (!row) return undefined;
    const value = row as Record<string, string | null>;
    return { id: String(value.id), tokenHash: String(value.token_hash), userId: String(value.user_id), label: String(value.label), scope: 'editor', createdAt: String(value.created_at), expiresAt: String(value.expires_at), ...(value.last_used_at ? { lastUsedAt: value.last_used_at } : {}), ...(value.family_id ? { familyId: value.family_id } : {}), ...(value.family_expires_at ? { familyExpiresAt: value.family_expires_at } : {}), ...(value.rotated_at ? { rotatedAt: value.rotated_at } : {}) };
  }

  setSecret(id: string, value: unknown): void {
    const ciphertext = seal(this.encryptionKey, id, JSON.stringify(value));
    this.db.prepare('INSERT INTO internal_state(id,ciphertext) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET ciphertext=excluded.ciphertext').run(id, ciphertext);
  }

  getSecret<T>(id: string): T | undefined {
    const row = this.db.prepare('SELECT ciphertext FROM internal_state WHERE id=?').get(id) as { ciphertext: string } | undefined;
    if (!row) return undefined;
    return JSON.parse(open(this.encryptionKey, id, row.ciphertext));
  }

  deleteSecret(id: string): void { this.db.prepare('DELETE FROM internal_state WHERE id=?').run(id); }

  /** A person's Labs choices: flag key to true (opted in) or false (opted out). A flag without a choice is absent. */
  flagChoices(userId: string): Record<string, boolean> {
    const rows = this.db.prepare('SELECT flag_key, enabled FROM flag_choices WHERE user_id=?').all(userId) as { flag_key: string; enabled: number }[];
    return Object.fromEntries(rows.map(row => [row.flag_key, row.enabled === 1]));
  }

  /** Records or clears (`null`) a person's Labs choice for one flag. */
  setFlagChoice(userId: string, flagKey: string, enabled: boolean | null, at: string): void {
    if (enabled === null) this.db.prepare('DELETE FROM flag_choices WHERE user_id=? AND flag_key=?').run(userId, flagKey);
    else this.db.prepare('INSERT INTO flag_choices(user_id,flag_key,enabled,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,flag_key) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at').run(userId, flagKey, enabled ? 1 : 0, at);
  }

  /** A person's Now snoozes still in force at `at`, oldest first; it first removes their ended ones and those set before `retainedFrom`. */
  nowSnoozes(userId: string, at: string, retainedFrom: string): NowSnooze[] {
    this.db.prepare('DELETE FROM now_snoozes WHERE user_id=? AND ((until_at IS NOT NULL AND until_at<=?) OR created_at<?)').run(userId, at, retainedFrom);
    const rows = this.db.prepare('SELECT key, fingerprint, kind, until_at, created_at FROM now_snoozes WHERE user_id=? ORDER BY created_at, key').all(userId) as { key: string; fingerprint: string; kind: string; until_at: string | null; created_at: string }[];
    return rows.map(row => ({ key: row.key, fingerprint: row.fingerprint, kind: row.kind === 'dismiss' ? 'dismiss' : 'snooze', untilAt: row.until_at, createdAt: row.created_at }));
  }

  /** Keeps or replaces one of a person's Now snoozes, then drops their oldest beyond `limit`. */
  setNowSnooze(userId: string, snooze: NowSnooze, limit: number): void {
    this.transaction(() => {
      this.db.prepare('INSERT INTO now_snoozes(user_id,key,fingerprint,kind,until_at,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,key) DO UPDATE SET fingerprint=excluded.fingerprint, kind=excluded.kind, until_at=excluded.until_at, created_at=excluded.created_at')
        .run(userId, snooze.key, snooze.fingerprint, snooze.kind, snooze.untilAt, snooze.createdAt);
      this.db.prepare('DELETE FROM now_snoozes WHERE user_id=? AND key NOT IN (SELECT key FROM now_snoozes WHERE user_id=? ORDER BY created_at DESC, key DESC LIMIT ?)').run(userId, userId, limit);
    });
  }

  /** Removes one of a person's Now snoozes; another person's snooze with the same key is untouched. */
  clearNowSnooze(userId: string, key: string): void { this.db.prepare('DELETE FROM now_snoozes WHERE user_id=? AND key=?').run(userId, key); }

  /** Every administrator flag override, by flag key. */
  flagOverrides(): Record<string, FlagOverride> {
    const rows = this.db.prepare('SELECT flag_key, variant, reason, set_by, set_at FROM flag_overrides').all() as { flag_key: string; variant: string; reason: string; set_by: string; set_at: string }[];
    return Object.fromEntries(rows.map(row => [row.flag_key, { variant: row.variant, reason: row.reason, by: row.set_by, at: row.set_at }]));
  }

  /** Sets or clears (`null`) an administrator override and appends the change to the flag audit trail, in one transaction. */
  setFlagOverride(flagKey: string, override: FlagOverride | null, actor: string): void {
    this.transaction(() => {
      const at = override?.at ?? new Date().toISOString();
      if (override) this.db.prepare('INSERT INTO flag_overrides(flag_key,variant,reason,set_by,set_at) VALUES(?,?,?,?,?) ON CONFLICT(flag_key) DO UPDATE SET variant=excluded.variant, reason=excluded.reason, set_by=excluded.set_by, set_at=excluded.set_at').run(flagKey, override.variant, override.reason, override.by, override.at);
      else this.db.prepare('DELETE FROM flag_overrides WHERE flag_key=?').run(flagKey);
      this.db.prepare('INSERT INTO flag_audit(flag_key,action,variant,reason,actor,at) VALUES(?,?,?,?,?,?)').run(flagKey, override ? 'override_set' : 'override_cleared', override?.variant ?? null, override?.reason ?? '', actor, at);
    });
  }

  /** Every rollout administrators authored, by flag key. */
  flagRollouts(): Record<string, RolloutSpec> {
    const rows = this.db.prepare('SELECT flag_key, spec FROM flag_rollouts').all() as { flag_key: string; spec: string }[];
    return Object.fromEntries(rows.map(row => [row.flag_key, JSON.parse(row.spec)]));
  }

  /** Stores or clears (`null`) an authored rollout and appends the change to the audit trail, in one transaction. */
  setFlagRollout(flagKey: string, spec: RolloutSpec | null, actor: string, reason: string): void {
    this.transaction(() => {
      const at = new Date().toISOString();
      if (spec) this.db.prepare('INSERT INTO flag_rollouts(flag_key,spec,set_by,set_at) VALUES(?,?,?,?) ON CONFLICT(flag_key) DO UPDATE SET spec=excluded.spec, set_by=excluded.set_by, set_at=excluded.set_at').run(flagKey, JSON.stringify(spec), actor, at);
      else this.db.prepare('DELETE FROM flag_rollouts WHERE flag_key=?').run(flagKey);
      this.db.prepare('INSERT INTO flag_audit(flag_key,action,variant,reason,actor,at) VALUES(?,?,?,?,?,?)').run(flagKey, spec ? 'rollout_set' : 'rollout_cleared', spec ? JSON.stringify(spec) : null, reason, actor, at);
    });
  }

  /** Every segment administrators defined, by name. */
  flagSegments(): Record<string, Segment> {
    const rows = this.db.prepare('SELECT name, spec FROM flag_segments').all() as { name: string; spec: string }[];
    return Object.fromEntries(rows.map(row => [row.name, JSON.parse(row.spec)]));
  }

  /** Stores or deletes (`null`) a segment and appends the change to the audit trail. */
  setFlagSegment(name: string, segment: Segment | null, actor: string): void {
    this.transaction(() => {
      const at = new Date().toISOString();
      if (segment) this.db.prepare('INSERT INTO flag_segments(name,spec,set_by,set_at) VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET spec=excluded.spec, set_by=excluded.set_by, set_at=excluded.set_at').run(name, JSON.stringify(segment), actor, at);
      else this.db.prepare('DELETE FROM flag_segments WHERE name=?').run(name);
      this.db.prepare('INSERT INTO flag_audit(flag_key,action,variant,reason,actor,at) VALUES(?,?,?,?,?,?)').run(`segment:${name}`, segment ? 'segment_set' : 'segment_deleted', segment ? JSON.stringify(segment.audience) : null, segment?.description ?? '', actor, at);
    });
  }

  /** A flag's experiment readout from product events since `since`: people per variant exposed, and tracked events per variant. */
  flagExperiment(flagKey: string, since: string): FlagExperiment {
    const exposed = this.db.prepare(`SELECT json_extract(props, '$."feature_flag.result.variant"') AS variant, COUNT(DISTINCT actor) AS people FROM product_event WHERE name='flag.exposed' AND json_extract(props, '$."feature_flag.key"')=? AND at>=? GROUP BY variant`).all(flagKey, since) as { variant: string | null; people: number }[];
    const tracked = this.db.prepare(`SELECT json_extract(props, '$.event') AS event, json_extract(props, '$."feature_flag.result.variant"') AS variant, COUNT(DISTINCT actor) AS people, COALESCE(SUM(json_extract(props, '$.value')), 0) AS value FROM product_event WHERE name='flag.tracked' AND json_extract(props, '$."feature_flag.key"')=? AND at>=? GROUP BY event, variant ORDER BY event, variant`).all(flagKey, since) as { event: string | null; variant: string | null; people: number; value: number }[];
    return { exposures: Object.fromEntries(exposed.map(row => [String(row.variant ?? 'unknown'), Number(row.people)])), conversions: tracked.map(row => ({ event: String(row.event ?? ''), variant: String(row.variant ?? 'unknown'), people: Number(row.people), value: Number(row.value) })) };
  }

  /** The newest flag audit entries, newest first. */
  flagAudit(limit = 50): FlagAuditEntry[] {
    const rows = this.db.prepare('SELECT flag_key, action, variant, reason, actor, at FROM flag_audit ORDER BY id DESC LIMIT ?').all(limit) as { flag_key: string; action: string; variant: string | null; reason: string; actor: string; at: string }[];
    return rows.map(row => ({ flagKey: row.flag_key, action: row.action as FlagAuditEntry['action'], variant: row.variant, reason: row.reason, actor: row.actor, at: row.at }));
  }

  /** The forge and tracker logins a person listed as theirs, used to find their card copies. */
  cardIdentity(userId: string): { logins: string[]; updatedAt: string } | undefined {
    const row = this.db.prepare('SELECT logins, updated_at FROM card_identities WHERE user_id=?').get(userId) as { logins: string; updated_at: string } | undefined;
    return row ? { logins: JSON.parse(row.logins), updatedAt: row.updated_at } : undefined;
  }

  setCardIdentity(userId: string, logins: string[], at: string): void {
    this.db.prepare('INSERT INTO card_identities(user_id,logins,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET logins=excluded.logins, updated_at=excluded.updated_at').run(userId, JSON.stringify(logins), at);
  }

  /** When a person first opened their binder or a pack, and the moment up to which they have seen their cards' news. */
  binderMark(userId: string): CardBinderMark | undefined {
    const row = this.db.prepare('SELECT started_at, seen_at FROM card_binders WHERE user_id=?').get(userId) as { started_at: string; seen_at: string } | undefined;
    return row ? { startedAt: row.started_at, seenAt: row.seen_at } : undefined;
  }

  /** Creates the binder mark at `at`, or moves its seen moment forward to `seenAt`; it never moves back. */
  markBinder(userId: string, at: string, seenAt: string): CardBinderMark {
    this.db.prepare('INSERT INTO card_binders(user_id,started_at,seen_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET seen_at=MAX(card_binders.seen_at, excluded.seen_at)').run(userId, at, seenAt);
    return this.binderMark(userId)!;
  }

  /** The moment up to which a person has seen one card's news, and the grade and set state they last saw on it. */
  cardSeen(userId: string, workItemId: string): CardSeenMark | undefined {
    const row = this.db.prepare('SELECT seen_at, snapshot FROM card_seen WHERE user_id=? AND work_item_id=?').get(userId, workItemId) as { seen_at: string; snapshot: string } | undefined;
    return row ? { seenAt: row.seen_at, snapshot: JSON.parse(row.snapshot) } : undefined;
  }

  /**
   * Moves a person's seen moment on one card forward to `seenAt` (it never moves back) and stores the snapshot they
   * saw. A person keeps marks for at most `cardSeenLimit` cards; the least recently seen ones are dropped first.
   */
  markCardSeen(userId: string, workItemId: string, seenAt: string, snapshot: CardSeenSnapshot): CardSeenMark {
    this.transaction(() => {
      this.db.prepare('INSERT INTO card_seen(user_id,work_item_id,seen_at,snapshot) VALUES(?,?,?,?) ON CONFLICT(user_id, work_item_id) DO UPDATE SET seen_at=MAX(card_seen.seen_at, excluded.seen_at), snapshot=excluded.snapshot').run(userId, workItemId, seenAt, JSON.stringify(snapshot));
      this.db.prepare('DELETE FROM card_seen WHERE user_id=? AND work_item_id NOT IN (SELECT work_item_id FROM card_seen WHERE user_id=? ORDER BY seen_at DESC, work_item_id LIMIT ?)').run(userId, userId, cardSeenLimit);
    });
    return this.cardSeen(userId, workItemId)!;
  }

  openedPack(userId: string, packId: string): StoredPack | undefined {
    const row = this.db.prepare('SELECT pack_id, opened_at, body FROM card_packs WHERE user_id=? AND pack_id=?').get(userId, packId) as { pack_id: string; opened_at: string; body: string } | undefined;
    return row ? { packId: row.pack_id, openedAt: row.opened_at, ...JSON.parse(row.body) } : undefined;
  }

  openedPacks(userId: string): StoredPack[] {
    return (this.db.prepare('SELECT pack_id, opened_at, body FROM card_packs WHERE user_id=? ORDER BY opened_at, pack_id').all(userId) as { pack_id: string; opened_at: string; body: string }[]).map(row => ({ packId: row.pack_id, openedAt: row.opened_at, ...JSON.parse(row.body) }));
  }

  /**
   * Records an opened pack and the first pulls it drew, in one transaction. A pack opens once per person, and a card's
   * first pull is never replaced: a second open, or a pull for a card that already has one, changes nothing and returns false.
   */
  recordPack(userId: string, pack: StoredPack, pulls: StoredPull[]): boolean {
    return this.transaction(() => {
      const inserted = this.db.prepare('INSERT INTO card_packs(user_id,pack_id,opened_at,body) VALUES(?,?,?,?) ON CONFLICT(user_id, pack_id) DO NOTHING').run(userId, pack.packId, pack.openedAt, JSON.stringify({ period: pack.period, entries: pack.entries, demo: pack.demo }));
      if (!inserted.changes) return false;
      const add = this.db.prepare('INSERT INTO card_pulls(user_id,work_item_id,pack_id,pattern,alt_art,full_art,gold_signature,odds_version,message,digest,pulled_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id, work_item_id) DO NOTHING');
      for (const pull of pulls) add.run(userId, pull.workItemId, pull.packId, pull.pattern, pull.altArt, pull.fullArt ? 1 : 0, pull.goldSignature ? 1 : 0, pull.oddsVersion, pull.message, pull.digest, pull.pulledAt);
      return true;
    });
  }

  /** A person's decoration of their copy of a card, as they last saved it, or undefined. */
  cardWorld(userId: string, workItemId: string): { world: unknown; updatedAt: string } | undefined {
    const row = this.db.prepare('SELECT updated_at, body FROM card_worlds WHERE user_id=? AND work_item_id=?').get(userId, workItemId) as { updated_at: string; body: string } | undefined;
    return row ? { world: JSON.parse(row.body), updatedAt: row.updated_at } : undefined;
  }

  /** Stores a person's decoration of a card, replacing the last one. A person keeps at most `limit` decorations; the least recently changed are dropped first. */
  setCardWorld(userId: string, workItemId: string, world: unknown, at: string, limit: number): void {
    this.transaction(() => {
      this.db.prepare('INSERT INTO card_worlds(user_id,work_item_id,updated_at,body) VALUES(?,?,?,?) ON CONFLICT(user_id, work_item_id) DO UPDATE SET updated_at=excluded.updated_at, body=excluded.body').run(userId, workItemId, at, JSON.stringify(world));
      this.db.prepare('DELETE FROM card_worlds WHERE user_id=? AND work_item_id NOT IN (SELECT work_item_id FROM card_worlds WHERE user_id=? ORDER BY updated_at DESC, work_item_id LIMIT ?)').run(userId, userId, limit);
    });
  }

  /** Forgets a person's decoration of a card; answers whether there was one. */
  deleteCardWorld(userId: string, workItemId: string): boolean {
    return Number(this.db.prepare('DELETE FROM card_worlds WHERE user_id=? AND work_item_id=?').run(userId, workItemId).changes) > 0;
  }

  /** Every first pull a person holds, by Work Item. */
  pulls(userId: string): Map<string, StoredPull> {
    const rows = this.db.prepare('SELECT * FROM card_pulls WHERE user_id=?').all(userId) as Record<string, string | number | null>[];
    return new Map(rows.map(row => [String(row.work_item_id), { workItemId: String(row.work_item_id), packId: String(row.pack_id), pattern: String(row.pattern), altArt: row.alt_art === null ? null : Number(row.alt_art), fullArt: row.full_art === 1, goldSignature: row.gold_signature === 1, oddsVersion: String(row.odds_version), message: String(row.message), digest: String(row.digest), pulledAt: String(row.pulled_at) }]));
  }

  /** Stores one checked batch of product events in one transaction. */
  recordProductEvents(events: StoredProductEvent[]): void {
    const insert = this.db.prepare('INSERT INTO product_event(tenant_id,actor,session,name,screen,work_item_id,shift_id,props,at) VALUES(?,?,?,?,?,?,?,?,?)');
    this.transaction(() => {
      for (const event of events) insert.run(event.tenantId, event.actor, event.session, event.name, event.screen, event.workItemId ?? null, event.shiftId ?? null, JSON.stringify(event.props), event.at);
    });
  }

  /** Stores one report and its files in one transaction, before Unfold tries to file it. */
  saveReport(report: StoredReport, files: StoredReportFile[]): void {
    this.transaction(() => {
      this.db.prepare('INSERT INTO reports(id,user_id,status,title,body,created_at,attempts,next_attempt_at) VALUES(?,?,?,?,?,?,0,?)').run(report.id, report.userId, report.status, report.title, JSON.stringify(report.body), report.createdAt, report.nextAttemptAt ?? null);
      const insert = this.db.prepare('INSERT INTO report_files(report_id,name,type,content) VALUES(?,?,?,?)');
      for (const file of files) insert.run(report.id, file.name, file.type, file.content);
    });
  }

  /** One stored report, or undefined. */
  report(id: string): StoredReport | undefined {
    const row = this.db.prepare('SELECT * FROM reports WHERE id=?').get(id) as Record<string, string | number | null> | undefined;
    return row ? storedReport(row) : undefined;
  }

  /** A stored report's files in the order they were saved. */
  reportFiles(id: string): StoredReportFile[] {
    return (this.db.prepare('SELECT name, type, content FROM report_files WHERE report_id=? ORDER BY rowid').all(id) as { name: string; type: string; content: Uint8Array }[])
      .map(row => ({ name: row.name, type: row.type, content: new Uint8Array(row.content) }));
  }

  /** One person's latest reports, newest first. */
  userReports(userId: string, limit: number): StoredReport[] {
    return (this.db.prepare('SELECT * FROM reports WHERE user_id=? ORDER BY created_at DESC LIMIT ?').all(userId, limit) as Record<string, string | number | null>[]).map(storedReport);
  }

  /** Records the outcome of one filing attempt. */
  updateReport(id: string, change: { status: StoredReport['status']; attempts?: number; nextAttemptAt?: string | null; lastError?: string | null; url?: string | null; filedAt?: string | null; issue?: StoredReportIssue }): void {
    this.db.prepare('UPDATE reports SET status=?, attempts=COALESCE(?,attempts), next_attempt_at=?, last_error=?, url=COALESCE(?,url), filed_at=COALESCE(?,filed_at), issue=COALESCE(?,issue) WHERE id=?')
      .run(change.status, change.attempts ?? null, change.nextAttemptAt ?? null, change.lastError ?? null, change.url ?? null, change.filedAt ?? null, change.issue ? JSON.stringify(change.issue) : null, id);
  }

  /** What the tracker last said about a filed report, when Unfold last asked and when its reporter last looked. */
  reportFollow(id: string): StoredReportFollow | undefined {
    const row = this.db.prepare('SELECT state, checked_at, seen_at FROM report_follow WHERE report_id=?').get(id) as { state: string | null; checked_at: string; seen_at: string | null } | undefined;
    return row ? { ...(row.state ? { state: JSON.parse(row.state) } : {}), checkedAt: row.checked_at, ...(row.seen_at ? { seenAt: row.seen_at } : {}) } : undefined;
  }

  /** Records what the tracker said about a filed report at `checkedAt`; `state` is absent when the tracker could not be read. */
  saveReportFollow(id: string, state: FollowedIssue | undefined, checkedAt: string): void {
    this.db.prepare('INSERT INTO report_follow(report_id,state,checked_at) VALUES(?,?,?) ON CONFLICT(report_id) DO UPDATE SET state=COALESCE(excluded.state,report_follow.state), checked_at=excluded.checked_at')
      .run(id, state ? JSON.stringify(state) : null, checkedAt);
  }

  /** Marks one filed report as seen by its reporter up to `at`. */
  markReportSeen(id: string, at: string): void {
    this.db.prepare("INSERT INTO report_follow(report_id,checked_at,seen_at) VALUES(?,'1970-01-01T00:00:00.000Z',?) ON CONFLICT(report_id) DO UPDATE SET seen_at=excluded.seen_at").run(id, at);
  }

  /** Filed reports created after `since` that Unfold last asked about before `checkedBefore`, or before `elsewhereBefore` when they stayed in an earlier tracker, skipping those closed before `closedBefore`; least recently asked first. */
  followDue(since: string, checkedBefore: string, elsewhereBefore: string, closedBefore: string, limit: number): StoredReport[] {
    return (this.db.prepare(`SELECT r.* FROM reports r LEFT JOIN report_follow f ON f.report_id=r.id WHERE r.status='filed' AND r.created_at > ? AND (f.checked_at IS NULL OR f.checked_at < CASE WHEN json_extract(f.state,'$.elsewhere')=1 THEN ? ELSE ? END)
      AND NOT (COALESCE(json_extract(f.state,'$.open'),1)=0 AND COALESCE(json_extract(f.state,'$.closedAt'),'9999') < ? AND (json_extract(f.state,'$.fix.mergedAt') IS NULL OR json_extract(f.state,'$.release.live')=1))
      ORDER BY COALESCE(f.checked_at,'') LIMIT ?`).all(since, elsewhereBefore, checkedBefore, closedBefore, limit) as Record<string, string | number | null>[]).map(storedReport);
  }

  /** Filed reports created after `since`, newest first, for finding one a new report repeats. */
  filedReports(since: string, limit: number): StoredReport[] {
    return (this.db.prepare("SELECT * FROM reports WHERE status='filed' AND created_at > ? ORDER BY created_at DESC LIMIT ?").all(since, limit) as Record<string, string | number | null>[]).map(storedReport);
  }

  /** How many reports were filed onto the issue at `url`. */
  reportsOnIssue(url: string): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM reports WHERE url=? AND status='filed'").get(url) as { n: number }).n);
  }

  /** What Unfold itself keeps about a report: who opened it, the work it became and how it ended. */
  reportDesk(id: string): StoredReportDesk {
    const row = this.db.prepare('SELECT * FROM report_desk WHERE report_id=?').get(id) as Record<string, string | null> | undefined;
    return {
      ...(row?.opened_at ? { openedAt: row.opened_at, openedBy: row.opened_by ?? '', openedName: row.opened_name ?? '' } : {}),
      ...(row?.work ? { work: JSON.parse(row.work) as StoredReportWork } : {}),
      ...(row?.outcome ? { outcome: row.outcome as StoredReportDesk['outcome'], closedAt: row.closed_at ?? '' } : {}),
    };
  }

  /** Replaces what Unfold itself keeps about a report. */
  saveReportDesk(id: string, desk: StoredReportDesk): void {
    this.db.prepare('INSERT INTO report_desk(report_id,opened_at,opened_by,opened_name,work,outcome,closed_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(report_id) DO UPDATE SET opened_at=excluded.opened_at, opened_by=excluded.opened_by, opened_name=excluded.opened_name, work=excluded.work, outcome=excluded.outcome, closed_at=excluded.closed_at')
      .run(id, desk.openedAt ?? null, desk.openedBy ?? null, desk.openedName ?? null, desk.work ? JSON.stringify(desk.work) : null, desk.outcome ?? null, desk.closedAt ?? null);
  }

  /** What people wrote on a report in Unfold, oldest first. */
  reportNotes(id: string): StoredReportNote[] {
    return (this.db.prepare('SELECT user_id, author, text, at FROM report_notes WHERE report_id=? ORDER BY at, rowid').all(id) as { user_id: string; author: string; text: string; at: string }[]).map(row => ({ userId: row.user_id, author: row.author, text: row.text, at: row.at }));
  }

  /** Adds what someone wrote on a report in Unfold. */
  addReportNote(id: string, note: StoredReportNote): void {
    this.db.prepare('INSERT INTO report_notes(report_id,user_id,author,text,at) VALUES(?,?,?,?,?)').run(id, note.userId, note.author, note.text, note.at);
  }

  /** Everyone's reports that no tracker holds, newest first. */
  keptReports(limit: number): StoredReport[] {
    return (this.db.prepare("SELECT * FROM reports WHERE status IN ('kept','failed') ORDER BY created_at DESC LIMIT ?").all(limit) as Record<string, string | number | null>[]).map(storedReport);
  }

  /** The open reports that became a Work Item, oldest first. */
  reportsAtWork(limit: number): { id: string; work: StoredReportWork }[] {
    return (this.db.prepare('SELECT report_id, work FROM report_desk WHERE work IS NOT NULL AND outcome IS NULL ORDER BY rowid LIMIT ?').all(limit) as { report_id: string; work: string }[]).map(row => ({ id: row.report_id, work: JSON.parse(row.work) as StoredReportWork }));
  }

  /** The reports that became one Work Item. */
  reportsOfWork(workItemId: string): string[] {
    return (this.db.prepare("SELECT report_id FROM report_desk WHERE json_extract(work,'$.id')=? ORDER BY rowid").all(workItemId) as { report_id: string }[]).map(row => row.report_id);
  }

  /** Whether a report still has its screenshot. */
  hasReportFile(id: string, name: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM report_files WHERE report_id=? AND name=?').get(id, name));
  }

  /** Deletes the files of reports filed or closed before `cutoff`, keeping the report row and its address. Returns how many reports lost files. */
  pruneReportFiles(cutoff: string): number {
    return Number(this.db.prepare('DELETE FROM report_files WHERE report_id IN (SELECT id FROM reports WHERE filed_at IS NOT NULL AND filed_at < ? UNION SELECT report_id FROM report_desk WHERE closed_at IS NOT NULL AND closed_at < ?)').run(cutoff, cutoff).changes);
  }

  /** The events with one of `names` since `since`, by name and by the guide or notice moment they are about. */
  tallyProductEvents(tenantId: string, names: readonly string[], since: string): ProductEventTally[] {
    return (this.db.prepare(`SELECT name, COALESCE(json_extract(props, '$.guide'), json_extract(props, '$.trigger'), '') AS subject, COUNT(*) AS count, COUNT(DISTINCT actor || ' ' || COALESCE(work_item_id, '') || ' ' || substr(at, 1, 10)) AS occasions
      FROM product_event WHERE tenant_id=? AND at >= ? AND name IN (${names.map(() => '?').join(',')}) GROUP BY 1, 2`).all(tenantId, since, ...names) as Record<string, string | number>[])
      .map(row => ({ name: String(row.name), subject: String(row.subject), count: Number(row.count), occasions: Number(row.occasions) }));
  }

  /** How many different people recorded an event of one name since `since`. */
  countEventActors(tenantId: string, name: string, since: string): number {
    return Number((this.db.prepare('SELECT COUNT(DISTINCT actor) AS n FROM product_event WHERE tenant_id=? AND name=? AND at >= ?').get(tenantId, name, since) as { n: number }).n);
  }

  /** How many events of one name one actor recorded on one Work Item after `after`, up to and including `through`. */
  countProductEvents(tenantId: string, actor: string, name: string, workItemId: number, after: string, through: string): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM product_event WHERE tenant_id=? AND actor=? AND name=? AND work_item_id=? AND at > ? AND at <= ?').get(tenantId, actor, name, workItemId, after, through) as { n: number }).n);
  }

  /** The time of one actor's latest event of one name on one Work Item strictly before `before`, if any. */
  lastProductEventBefore(tenantId: string, actor: string, name: string, workItemId: number, before: string): string | undefined {
    const row = this.db.prepare('SELECT MAX(at) AS at FROM product_event WHERE tenant_id=? AND actor=? AND name=? AND work_item_id=? AND at < ?').get(tenantId, actor, name, workItemId, before) as { at: string | null };
    return row.at ?? undefined;
  }

  /**
   * Replaces one UTC day's rows in `product_event_daily` with the rollup of that day's events, keeping the
   * count and the number of distinct actors per tenant, event and screen. It returns the number of rows written.
   */
  foldProductEventDay(day: string): number {
    const next = new Date(Date.parse(`${day}T00:00:00.000Z`) + 86_400_000).toISOString();
    return this.transaction(() => {
      this.db.prepare('DELETE FROM product_event_daily WHERE day=?').run(day);
      return Number(this.db.prepare(`INSERT INTO product_event_daily(tenant_id,day,name,screen,count,actors)
        SELECT tenant_id, ?, name, screen, COUNT(*), COUNT(DISTINCT actor)
        FROM product_event WHERE at >= ? AND at < ? GROUP BY tenant_id,name,screen`).run(day, `${day}T00:00:00.000Z`, next).changes);
    });
  }

  /** The UTC days after `after` (or all) that hold at least one stored product event, oldest first. */
  productEventDays(after?: string): string[] {
    const from = after ? new Date(Date.parse(`${after}T00:00:00.000Z`) + 86_400_000).toISOString() : '';
    return (this.db.prepare('SELECT DISTINCT substr(at,1,10) AS day FROM product_event WHERE at >= ? ORDER BY day').all(from) as { day: string }[]).map(row => row.day);
  }

  /** Deletes stored product events older than `cutoff` and returns how many rows went. */
  pruneProductEventsBefore(cutoff: string): number {
    return Number(this.db.prepare('DELETE FROM product_event WHERE at < ?').run(cutoff).changes);
  }

  /** The daily rollup rows after day `after` (or all) up to and including day `through`, oldest first. */
  productEventDaily(after = '', through = '9999-12-31'): ProductEventDaily[] {
    return (this.db.prepare('SELECT tenant_id, day, name, screen, count, actors FROM product_event_daily WHERE day > ? AND day <= ? ORDER BY day, name, screen').all(after, through) as Record<string, string | number>[])
      .map(row => ({ tenantId: String(row.tenant_id), day: String(row.day), name: String(row.name), screen: String(row.screen), count: Number(row.count), actors: Number(row.actors) }));
  }
}

/**
 * What one person marked on an agent host session, as AHP `SessionStatus` bits (32 read, 64 archived): `session` on the
 * session itself, `chat` on its default chat. A view belongs to the viewer and never changes the work.
 */
export type AgentHostView = { session: number; chat: number };
export type CardBinderMark = { startedAt: string; seenAt: string };
/** What a person last saw of a card that its moments cannot tell: its overall grade and whether its set was complete. */
export type CardSeenSnapshot = { grade: number | null; setComplete: boolean };
export type CardSeenMark = { seenAt: string; snapshot: CardSeenSnapshot };
/** How many cards' seen marks Unfold keeps per person. */
export const cardSeenLimit = 2000;
export type StoredPackEntry = { workItemId: string; kind: 'new' | 'upgrade'; moments: { kind: string; at: string; detail: Record<string, string | number> }[] };
export type StoredPack = { packId: string; openedAt: string; period: Record<string, unknown>; entries: StoredPackEntry[]; demo: boolean };
export type StoredPull = { workItemId: string; packId: string; pattern: string; altArt: number | null; fullArt: boolean; goldSignature: boolean; oddsVersion: string; message: string; digest: string; pulledAt: string };
/** A report Unfold keeps until its tracker accepts it: `pending` before the first attempt, `retrying` after a refusal, `filed` with its address, `failed` after a day of refusals, `kept` when no tracker is configured. */
export type StoredReport = { id: string; userId: string; status: 'pending' | 'retrying' | 'filed' | 'failed' | 'kept'; title: string; body: Record<string, unknown>; createdAt: string; attempts: number; nextAttemptAt?: string; lastError?: string; url?: string; filedAt?: string; issue?: StoredReportIssue };
/** The issue a report created before every file was attached, so a retry continues it instead of filing a second one. */
export type StoredReportIssue = { id: string; number: string; url: string; attached: string[]; screenshotUrl?: string; joined?: true; commented?: true };
export type StoredReportFile = { name: string; type: string; content: Uint8Array<ArrayBuffer> };
/** What Unfold last read from the tracker about a filed report, and when its reporter last looked at it. */
/** The Work Item a report became, as Unfold last read it: `changedAt` is when its state or pull request last changed. */
export type StoredReportWork = { id: string; state: string; startedAt: string; changedAt: string; startedBy: string; fix?: { number: string; url: string; merged: boolean } };
/** What Unfold itself keeps about a report: the first person who opened it, the work it became, and how it ended. */
export type StoredReportDesk = { openedAt?: string; openedBy?: string; openedName?: string; work?: StoredReportWork; outcome?: 'done' | 'declined'; closedAt?: string };
/** Something a person wrote on a report in Unfold. */
export type StoredReportNote = { userId: string; author: string; text: string; at: string };
export type StoredReportFollow = { state?: FollowedIssue; checkedAt: string; seenAt?: string };
/** What the tracker last said about an issue. `own` marks an answer Unfold knows to be about this very issue, which earlier versions did not check; `elsewhere` marks an issue that stayed in the tracker reports went to before, so nothing newer is known. */
export type FollowedIssue = IssueState & { own?: true; elsewhere?: true };

function storedReport(row: Record<string, string | number | null>): StoredReport {
  return { id: String(row.id), userId: String(row.user_id), status: String(row.status) as StoredReport['status'], title: String(row.title), body: JSON.parse(String(row.body)), createdAt: String(row.created_at), attempts: Number(row.attempts), ...(row.next_attempt_at ? { nextAttemptAt: String(row.next_attempt_at) } : {}), ...(row.last_error ? { lastError: String(row.last_error) } : {}), ...(row.url ? { url: String(row.url) } : {}), ...(row.filed_at ? { filedAt: String(row.filed_at) } : {}), ...(row.issue ? { issue: JSON.parse(String(row.issue)) } : {}) };
}

export type StoredProductEvent = { tenantId: string; actor: string; session: string; name: string; screen: string; workItemId?: number; shiftId?: number; props: Record<string, string | number | boolean>; at: string };
/**
 * One event name since a moment, split by the guide or the notice moment it is about: how often it happened, and on how
 * many `occasions`, which counts one person, Work Item and UTC day once.
 */
export type ProductEventTally = { name: string; subject: string; count: number; occasions: number };
export type ProductEventDaily = { tenantId: string; day: string; name: string; screen: string; count: number; actors: number };

export function publicSession(session: Session): Session {
  const copy = structuredClone(session);
  delete copy.workspace;
  for (const run of copy.runs) delete run.nativeId;
  return copy;
}

/** Database file names this application used before it was named Unfold, newest first. */
export const renamedDatabaseFiles = Object.freeze(['vloer.sqlite']);

/**
 * Gives `path` the data of a database file that an earlier release wrote under a former name in the same directory,
 * together with its write-ahead log and shared-memory files, when `path` does not exist yet. Returns the file it adopted.
 */
export function adoptRenamedDatabase(path: string): string | null {
  if (existsSync(path)) return null;
  for (const name of renamedDatabaseFiles) {
    const legacy = join(dirname(path), name);
    if (!existsSync(legacy)) continue;
    for (const suffix of ['', '-wal', '-shm', '.key']) if (existsSync(legacy + suffix)) renameSync(legacy + suffix, path + suffix);
    return legacy;
  }
  return null;
}

function tripwireRunOf(row: Record<string, any>): TripwireRunState {
  return { runId: String(row.run_id), workItemId: String(row.work_item_id), team: String(row.team), cursor: Number(row.cursor), screened: Number(row.screened), missed: Number(row.missed), transcript: row.transcript, seen: JSON.parse(String(row.seen)) as string[], updatedAt: String(row.updated_at) };
}

function tripwireHitOf(row: Record<string, any>): TripwireHit {
  return { id: String(row.id), runId: String(row.run_id), workItemId: String(row.work_item_id), team: String(row.team), seq: Number(row.seq), at: String(row.at), check: String(row.check_name), score: Number(row.score), decider: { name: String(row.decider), model: String(row.model) }, excerpt: String(row.excerpt), verdict: row.verdict ?? null, verdictAt: row.verdict_at ?? null };
}
