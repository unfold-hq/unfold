import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ObjectStore } from '../audit/object-store.ts';
import { renamedDatabaseFiles } from '../store.ts';
import type { AppConfig } from '../types.ts';
import { unpackBackup } from './archive.ts';
import { backupDirectory, checkCopy, copyDatabase, databaseBytes, requireRoom, waitingCopies } from './copy.ts';
import { backupName, backupPoints, parseBackupName } from './names.ts';

/** The restore this volume went through last: which backup, and whether the volume was empty or somebody asked for it. */
export type Restored = { name: string; at: string; restoredAt: string; because: 'empty_volume' | 'asked' };

const restoredFile = 'restored.json';
const versionFile = 'version';
const askedFile = 'went-back-to';
const databaseFiles = ['', '-wal', '-shm'];
const replaced = '.before-restore';

/** Reads what the last restore on this volume was, if there was one. */
export function lastRestore(dataDir: string): Restored | null {
  try { return JSON.parse(readFileSync(join(backupDirectory(dataDir), restoredFile), 'utf8')) as Restored; }
  catch { return null; }
}

/** Deletes the database a restore put aside, once it is as old as the oldest backup that is kept. */
export function forgetReplacedDatabase(dataDir: string): void {
  for (const suffix of databaseFiles) rmSync(join(dataDir, `unfold.sqlite${replaced}${suffix}`), { force: true });
}

const say = (level: 'info' | 'warn', event: string, fields: Record<string, unknown>) => console.error(JSON.stringify({ level, event, ...fields }));

async function restoreBackup(options: { bucket: ObjectStore; name: string; database: string; dataDir: string; storeKeys: Buffer[]; because: Restored['because']; now: Date }): Promise<void> {
  const known = parseBackupName(options.name);
  if (!known) throw new Error(`backup.restore names ${options.name}, which is not the name of a backup. Administration lists them`);
  const directory = backupDirectory(options.dataDir);
  const archive = join(directory, 'restore.archive');
  const copy = join(directory, 'restore.part');
  try {
    await options.bucket.getFile(`${options.bucket.settings.prefix}/${options.name}`, archive);
    await unpackBackup(archive, copy, options.storeKeys);
    const problems = await checkCopy(copy);
    if (problems.length) throw new Error(`it does not pass its check: ${problems[0]!.slice(0, 200)}`);
    for (const suffix of databaseFiles) {
      rmSync(`${options.database}${replaced}${suffix}`, { force: true });
      if (existsSync(options.database + suffix)) renameSync(options.database + suffix, `${options.database}${replaced}${suffix}`);
    }
    renameSync(copy, options.database);
    writeFileSync(join(directory, restoredFile), JSON.stringify({ name: options.name, at: known.at, restoredAt: options.now.toISOString(), because: options.because } satisfies Restored), { mode: 0o600 });
  } catch (error) {
    throw new Error(`Unfold could not go back to backup ${options.name}: ${String((error as Error)?.message ?? error)}. Nothing on the volume was replaced.`, { cause: error });
  } finally { for (const path of [archive, copy, `${copy}-wal`, `${copy}-shm`, `${copy}-journal`]) rmSync(path, { force: true }); }
  say('warn', 'backup.restored', { name: options.name, because: options.because, message: `Unfold went back to the backup of ${known.at}. ${options.because === 'asked' ? `The database from before is ${options.database}${replaced}.` : 'The data volume held no database.'}` });
}

/**
 * Puts a backup back before the database is opened: the one `backup.restore` names, once until the setting is taken
 * out, or the newest one when the data volume holds no database at all. A bucket that does not answer stops the start, because an empty installation
 * that starts instead would look like lost data and never be restored.
 */
export async function restoreAtStart(config: AppConfig, storeKeys: Buffer[], options: { bucket?: ObjectStore; now?: Date } = {}): Promise<void> {
  if (!config.backup) return;
  const bucket = options.bucket ?? new ObjectStore(config.backup.bucket);
  const now = options.now ?? new Date();
  const database = join(config.dataDir, 'unfold.sqlite');
  const common = { bucket, database, dataDir: config.dataDir, storeKeys, now };
  const { restore } = config.backup;
  const asked = join(backupDirectory(config.dataDir), askedFile);
  if (!restore) rmSync(asked, { force: true });
  else if (!existsSync(asked) || readFileSync(asked, 'utf8') !== restore) {
    await restoreBackup({ ...common, name: restore, because: 'asked' });
    return writeFileSync(asked, restore, { mode: 0o600 });
  }
  if (existsSync(database) || renamedDatabaseFiles.some(name => existsSync(join(config.dataDir, name)))) return;
  let newest: string | undefined;
  try { newest = backupPoints(await bucket.objects(`${bucket.settings.prefix}/`), bucket.settings.prefix)[0]?.name; }
  catch (error) {
    throw new Error(`The data volume holds no database and Unfold could not ask the backup bucket for one: ${String((error as Error)?.message ?? error)}. Check backup.url and its keys, or take backup out of the settings to start empty.`, { cause: error });
  }
  if (newest) await restoreBackup({ ...common, name: newest, because: 'empty_volume' });
}

/**
 * Copies the database aside before a new version opens it, and remembers which version wrote it. The backup service
 * sends the copy to the bucket once Unfold runs. A copy that fails never stops the start: an upgrade that brings Unfold
 * back matters more than the copy.
 */
export async function copyBeforeUpgrade(config: AppConfig, version: string, now = new Date()): Promise<void> {
  if (!config.backup) return;
  const directory = backupDirectory(config.dataDir);
  const database = join(config.dataDir, 'unfold.sqlite');
  const versionPath = join(directory, versionFile);
  const wrote = existsSync(versionPath) ? readFileSync(versionPath, 'utf8').trim() : undefined;
  if (wrote === version) return;
  if (wrote && existsSync(database)) {
    const name = backupName(now, wrote, 'upgrade');
    try {
      requireRoom(directory, databaseBytes(database));
      const db = new DatabaseSync(database);
      try { await copyDatabase(db, join(directory, `${name}.sqlite`)); } finally { db.close(); }
      for (const older of waitingCopies(directory)) if (older.name !== name) rmSync(join(directory, `${older.name}.sqlite`), { force: true });
      say('info', 'backup.copied_before_upgrade', { name, from: wrote, to: version });
    } catch (error) {
      say('warn', 'backup.copy_before_upgrade_failed', { from: wrote, to: version, message: String((error as Error)?.message ?? error).slice(0, 300) });
    }
  }
  writeFileSync(versionPath, version, { mode: 0o600 });
}
