import type { DatabaseSync } from 'node:sqlite';
import type { SourceFile } from './refiner.ts';
import type { TimedKind, WorkTime } from './times.ts';
import type { Material, Refinement } from './types.ts';

type Row = { body: string };

/** Unfold's record of every Refinement, the files it was made from and which files each Story was planned from. Nothing of it reaches Ploeg. */
export class RefinementStore {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS refinements (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, updated_at TEXT NOT NULL, body TEXT NOT NULL, plan TEXT NOT NULL DEFAULT '{}');
      CREATE INDEX IF NOT EXISTS refinements_tenant ON refinements(tenant, updated_at);
      CREATE INDEX IF NOT EXISTS refinements_same ON refinements(json_extract(body,'$.sameAs'));
      CREATE TABLE IF NOT EXISTS refinement_files (refinement_id TEXT NOT NULL REFERENCES refinements(id), path TEXT NOT NULL, content BLOB NOT NULL, PRIMARY KEY (refinement_id, path));
      CREATE TABLE IF NOT EXISTS refinement_pieces (refinement_id TEXT NOT NULL REFERENCES refinements(id), question TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (refinement_id, question));
      CREATE TABLE IF NOT EXISTS refinement_times (refinement_id TEXT NOT NULL REFERENCES refinements(id), kind TEXT NOT NULL, model TEXT NOT NULL, at TEXT NOT NULL, seconds INTEGER NOT NULL, shown INTEGER NOT NULL, said INTEGER NOT NULL, PRIMARY KEY (refinement_id, kind, at));
    `);
  }

  list(tenants: string[]): Refinement[] {
    if (!tenants.length) return [];
    return (this.db.prepare(`SELECT body FROM refinements WHERE tenant IN (${tenants.map(() => '?').join(',')}) ORDER BY updated_at DESC, id LIMIT 200`).all(...tenants) as Row[]).map(row => JSON.parse(row.body) as Refinement);
  }

  /** The Refinement with this id and every one made of the same material, oldest first. */
  sameMaterial(id: string): Refinement[] {
    return (this.db.prepare("SELECT body FROM refinements WHERE id=? OR json_extract(body,'$.sameAs')=?").all(id, id) as Row[]).map(row => JSON.parse(row.body) as Refinement).sort((one, other) => one.createdAt.localeCompare(other.createdAt));
  }

  working(): Refinement[] { return (this.db.prepare("SELECT body FROM refinements WHERE json_type(body,'$.work')='object'").all() as Row[]).map(row => JSON.parse(row.body) as Refinement); }

  get(id: string): Refinement | undefined {
    const row = this.db.prepare('SELECT body FROM refinements WHERE id=?').get(id) as Row | undefined;
    return row && JSON.parse(row.body) as Refinement;
  }

  save(refinement: Refinement): void {
    this.db.prepare('INSERT INTO refinements(id,tenant,updated_at,body) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at, body=excluded.body').run(refinement.id, refinement.tenant, refinement.updatedAt, JSON.stringify(refinement));
  }

  /** Which files of the prototype each Story was planned from. */
  plan(id: string): Map<string, string[]> {
    const row = this.db.prepare('SELECT plan FROM refinements WHERE id=?').get(id) as { plan: string } | undefined;
    return new Map(Object.entries(JSON.parse(row?.plan ?? '{}') as Record<string, string[]>));
  }

  savePlan(id: string, plan: Map<string, string[]>): void { this.db.prepare('UPDATE refinements SET plan=? WHERE id=?').run(JSON.stringify(Object.fromEntries(plan)), id); }

  putFile(id: string, path: string, content: Buffer): void {
    this.db.prepare('INSERT INTO refinement_files(refinement_id,path,content) VALUES(?,?,?) ON CONFLICT(refinement_id,path) DO UPDATE SET content=excluded.content').run(id, path, content);
  }

  content(id: string, path: string): Buffer | undefined {
    const row = this.db.prepare('SELECT content FROM refinement_files WHERE refinement_id=? AND path=?').get(id, path) as { content: Uint8Array } | undefined;
    return row && Buffer.from(row.content);
  }

  files(refinement: Refinement): SourceFile[] {
    return refinement.materials.flatMap(({ path, origin, kind, mediaType }: Material) => { const content = this.content(refinement.id, path); return content ? [{ path, origin, kind, mediaType, content }] : []; });
  }

  /** What the model answered about one piece in a reading that is not finished, by a digest of the question. */
  piece(id: string, question: string): Record<string, unknown> | undefined {
    const row = this.db.prepare('SELECT body FROM refinement_pieces WHERE refinement_id=? AND question=?').get(id, question) as Row | undefined;
    return row && JSON.parse(row.body) as Record<string, unknown>;
  }

  keepPiece(id: string, question: string, answer: Record<string, unknown>): void { this.db.prepare('INSERT OR REPLACE INTO refinement_pieces(refinement_id,question,body) VALUES(?,?,?)').run(id, question, JSON.stringify(answer)); }

  dropPieces(id: string): void { this.db.prepare('DELETE FROM refinement_pieces WHERE refinement_id=?').run(id); }

  /** Whether a reading that is not finished left answers here, so that the next one is shorter. */
  hasPieces(id: string): boolean { return this.db.prepare('SELECT 1 FROM refinement_pieces WHERE refinement_id=? LIMIT 1').get(id) !== undefined; }

  /** Keeps how long one whole reading or writing took with a model. */
  keepTime(id: string, { kind, model, at, seconds, shown, said }: WorkTime & { kind: TimedKind; model: string; at: string }): void {
    this.db.prepare('INSERT OR REPLACE INTO refinement_times(refinement_id,kind,model,at,seconds,shown,said) VALUES(?,?,?,?,?,?,?)').run(id, kind, model, at, seconds, shown, said);
  }

  /** The times of the whole readings or writings of a Tenant with a model, newest first. */
  times(tenant: string, model: string, kind: TimedKind): WorkTime[] {
    return this.db.prepare('SELECT t.seconds, t.shown, t.said FROM refinement_times t JOIN refinements r ON r.id=t.refinement_id WHERE r.tenant=? AND t.model=? AND t.kind=? ORDER BY t.at DESC LIMIT 50').all(tenant, model, kind) as WorkTime[];
  }

  /** Gives a Refinement the same files as another one. */
  copyFiles(from: string, to: string): void { this.db.prepare('INSERT INTO refinement_files(refinement_id,path,content) SELECT ?,path,content FROM refinement_files WHERE refinement_id=?').run(to, from); }

  removeFile(id: string, path: string): void { this.db.prepare('DELETE FROM refinement_files WHERE refinement_id=? AND path=?').run(id, path); }

  remove(id: string): void {
    this.dropPieces(id);
    this.db.prepare('DELETE FROM refinement_times WHERE refinement_id=?').run(id);
    this.db.prepare('DELETE FROM refinement_files WHERE refinement_id=?').run(id);
    this.db.prepare('DELETE FROM refinements WHERE id=?').run(id);
  }
}
