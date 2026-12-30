import type { User } from '../types.ts';
import type { Backups } from './service.ts';

/** `/api/admin/backups`: an administrator reads the backups of Unfold's own database, or has one made now. */
export async function backupsRoute(backups: Backups, user: User, method: string): Promise<{ status: number; body: unknown }> {
  if (user.role !== 'admin') return { status: 403, body: { error: { code: 'forbidden', message: 'Only administrators read and make backups.' } } };
  if (method === 'GET') return { status: 200, body: await backups.report() };
  if (method !== 'POST') return { status: 405, body: { error: { code: 'method', message: 'Read the backups with GET, or make one with POST.' } } };
  if (!backups.on) return { status: 409, body: { error: { code: 'backup_off', message: 'Unfold has no bucket to back up to. Set backup.url in the installation\'s settings first.' } } };
  try { await backups.run('asked'); }
  catch (error) { return { status: 502, body: { error: { code: 'backup_failed', message: `The backup was not made: ${String((error as Error)?.message ?? error).slice(0, 300)}.` } } }; }
  return { status: 200, body: await backups.report() };
}
