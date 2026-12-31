import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { ObjectStore } from '../audit/object-store.ts';
import type { Store } from '../store.ts';
import type { BackupConfig } from '../types.ts';
import { packBackup } from './archive.ts';
import { backupDirectory, copyDatabase, databaseBytes, requireRoom, waitingCopies } from './copy.ts';
import { backupName, backupPoints, backupsToDelete, parseBackupName, type BackupPoint, type BackupReason } from './names.ts';
import { forgetReplacedDatabase, lastRestore, type Restored } from './restore.ts';

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;
const tickMs = 5 * minuteMs;
const firstTickMs = 30_000;
const retryMs = 30 * minuteMs;
/** How much later than planned a backup may be before administrators are told. */
export const lateBackupMs = 6 * hourMs;
const firstBackupMs = hourMs;
const restoreToldMs = dayMs;
const listingShownMs = 4_000;
const stateId = 'backup.state';

type BackupState = {
  /** When this installation was first asked to make backups. */
  since: string;
  last?: { name: string; at: string; bytes: number; databaseBytes: number; ms: number };
  failed?: { at: string; reason: string };
  /** The bucket refuses to delete, so its own lifecycle rule has to. */
  deletesRefused?: boolean;
};
/** What administrators read about the backups of Unfold's own database. */
export type BackupReport =
  | { configured: false; restored: Restored | null }
  | { configured: true; where: string; everyHours: number; keepDays: number; running: boolean; late: boolean; last: BackupState['last'] | null; failed: BackupState['failed'] | null; deletesRefused: boolean; points: BackupPoint[] | null; pointsError?: string; restore: string | null; restored: Restored | null };
/** How the backups stand, for a page that does not ask the bucket. */
export type BackupStanding = { state: 'off' | 'none' | 'made' | 'failed' | 'late'; last: string | null };
/** What the platform watch tells administrators: no recent backup, or that Unfold came back from one. */
export type BackupNews = { late: { last: string | null; reason: string | null } | null; restored: Restored | null };

const messageOf = (error: unknown) => String((error as Error)?.message ?? error).slice(0, 300);

/**
 * Backs Unfold's own database up to a bucket while it keeps working: a copy that passes its check, compressed and
 * encrypted with the store key. It keeps its last result in the database, so a restart makes no extra backup.
 */
export class Backups {
  private readonly store: Store;
  private readonly settings: BackupConfig | undefined;
  private readonly dataDir: string;
  private readonly version: string;
  private readonly storeKey: Buffer | undefined;
  private readonly bucket: ObjectStore | undefined;
  private readonly now: () => number;
  private readonly listingShownMs: number;
  private running: Promise<void> | undefined;
  private timers: NodeJS.Timeout[] = [];

  constructor(options: { store: Store; settings?: BackupConfig; dataDir: string; version: string; storeKey?: Buffer; bucket?: ObjectStore; now?: () => number; listingShownMs?: number }) {
    this.store = options.store;
    this.settings = options.settings;
    this.dataDir = options.dataDir;
    this.version = options.version;
    this.storeKey = options.storeKey;
    this.bucket = options.bucket ?? (options.settings ? new ObjectStore(options.settings.bucket) : undefined);
    this.now = options.now ?? Date.now;
    this.listingShownMs = options.listingShownMs ?? listingShownMs;
  }

  /** Whether this installation has a bucket to back up to. */
  get on(): boolean { return Boolean(this.settings); }

  start(): void {
    if (!this.settings) return;
    this.state();
    const tick = () => { void this.tick(); };
    this.timers.push(setTimeout(tick, firstTickMs).unref(), setInterval(tick, tickMs).unref());
  }

  async stop(): Promise<void> {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    await this.running?.catch(() => undefined);
  }

  private state(): BackupState {
    const known = this.store.getSecret<BackupState>(stateId);
    if (known) return known;
    const fresh = { since: new Date(this.now()).toISOString() };
    this.store.setSecret(stateId, fresh);
    return fresh;
  }

  private patch(change: Partial<BackupState>): void { this.store.setSecret(stateId, { ...this.state(), ...change }); }

  /** Sends copies an upgrade left behind, then makes a backup when one is due. A failure is kept and tried again after half an hour. */
  async tick(): Promise<void> {
    if (!this.settings || this.running) return;
    const { last, failed } = this.state();
    if (failed && this.now() - Date.parse(failed.at) < retryMs) return;
    const due = !last || Boolean(failed) || this.now() - Date.parse(last.at) >= this.settings.everyHours * hourMs;
    if (!due && !waitingCopies(backupDirectory(this.dataDir)).length) return;
    await this.run(due ? 'scheduled' : null).catch(() => undefined);
  }

  /** Makes a backup now, or joins the one that is being made. */
  async run(reason: BackupReason | null): Promise<void> {
    if (!this.settings) throw new Error('Unfold has no bucket to back up to');
    this.running ??= this.attempt(reason).finally(() => { this.running = undefined; });
    return this.running;
  }

  private async attempt(reason: BackupReason | null): Promise<void> {
    const directory = backupDirectory(this.dataDir);
    try {
      for (const copy of waitingCopies(directory)) await this.send(directory, copy.name);
      if (reason) {
        if (!(this.store.db instanceof DatabaseSync)) throw new Error('Use PostgreSQL backups for this installation');
        const path = this.store.db.location();
        if (!path) throw new Error('the database is not a file');
        requireRoom(directory, databaseBytes(path));
        const name = backupName(new Date(this.now()), this.version, reason);
        try { await copyDatabase(this.store.db, join(directory, `${name}.sqlite`)); await this.send(directory, name); }
        finally { rmSync(join(directory, `${name}.sqlite`), { force: true }); }
      }
      await this.prune().catch((error: unknown) => console.error(JSON.stringify({ level: 'warn', event: 'backup.prune_failed', message: messageOf(error) })));
    } catch (error) {
      const message = messageOf(error);
      this.patch({ failed: { at: new Date(this.now()).toISOString(), reason: message } });
      console.error(JSON.stringify({ level: 'error', event: 'backup.failed', message }));
      throw error;
    }
  }

  private async send(directory: string, name: string): Promise<void> {
    const started = performance.now();
    const copy = join(directory, `${name}.sqlite`);
    const archive = join(directory, `${name}.archive`);
    try {
      const packed = await packBackup(copy, archive, this.storeKey!);
      await this.bucket!.putFile(this.key(name), archive, packed);
      const last = { name, at: parseBackupName(name)!.at, bytes: packed.bytes, databaseBytes: databaseBytes(copy), ms: Math.round(performance.now() - started) };
      this.store.setSecret(stateId, { ...this.state(), last, failed: undefined });
      rmSync(copy, { force: true });
      console.log(JSON.stringify({ level: 'info', event: 'backup.made', name, bytes: last.bytes, databaseBytes: last.databaseBytes, durationMs: last.ms }));
    } finally { rmSync(archive, { force: true }); }
  }

  private key(name: string): string { return `${this.settings!.bucket.prefix}/${name}`; }

  private async points(): Promise<BackupPoint[]> {
    const { prefix } = this.settings!.bucket;
    return backupPoints(await this.bucket!.objects(`${prefix}/`), prefix);
  }

  private async prune(): Promise<void> {
    const old = backupsToDelete(await this.points(), this.settings!.keepDays, this.now());
    let refused = false;
    for (const name of old) {
      try { await this.bucket!.remove(this.key(name)); }
      catch (error) {
        refused = true;
        console.error(JSON.stringify({ level: 'warn', event: 'backup.delete_refused', name, message: messageOf(error) }));
        break;
      }
    }
    if (old.length) this.patch({ deletesRefused: refused });
    const restored = lastRestore(this.dataDir);
    if (restored && this.now() - Date.parse(restored.restoredAt) > this.settings!.keepDays * dayMs) forgetReplacedDatabase(this.dataDir);
  }

  private late(): BackupNews['late'] {
    if (!this.settings) return null;
    const { since, last, failed } = this.state();
    const limit = last ? Date.parse(last.at) + this.settings.everyHours * hourMs + lateBackupMs : Date.parse(since) + firstBackupMs;
    return this.now() > limit ? { last: last?.at ?? null, reason: failed?.reason ?? null } : null;
  }

  /** How the backups stand by what Unfold remembers. */
  standing(): BackupStanding {
    if (!this.settings) return { state: 'off', last: null };
    const { last, failed } = this.state();
    return { state: this.late() ? 'late' : failed ? 'failed' : last ? 'made' : 'none', last: last?.at ?? null };
  }

  /** What administrators should hear without looking: that there is no recent backup, or for a day that Unfold came back from one. */
  news(): BackupNews {
    const restored = lastRestore(this.dataDir);
    return { late: this.late(), restored: restored && this.now() - Date.parse(restored.restoredAt) < restoreToldMs ? restored : null };
  }

  /** Everything the Administration page shows, with the backups in the bucket when it answers soon enough: the page is needed most when the bucket hangs. */
  async report(): Promise<BackupReport> {
    const restored = lastRestore(this.dataDir);
    if (!this.settings) return { configured: false, restored };
    const { last, failed, deletesRefused } = this.state();
    const url = new URL(this.settings.bucket.url);
    const answer = await Promise.race([
      this.points().then(points => ({ points }), (error: unknown) => ({ points: null, pointsError: messageOf(error) })),
      wait(this.listingShownMs, { points: null, pointsError: `the bucket at ${url.host} has not answered yet` }, { ref: false }),
    ]);
    return {
      configured: true, where: `${url.host}${url.pathname.replace(/\/+$/, '')}/${this.settings.bucket.prefix}`, everyHours: this.settings.everyHours, keepDays: this.settings.keepDays,
      running: Boolean(this.running), late: Boolean(this.late()), last: last ?? null, failed: failed ?? null, deletesRefused: Boolean(deletesRefused), ...answer, restore: this.settings.restore ?? null, restored,
    };
  }
}
