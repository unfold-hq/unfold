import { randomUUID } from 'node:crypto';
import type { Database } from '../storage/database.ts';
import { readableNumbers } from '../../public/core/ploeg-numbers.js';
import type { Store } from '../store.ts';
import { followsHandedOff, followsReports, noPreferences, type Preferences } from './preferences.ts';
import type { NotificationMessage } from './triggers.ts';
import type { PlatformProblem } from './platform.ts';
import { JobQueue } from '../jobs/queue.ts';

/** The job kind of one notice's delivery. */
export const noticeJob = 'notify.notice';
/** The queue's own cap on a notice's attempts; the notice gives up by its retry schedule before it. */
export const noticeJobAttempts = 10;

/** Where a notice stands: waiting to be sent, sent, given up, or dropped because the person's choice or target went away. */
export type OutboxState = 'pending' | 'delivered' | 'dead' | 'dropped';
/** One notice for one person, channel and target. */
export type OutboxEntry = {
  id: number; userId: string; channel: string; targetId: string; dedupeKey: string; message: NotificationMessage;
  state: OutboxState; attempts: number; nextAt: string; createdAt: string; updatedAt: string; lastError: string;
};
/** A notice that was tried and did not arrive, with when and why its last try failed. */
export type UntoldNotice = { channel: string; userId: string; state: 'pending' | 'dead'; attempts: number; createdAt: string; triedAt: string; reason: string };
/** One place a channel delivers a person's notices: an ntfy topic, a push subscription. `address` is the channel's own data. */
export type Target = { id: string; userId: string; channel: string; address: Record<string, unknown>; createdAt: string };
/**
 * A problem of the platform while it lasts and until it has been over long enough: when it was first seen, when
 * administrators were told and in which notice, and since when it is over.
 */
export type PlatformIncident = { id: string; problem: PlatformProblem; seenAt: string; toldAt: string | null; noticeKey: string | null; goneAt: string | null };

/** How many people got a notice, for how many more it still waits, for quiet hours or a retry, and how many it never reached. */
export type Told = { now: number; later: number; missed: number };

/**
 * A notice as one target shows it now: `receipt` is how its channel finds it again, `noticeIds` the notices in it
 * that still stand, more than one for a summary, and `overAt` when none did any more. `tries` counts the times the
 * channel could not be reached to take it back.
 */
export type ShownNotice = { id: number; userId: string; channel: string; targetId: string; receipt: string; message: NotificationMessage; noticeIds: number[]; shownAt: string; overAt: string | null; tries: number };

type Row = Record<string, string | number | null>;
const shownNotice = (row: Row): ShownNotice => ({
  id: Number(row.id), userId: String(row.user_id), channel: String(row.channel), targetId: String(row.target_id), receipt: String(row.receipt),
  message: JSON.parse(String(row.message)), noticeIds: JSON.parse(String(row.notice_ids)), shownAt: String(row.shown_at), overAt: row.over_at === null ? null : String(row.over_at), tries: Number(row.tries),
});
const entry = (row: Row): OutboxEntry => ({
  id: Number(row.id), userId: String(row.user_id), channel: String(row.channel), targetId: String(row.target_id), dedupeKey: String(row.dedupe_key),
  message: JSON.parse(String(row.message)), state: row.state as OutboxState, attempts: Number(row.attempts), nextAt: String(row.next_at),
  createdAt: String(row.created_at), updatedAt: String(row.updated_at), lastError: String(row.last_error ?? ''),
});
const target = (row: Row): Target => ({ id: String(row.id), userId: String(row.user_id), channel: String(row.channel), address: JSON.parse(String(row.address)), createdAt: String(row.created_at) });

/**
 * The notification tables in the workbench database: each person's preferences, their channel targets, the outbox
 * and the cursors of the sources. Preferences and targets are personal data; no key or token is stored here.
 */
export class NotifyStore {
  readonly db: Database;
  readonly store: Store;
  /** The durable job queue that holds every pending notice's next attempt. */
  readonly jobs: JobQueue;
  constructor(store: Store) {
    this.store = store;
    this.db = store.db;
    this.jobs = new JobQueue(store);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS notify_preferences (user_id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notify_targets (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, channel TEXT NOT NULL, address_key TEXT NOT NULL, address TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (channel, user_id, address_key));
      CREATE TABLE IF NOT EXISTS notify_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, channel TEXT NOT NULL, target_id TEXT NOT NULL, dedupe_key TEXT NOT NULL, message TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_error TEXT, UNIQUE (user_id, channel, target_id, dedupe_key));
      CREATE INDEX IF NOT EXISTS notify_outbox_due ON notify_outbox(state, next_at);
      CREATE TABLE IF NOT EXISTS notify_cursors (name TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notify_handed_transitions (work_item_id TEXT PRIMARY KEY, kind TEXT NOT NULL, event_id TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notify_shown (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, channel TEXT NOT NULL, target_id TEXT NOT NULL, receipt TEXT NOT NULL, message TEXT NOT NULL, notice_ids TEXT NOT NULL, shown_at TEXT NOT NULL, over_at TEXT, tries INTEGER NOT NULL DEFAULT 0, UNIQUE (target_id, receipt));
      CREATE TABLE IF NOT EXISTS notify_incidents (id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL);
    `);
    const waiting = this.db.prepare("SELECT o.id, o.next_at, o.created_at FROM notify_outbox o LEFT JOIN jobs j ON j.kind=? AND j.key=CAST(o.id AS TEXT) WHERE o.state='pending' AND j.id IS NULL").all(noticeJob) as { id: number; next_at: string; created_at: string }[];
    for (const row of waiting) this.jobs.enqueue(noticeJob, String(row.id), { noticeId: row.id }, Date.parse(row.created_at), { runAt: Date.parse(row.next_at), maxAttempts: noticeJobAttempts });
  }

  preferences(userId: string): Preferences {
    const row = this.db.prepare('SELECT body FROM notify_preferences WHERE user_id=?').get(userId) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : noPreferences;
  }
  setPreferences(userId: string, preferences: Preferences, at: string): void {
    this.db.prepare('INSERT INTO notify_preferences(user_id,body,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET body=excluded.body, updated_at=excluded.updated_at').run(userId, JSON.stringify(preferences), at);
  }
  /** The people who chose at least one channel and at least one trigger, or notices about the work they handed off or what they reported. */
  subscribers(): { userId: string; preferences: Preferences }[] {
    return (this.db.prepare('SELECT user_id, body FROM notify_preferences ORDER BY user_id').all() as { user_id: string; body: string }[])
      .map(row => ({ userId: row.user_id, preferences: JSON.parse(row.body) as Preferences }))
      .filter(row => row.preferences.channels.length > 0 && (row.preferences.triggers.length > 0 || followsHandedOff(row.preferences) || followsReports(row.preferences)));
  }

  /** The people who said they are away, with those whose first day back has come. */
  away(): { userId: string; preferences: Preferences }[] {
    return (this.db.prepare("SELECT user_id, body FROM notify_preferences WHERE json_extract(body,'$.away') IS NOT NULL ORDER BY user_id").all() as { user_id: string; body: string }[]).map(row => ({ userId: row.user_id, preferences: JSON.parse(row.body) as Preferences }));
  }

  /** What a handed-off Work Item last notified about: `needs_you` or `review`, until a Run finishes or it moves on. */
  handedTransition(workItemId: string): string | undefined {
    return (this.db.prepare('SELECT kind FROM notify_handed_transitions WHERE work_item_id=?').get(workItemId) as { kind: string } | undefined)?.kind;
  }
  /** Records the transition a handed-off Work Item notified about, so a repeat of it notifies nobody. */
  setHandedTransition(workItemId: string, kind: string, eventId: string, at: string): void {
    this.db.prepare('INSERT INTO notify_handed_transitions(work_item_id,kind,event_id,updated_at) VALUES(?,?,?,?) ON CONFLICT(work_item_id) DO UPDATE SET kind=excluded.kind, event_id=excluded.event_id, updated_at=excluded.updated_at').run(workItemId, kind, eventId, at);
  }
  /** Forgets a Work Item's last transition, once it moved on, so the next one notifies again. */
  clearHandedTransition(workItemId: string): void { this.db.prepare('DELETE FROM notify_handed_transitions WHERE work_item_id=?').run(workItemId); }

  targets(userId: string, channel: string): Target[] {
    return (this.db.prepare('SELECT * FROM notify_targets WHERE user_id=? AND channel=? ORDER BY created_at, rowid').all(userId, channel) as Row[]).map(target);
  }
  target(id: string): Target | undefined {
    const row = this.db.prepare('SELECT * FROM notify_targets WHERE id=?').get(id) as Row | undefined;
    return row ? target(row) : undefined;
  }
  /** Stores a target, or replaces the address of the one with the same `addressKey`; keeps at most `limit` per person and channel. */
  putTarget(userId: string, channel: string, addressKey: string, address: Record<string, unknown>, at: string, limit: number): Target {
    return this.store.transaction(() => {
      this.db.prepare('INSERT INTO notify_targets(id,user_id,channel,address_key,address,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(channel,user_id,address_key) DO UPDATE SET address=excluded.address')
        .run(randomUUID(), userId, channel, addressKey, JSON.stringify(address), at);
      const stored = target(this.db.prepare('SELECT * FROM notify_targets WHERE channel=? AND user_id=? AND address_key=?').get(channel, userId, addressKey) as Row);
      const kept = this.targets(userId, channel).filter(entry => entry.id !== stored.id);
      for (const old of kept.slice(0, Math.max(0, kept.length + 1 - limit))) this.deleteTarget(old.id);
      return stored;
    });
  }
  /** Deletes a target and drops the notices still waiting for it. */
  deleteTarget(id: string): boolean {
    this.db.prepare("UPDATE notify_outbox SET state='dropped', last_error='target_removed' WHERE target_id=? AND state='pending'").run(id);
    this.db.prepare('DELETE FROM notify_shown WHERE target_id=?').run(id);
    return Number(this.db.prepare('DELETE FROM notify_targets WHERE id=?').run(id).changes) === 1;
  }

  /** Deletes everyone's targets of a channel, with the notices waiting for them. */
  forgetTargets(channel: string): void {
    for (const row of this.db.prepare('SELECT id FROM notify_targets WHERE channel=?').all(channel) as { id: string }[]) this.deleteTarget(row.id);
  }

  /** Queues a notice once, with its Work Item numbers as people read them: a second call with the same person, channel, target and key changes nothing. Answers whether it was queued. */
  enqueue(userId: string, channel: string, targetId: string, dedupeKey: string, message: NotificationMessage, at: string): boolean {
    const added = this.db.prepare("INSERT OR IGNORE INTO notify_outbox(user_id,channel,target_id,dedupe_key,message,state,attempts,next_at,created_at,updated_at) VALUES(?,?,?,?,?,'pending',0,?,?,?)")
      .run(userId, channel, targetId, dedupeKey, JSON.stringify({ ...message, title: readableNumbers(message.title), body: readableNumbers(message.body) }), at, at, at);
    if (Number(added.changes) !== 1) return false;
    const id = Number(added.lastInsertRowid);
    this.jobs.enqueue(noticeJob, String(id), { noticeId: id }, Date.parse(at), { maxAttempts: noticeJobAttempts });
    return true;
  }
  /** One notice, or `undefined`. */
  notice(id: number): OutboxEntry | undefined {
    const row = this.db.prepare('SELECT * FROM notify_outbox WHERE id=?').get(id) as Row | undefined;
    return row ? entry(row) : undefined;
  }
  /** The notices still waiting to be sent to one target, oldest first. */
  waiting(targetId: string): OutboxEntry[] {
    return (this.db.prepare("SELECT * FROM notify_outbox WHERE target_id=? AND state='pending' ORDER BY id").all(targetId) as Row[]).map(entry);
  }
  /** The notices that were tried and did not arrive since the last one on their channel that did, oldest first: of one person, or of everybody. */
  untold(userId?: string): UntoldNotice[] {
    const [own, values] = userId === undefined ? ['', []] : [' AND user_id=?', [userId, userId]];
    return (this.db.prepare(`SELECT channel, user_id, state, attempts, created_at, updated_at, last_error FROM notify_outbox AS notice WHERE state IN ('pending','dead') AND attempts>0${own}
      AND updated_at>COALESCE((SELECT MAX(updated_at) FROM notify_outbox WHERE channel=notice.channel AND state='delivered'${own}),'') ORDER BY id`).all(...values) as Row[])
      .map(row => ({ channel: String(row.channel), userId: String(row.user_id), state: row.state as UntoldNotice['state'], attempts: Number(row.attempts), createdAt: String(row.created_at), triedAt: String(row.updated_at), reason: String(row.last_error ?? '') }));
  }
  /** The channels whose last tried notice arrived. */
  arriving(): string[] {
    return (this.db.prepare("SELECT channel, state FROM (SELECT channel, state, ROW_NUMBER() OVER (PARTITION BY channel ORDER BY updated_at DESC, id DESC) AS position FROM notify_outbox WHERE attempts>0) AS ranked WHERE position=1").all() as Row[]).filter(row => row.state === 'delivered').map(row => String(row.channel));
  }
  /** Makes a person's held notices due now, so a change of their quiet hours counts for what those hours held. */
  recheck(userId: string, at: string): void {
    this.db.prepare("UPDATE jobs SET run_at=?, updated_at=? WHERE kind=? AND state='pending' AND run_at>? AND key IN (SELECT CAST(id AS TEXT) FROM notify_outbox WHERE user_id=? AND state='pending' AND attempts=0)").run(at, at, noticeJob, at, userId);
  }
  /** Makes the failed notices for a target that works again due now, instead of after what is left of their wait. */
  retryNow(targetId: string, at: string): void {
    this.db.prepare("UPDATE jobs SET run_at=?, updated_at=? WHERE kind=? AND state='pending' AND run_at>? AND key IN (SELECT CAST(id AS TEXT) FROM notify_outbox WHERE target_id=? AND state='pending' AND attempts>0)").run(at, at, noticeJob, at, targetId);
  }
  /** Records an attempt's result; `next` keeps it pending until then. */
  settle(id: number, state: OutboxState, at: string, changes: { attempts?: number; nextAt?: string; lastError?: string } = {}): void {
    this.db.prepare('UPDATE notify_outbox SET state=?, updated_at=?, attempts=COALESCE(?,attempts), next_at=COALESCE(?,next_at), last_error=COALESCE(?,last_error) WHERE id=?')
      .run(state, at, changes.attempts ?? null, changes.nextAt ?? null, changes.lastError ?? null, id);
  }
  /** Drops the notices with this key that still wait to be sent. */
  dropWaiting(dedupeKey: string, reason: string, at: string): void {
    this.db.prepare("UPDATE notify_outbox SET state='dropped', updated_at=?, last_error=? WHERE dedupe_key=? AND state='pending'").run(at, reason, dedupeKey);
  }
  /** Per Run, who was told since `since` that it went off course. A Run nobody asked to hear about is not in it. */
  toldOffCourse(since: string): Map<string, Told> {
    const people = this.db.prepare(`SELECT json_extract(message,'$.runId') AS run, MAX(state='delivered') AS arrived, MAX(state='pending') AS waits FROM notify_outbox
      WHERE dedupe_key LIKE 'off_course:%' AND created_at>=? GROUP BY run, user_id`).all(since) as { run: string; arrived: number; waits: number }[];
    const told = new Map<string, Told>();
    for (const { run, arrived, waits } of people) {
      const of = told.get(run) ?? { now: 0, later: 0, missed: 0 };
      of[arrived ? 'now' : waits ? 'later' : 'missed']++;
      told.set(run, of);
    }
    return told;
  }
  /** The key of the first notice of a group a person was told about since `since`: its keys start with `group`, and `more` ends the key of the one notice for the rest. */
  firstOf(userId: string, group: string, more: string, since: string): string | undefined {
    const row = this.db.prepare('SELECT dedupe_key FROM notify_outbox WHERE user_id=? AND created_at>=? AND substr(dedupe_key,1,length(?))=? AND substr(dedupe_key,-length(?))<>? ORDER BY id DESC LIMIT 1').get(userId, since, group, group, more, more) as { dedupe_key: string } | undefined;
    return row?.dedupe_key;
  }
  /** Where the notice with this key arrived for a person. */
  arrived(userId: string, dedupeKey: string): { channel: string; targetId: string }[] {
    return (this.db.prepare("SELECT channel, target_id FROM notify_outbox WHERE user_id=? AND dedupe_key=? AND state='delivered' ORDER BY id").all(userId, dedupeKey) as Row[]).map(row => ({ channel: String(row.channel), targetId: String(row.target_id) }));
  }

  /** Remembers that a target shows a notice. One with the same receipt took the place of the earlier one there. */
  show({ userId, channel, targetId, receipt, message, noticeIds }: Pick<ShownNotice, 'userId' | 'channel' | 'targetId' | 'receipt' | 'message' | 'noticeIds'>, at: string): void {
    this.forgetShown(targetId, [receipt]);
    this.db.prepare('INSERT INTO notify_shown(user_id,channel,target_id,receipt,message,notice_ids,shown_at) VALUES(?,?,?,?,?,?,?)').run(userId, channel, targetId, receipt, JSON.stringify(message), JSON.stringify(noticeIds), at);
  }
  /** Every notice a target shows, the oldest first. */
  shown(): ShownNotice[] { return (this.db.prepare('SELECT * FROM notify_shown ORDER BY id').all() as Row[]).map(shownNotice); }
  /** The receipts of the notices one target still shows although they are over, the newest first. */
  over(targetId: string): string[] { return (this.db.prepare('SELECT receipt FROM notify_shown WHERE target_id=? AND over_at IS NOT NULL ORDER BY id DESC').all(targetId) as Row[]).map(row => String(row.receipt)); }
  /** Marks what a target shows about a Work Item as over, because a newer notice about it takes its place. */
  supersede(targetId: string, workItemId: string, at: string): void { this.db.prepare("UPDATE notify_shown SET over_at=COALESCE(over_at,?) WHERE target_id=? AND json_extract(message,'$.runId') IS NULL AND json_extract(message,'$.workItemId')=?").run(at, targetId, workItemId); }
  /** Keeps the notices of a shown one that still stand. Without any it is over. */
  stillShown(id: number, noticeIds: readonly number[], at: string): void { this.db.prepare('UPDATE notify_shown SET notice_ids=?, over_at=COALESCE(over_at,?) WHERE id=?').run(JSON.stringify(noticeIds), noticeIds.length ? null : at, id); }
  /** Counts a time the channel could not be reached to take a notice back. */
  missedTakeBack(id: number): void { this.db.prepare('UPDATE notify_shown SET tries=tries+1 WHERE id=?').run(id); }
  forgetShown(targetId: string, receipts: readonly string[]): void {
    for (const receipt of receipts) this.db.prepare('DELETE FROM notify_shown WHERE target_id=? AND receipt=?').run(targetId, receipt);
  }

  /** Every problem of the platform that lasts or was over only just now, the oldest first. */
  incidents(): PlatformIncident[] {
    return (this.db.prepare('SELECT body FROM notify_incidents ORDER BY rowid').all() as { body: string }[]).map(row => JSON.parse(row.body));
  }
  putIncident(incident: PlatformIncident, at: string): void {
    this.db.prepare('INSERT INTO notify_incidents(id,body,updated_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body, updated_at=excluded.updated_at').run(incident.id, JSON.stringify(incident), at);
  }
  deleteIncident(id: string): void { this.db.prepare('DELETE FROM notify_incidents WHERE id=?').run(id); }

  recent(userId: string, limit: number): OutboxEntry[] {
    return (this.db.prepare('SELECT * FROM notify_outbox WHERE user_id=? ORDER BY id DESC LIMIT ?').all(userId, limit) as Row[]).map(entry);
  }
  /** Deletes finished notices and handed-off transitions older than `before`. */
  prune(before: string): void {
    this.db.prepare("DELETE FROM notify_outbox WHERE state<>'pending' AND updated_at<?").run(before);
    this.db.prepare('DELETE FROM notify_handed_transitions WHERE updated_at<?').run(before);
    this.db.prepare('DELETE FROM notify_shown WHERE shown_at<?').run(before);
    this.jobs.prune(Date.parse(before), noticeJob);
  }
  /** Forgets everything about a person: preferences, targets and notices. */
  forget(userId: string): void {
    this.store.transaction(() => {
      for (const table of ['notify_outbox', 'notify_shown', 'notify_targets', 'notify_preferences']) this.db.prepare(`DELETE FROM ${table} WHERE user_id=?`).run(userId);
    });
  }

  cursor(name: string): string | undefined { return (this.db.prepare('SELECT value FROM notify_cursors WHERE name=?').get(name) as { value: string } | undefined)?.value; }
  setCursor(name: string, value: string, at: string): void {
    this.db.prepare('INSERT INTO notify_cursors(name,value,updated_at) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at').run(name, value, at);
  }
  /** Whether a table exists, for sources whose tables another part of Unfold creates. */
  hasTable(name: string): boolean { return Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)); }
}
