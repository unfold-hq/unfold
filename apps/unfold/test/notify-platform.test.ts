import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';
import type { AuditChange } from '../src/audit/service.ts';
import type { BackupNews } from '../src/backup/service.ts';
import type { ConnectedTool, ToolState } from '../src/connected-tools.ts';
import type { StatusCheck } from '../src/status.ts';
import type { TeamStarts, TicketStartState } from '../src/ticket-starts.ts';
import { Notifications } from '../src/notify/service.ts';
import { NtfyChannel, WebPushChannel, type Transport } from '../src/notify/channels.ts';
import { NotifyStore } from '../src/notify/store.ts';
import { notificationSettings, webPushSettings } from '../src/notify/settings.ts';
import { lasted, readPlatform, type PlatformReading } from '../src/notify/platform.ts';
import { toBase64Url } from '../src/notify/web-push.ts';

const minute = 60_000;
const at = '2026-12-25T01:00:00.000Z';
const check = (id: StatusCheck['id'], state: StatusCheck['state'], summary = `${id} is ${state}.`): StatusCheck => ({ id, title: id, state, summary, checkedAt: at });
const team = (name: string, state: TicketStartState, extra: Partial<TeamStarts> = {}): TeamStarts => ({ team: name, state, reason: 'Tickets wait, but no worker has started.', next: 'An administrator checks the workers.', last: null, items: [], ...extra });
const tool = (kind: string, state: ToolState, extra: Partial<ConnectedTool> = {}): ConnectedTool => ({ kind, role: kind === 'clickup' ? 'tasks' : 'code', name: kind === 'clickup' ? 'ClickUp' : 'GitLab', state, href: `#settings/${kind}`, reaches: [], lost: [], stopped: [], configured: false, ...extra });
type Platform = { ploeg?: StatusCheck['state']; gateway?: StatusCheck['state']; teams?: TeamStarts[] | null; tools?: ConnectedTool[] | null; audit?: AuditChange[] | null; backup?: BackupNews };
const reading = ({ ploeg = 'ok', gateway = 'ok', teams = [team('bronze', 'ok')], tools = [tool('gitlab', 'works')], audit = [], backup }: Platform = {}, configured = true): PlatformReading =>
  readPlatform({ checks: [check('ploeg', ploeg), check('gateway', gateway), check('workspaces', 'idle')], ...(teams && ploeg === 'ok' ? { tickets: { state: 'ok', teams } } : {}) }, tools, { gateway: configured, audit, backup, now: Date.parse(at) });

type Notice = { title: string; message: string; click?: string; priority: number };
function fixture(options: { platforms?: Record<string, Platform>; demo?: boolean } = {}) {
  const store = new Store(':memory:');
  const notices: Notice[] = [];
  const transport: Transport = async (_url, _headers, body) => { notices.push(JSON.parse(body.toString())); return { status: 200 }; };
  const clock = { now: Date.parse(at) };
  const view: { platform: Platform; per: Record<string, Platform>; fails: boolean } = { platform: {}, per: options.platforms ?? {}, fails: false };
  const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org' } });
  const make = () => new Notifications(store, {
    settings, demo: options.demo, baseUrl: 'https://unfold.example.org', clock: () => clock.now, enabled: async () => true, canRead: () => true,
    platform: async user => { if (view.fails) throw new Error('unreadable'); return reading(view.per[user.id] ?? view.platform); },
    channels: [new NtfyChannel(new NotifyStore(store), settings.ntfy, transport, {})],
  });
  const notify = make();
  const person = (id: string, role: User['role'] = 'admin'): User => { const entry = { id, name: id, role }; store.addUser({ ...entry, passwordHash: 'unused' }); return entry; };
  const subscribe = async (user: User, quietHours: unknown = null) => { assert.equal((await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers: ['platform'], quietHours }))).status, 200); return user; };
  const pass = async (minutes: number, by = notify) => { for (let passed = 0; passed < minutes; passed++) { clock.now += minute; await by.tick(); } };
  const titles = () => notices.splice(0).map(notice => notice.title);
  return { store, notify, make, notices, clock, view, person, subscribe, pass, titles };
}

test('an administrator hears once that a Team stopped, after it lasted, and once that it works again', async () => {
  const { notify, clock, view, person, subscribe, pass, notices } = fixture();
  await subscribe(person('ada'));
  await pass(2);
  assert.equal(notices.length, 0);
  view.platform = { teams: [team('bronze', 'down')] };
  await pass(3);
  assert.equal(notices.length, 0, 'three minutes have not passed since it was first seen');
  clock.now += minute - 20;
  await notify.tick();
  assert.equal(notices.length, 1, 'a timer that fires early does not cost another minute');
  await pass(29);
  assert.deepEqual(notices.splice(0).map(({ title, message, click }) => ({ title, message, click })), [{ title: 'The agents of bronze do not start', message: 'Tickets wait, but no worker has started. An administrator checks the workers.', click: 'https://unfold.example.org/#status' }]);
  view.platform = {};
  await pass(10);
  assert.deepEqual(notices.map(({ title, message }) => ({ title, message })), [{ title: 'The agents of bronze start again', message: 'The problem lasted about 33 minutes.' }]);
});

test('an upgrade or a failed check that passes within minutes tells nobody', async () => {
  const { view, person, subscribe, pass, notices } = fixture();
  await subscribe(person('ada'));
  view.platform = { ploeg: 'down' };
  await pass(3);
  view.platform = {};
  await pass(10);
  assert.equal(notices.length, 0);
});

test('only administrators are offered the trigger and get its notices', async () => {
  const { notify, view, person, subscribe, pass, notices } = fixture();
  const listed = async (user: User) => ((await notify.route(user, 'GET', '/api/me/notifications', async () => null)).body as { triggers: { id: string }[] }).triggers.map(trigger => trigger.id);
  const operator = await subscribe(person('otto', 'operator'));
  assert.equal((await listed(operator)).includes('platform'), false);
  assert.equal((await listed(person('ada'))).includes('platform'), true);
  view.platform = { ploeg: 'down' };
  await pass(10);
  assert.equal(notices.length, 0);
});

test('Teams that stop together share a notice, and each administrator reads only the Teams they see', async () => {
  const { person, subscribe, pass, notices } = fixture({ platforms: { ada: { teams: [team('bronze', 'down'), team('silver', 'down')] }, bob: { teams: [team('silver', 'down')] } } });
  await subscribe(person('ada'));
  await subscribe(person('bob'));
  await pass(10);
  assert.deepEqual(notices.map(({ title, message }) => ({ title, message })), [
    { title: 'The agents of 2 Teams do not start', message: 'bronze and silver. Status says why and what to check.' },
    { title: 'The agents of silver do not start', message: 'Tickets wait, but no worker has started. An administrator checks the workers.' },
  ]);
});

test('a notice says what to check where that fits, and points at Status where it does not', () => {
  const body = (problem: Platform, next?: string) => {
    const platform = readPlatform({ checks: [{ ...check('ploeg', problem.ploeg ?? 'ok', 'Ploeg did not answer.'), ...(next ? { next } : {}) }], tickets: { state: 'ok', teams: problem.teams ?? [] } }, null, { gateway: true });
    return platform.problems[0].body;
  };
  assert.equal(body({ ploeg: 'down' }, 'Check that it runs.'), 'Ploeg did not answer. Check that it runs.');
  assert.equal(body({ ploeg: 'down' }), 'Ploeg did not answer.');
  assert.equal(body({ teams: [team('bronze', 'down', { next: 'Check one thing after another. '.repeat(8) })] }), 'Tickets wait, but no worker has started. Status says what to check.');
});

test('while the gateway or Ploeg is down only that is told, and Runs that failed before it came back open no problem', async () => {
  const { view, person, subscribe, pass, titles } = fixture();
  await subscribe(person('ada'));
  const failed = team('bronze', 'down', { last: { event: 'failed', at: '2026-12-25T01:05:00.000Z' } });
  view.platform = { gateway: 'down', teams: [failed] };
  await pass(10);
  assert.deepEqual(titles(), ['The model gateway does not answer']);
  view.platform = { teams: [failed] };
  await pass(20);
  assert.deepEqual(titles(), ['The model gateway answers again']);
  view.platform = { teams: [team('bronze', 'down', { last: { event: 'failed', at: '2026-12-25T01:29:00.000Z' } })] };
  await pass(5);
  assert.deepEqual(titles(), ['The agents of bronze do not start']);
});

test('a Team that is told stays told while Ploeg does not answer, and nothing claims it works until a Run did', async () => {
  const { view, person, subscribe, pass, titles } = fixture();
  await subscribe(person('ada'));
  view.platform = { teams: [team('bronze', 'down')] };
  await pass(5);
  assert.deepEqual(titles(), ['The agents of bronze do not start']);
  view.platform = { ploeg: 'down' };
  await pass(5);
  assert.deepEqual(titles(), ['Unfold cannot work with Ploeg']);
  view.platform = { teams: [team('bronze', 'degraded')] };
  await pass(5);
  assert.deepEqual(titles(), ['Unfold works with Ploeg again']);
  view.platform = { teams: [team('bronze', 'idle')] };
  await pass(5);
  assert.deepEqual(titles(), [], 'a Team without recent Runs is not proven to work');
  view.platform = { teams: [team('bronze', 'down')] };
  await pass(5);
  assert.deepEqual(titles(), ['The agents of bronze do not start'], 'the next stop is told again');
});

test('a broken connection opens the page that repairs it, and a tool that was taken away ends silently', async () => {
  const { view, person, subscribe, pass, notices, titles } = fixture();
  await subscribe(person('ada'));
  view.platform = { tools: [tool('gitlab', 'broken', { lost: ['acme'] }), tool('clickup', 'broken')] };
  await pass(5);
  assert.deepEqual(notices.splice(0).map(({ title, message, click }) => ({ title, message, click })), [
    { title: 'Unfold can no longer reach GitLab for acme', message: 'Agents cannot start work there or offer changes for review until it is connected again. Reconnect it on its page.', click: 'https://unfold.example.org/#settings/gitlab' },
    { title: 'Unfold can no longer read ClickUp', message: 'Agents do not pick up new tasks from there until it is connected again. Reconnect it on its page.', click: 'https://unfold.example.org/#settings/clickup' },
  ]);
  view.platform = { tools: [tool('gitlab', 'works'), tool('clickup', 'absent')] };
  await pass(5);
  assert.deepEqual(titles(), ['GitLab is connected again']);
});

test('a repair that starts no agents does not silence a Team that failed before it', async () => {
  const { view, person, subscribe, pass, titles } = fixture();
  await subscribe(person('ada'));
  view.platform = { audit: [{ tenant: 'default', record: 30, gone: false, bySignedCopy: false }] };
  await pass(4);
  assert.deepEqual(titles(), ['Somebody changed the audit trail']);
  view.platform = { audit: [], teams: [team('bronze', 'ok')] };
  await pass(6);
  assert.deepEqual(titles(), ['The audit trail checks out again']);
  view.platform = { teams: [team('bronze', 'down', { last: { event: 'failed', at: '2026-12-25T01:03:00.000Z' } })] };
  await pass(4);
  assert.deepEqual(titles(), ['The agents of bronze do not start']);
});

test('an administrator hears that backups stopped and why, that they are made again, and once that Unfold came back from one', async () => {
  const { view, person, subscribe, pass, notices, titles } = fixture();
  await subscribe(person('ada'));
  const team404 = { teams: [team('bronze', 'down', { last: { event: 'failed', at } as TeamStarts['last'] })] };
  view.platform = { backup: { late: { last: '2026-12-24T12:00:00.000Z', reason: 'the bucket answered PUT with HTTP 403 AccessDenied' }, restored: null } };
  await pass(4);
  assert.deepEqual(notices.splice(0).map(notice => [notice.title, notice.message, notice.click]), [['Unfold has no recent backup', 'The newest one is 13 hours old. The last try failed: the bucket answered PUT with HTTP 403 AccessDenied.', 'https://unfold.example.org/#settings/admin']]);
  view.platform = { backup: { late: null, restored: null }, ...team404 };
  await pass(10);
  assert.deepEqual(titles().sort(), ['The agents of bronze do not start', 'Unfold makes backups again'], 'a backup that works again hides no Team that stopped before it did');
  const restored = { name: 'x', at: '2026-12-24T22:00:00.000Z', restoredAt: at, because: 'empty_volume' as const };
  view.platform = { backup: { late: null, restored } };
  await pass(20);
  const told = notices.splice(0).filter(notice => notice.title === 'Unfold came back from a backup');
  assert.deepEqual(told.map(notice => notice.message), ['Its data volume was empty. The backup was 3 hours old: what people did in Unfold after it is gone. The agents’ work is in Ploeg and stays.']);
  view.platform = { backup: { late: null, restored: null } };
  await pass(10);
  assert.deepEqual(titles(), [], 'nothing follows a restore a day later');
});

test('an administrator hears that somebody changed the audit trail, and an audit not checked yet changes nothing about that', async () => {
  const { view, person, subscribe, pass, notices } = fixture();
  await subscribe(person('ada'));
  view.platform = { audit: [{ tenant: 'default', record: 30, gone: false, bySignedCopy: false }] };
  await pass(4);
  assert.deepEqual(notices.splice(0).map(notice => [notice.title, notice.message, notice.click]), [['Somebody changed the audit trail', 'Record 30 is not what Unfold wrote. Keep the database as it is and compare it with your backups.', 'https://unfold.example.org/#settings/admin']]);
  view.platform = { audit: null };
  await pass(10);
  view.platform = { audit: [{ tenant: 'default', record: 30, gone: false, bySignedCopy: false }] };
  await pass(10);
  assert.equal(notices.length, 0, 'a restart does not tell it again');
  view.platform = {};
  await pass(4);
  assert.equal(notices.splice(0)[0].title, 'The audit trail checks out again');
  view.platform = { audit: [{ tenant: 'default', record: 41, gone: true, bySignedCopy: false }] };
  await pass(4);
  assert.match(notices[0].message, /^Record 41 and maybe more are gone\./);
});

test('after a restore the missing audit records are put down to it and to nobody', async () => {
  const { view, person, subscribe, pass, notices } = fixture();
  await subscribe(person('ada'));
  view.platform = { audit: [{ tenant: 'default', record: 68, gone: true, bySignedCopy: true }], backup: { late: null, restored: { name: 'x', at: '2026-12-24T22:00:00.000Z', restoredAt: at, because: 'asked' } } };
  await pass(4);
  assert.deepEqual(notices.map(notice => notice.title).sort(), ['The restore cut off the audit trail', 'Unfold came back from a backup']);
  assert.match(notices.find(notice => notice.title.startsWith('The restore'))!.message, /records are missing up to record 68\./);
});

test('a Team at its spend cap is told once, not each time a Run frees some of it, and never with an amount', async () => {
  const { view, person, subscribe, pass, notices } = fixture();
  await subscribe(person('ada'));
  const capped = { teams: [team('bronze', 'budget', { reason: 'The Team may spend $20.00 a day.' })] };
  for (let round = 0; round < 3; round++) {
    view.platform = capped;
    await pass(10);
    view.platform = {};
    await pass(30);
  }
  assert.deepEqual(notices.splice(0).map(notice => [notice.title, notice.message]), [['The agents of bronze wait for budget', 'The Team reached its spend cap, so its next work waits. Status says when it starts again.']]);
  await pass(130);
  view.platform = capped;
  await pass(5);
  assert.equal(notices.length, 1, 'the next period is told again');
});

test('a problem that ends during quiet hours tells nobody in the morning', async () => {
  const { store, notify, view, person, subscribe, pass, clock, notices } = fixture();
  const ada = await subscribe(person('ada'), { start: '00:00', end: '07:00', timeZone: 'UTC' });
  view.platform = { ploeg: 'down' };
  await pass(10);
  view.platform = {};
  await pass(10);
  clock.now = Date.parse('2026-12-25T07:30:00Z');
  await notify.tick();
  assert.equal(notices.length, 0);
  assert.deepEqual(new NotifyStore(store).recent(ada.id, 5).map(entry => [entry.state, entry.lastError]), [['dropped', 'over']]);
});

test('what still stands after quiet hours comes as its own notice with its own page, never inside the summary of work', async () => {
  const { view, person, subscribe, pass, notices } = fixture();
  await subscribe(person('ada'), { start: '00:00', end: '02:00', timeZone: 'UTC' });
  view.platform = { gateway: 'down', tools: [tool('gitlab', 'broken'), tool('clickup', 'broken')] };
  await pass(62);
  assert.deepEqual(notices.map(({ title, click }) => ({ title, click })), [
    { title: 'The model gateway does not answer', click: 'https://unfold.example.org/#status' },
    { title: 'Unfold can no longer reach GitLab', click: 'https://unfold.example.org/#settings/gitlab' },
    { title: 'Unfold can no longer read ClickUp', click: 'https://unfold.example.org/#settings/clickup' },
  ]);
});

test('a problem interrupts the administrator, and the news that it works again does not', async () => {
  const { view, person, subscribe, pass, notices } = fixture();
  await subscribe(person('ada'));
  view.platform = { ploeg: 'down' };
  await pass(5);
  view.platform = {};
  await pass(5);
  assert.deepEqual(notices.map(({ title, priority }) => ({ title, priority })), [{ title: 'Unfold cannot work with Ploeg', priority: 4 }, { title: 'Unfold works with Ploeg again', priority: 3 }]);
});

test('a problem nobody could be told waits for the first administrator who can, and a restart repeats nothing', async () => {
  const { store, make, view, person, subscribe, pass, titles } = fixture();
  const ada = await subscribe(person('ada'));
  const kept = new NotifyStore(store);
  for (const target of kept.targets(ada.id, 'ntfy')) kept.deleteTarget(target.id);
  view.platform = { ploeg: 'down' };
  await pass(10);
  assert.deepEqual(titles(), []);
  kept.putTarget(ada.id, 'ntfy', 'topic', { topic: 'unfold-new' }, at, 1);
  await pass(2);
  assert.deepEqual(titles(), ['Unfold cannot work with Ploeg']);
  await pass(10, make());
  assert.deepEqual(titles(), []);
});

test('a reading that fails says nothing about anything', async () => {
  const { view, person, subscribe, pass, titles } = fixture();
  await subscribe(person('ada'));
  view.platform = { ploeg: 'down' };
  await pass(5);
  assert.deepEqual(titles(), ['Unfold cannot work with Ploeg']);
  view.fails = true;
  const errors = console.error;
  console.error = () => undefined;
  try { await pass(10); } finally { console.error = errors; }
  assert.deepEqual(titles(), []);
});

test('the demo watches nothing, and an installation without a model gateway is not reported as an outage', async () => {
  const { view, person, notify, pass, notices } = fixture({ demo: true });
  const ada = person('ada');
  view.platform = { ploeg: 'down' };
  await pass(5);
  assert.equal(notices.length, 0);
  assert.equal(await notify.platformAudience(ada), undefined);
  assert.deepEqual(reading({ gateway: 'down' }, false).problems, []);
  assert.deepEqual(reading({ gateway: 'down' }).problems.map(problem => problem.id), ['gateway']);
});

test('an administrator learns how many administrators are told, and nobody else does', async () => {
  const { notify, person, subscribe } = fixture();
  const ada = person('ada');
  const bob = person('bob');
  assert.deepEqual(await notify.platformAudience(ada), { told: 0, you: false, possible: true });
  await subscribe(bob);
  assert.deepEqual(await notify.platformAudience(ada), { told: 1, you: false, possible: true });
  assert.deepEqual(await notify.platformAudience(bob), { told: 1, you: true, possible: true });
  assert.equal(await notify.platformAudience(person('otto', 'operator')), undefined);
});

test('how long a problem lasted reads in minutes, hours and days', () => {
  assert.deepEqual([10_000, minute, 89 * minute, 90 * minute, 47 * 60 * minute, 72 * 60 * minute].map(lasted), ['1 minute', '1 minute', '89 minutes', '2 hours', '47 hours', '3 days']);
});

test('Web Push needs no configuration on an https address, and a deployment can set its contact or turn it off', () => {
  assert.deepEqual(webPushSettings(undefined, 'https://unfold.example.org/app'), { subject: 'https://unfold.example.org' });
  assert.equal(webPushSettings(undefined, 'http://unfold.internal'), undefined);
  assert.equal(webPushSettings(undefined, undefined), undefined);
  assert.equal(webPushSettings(notificationSettings({ webPush: false }), 'https://unfold.example.org'), undefined);
  assert.deepEqual(webPushSettings(notificationSettings({ webPush: { subject: 'mailto:ops@example.org' } }), undefined), { subject: 'mailto:ops@example.org' });
  assert.throws(() => notificationSettings({ webPush: { subject: 'mailto:ops@example.org', publicKeyEnv: 'UNFOLD_VAPID_PUBLIC_KEY' } }), /privateKeyEnv must name an environment variable/);
});

test('the key pair Unfold makes is kept sealed, survives a restart, and a lost one forgets the browsers that used it', async () => {
  const store = new Store(':memory:');
  const kept = new NotifyStore(store);
  const channel = () => new WebPushChannel(kept, { subject: 'https://unfold.example.org' }, async () => ({ status: 201 }), {});
  const first = channel();
  assert.equal(first.available(), true);
  const { publicKey } = first.describe('ada') as { publicKey: string };
  assert.equal((channel().describe('ada') as { publicKey: string }).publicKey, publicKey);
  assert.equal(JSON.stringify(store.db.prepare('SELECT * FROM internal_state').all()).includes(publicKey), false);
  const browser = createECDH('prime256v1');
  browser.generateKeys();
  const subscription = { endpoint: 'https://push.example.net/send/1', keys: { p256dh: toBase64Url(browser.getPublicKey()), auth: toBase64Url(Buffer.from('0123456789abcdef')) } };
  assert.equal((await first.route('ada', 'POST', ['subscriptions'], async () => subscription, at)).status, 201);
  assert.equal(kept.targets('ada', 'web-push').length, 1);
  store.deleteSecret('notify:vapid');
  assert.notEqual((channel().describe('ada') as { publicKey: string }).publicKey, publicKey);
  assert.equal(kept.targets('ada', 'web-push').length, 0);
});
