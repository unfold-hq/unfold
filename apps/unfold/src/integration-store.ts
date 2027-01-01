import { coordinationTables } from './coordination/store.ts';
import { createHash, randomBytes } from 'node:crypto';
import type { Database } from './storage/database.ts';
import type { Delivery } from './project-delivery.ts';
import type { AppConfig, User } from './types.ts';
import { defaultTenant } from './tenancy.ts';

/**
 * What people wrote on a Client Project for the work started from it. `targets` are the Ploeg Work Targets it is meant
 * for, none meaning any; they are a choice offered to a person and grant nothing. `budgetUsd` is the most one attempt
 * may spend, which can only lower what Ploeg allows. `delivery` is how its pull requests show their work. `versions` are
 * the agents that build every task too, beside `agent`, each as a version of its own.
 */
export type ProjectSettings = { goal?: string; brief?: string; targets?: string[]; team?: string; agent?: string; versions?: string[]; budgetUsd?: number; delivery?: Delivery };
/** A List a person chose for a Client Project whose repository was not ready yet, so Ploeg does not know it. It is linked when a person finishes the project. */
export type WaitingList = { tracker: string; connection: string; id: string; name: string };
/** A Client Project (system ADR-0048): a grouping inside one Client, or inside the Tenant's own work when it has no Client. */
export type ClientProject = { id: string; tenant: string; client?: string; slug: string; name: string; isDefault: boolean; createdAt: string; createdBy: string; ownerId?: string; updatedAt?: string; updatedBy?: string; waiting?: WaitingList[]; notes?: ProjectNote[] } & ProjectSettings;
/** Something people decided in a Client Project, which every Work Item started there gets. */
export type ProjectNote = { id: string; text: string; by: string; at: string };
/** A file kept on a Client Project, without its content. */
export type ProjectFile = { onDemand?: boolean; id: string; name: string; bytes: number; sha256: string; addedAt: string; addedBy: string };
/** A Work Item started from a Client Project. */
export type ProjectWork = { workItemId: string; startedAt: string; startedBy: string; list: string };

/** The name of each Tenant's default Client Project, the one without a Client. */
export const ownWorkName = 'Own work';
const ownWorkSlug = 'own-work';
const migrationActor = 'migration';

const repositoriesTable = 'CREATE TABLE IF NOT EXISTS repositories (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, key TEXT NOT NULL, integration_account_id TEXT REFERENCES integration_accounts(id), created_at TEXT NOT NULL, body TEXT NOT NULL, UNIQUE (tenant, key))';
const tables = `
  CREATE TABLE IF NOT EXISTS client_projects (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, client TEXT, slug TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, body TEXT NOT NULL);
  CREATE UNIQUE INDEX IF NOT EXISTS client_projects_key ON client_projects(tenant, ifnull(client, ''), slug);
  CREATE UNIQUE INDEX IF NOT EXISTS client_projects_default ON client_projects(tenant) WHERE is_default = 1;
  CREATE TABLE IF NOT EXISTS integration_accounts (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('tracker', 'forge')), provider TEXT NOT NULL, base_url TEXT NOT NULL, account_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, body TEXT NOT NULL, UNIQUE (tenant, provider, base_url, account_id));
  CREATE TABLE IF NOT EXISTS tracker_connections (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, provider TEXT NOT NULL, base_url TEXT NOT NULL, created_at TEXT NOT NULL, body TEXT NOT NULL, UNIQUE (tenant, provider, base_url));
  ${repositoriesTable};
  CREATE TABLE IF NOT EXISTS repository_grants (client_project_id TEXT NOT NULL REFERENCES client_projects(id), repository_id TEXT NOT NULL REFERENCES repositories(id), granted_at TEXT NOT NULL, granted_by TEXT NOT NULL, PRIMARY KEY (client_project_id, repository_id));
  CREATE INDEX IF NOT EXISTS repository_grants_repository ON repository_grants(repository_id);
  CREATE TABLE IF NOT EXISTS client_project_files (id TEXT PRIMARY KEY, client_project_id TEXT NOT NULL REFERENCES client_projects(id), name TEXT NOT NULL, bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, content BLOB NOT NULL, added_at TEXT NOT NULL, added_by TEXT NOT NULL, UNIQUE (client_project_id, name));
  CREATE TABLE IF NOT EXISTS client_project_work (work_item_id TEXT PRIMARY KEY, client_project_id TEXT NOT NULL REFERENCES client_projects(id), started_at TEXT NOT NULL, started_by TEXT NOT NULL, list TEXT NOT NULL DEFAULT '');
  CREATE INDEX IF NOT EXISTS client_project_work_project ON client_project_work(client_project_id, started_at);
  CREATE TABLE IF NOT EXISTS project_rooms (client_project_id TEXT PRIMARY KEY, revision TEXT NOT NULL, body TEXT NOT NULL);
  ${coordinationTables}
  CREATE TABLE IF NOT EXISTS start_permissions (client_project_id TEXT NOT NULL, user_id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (client_project_id, user_id));
`;
const sourcesTable = 'CREATE TABLE tracker_connection_sources (id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, tenant TEXT NOT NULL, client TEXT, client_project_id TEXT REFERENCES client_projects(id), created_at TEXT NOT NULL, body TEXT NOT NULL)';
const sourcesIndex = 'CREATE INDEX IF NOT EXISTS tracker_connection_sources_connection ON tracker_connection_sources(connection_id)';

const exists = (db: Database, table: string) => Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table));

const newId = (prefix: string) => `${prefix}-${randomBytes(6).toString('hex')}`;

function insertOwnWork(db: Database, tenant: string, by: string, at: string): ClientProject {
  const project: ClientProject = { id: newId('cp'), tenant, slug: ownWorkSlug, name: ownWorkName, isDefault: true, createdAt: at, createdBy: by };
  db.prepare('INSERT INTO client_projects(id,tenant,client,slug,is_default,created_at,body) VALUES(?,?,NULL,?,1,?,?)').run(project.id, tenant, project.slug, at, JSON.stringify(project));
  return project;
}

const defaultProject = (db: Database, tenant: string) => db.prepare('SELECT body FROM client_projects WHERE tenant=? AND is_default=1').get(tenant) as { body: string } | undefined;

function transaction(db: Database, work: () => void, foreignKeysOff = false): void {
  if (foreignKeysOff) db.exec('PRAGMA foreign_keys=OFF');
  db.exec('BEGIN IMMEDIATE');
  try { work(); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; } finally { if (foreignKeysOff) db.exec('PRAGMA foreign_keys=ON'); }
}

/** Adds to `client_project_work` the List a Work Item came from. An Unfold from before it writes rows without one. */
function addWorkList(db: Database): void {
  const columns = (db.prepare('PRAGMA table_info(client_project_work)').all() as { name: string }[]).map(column => column.name);
  if (!columns.includes('list')) db.exec("ALTER TABLE client_project_work ADD COLUMN list TEXT NOT NULL DEFAULT ''");
}

/**
 * Gives `tracker_connection_sources` the shape every Unfold since ADR-0064 can write: `client_project_id` added, and no
 * foreign key on `connection_id`, so an image from before the Integration Accounts, which writes `tracker_connections`,
 * and one that writes only `integration_accounts` can both add a source after a rollback. Rows are copied unchanged.
 */
function reshapeSources(db: Database): void {
  if (!exists(db, 'tracker_connection_sources')) { db.exec(sourcesTable); db.exec(sourcesIndex); return; }
  const columns = (db.prepare('PRAGMA table_info(tracker_connection_sources)').all() as { name: string }[]).map(column => column.name);
  const keyed = (db.prepare('PRAGMA foreign_key_list(tracker_connection_sources)').all() as { from: string }[]).some(key => key.from === 'connection_id');
  if (columns.includes('client_project_id') && !keyed) { db.exec(sourcesIndex); return; }
  transaction(db, () => {
    db.exec('ALTER TABLE tracker_connection_sources RENAME TO tracker_connection_sources_before');
    db.exec('DROP INDEX IF EXISTS tracker_connection_sources_connection');
    db.exec(sourcesTable);
    db.exec(`INSERT INTO tracker_connection_sources(id,connection_id,tenant,client,client_project_id,created_at,body) SELECT id, connection_id, tenant, client, ${columns.includes('client_project_id') ? 'client_project_id' : 'NULL'}, created_at, body FROM tracker_connection_sources_before`);
    db.exec('DROP TABLE tracker_connection_sources_before');
    db.exec(sourcesIndex);
    const broken = db.prepare('PRAGMA foreign_key_check(tracker_connection_sources)').all();
    if (broken.length) throw new Error(`Reshaping the saved task sources left ${broken.length} rows without the Client Project they refer to`);
  }, true);
}

/** Makes a repository key unique per Tenant instead of across Unfold, so adding one never tells an Admin what another Tenant holds. */
function reshapeRepositories(db: Database): void {
  const unique = (db.prepare('PRAGMA index_list(repositories)').all() as { name: string; unique: number }[]).filter(index => index.unique);
  const globalKey = unique.some(index => (db.prepare(`PRAGMA index_info("${index.name.replace(/"/g, '""')}")`).all() as { name: string }[]).map(column => column.name).join(',') === 'key');
  if (!globalKey) return;
  db.exec('PRAGMA legacy_alter_table=ON');
  try {
    transaction(db, () => {
      db.exec('ALTER TABLE repositories RENAME TO repositories_before');
      db.exec(repositoriesTable);
      db.exec('INSERT INTO repositories(id,tenant,key,integration_account_id,created_at,body) SELECT id, tenant, key, integration_account_id, created_at, body FROM repositories_before');
      db.exec('DROP TABLE repositories_before');
      const broken = db.prepare('PRAGMA foreign_key_check(repository_grants)').all();
      if (broken.length) throw new Error(`Reshaping the stored repositories left ${broken.length} Repository Grants without their repository`);
    }, true);
  } finally { db.exec('PRAGMA legacy_alter_table=OFF'); }
}

/**
 * Gives each stored repository an id that starts with `r-`, so no configured repository id can take over its work.
 * Its Repository Grants follow, and so does each saved source of the same Tenant that named the old id.
 */
function namespaceStoredRepositories(db: Database): number {
  const plain = db.prepare("SELECT id, tenant, body FROM repositories WHERE id NOT LIKE 'r-%' ORDER BY created_at, id").all() as { id: string; tenant: string; body: string }[];
  if (!plain.length) return 0;
  transaction(db, () => {
    const taken = (id: string) => Boolean(db.prepare('SELECT 1 FROM repositories WHERE id=?').get(id));
    const sources = db.prepare('SELECT id, tenant, body FROM tracker_connection_sources').all() as { id: string; tenant: string; body: string }[];
    for (const row of plain) {
      let next = `r-${row.id}`.slice(0, 64);
      while (taken(next)) next = `r-${row.id.slice(0, 54)}-${randomBytes(3).toString('hex')}`;
      db.prepare('UPDATE repositories SET id=?, body=? WHERE id=?').run(next, JSON.stringify({ ...JSON.parse(row.body), id: next }), row.id);
      db.prepare('UPDATE repository_grants SET repository_id=? WHERE repository_id=?').run(next, row.id);
      for (const source of sources) {
        const body = JSON.parse(source.body) as { repositoryId?: string };
        if (source.tenant === row.tenant && body.repositoryId === row.id) db.prepare('UPDATE tracker_connection_sources SET body=? WHERE id=?').run(JSON.stringify({ ...body, repositoryId: next }), source.id);
      }
    }
  }, true);
  return plain.length;
}

type ConnectionRow = { id: string; tenant: string; provider: string; base_url: string; created_at: string; body: string };
const updatedAt = (body: string): string => { try { return String((JSON.parse(body) as { updatedAt?: unknown }).updatedAt ?? ''); } catch { return ''; } };

/** What {@link reconcileTrackerConnections} changed: rows copied into each table, and bodies brought up to the newer copy. */
export type ConnectionReconcile = { toIntegrationAccounts: number; toTrackerConnections: number; refreshed: number; renamedRepositories?: number };

/**
 * Keeps `tracker_connections` and the `tracker` rows of `integration_accounts` equal, so an image from before the
 * Integration Accounts still sees every connection after a rollback, and what it added or changed there is back after a
 * roll-forward. A row only one table has is copied to the other with its id and body; a row both have takes the body
 * with the later `updatedAt`. Nothing is deleted, and each token stays sealed under the connection id.
 */
export function reconcileTrackerConnections(db: Database): ConnectionReconcile {
  const result: ConnectionReconcile = { toIntegrationAccounts: 0, toTrackerConnections: 0, refreshed: 0 };
  transaction(db, () => {
    const old = new Map((db.prepare('SELECT id, tenant, provider, base_url, created_at, body FROM tracker_connections').all() as ConnectionRow[]).map(row => [row.id, row]));
    const current = new Map((db.prepare("SELECT id, tenant, provider, base_url, created_at, body FROM integration_accounts WHERE role='tracker'").all() as ConnectionRow[]).map(row => [row.id, row]));
    const intoAccounts = db.prepare("INSERT OR IGNORE INTO integration_accounts(id,tenant,role,provider,base_url,account_id,created_at,body) VALUES(?,?,'tracker',?,?,'',?,?)");
    const intoOld = db.prepare('INSERT OR IGNORE INTO tracker_connections(id,tenant,provider,base_url,created_at,body) VALUES(?,?,?,?,?,?)');
    for (const [id, row] of old) {
      const found = current.get(id);
      if (!found) { result.toIntegrationAccounts += Number(intoAccounts.run(id, row.tenant, row.provider, row.base_url, row.created_at, row.body).changes); continue; }
      if (found.body === row.body) continue;
      if (updatedAt(row.body) > updatedAt(found.body)) db.prepare("UPDATE integration_accounts SET body=? WHERE id=? AND role='tracker'").run(row.body, id);
      else db.prepare('UPDATE tracker_connections SET body=? WHERE id=?').run(found.body, id);
      result.refreshed++;
    }
    for (const [id, row] of current) if (!old.has(id)) result.toTrackerConnections += Number(intoOld.run(id, row.tenant, row.provider, row.base_url, row.created_at, row.body).changes);
  });
  return result;
}

/** Puts each saved source without a Client and without a Client Project into its Tenant's Own work, made when missing. */
function placeInOwnWork(db: Database, at: string): void {
  const loose = db.prepare('SELECT id, tenant FROM tracker_connection_sources WHERE client IS NULL AND client_project_id IS NULL ORDER BY created_at, id').all() as { id: string; tenant: string }[];
  if (!loose.length) return;
  transaction(db, () => {
    const ownWork = (tenant: string): string => { const found = defaultProject(db, tenant); return found ? (JSON.parse(found.body) as ClientProject).id : insertOwnWork(db, tenant, migrationActor, at).id; };
    for (const source of loose) db.prepare('UPDATE tracker_connection_sources SET client_project_id=? WHERE id=?').run(ownWork(source.tenant), source.id);
  });
}

/**
 * Creates the tables of Integration Accounts, saved sources, repositories, Repository Grants and Client Projects next
 * to the ADR-0064 `tracker_connections` table, which stays so an older image can be rolled back to. Each start
 * reconciles the two connection tables and places saved sources in Own work. Nothing is dropped.
 */
export function ensureIntegrationSchema(db: Database, at: string): ConnectionReconcile {
  db.exec(tables);
  const reconciled = reconcileTrackerConnections(db);
  addWorkList(db);
  if (!db.prepare("SELECT 1 FROM pragma_table_info('client_project_files') WHERE name='on_demand'").get()) db.exec('ALTER TABLE client_project_files ADD COLUMN on_demand INTEGER NOT NULL DEFAULT 0');
  reshapeSources(db);
  placeInOwnWork(db, at);
  reshapeRepositories(db);
  const renamedRepositories = namespaceStoredRepositories(db);
  return renamedRepositories ? { ...reconciled, renamedRepositories } : reconciled;
}

/** Writes a tracker connection to `tracker_connections` as well, the table an image from before the Integration Accounts reads. */
export function mirrorTrackerConnection(db: Database, connection: { id: string; tenant: string; provider: string; baseUrl: string; createdAt: string }, body: string): void {
  db.prepare('INSERT INTO tracker_connections(id,tenant,provider,base_url,created_at,body) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').run(connection.id, connection.tenant, connection.provider, connection.baseUrl, connection.createdAt, body);
}

/** Removes a tracker connection from `tracker_connections` too. */
export function unmirrorTrackerConnection(db: Database, id: string): void { db.prepare('DELETE FROM tracker_connections WHERE id=?').run(id); }

/**
 * Each Tenant's Client Projects. Own work, the one without a Client, is made the first time something needs it.
 * The screens show Client Projects only once the Tenant has a Client.
 */
export class ClientProjects {
  private readonly db: Database;
  private readonly config: AppConfig;
  private readonly listeners: ((project: ClientProject, user: User) => void)[] = [];

  constructor(db: Database, config: AppConfig) {
    this.db = db;
    this.config = config;
  }

  /** Calls `listener` after Unfold creates Own work for a person on first use, so the change is audited. */
  onCreate(listener: (project: ClientProject, user: User) => void): void { this.listeners.push(listener); }

  /** The Client Projects of `tenant`, Own work first. */
  list(tenant: string): ClientProject[] {
    return (this.db.prepare('SELECT body FROM client_projects WHERE tenant=? ORDER BY is_default DESC, created_at, id').all(tenant) as { body: string }[]).map(row => JSON.parse(row.body));
  }

  /** One Client Project, or undefined. */
  project(id: string): ClientProject | undefined {
    const row = this.db.prepare('SELECT body FROM client_projects WHERE id=?').get(id) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : undefined;
  }

  /** The Tenant's Own work, created for `user` at `at` when it does not exist yet. */
  ownWork(tenant: string, user: User, at: string): ClientProject {
    const found = defaultProject(this.db, tenant);
    if (found) return JSON.parse(found.body);
    const project = insertOwnWork(this.db, tenant, user.name, at);
    for (const listener of this.listeners) listener(project, user);
    return project;
  }

  /** Creates a Client Project without a Client in `tenant`. Its slug follows its name, with a number when that slug is taken. */
  create(tenant: string, name: string, settings: ProjectSettings, by: string, at: string, ownerId?: string): ClientProject {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'project';
    const taken = new Set(this.list(tenant).filter(entry => !entry.client).map(entry => entry.slug));
    let slug = base;
    for (let number = 2; taken.has(slug); number += 1) slug = `${base}-${number}`;
    const project: ClientProject = { id: newId('cp'), tenant, slug, name, isDefault: false, createdAt: at, createdBy: by, updatedAt: at, updatedBy: by, ...settings, ownerId };
    this.db.prepare('INSERT INTO client_projects(id,tenant,client,slug,is_default,created_at,body) VALUES(?,?,NULL,?,0,?,?)').run(project.id, tenant, slug, at, JSON.stringify(project));
    return project;
  }

  /** Stores `project` over the one with its id. */
  save(project: ClientProject): void { this.db.prepare('UPDATE client_projects SET body=? WHERE id=?').run(JSON.stringify(project), project.id); }

  /** What still belongs to a Client Project and would be left without one: its saved task sources and its Repository Grants. */
  holds(id: string): { sources: number; grants: number } {
    const count = (table: string) => (this.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE client_project_id=?`).get(id) as { n: number }).n;
    return { sources: count('tracker_connection_sources'), grants: count('repository_grants') };
  }

  /** Removes a Client Project with its files, its start permissions and its list of started work. The Work Items themselves stay in Ploeg. */
  remove(id: string): void {
    transaction(this.db, () => {
      for (const table of ['client_project_files', 'client_project_work', 'start_permissions', 'project_coordination', 'project_messages', 'project_told', 'project_rooms']) this.db.prepare(`DELETE FROM ${table} WHERE client_project_id=?`).run(id);
      this.db.prepare('DELETE FROM client_projects WHERE id=?').run(id);
    });
  }

  filesForTenant(tenant: string): Map<string, ProjectFile[]> {
    const files = new Map<string, ProjectFile[]>();
    const rows = this.db.prepare(`SELECT client_project_id, id, name, bytes, sha256, on_demand, added_at AS addedAt, added_by AS addedBy
      FROM client_project_files WHERE client_project_id IN (SELECT id FROM client_projects WHERE tenant=?)
      ORDER BY client_project_id, name`).all(tenant);
    for (const { client_project_id, on_demand, ...row } of rows) {
      const id = String(client_project_id);
      const group = files.get(id) ?? [];
      group.push({ ...row, ...(on_demand ? { onDemand: true } : {}) } as ProjectFile);
      files.set(id, group);
    }
    return files;
  }

  /** The files on a Client Project, by name. */
  files(id: string): ProjectFile[] {
    return this.db.prepare('SELECT id, name, bytes, sha256, on_demand, added_at AS addedAt, added_by AS addedBy FROM client_project_files WHERE client_project_id=? ORDER BY name').all(id).map(({ on_demand, ...row }) => ({ ...row, ...(on_demand ? { onDemand: true } : {}) }) as ProjectFile);
  }

  /** The content of one file on a Client Project, or undefined. */
  content(id: string, fileId: string): Buffer | undefined {
    const row = this.db.prepare('SELECT content FROM client_project_files WHERE client_project_id=? AND id=?').get(id, fileId) as { content: Uint8Array } | undefined;
    return row ? Buffer.from(row.content) : undefined;
  }

  /** Puts a file on a Client Project, in place of the one with the same name. */
  putFile(id: string, name: string, content: Uint8Array, by: string, at: string, onDemand = false): ProjectFile {
    const file: ProjectFile = { ...(onDemand ? { onDemand } : {}), id: newId('pf'), name, bytes: content.byteLength, sha256: createHash('sha256').update(content).digest('hex'), addedAt: at, addedBy: by };
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM client_project_files WHERE client_project_id=? AND name=?').run(id, name);
      this.db.prepare('INSERT INTO client_project_files(id,client_project_id,name,bytes,sha256,content,added_at,added_by,on_demand) VALUES(?,?,?,?,?,?,?,?,?)').run(file.id, id, name, file.bytes, file.sha256, content, at, by, Number(onDemand));
    });
    return file;
  }

  /** Takes a file off a Client Project; false when it has no such file. */
  removeFile(id: string, fileId: string): boolean { return Number(this.db.prepare('DELETE FROM client_project_files WHERE client_project_id=? AND id=?').run(id, fileId).changes) > 0; }

  /** Records that a Work Item belongs to a Client Project: started there by a person, or from a task in one of its Lists. A Work Item keeps the first project it is recorded for, and a project removed meanwhile changes nothing. */
  recordWork(id: string, workItemId: string, { by, at, list = '' }: { by: string; at: string; list?: string }): void {
    this.db.prepare('INSERT OR IGNORE INTO client_project_work(work_item_id,client_project_id,started_at,started_by,list) SELECT ?,id,?,?,? FROM client_projects WHERE id=?').run(workItemId, at, by, list, id);
  }

  /** The newest `limit` Work Items of a Client Project, with those of `always` that belong to it however old they are, and how many there are. */
  work(id: string, limit: number, always: string[] = []): { items: ProjectWork[]; total: number } {
    const items = this.db.prepare('SELECT work_item_id AS workItemId, started_at AS startedAt, started_by AS startedBy, list FROM client_project_work WHERE client_project_id=:id AND (work_item_id IN (SELECT value FROM json_each(:always)) OR work_item_id IN (SELECT work_item_id FROM client_project_work WHERE client_project_id=:id ORDER BY started_at DESC, work_item_id DESC LIMIT :limit)) ORDER BY started_at DESC, work_item_id DESC').all({ id, limit, always: JSON.stringify(always) }).map(row => ({ ...row }) as ProjectWork);
    return { items, total: (this.db.prepare('SELECT count(*) AS n FROM client_project_work WHERE client_project_id=?').get(id) as { n: number }).n };
  }

  /** The Client Projects of `tenants` by name and id, the one with the newest work first. One without work counts from when it was made, and a Tenant's Own work is left out until work starts there. */
  atHand(tenants: string[], limit: number): { id: string; name: string }[] {
    return this.db.prepare("SELECT id, json_extract(body,'$.name') AS name FROM client_projects LEFT JOIN (SELECT client_project_id, max(started_at) AS worked_at FROM client_project_work GROUP BY client_project_id) ON client_project_id = id WHERE tenant IN (SELECT value FROM json_each(?)) AND (is_default = 0 OR worked_at IS NOT NULL) ORDER BY max(coalesce(worked_at, ''), created_at) DESC, id LIMIT ?").all(JSON.stringify(tenants), limit).map(row => ({ ...row }) as { id: string; name: string });
  }

  /** Which Client Project each of `workItemIds` belongs to; one that belongs to none is left out. */
  projectOf(workItemIds: string[]): Map<string, string> {
    return new Map((this.db.prepare('SELECT work_item_id AS item, client_project_id AS project FROM client_project_work WHERE work_item_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(workItemIds)) as { item: string; project: string }[]).map(({ item, project }) => [item, project]));
  }

  /** The ids of every Work Item of a Client Project. */
  workIds(id: string): Set<string> { return new Set(this.db.prepare('SELECT work_item_id AS workItemId FROM client_project_work WHERE client_project_id=?').all(id).map(row => String(row.workItemId))); }

  /** The Clients `tenant` has: those its configured repositories and task sources, its saved sources and its Client Projects name. */
  clients(tenant: string): string[] {
    const named = [...this.config.repositories, ...(this.config.taskSources ?? [])].filter(entry => (entry.tenant ?? defaultTenant) === tenant).map(entry => entry.client);
    const stored = (this.db.prepare('SELECT client FROM tracker_connection_sources WHERE tenant=? AND client IS NOT NULL UNION SELECT client FROM client_projects WHERE tenant=? AND client IS NOT NULL').all(tenant, tenant) as { client: string }[]).map(row => row.client);
    return [...new Set([...named, ...stored].filter((client): client is string => typeof client === 'string'))].sort();
  }

  /** Whether the screens show Client Projects for `tenant`: only once it has a Client. */
  visible(tenant: string): boolean { return this.clients(tenant).length > 0; }
}
