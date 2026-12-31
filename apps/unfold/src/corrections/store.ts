import { randomUUID } from 'node:crypto';
import type { Database } from '../storage/database.ts';
import type { Store } from '../store.ts';

/** `asking` until Ploeg took the request to stop, `stopping` until the agent stopped, then `sent` or `failed`. */
export type CorrectionState = 'asking' | 'stopping' | 'sent' | 'failed';
/** One sentence a person gave a running agent: what to do instead, and how far it got. `round` is where the work went on. */
export type Correction = {
  id: string; workItemId: string; team: string; shiftId: string; runId: string; userId: string; note: string; state: CorrectionState; reason: string;
  requestedAt: string; settledAt: string | null; round: number | null;
};

type Row = Record<string, string | number | null>;
const correctionOf = (row: Row): Correction => ({
  id: String(row.id), workItemId: String(row.work_item_id), team: String(row.team), shiftId: String(row.shift_id), runId: String(row.run_id), userId: String(row.user_id), note: String(row.note),
  state: String(row.state) as CorrectionState, reason: String(row.reason), requestedAt: String(row.requested_at), settledAt: row.settled_at === null ? null : String(row.settled_at), round: row.round === null ? null : Number(row.round),
});

/** The corrections people gave running agents, in the workbench database, so that one survives a closed page and a restart (Unfold ADR 0083). */
export class CorrectionStore {
  private readonly db: Database;

  constructor(store: Store) {
    this.db = store.db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS run_corrections (id TEXT PRIMARY KEY, work_item_id TEXT NOT NULL, team TEXT NOT NULL, shift_id TEXT NOT NULL, run_id TEXT NOT NULL, user_id TEXT NOT NULL, note TEXT NOT NULL, state TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', requested_at TEXT NOT NULL, settled_at TEXT, round INTEGER);
      CREATE INDEX IF NOT EXISTS run_corrections_item ON run_corrections(work_item_id);
      CREATE UNIQUE INDEX IF NOT EXISTS run_corrections_open ON run_corrections(work_item_id) WHERE settled_at IS NULL;
    `);
  }

  /** Writes a correction down before Ploeg is asked anything. A Work Item has one at a time. */
  add(entry: Pick<Correction, 'workItemId' | 'team' | 'shiftId' | 'runId' | 'userId' | 'note' | 'requestedAt'>): Correction {
    const id = randomUUID();
    this.db.prepare("INSERT INTO run_corrections(id,work_item_id,team,shift_id,run_id,user_id,note,state,requested_at) VALUES(?,?,?,?,?,?,?,'asking',?)")
      .run(id, entry.workItemId, entry.team, entry.shiftId, entry.runId, entry.userId, entry.note, entry.requestedAt);
    return this.get(id)!;
  }

  get(id: string): Correction | undefined {
    const row = this.db.prepare('SELECT * FROM run_corrections WHERE id=?').get(id) as Row | undefined;
    return row && correctionOf(row);
  }

  /** Every correction still under way, oldest first. */
  open(): Correction[] { return (this.db.prepare('SELECT * FROM run_corrections WHERE settled_at IS NULL ORDER BY rowid').all() as Row[]).map(correctionOf); }

  /** Every correction asked for since `since`, oldest first. */
  since(since: string): Correction[] { return (this.db.prepare('SELECT * FROM run_corrections WHERE requested_at>=? ORDER BY rowid').all(since) as Row[]).map(correctionOf); }

  /** The newest correction of a Work Item. */
  latest(workItemId: string): Correction | undefined {
    const row = this.db.prepare('SELECT * FROM run_corrections WHERE work_item_id=? ORDER BY rowid DESC LIMIT 1').get(workItemId) as Row | undefined;
    return row && correctionOf(row);
  }

  stopping(id: string): void { this.db.prepare("UPDATE run_corrections SET state='stopping' WHERE id=? AND settled_at IS NULL").run(id); }

  sent(id: string, round: number | null, at: string): void { this.db.prepare("UPDATE run_corrections SET state='sent', round=?, settled_at=? WHERE id=? AND settled_at IS NULL").run(round, at, id); }

  failed(id: string, reason: string, at: string): void { this.db.prepare("UPDATE run_corrections SET state='failed', reason=?, settled_at=? WHERE id=? AND settled_at IS NULL").run(reason, at, id); }

  /** Forgets a correction Ploeg refused at once, which the person was told right away. */
  drop(id: string): void { this.db.prepare('DELETE FROM run_corrections WHERE id=?').run(id); }
}
