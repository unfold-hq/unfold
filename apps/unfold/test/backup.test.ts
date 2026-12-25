import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ObjectStore } from '../src/audit/object-store.ts';
import { Store } from '../src/store.ts';
import { requireRoom } from '../src/backup/copy.ts';
import { backupSettings } from '../src/backup/settings.ts';
import { backupName, backupsToDelete, parseBackupName } from '../src/backup/names.ts';
import { Backups, type BackupReport } from '../src/backup/service.ts';
import { copyBeforeUpgrade, lastRestore, restoreAtStart } from '../src/backup/restore.ts';
import type { AppConfig, BackupConfig } from '../src/types.ts';
import { application, login, request } from './api-support.ts';
import { bucketStandIn } from './bucket-support.ts';

const hour = 3_600_000;
const day = 24 * hour;
const credentials = { accessKeyId: 'AKIDTESTONLY', secretAccessKey: randomBytes(20).toString('hex'), region: 'eu-central-1' };
const start = Date.parse('2026-12-25T06:00:00Z');
type Configured = Extract<BackupReport, { configured: true }>;

async function installation(t: test.TestContext, options: { restore?: string } = {}) {
  const bucket = await bucketStandIn(credentials);
  const dataDir = mkdtempSync(join(tmpdir(), 'unfold-backup-'));
  const storeKey = randomBytes(32);
  const clock = { now: start };
  const settings: BackupConfig = { bucket: { url: bucket.url, prefix: 'team-a/unfold', ...credentials }, everyHours: 6, keepDays: 30, ...options };
  const database = join(dataDir, 'unfold.sqlite');
  const open: Store[] = [];
  const config = (restore?: string) => ({ dataDir, backup: { ...settings, ...(restore ? { restore } : {}) } }) as AppConfig;
  const run = (version = '1.0.0', listingShownMs?: number) => {
    const store = new Store(database, { key: storeKey });
    open.push(store);
    return { store, backups: new Backups({ store, settings, dataDir, version, storeKey, now: () => clock.now, listingShownMs }) };
  };
  const loseTheVolume = () => { for (const store of open.splice(0)) store.close(); for (const file of readdirSync(dataDir)) rmSync(join(dataDir, file), { recursive: true, force: true }); };
  t.after(async () => { for (const store of open) store.close(); await bucket.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const names = () => [...bucket.objects.keys()].map(key => key.replace('team-a/unfold/', ''));
  return { bucket, dataDir, database, storeKey, clock, config, run, loseTheVolume, names, close: () => { for (const store of open.splice(0)) store.close(); } };
}

const person = (id: string) => ({ id, name: `${id}@example.test`, role: 'operator' as const, passwordHash: 'unused' });
const reported = async (backups: Backups) => await backups.report() as Configured;

test('a lost volume comes back from the newest backup, with everything people had stored', async t => {
  const { run, clock, config, loseTheVolume, names, storeKey, bucket, dataDir, close } = await installation(t);
  const { store, backups } = run();
  store.addUser(person('ada'));
  store.setSecret('link:gitlab:ada', { accessToken: 'only-ada' });
  await backups.tick();
  clock.now += 7 * hour;
  store.addUser(person('bo'));
  await backups.tick();
  assert.deepEqual(names(), ['20261225T060000Z_1.0.0_scheduled', '20261225T130000Z_1.0.0_scheduled']);
  assert.ok(![...bucket.objects.values()].some(object => object.bytes!.includes('ada@example.test')), 'whoever reads the bucket reads nobody\'s name');
  loseTheVolume();

  await restoreAtStart(config(), [storeKey], { now: new Date(clock.now) });
  const after = run();
  assert.equal(after.store.getUser('bo')?.name, 'bo@example.test');
  assert.deepEqual(after.store.getSecret('link:gitlab:ada'), { accessToken: 'only-ada' });
  assert.deepEqual(after.backups.news().restored, { name: '20261225T130000Z_1.0.0_scheduled', at: '2026-12-25T13:00:00.000Z', restoredAt: '2026-12-25T13:00:00.000Z', because: 'empty_volume' });
  clock.now += 25 * hour;
  assert.equal(after.backups.news().restored, null, 'administrators hear it for a day');
  assert.deepEqual(readdirSync(join(dataDir, 'backup')), ['restored.json'], 'nothing unfinished stays on the volume');
  after.store.addUser(person('cy'));
  close();
  await restoreAtStart(config('20261225T130000Z_1.0.0_scheduled'), [storeKey]);
  assert.equal(run().store.getUser('cy'), undefined, 'somebody may name the very backup a lost volume came back from');
});

test('a new installation starts empty, and one that cannot ask the bucket does not start at all', async t => {
  const { config, storeKey, bucket, database } = await installation(t);
  await restoreAtStart(config(), [storeKey]);
  assert.equal(existsSync(database), false);
  bucket.state.down = true;
  await assert.rejects(restoreAtStart(config(), [storeKey]), /holds no database and Unfold could not ask the backup bucket for one: .*503 SlowDown.*start empty/);
});

test('an administrator goes back to a named backup once, and the replaced database is kept aside', async t => {
  const { run, clock, config, close, storeKey, database, dataDir } = await installation(t);
  const { store, backups } = run();
  store.addUser(person('ada'));
  await backups.run('asked');
  store.addUser(person('mistake'));
  const wanted = (await reported(backups)).points![0]!.name;
  close();
  clock.now += hour;
  await restoreAtStart(config(wanted), [storeKey], { now: new Date(clock.now) });
  const back = run();
  assert.equal(back.store.getUser('mistake'), undefined);
  assert.equal(lastRestore(dataDir)?.because, 'asked');
  back.store.addUser(person('later'));
  close();
  await restoreAtStart(config(wanted), [storeKey]);
  const again = run();
  assert.equal(again.store.getUser('later')?.id, 'later', 'a setting that stays behind does not restore at every start');
  const aside = new Store(`${database}.before-restore`, { key: storeKey });
  assert.equal(aside.getUser('mistake')?.id, 'mistake');
  aside.close();
  await again.backups.run('asked');
  assert.equal(existsSync(`${database}.before-restore`), true);
  close();
  await restoreAtStart(config(), [storeKey]);
  assert.equal(run().store.getUser('later')?.id, 'later');
  close();
  await restoreAtStart(config(wanted), [storeKey], { now: new Date(clock.now) });
  const twice = run();
  assert.equal(twice.store.getUser('later'), undefined, 'taking the setting out and naming the same backup again goes back once more');
  clock.now += 31 * day;
  await twice.backups.run('asked');
  assert.equal(existsSync(`${database}.before-restore`), false, 'the replaced database goes when backups of its age go');
});

test('a backup that cannot be used replaces nothing', async t => {
  const { run, config, close, storeKey, database, bucket } = await installation(t);
  const { store, backups } = run();
  store.addUser(person('ada'));
  await backups.run('asked');
  const [key, object] = [...bucket.objects][0]!;
  const name = key.replace('team-a/unfold/', '');
  close();
  const intact = async (keys: Buffer[], reason: RegExp) => {
    await assert.rejects(restoreAtStart(config(name), keys), reason);
    const same = new Store(database, { key: storeKey });
    assert.equal(same.getUser('ada')?.id, 'ada');
    same.close();
  };
  await intact([randomBytes(32)], /made under another store key.*Nothing on the volume was replaced/);
  object.bytes![object.bytes!.length - 40]! ^= 1;
  await intact([storeKey], /could not go back to backup/);
  bucket.objects.delete(key);
  await intact([storeKey], /404 NoSuchKey/);
  await assert.rejects(restoreAtStart(config('yesterday'), [storeKey]), /not the name of a backup/);
});

test('a new version copies the database aside before opening it, and sends the copy once it runs', async t => {
  const { run, clock, config, close, storeKey, names } = await installation(t);
  await copyBeforeUpgrade(config(), '1.0.0', new Date(clock.now));
  const { store, backups } = run('1.0.0');
  store.addUser(person('ada'));
  await backups.tick();
  close();
  clock.now += hour;
  await copyBeforeUpgrade(config(), '1.0.0', new Date(clock.now));
  await copyBeforeUpgrade(config(), '1.1.0', new Date(clock.now));
  const upgraded = run('1.1.0');
  upgraded.store.addUser(person('written-by-the-new-version'));
  await upgraded.backups.tick();
  assert.deepEqual(names(), ['20261225T060000Z_1.0.0_scheduled', '20261225T070000Z_1.0.0_upgrade'], 'no second copy of its own is due yet');
  close();
  await restoreAtStart(config('20261225T070000Z_1.0.0_upgrade'), [storeKey]);
  const before = run('1.0.0');
  assert.equal(before.store.getUser('ada')?.id, 'ada');
  assert.equal(before.store.getUser('written-by-the-new-version'), undefined);
});

test('administrators hear that backups stopped, why, and nothing after a single failure', async t => {
  const { run, clock, bucket } = await installation(t);
  const { backups } = run();
  bucket.state.down = true;
  backups.start();
  await backups.tick();
  assert.equal(backups.news().late, null);
  clock.now += 61 * 60_000;
  assert.deepEqual(backups.news().late, { last: null, reason: 'the bucket answered PUT with HTTP 503 SlowDown' });
  bucket.state.down = false;
  await backups.tick();
  assert.equal(backups.news().late, null);
  bucket.state.down = true;
  clock.now += 7 * hour;
  await backups.tick();
  assert.equal(backups.news().late, null, 'one missed backup is tried again before anybody is called');
  const report = await reported(backups);
  assert.equal(report.failed?.reason, 'the bucket answered PUT with HTTP 503 SlowDown');
  assert.equal(report.points, null);
  assert.match(report.pointsError!, /503/);
  clock.now += 6 * hour;
  assert.deepEqual(backups.news().late, { last: '2026-12-25T07:01:00.000Z', reason: 'the bucket answered PUT with HTTP 503 SlowDown' });
  await backups.stop();
});

test('a bucket that gives no answer is named with its address, and so is one whose certificate Unfold does not trust', async () => {
  const failing = (error: unknown) => new ObjectStore({ url: 'https://s3.example.com/unfold', prefix: 'unfold', ...credentials }, { fetch: async () => { throw error; } });
  const lost = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } });
  await assert.rejects(failing(lost('ECONNREFUSED')).objects('unfold/'), { message: 'the bucket at s3.example.com does not answer (ECONNREFUSED)' });
  await assert.rejects(failing(new DOMException('The operation was aborted due to timeout', 'TimeoutError')).objects('unfold/'), { message: 'the bucket at s3.example.com does not answer (timeout)' });
  await assert.rejects(failing(lost('DEPTH_ZERO_SELF_SIGNED_CERT')).objects('unfold/'), { message: 'Unfold does not trust the certificate of the bucket at s3.example.com (DEPTH_ZERO_SELF_SIGNED_CERT)' });
  const file = join(mkdtempSync(join(tmpdir(), 'unfold-refused-')), 'archive');
  writeFileSync(file, 'a backup');
  await assert.rejects(failing(lost('EPIPE')).putFile('unfold/a', file, { bytes: 8, sha256: '0' }), { message: 'the bucket at s3.example.com closed the connection before it had the whole file (EPIPE), which buckets do when the key pair may not write there' });
  await assert.rejects(failing(lost('ENOTFOUND')).putFile('unfold/a', file, { bytes: 8, sha256: '0' }), { message: 'the bucket at s3.example.com does not answer (ENOTFOUND)' });
  rmSync(dirname(file), { recursive: true });
});

test('a failed try waits half an hour, and an intact database makes one backup at a time', async t => {
  const { run, clock, bucket, names } = await installation(t);
  const { backups } = run();
  bucket.state.down = true;
  await backups.tick();
  bucket.state.down = false;
  clock.now += 20 * 60_000;
  await backups.tick();
  assert.deepEqual(names(), []);
  clock.now += 11 * 60_000;
  await Promise.all([backups.tick(), backups.run('asked')]);
  assert.equal(names().length, 1);
  bucket.state.down = true;
  await assert.rejects(backups.run('asked'));
  bucket.state.down = false;
  clock.now += 31 * 60_000;
  await backups.tick();
  assert.equal(names().length, 2, 'a try somebody asked for is repeated as well, though none is due yet');
});

test('a bucket that hides its listing takes backups without making one again and again, and one that hangs does not hold the page', async t => {
  const { bucket, clock, names, run } = await installation(t);
  const { backups } = run();
  bucket.state.listingRefused = true;
  await backups.tick();
  clock.now += hour;
  await backups.tick();
  assert.equal(names().length, 1);
  const hidden = await reported(backups);
  assert.deepEqual([hidden.failed, hidden.points, hidden.pointsError], [null, null, 'the bucket answered a listing with HTTP 403 AccessDenied']);
  bucket.state.silent = true;
  const waiting = await reported(run(undefined, 50).backups);
  assert.match(waiting.pointsError!, /^the bucket at 127\.0\.0\.1:\d+ has not answered yet$/);
  assert.equal(waiting.last?.name, names()[0]);
});

test('every backup of two days stays, then one a day and those before an upgrade, and never fewer than three', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const made = (hoursAgo: number, reason: 'scheduled' | 'upgrade' = 'scheduled') => parseBackupName(backupName(new Date(now - hoursAgo * hour), '1.0.0', reason))!;
  const all = [...Array.from({ length: 200 }, (_, index) => made(index * 6)), made(100.5, 'upgrade'), made(31 * 24 + 1, 'upgrade')];
  const gone = new Set(backupsToDelete(all, 30, now));
  const kept = all.filter(point => !gone.has(point.name));
  assert.equal(kept.filter(point => now - Date.parse(point.at) <= 2 * day).length, 9);
  assert.equal(kept.length, 9 + 1 + 28);
  assert.ok(kept.some(point => point.reason === 'upgrade'));
  assert.ok(kept.every(point => now - Date.parse(point.at) <= 30 * day));
  assert.deepEqual(backupsToDelete([made(2000), made(3000), made(4000), made(5000)], 30, now), [made(5000).name]);
});

test('a bucket that refuses to delete keeps its backups without failing the next one', async t => {
  const { run, clock, bucket, names } = await installation(t);
  const { backups } = run();
  bucket.state.deletesRefused = true;
  bucket.objects.set('team-a/unfold/notes.txt', { body: 'mine', headers: {} });
  for (let count = 0; count < 5; count++) { await backups.run('asked'); clock.now += 40 * day; }
  const report = await reported(backups);
  assert.equal(report.deletesRefused, true);
  assert.equal(report.failed, null);
  assert.equal(report.points?.length, 5, 'an object that is no backup is not listed');
  bucket.state.deletesRefused = false;
  await backups.run('asked');
  assert.equal((await reported(backups)).deletesRefused, false);
  assert.equal(names().length, 4);
  assert.ok(names().includes('notes.txt'), 'nor deleted');
});

test('backups are off without a bucket, and refuse settings that would leave them unreadable', () => {
  const key = randomBytes(32).toString('base64');
  const env = { UNFOLD_BACKUP_ACCESS_KEY_ID: 'id', UNFOLD_BACKUP_SECRET_ACCESS_KEY: 'secret', UNFOLD_STORE_KEY: key };
  assert.equal(backupSettings(undefined, {}), undefined);
  assert.deepEqual(backupSettings({ url: 'https://s3.example.org/unfold' }, env), { bucket: { url: 'https://s3.example.org/unfold', region: 'us-east-1', prefix: 'unfold-backup', accessKeyId: 'id', secretAccessKey: 'secret' }, everyHours: 6, keepDays: 30 });
  assert.equal(backupSettings({ url: 'https://s3.example.org/unfold', everyHours: 1 }, { ...env, UNFOLD_BACKUP_EVERY_HOURS: '12', UNFOLD_BACKUP_RESTORE: 'x' })?.everyHours, 12);
  assert.throws(() => backupSettings({ url: 'https://s3.example.org/unfold' }, { ...env, UNFOLD_STORE_KEY: '' }), /need UNFOLD_STORE_KEY.*volume the backup is for/);
  assert.throws(() => backupSettings({ url: 'https://s3.example.org/unfold' }, { UNFOLD_STORE_KEY: key }), /ACCESS_KEY_ID and UNFOLD_BACKUP_SECRET_ACCESS_KEY are required/);
  assert.throws(() => backupSettings({ url: 'https://s3.example.org/unfold', secretAccessKey: 'x' }, env), /not read from the configuration file/);
  assert.throws(() => backupSettings({ url: 'https://s3.example.org/unfold', everyHours: 0 }, env), /everyHours\) must be a whole number from 1 to 168/);
  assert.throws(() => backupSettings({ restore: 'x' }, env), /required with backup.restore/);
});

test('a volume without room for the copy says so instead of filling up', () => {
  assert.throws(() => requireRoom(tmpdir(), Number.MAX_SAFE_INTEGER / 4), /the data volume has \d+ MB free and a backup needs \d+ MB/);
  requireRoom(tmpdir(), 1);
});

test('GET and POST /api/admin/backups show and make backups for administrators only', async t => {
  const bucket = await bucketStandIn(credentials);
  const key = process.env.UNFOLD_STORE_KEY;
  process.env.UNFOLD_STORE_KEY = randomBytes(32).toString('hex');
  t.after(async () => { if (key === undefined) delete process.env.UNFOLD_STORE_KEY; else process.env.UNFOLD_STORE_KEY = key; await bucket.close(); });
  const app = await application('live', config => { config.backup = { bucket: { url: bucket.url, prefix: 'unfold-backup', ...credentials }, everyHours: 6, keepDays: 30 }; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const empty = await request(app.url, '/api/admin/backups', { cookie });
  assert.deepEqual([empty.status, empty.body.configured, empty.body.last, empty.body.points], [200, true, null, []]);
  const made = await request(app.url, '/api/admin/backups', { method: 'POST', cookie });
  assert.deepEqual([made.status, made.body.points.length, made.body.points[0].reason], [200, 1, 'asked']);
  assert.ok(!JSON.stringify(made.body).includes(credentials.secretAccessKey));
  assert.deepEqual((await request(app.url, '/api/health', { cookie })).body.backup, { state: 'made', last: made.body.last.at });
  bucket.state.down = true;
  const failed = await request(app.url, '/api/admin/backups', { method: 'POST', cookie });
  assert.deepEqual([failed.status, failed.body.error.code], [502, 'backup_failed']);
  assert.match(failed.body.error.message, /503 SlowDown/);
  assert.equal((await request(app.url, '/api/health', { cookie })).body.backup.state, 'failed');
  const audited = await request(app.url, '/api/actions?limit=20', { cookie });
  assert.ok(JSON.stringify(audited.body).includes('/api/admin/backups'));
});

test('without a bucket the page says so and nothing can be made', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  assert.deepEqual((await request(app.url, '/api/admin/backups', { cookie })).body, { configured: false, restored: null });
  assert.equal((await request(app.url, '/api/admin/backups', { method: 'POST', cookie })).body.error.code, 'backup_off');
});
