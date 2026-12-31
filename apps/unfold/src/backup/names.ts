import type { StoredObject } from '../audit/object-store.ts';

const dayMs = 24 * 3_600_000;
/** How long every backup is kept before only the newest of each day stays. */
export const everyBackupKeptMs = 2 * dayMs;
const alwaysKept = 3;

/** Why a backup was made: on schedule, before a new version opened the database, or because an administrator asked. */
export type BackupReason = 'scheduled' | 'upgrade' | 'asked';
/** What the name of a backup says: when it was made, which Unfold version wrote the database, and why. */
export type BackupName = { name: string; at: string; version: string; reason: BackupReason };
/** One backup in the bucket. */
export type BackupPoint = BackupName & { bytes: number };

const reasons: BackupReason[] = ['scheduled', 'upgrade', 'asked'];
const namePattern = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z_([A-Za-z0-9.+-]{1,60})_([a-z]+)$/;

export function backupName(at: Date, version: string, reason: BackupReason): string {
  return `${at.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}_${version.replace(/[^A-Za-z0-9.+-]/g, '-').slice(0, 60)}_${reason}`;
}

/** Reads a backup's name back, or answers nothing for an object that is no backup. */
export function parseBackupName(name: string): BackupName | undefined {
  const match = namePattern.exec(name);
  const reason = reasons.find(known => known === match?.[8]);
  if (!match || !reason) return undefined;
  const [, year, month, day, hour, minute, second, version] = match;
  return { name, at: `${year}-${month}-${day}T${hour}:${minute}:${second}.000Z`, version: version!, reason };
}

/**
 * Which backups to delete: every one of the last two days stays, then the newest of each day, and each one made before
 * an upgrade, until `keepDays`. The newest three always stay, so a bucket that failed for a month is never emptied.
 */
export function backupsToDelete(points: BackupName[], keepDays: number, now: number): string[] {
  const newestFirst = [...points].sort((a, b) => b.name.localeCompare(a.name));
  const days = new Set<string>();
  return newestFirst.filter((point, index) => {
    const age = now - Date.parse(point.at);
    const day = point.at.slice(0, 10);
    const newestOfDay = !days.has(day);
    days.add(day);
    if (index < alwaysKept || age <= everyBackupKeptMs) return false;
    return age > keepDays * dayMs || !(newestOfDay || point.reason === 'upgrade');
  }).map(point => point.name);
}

/** The backups among the objects of a bucket, newest first; anything else in it is left alone. */
export function backupPoints(objects: StoredObject[], prefix: string): BackupPoint[] {
  return objects.flatMap(object => {
    const known = object.key.startsWith(`${prefix}/`) ? parseBackupName(object.key.slice(prefix.length + 1)) : undefined;
    return known ? [{ ...known, bytes: object.bytes }] : [];
  }).sort((a, b) => b.name.localeCompare(a.name));
}
