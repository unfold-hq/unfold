import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { backup, type DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { parseBackupName, type BackupName } from './names.ts';

/** The directory on the data volume that holds copies on their way to the bucket and the notes about a restore. */
export function backupDirectory(dataDir: string): string {
  const directory = join(dataDir, 'backup');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return directory;
}

/** Copies left on the data volume, by the backup name they were made for; anything else unfinished there is removed. */
export function waitingCopies(directory: string): BackupName[] {
  const names: BackupName[] = [];
  for (const file of readdirSync(directory)) {
    const name = file.endsWith('.sqlite') ? parseBackupName(file.slice(0, -'.sqlite'.length)) : undefined;
    if (name) names.push(name);
    else if (/\.(part|archive|sqlite-wal|sqlite-shm|sqlite-journal)$/.test(file)) rmSync(join(directory, file), { force: true });
  }
  return names.sort((a, b) => a.at.localeCompare(b.at));
}

const megabytes = (bytes: number) => `${Math.ceil(bytes / 1_000_000)} MB`;

/** Refuses when `directory` has no room for a copy of `bytes` and its archive, before the copy fills the volume Unfold runs on. */
export function requireRoom(directory: string, bytes: number): void {
  const { bavail, bsize } = statfsSync(directory);
  const free = bavail * bsize;
  const needed = bytes * 2;
  if (free < needed) throw new Error(`the data volume has ${megabytes(free)} free and a backup needs ${megabytes(needed)}`);
}

/** The bytes a database takes on disk, its write-ahead log included. */
export function databaseBytes(path: string): number {
  return ['', '-wal'].reduce((sum, suffix) => sum + (existsSync(path + suffix) ? statSync(path + suffix).size : 0), 0);
}

/** Turns the database at `path` into one self-contained file and runs `quick_check` on it, off the main thread. Answers the problems found. */
export function checkCopy(path: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./check-worker.ts', import.meta.url), { workerData: path });
    worker.once('message', (problems: string[]) => resolve(problems));
    worker.once('error', reject);
    worker.once('exit', code => { if (code) reject(new Error(`the check of the copy stopped with code ${code}`)); });
  });
}

/** Copies an open database to `path` while Unfold keeps working, and keeps the copy only when it passes its check. */
export async function copyDatabase(db: DatabaseSync, path: string): Promise<void> {
  const part = `${path}.part`;
  rmSync(part, { force: true });
  try {
    await backup(db, part);
    const problems = await checkCopy(part);
    if (problems.length) throw new Error(`the copy does not pass its check: ${problems[0]!.slice(0, 200)}`);
    renameSync(part, path);
  } finally { for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(part + suffix, { force: true }); }
}
