import type { BackupConfig } from '../types.ts';
import { httpUrl, objectOf, pathPart } from '../audit/settings.ts';

/** How often a backup is made when the configuration names no interval. */
export const defaultBackupHours = 6;
/** How long backups are kept when the configuration names no period. */
export const defaultBackupKeepDays = 30;

const wholeNumber = (value: unknown, fallback: number, highest: number, name: string): number => {
  const number = value === undefined || value === '' ? fallback : Number(value);
  if (!Number.isInteger(number) || number < 1 || number > highest) throw new Error(`${name} must be a whole number from 1 to ${highest}`);
  return number;
};

/**
 * Reads where Unfold backs its own database up to: an S3-compatible bucket at `UNFOLD_BACKUP_URL` (else `backup.url`),
 * how often and for how long, and the backup to go back to. Absent without a URL. The bucket's key pair is read from
 * the environment only, and the store key has to come from the environment too, because a key that lives on the volume
 * is lost with the database it opens.
 */
export function backupSettings(raw: unknown, env: NodeJS.ProcessEnv = process.env): BackupConfig | undefined {
  const configured = objectOf(raw, 'backup');
  if ('accessKeyId' in configured || 'secretAccessKey' in configured) throw new Error('The backup bucket\'s keys are not read from the configuration file; set UNFOLD_BACKUP_ACCESS_KEY_ID and UNFOLD_BACKUP_SECRET_ACCESS_KEY from a secret');
  const url = env.UNFOLD_BACKUP_URL || configured.url;
  const restore = env.UNFOLD_BACKUP_RESTORE || configured.restore;
  if (!url) {
    if (restore) throw new Error('UNFOLD_BACKUP_URL (or backup.url) is required with backup.restore');
    return undefined;
  }
  const accessKeyId = env.UNFOLD_BACKUP_ACCESS_KEY_ID;
  const secretAccessKey = env.UNFOLD_BACKUP_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) throw new Error('UNFOLD_BACKUP_ACCESS_KEY_ID and UNFOLD_BACKUP_SECRET_ACCESS_KEY are required with UNFOLD_BACKUP_URL (or backup.url)');
  if (!env.UNFOLD_STORE_KEY) throw new Error('Backups need UNFOLD_STORE_KEY: without it the key that opens a backup is a file on the volume the backup is for. Move the key to a secret first, see "Moving the key off the volume" in apps/unfold/docs/operations/storage.md');
  const region = String(env.UNFOLD_BACKUP_REGION || configured.region || 'us-east-1');
  if (!/^[a-z0-9-]{1,40}$/.test(region)) throw new Error('UNFOLD_BACKUP_REGION (or backup.region) must be a region name such as eu-central-1 or auto');
  return {
    bucket: { url: httpUrl(String(url), 'UNFOLD_BACKUP_URL (or backup.url)'), region, prefix: pathPart(env.UNFOLD_BACKUP_PREFIX || configured.prefix, 'unfold-backup', 'UNFOLD_BACKUP_PREFIX (or backup.prefix)'), accessKeyId, secretAccessKey },
    everyHours: wholeNumber(env.UNFOLD_BACKUP_EVERY_HOURS || configured.everyHours, defaultBackupHours, 168, 'UNFOLD_BACKUP_EVERY_HOURS (or backup.everyHours)'),
    keepDays: wholeNumber(env.UNFOLD_BACKUP_KEEP_DAYS || configured.keepDays, defaultBackupKeepDays, 3650, 'UNFOLD_BACKUP_KEEP_DAYS (or backup.keepDays)'),
    ...(restore ? { restore: pathPart(restore, '', 'UNFOLD_BACKUP_RESTORE (or backup.restore)') } : {}),
  };
}
