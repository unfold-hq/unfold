import type { DatabaseSync } from 'node:sqlite';
import type { Store } from '../store.ts';

/** What a person said about an alert: the agent was off course, or it was fine. */
export type AlertVerdict = 'right' | 'fine';
/** Why an alert ended: the agent found its way back, its Run ended, or a person answered it. */
export type AlertEnd = 'course' | 'run' | 'person';
/** The Run an alert is about. */
export type AlertedRun = { id: string; workItemId: string; team: string; role: string; round: number };
/** One problem of one Run that called a person. A problem that returns within the same Run opens the same alert again. */
export type CourseAlert = {
  id: string; runId: string; workItemId: string; team: string; role: string; round: number; problem: string; reason: string;
  since: string; raisedAt: string; times: number; endedAt: string | null; endedBy: AlertEnd | null; verdict: AlertVerdict | null; verdictAt: string | null;
};
/** How often one problem called a person since a moment, and what people said about it. */
export type AlertCount = { problem: string; raised: number; right: number; fine: number };

type Row = Record<string, string | number | null>;
const text = (value: string | number | null) => value === null ? null : String(value);
const alertOf = (row: Row): CourseAlert => ({
  id: String(row.id), runId: String(row.run_id), workItemId: String(row.work_item_id), team: String(row.team), role: String(row.role), round: Number(row.round), problem: String(row.problem), reason: String(row.reason),
  since: String(row.since), raisedAt: String(row.raised_at), times: Number(row.times), endedAt: text(row.ended_at), endedBy: text(row.ended_by) as AlertEnd | null, verdict: text(row.verdict) as AlertVerdict | null, verdictAt: text(row.verdict_at),
});

/** The alerts about Runs that went off course, in the workbench database (Unfold ADR 0081). An alert never carries what an agent wrote or ran. */
export class CourseAlertStore {
  private readonly db: DatabaseSync;

  constructor(store: Store) {
    this.db = store.db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS course_alerts (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, work_item_id TEXT NOT NULL, team TEXT NOT NULL, role TEXT NOT NULL, round INTEGER NOT NULL, problem TEXT NOT NULL, reason TEXT NOT NULL, since TEXT NOT NULL, raised_at TEXT NOT NULL, times INTEGER NOT NULL DEFAULT 1, ended_at TEXT, ended_by TEXT, verdict TEXT, verdict_by TEXT, verdict_at TEXT);
      CREATE INDEX IF NOT EXISTS course_alerts_run ON course_alerts(run_id);
      CREATE INDEX IF NOT EXISTS course_alerts_open ON course_alerts(ended_at);
    `);
  }

  /** Every alert on these Runs, oldest first. */
  ofRuns(runIds: readonly string[]): CourseAlert[] {
    if (!runIds.length) return [];
    return (this.db.prepare(`SELECT * FROM course_alerts WHERE run_id IN (${runIds.map(() => '?').join(',')}) ORDER BY rowid`).all(...runIds) as Row[]).map(alertOf);
  }

  /** Every alert that still stands. */
  open(): CourseAlert[] { return (this.db.prepare('SELECT * FROM course_alerts WHERE ended_at IS NULL ORDER BY rowid').all() as Row[]).map(alertOf); }

  /** Opens an alert, or opens it again when its problem returned. An alert a person answered stays closed for the rest of its Run. */
  raise(run: AlertedRun, found: { problem: string; reason: string; since: string }, at: string): void {
    this.db.prepare(`INSERT INTO course_alerts(id,run_id,work_item_id,team,role,round,problem,reason,since,raised_at) VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET reason=excluded.reason, since=CASE WHEN ended_at IS NULL THEN since ELSE excluded.since END, times=times+(ended_at IS NOT NULL), ended_at=NULL, ended_by=NULL WHERE verdict IS NULL`)
      .run(`${run.id}-${found.problem}`, run.id, run.workItemId, run.team, run.role, run.round, found.problem, found.reason, found.since, at);
  }

  /** Ends an alert that still stands. */
  end(id: string, by: AlertEnd, at: string): void { this.db.prepare('UPDATE course_alerts SET ended_at=?, ended_by=? WHERE id=? AND ended_at IS NULL').run(at, by, id); }

  /** Records what a person said about an alert, which ends it. */
  answer(id: string, verdict: AlertVerdict, by: string, at: string): void {
    this.db.prepare("UPDATE course_alerts SET verdict=?, verdict_by=?, verdict_at=?, ended_by=CASE WHEN ended_at IS NULL THEN 'person' ELSE ended_by END, ended_at=COALESCE(ended_at,?) WHERE id=?").run(verdict, by, at, at, id);
  }

  /** How often each problem called a person since `since`, and what people said about it. */
  counts(since: string): AlertCount[] {
    return (this.db.prepare("SELECT problem, COUNT(*) AS raised, SUM(verdict IS 'right') AS right_count, SUM(verdict IS 'fine') AS fine_count FROM course_alerts WHERE raised_at>=? GROUP BY problem ORDER BY raised DESC, problem").all(since) as Row[])
      .map(row => ({ problem: String(row.problem), raised: Number(row.raised), right: Number(row.right_count), fine: Number(row.fine_count) }));
  }
}
