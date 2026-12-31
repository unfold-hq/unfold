import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createECDH } from 'node:crypto';
import { identityAccounts } from '../src/identity/accounts.ts';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';
import type { PloegEvent } from '../src/ploeg.ts';
import { Notifications, retrySchedule } from '../src/notify/service.ts';
import { NtfyChannel, WebPushChannel, ChannelRegistry, parseSubscription, publicAddress, type Transport, type HttpResult } from '../src/notify/channels.ts';
import { NotifyStore } from '../src/notify/store.ts';
import { notificationSettings } from '../src/notify/settings.ts';
import { parsePreferences, quietUntil } from '../src/notify/preferences.ts';
import { handedOffMessage, permissionMessage, sameOriginLink, summaryMessage, testMessage, workItemMessage } from '../src/notify/triggers.ts';
import { decryptPayload, fromBase64Url, generateVapidKeys, toBase64Url, verifyVapidToken } from '../src/notify/web-push.ts';
import { reaches } from '../src/tenant-scope.ts';

type Sent = { url: string; headers: Record<string, string>; body: Buffer };
const recording = (answer: (sent: Sent) => HttpResult = () => ({ status: 201 })) => {
  const sent: Sent[] = [];
  const cleared: Sent[] = [];
  const transport: Transport = async (url, headers, body, _publicOnly, method = 'POST') => { const entry = { url: url.href, headers, body }; (method === 'PUT' ? cleared : sent).push(entry); return answer(entry); };
  return { sent, cleared, transport };
};

const browser = () => {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = Buffer.from('0123456789abcdef');
  return { ecdh, auth, json: { endpoint: 'https://push.example.net/send/abc', keys: { p256dh: toBase64Url(ecdh.getPublicKey()), auth: toBase64Url(auth) } } };
};

const vapid = generateVapidKeys();
const env = { UNFOLD_VAPID_PUBLIC_KEY: vapid.publicKey, UNFOLD_VAPID_PRIVATE_KEY: vapid.privateKey, UNFOLD_NTFY_TOKEN: 'tk_test' };
const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org/', tokenEnv: 'UNFOLD_NTFY_TOKEN' }, webPush: { subject: 'mailto:ops@example.org', publicKeyEnv: 'UNFOLD_VAPID_PUBLIC_KEY', privateKeyEnv: 'UNFOLD_VAPID_PRIVATE_KEY' } });

type Fixture = { store: Store; notify: Notifications; sent: Sent[]; cleared: Sent[]; restarted: () => Notifications; events: PloegEvent[]; facts: Record<string, any>; clock: { now: number }; user: (id: string, extra?: Partial<User>) => User };
function fixture(options: { demo?: boolean; answer?: (sent: Sent) => HttpResult; readable?: (user: User, team: string, target: any) => boolean; readsNoTeam?: (user: User) => boolean; arrived?: (user: User, trigger: string) => void; doneBy?: (user: User, workItemId: string) => Promise<string | undefined> } = {}): Fixture {
  const store = new Store(':memory:');
  const { sent, cleared, transport } = recording(options.answer);
  const events: PloegEvent[] = [];
  const facts: Record<string, any> = {};
  const clock = { now: Date.parse('2026-10-30T12:00:00Z') };
  const notifyStore = new NotifyStore(store);
  const ploeg = {
    latestEvents: async () => ({ lastCursor: '0' }),
    followEvents: async (after: string) => ({ events: events.filter(entry => BigInt(entry.id) > BigInt(after)), lastCursor: events.at(-1)?.id ?? after, more: false }),
    workItemFacts: async (id: string) => { if (!facts[id]) throw Object.assign(new Error('missing'), { status: 404 }); return facts[id]; },
  };
  const start = () => new Notifications(store, {
    settings, demo: options.demo, baseUrl: 'https://unfold.example.org', clock: () => clock.now, ploeg,
    readsNoTeam: options.readsNoTeam,
    ...(options.arrived ? { arrived: options.arrived } : {}),
    ...(options.doneBy ? { doneBy: options.doneBy } : {}),
    canRead: options.readable ?? ((user, team) => user.role === 'admin' || team === 'bronze'),
    channels: [new NtfyChannel(notifyStore, settings.ntfy, transport, env), new WebPushChannel(notifyStore, settings.webPush, transport, env, () => clock.now)],
  });
  const user = (id: string, extra: Partial<User> = {}) => { const entry = { id, name: id, role: 'operator' as const, ...extra }; store.addUser({ ...entry, passwordHash: 'unused' }); return entry; };
  return { store, notify: start(), restarted: start, sent, cleared, events, facts, clock, user };
}
const body = (value: unknown) => async () => value;
const readable = (entry: Sent) => { const { topic: _topic, sequence_id: _receipt, ...notice } = JSON.parse(entry.body.toString()); return JSON.stringify(notice); };
const event = (id: string, action: string, workItemId = '7', team = 'bronze', detail: Record<string, unknown> = {}): PloegEvent => ({ id, at: '2026-10-30T12:00:00Z', actor: 'ploeg', action, workItemId, team, detail });
const facts = (title: string, extra: Record<string, unknown> = {}) => ({ workItem: { title, team: 'bronze', target: null }, shifts: [], ...extra });

async function optIn(f: Fixture, user: User, channels: string[], triggers: string[], quietHours: unknown = null) {
  return f.notify.route(user, 'PUT', '/api/me/notifications', body({ channels, triggers, quietHours }));
}

test('a notice that arrives over two channels counts once for a person, and its link names its moment', async () => {
  const arrived: string[] = [];
  const f = fixture({ arrived: (user, trigger) => { arrived.push(`${user.id} ${trigger}`); } });
  const ann = f.user('ann');
  const device = browser();
  await f.notify.route(ann, 'POST', '/api/me/notifications/channels/web-push/subscriptions', body(device.json));
  await optIn(f, ann, ['ntfy', 'web-push'], ['needs_you']);
  await f.notify.tick();
  f.events.push(event('1', 'work_item.needs_human'));
  f.facts['7'] = facts('Fix login');
  await f.notify.tick();
  assert.equal(f.sent.length, 2);
  assert.deepEqual(arrived, ['ann needs_you']);
  const ntfy = f.sent.find(entry => entry.url.startsWith('https://ntfy.'))!;
  assert.equal(JSON.parse(ntfy.body.toString()).click, 'https://unfold.example.org/#work/7?notice=needs_you');
  const push = f.sent.find(entry => entry.url.startsWith('https://push.'))!;
  assert.equal(JSON.parse(decryptPayload(push.body, device.ecdh.getPrivateKey(), device.auth).toString()).url, '/#work/7?notice=needs_you');
  await f.notify.route(ann, 'POST', '/api/me/notifications/test', body({}));
  await f.notify.tick();
  assert.deepEqual(arrived, ['ann needs_you'], 'a test notice is not counted');
});

test('settings name variables, never values, and refuse credentials in the ntfy URL', () => {
  assert.deepEqual(settings.budgetThresholds, [0.8, 1]);
  assert.equal(settings.ntfy?.server, 'https://ntfy.example.org');
  assert.throws(() => notificationSettings({ ntfy: { server: 'https://user:pw@ntfy.example.org' } }), /without credentials/);
  assert.throws(() => notificationSettings({ ntfy: { server: 'https://ntfy.example.org', tokenEnv: 'tk_abc' } }), /environment variable/);
  assert.throws(() => notificationSettings({ webPush: { subject: 'ops', publicKeyEnv: 'A', privateKeyEnv: 'B' } }), /mailto/);
  assert.throws(() => notificationSettings({ email: {} }), /does not take email/);
});

test('preferences default to nothing and refuse unknown channels, triggers and time zones', async () => {
  const f = fixture();
  const ann = f.user('ann');
  const view = await f.notify.route(ann, 'GET', '/api/me/notifications', body(undefined)) as any;
  assert.deepEqual(view.body.preferences, { channels: [], triggers: [], quietHours: null });
  assert.throws(() => parsePreferences({ channels: ['slack'], triggers: [] }, ['ntfy']), /Choose channels/);
  assert.throws(() => parsePreferences({ channels: [], triggers: ['everything'] }, ['ntfy']), /triggers/);
  assert.throws(() => parsePreferences({ channels: [], triggers: [], quietHours: { start: '22:00', end: '07:00', timeZone: 'Mars/Olympus' } }, []), /time zone/);
  f.events.push(event('1', 'work_item.needs_human'));
  f.facts['7'] = facts('Fix login');
  await f.notify.tick();
  await f.notify.tick();
  assert.equal(f.sent.length, 0);
});

test('ntfy publishes JSON with the bearer token to a real HTTP server, and the notice holds no reason, price or note', async () => {
  const received: { method: string; path: string; auth: string; json: any }[] = [];
  const server = createServer((req: IncomingMessage, res) => {
    let data = '';
    req.on('data', chunk => { data += chunk; });
    req.on('end', () => { received.push({ method: String(req.method), path: req.url ?? '', auth: String(req.headers.authorization), json: data ? JSON.parse(data) : null }); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"id":"x"}'); });
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  try {
    const port = (server.address() as AddressInfo).port;
    const store = new Store(':memory:');
    const local = notificationSettings({ ntfy: { server: `http://127.0.0.1:${port}`, tokenEnv: 'UNFOLD_NTFY_TOKEN' } });
    const notifyStore = new NotifyStore(store);
    const channel = new NtfyChannel(notifyStore, local.ntfy, undefined, env);
    channel.enable('ann', '2026-10-30T12:00:00Z');
    const topic = notifyStore.targets('ann', 'ntfy')[0];
    assert.match(String(topic.address.topic), /^unfold-[A-Za-z0-9_-]{22}$/);
    const message = workItemMessage('needs_you', { id: '7', title: 'Fix login for token=abc123 at €1200' }, 'https://unfold.example.org');
    const outcome = await channel.send(message, topic) as { kind: string; receipt: string };
    assert.deepEqual(outcome, { kind: 'delivered', receipt: received[0].json.sequence_id });
    assert.match(outcome.receipt, /^[-_A-Za-z0-9]{16}$/, 'the shape ntfy accepts for a sequence');
    assert.equal(received[0].path, '/');
    assert.equal(received[0].auth, 'Bearer tk_test');
    assert.deepEqual(Object.keys(received[0].json).sort(), ['click', 'message', 'priority', 'sequence_id', 'tags', 'title', 'topic']);
    assert.equal(received[0].json.topic, topic.address.topic);
    assert.equal(received[0].json.title, 'A Work Item needs you');
    assert.equal(received[0].json.message, '#7 Fix login for token=[redacted] at €1200');
    assert.equal(received[0].json.click, 'https://unfold.example.org/#work/7');
    assert.deepEqual(await channel.takeBack(outcome.receipt, message, topic), { kind: 'delivered' });
    assert.deepEqual(received[1], { method: 'PUT', path: `/${topic.address.topic}/${outcome.receipt}/clear`, auth: 'Bearer tk_test', json: null });
  } finally { server.close(); }
});

test('Work Item notices are scoped: only people who read the Team and reach the owner are told', async () => {
  const f = fixture({ readable: (user, team, target) => team === 'bronze' && reaches(user, target?.owner === 'acme' ? { tenant: 'agency', client: 'acme' } : { tenant: 'agency', client: 'other' }) });
  const acme = f.user('acme-person', { memberships: [{ kind: 'client', tenant: 'agency', client: 'acme' }] });
  const other = f.user('other-person', { memberships: [{ kind: 'client', tenant: 'agency', client: 'other' }] });
  for (const person of [acme, other]) await optIn(f, person, ['ntfy'], ['needs_you']);
  await f.notify.tick();
  f.facts['7'] = facts('Acme checkout', { workItem: { title: 'Acme checkout', team: 'bronze', target: { forge: 'forgejo', owner: 'acme', repo: 'shop', baseBranch: 'main' } } });
  f.facts['8'] = facts('Gold work', { workItem: { title: 'Gold work', team: 'gold', target: null } });
  f.events.push(event('1', 'work_item.needs_human', '7'), event('2', 'work_item.needs_human', '8', 'gold'));
  await f.notify.tick();
  const topics = Object.fromEntries([acme, other].map(person => [person.id, f.notify.store.targets(person.id, 'ntfy')[0].address.topic]));
  assert.deepEqual(f.sent.map(entry => JSON.parse(entry.body.toString()).topic), [topics[acme.id]]);
});

test('what comes of a review of somebody’s own pull request goes to that person, and their own work asks nobody else for a decision', async () => {
  const f = fixture({ doneBy: async () => 'ann' });
  const [ann, ben] = [f.user('ann'), f.user('ben')];
  for (const person of [ann, ben]) await optIn(f, person, ['ntfy'], ['needs_you', 'review']);
  await f.notify.tick();
  const ownWork = { startedAt: '2026-10-30T08:00:00Z', handedOverAt: null };
  const read = (closeReason: string) => ({ ...facts('Fix login'), workItem: { title: 'Fix login', team: 'bronze', target: null, ownWork }, shifts: [{ id: '3', openedAt: '2026-10-30T11:00:00Z', closeReason }] });
  const told = async (id: string, action: string, detail: Record<string, unknown> = {}) => {
    f.events.push(event(id, action, '7', 'bronze', detail));
    await f.notify.tick();
    const topics = Object.fromEntries([ann, ben].map(person => [f.notify.store.targets(person.id, 'ntfy')[0].address.topic, person.id]));
    return f.sent.splice(0).map(entry => JSON.parse(entry.body.toString())).map(notice => `${topics[notice.topic]}: ${notice.title}`).sort();
  };
  f.facts['7'] = read('checks_not_passed');
  assert.deepEqual(await told('1', 'work_item.needs_human'), ['ann: CI did not pass on your pull request']);
  f.facts['7'] = read('plan_exhausted');
  assert.deepEqual(await told('2', 'work_item.needs_human'), ['ann: The reader asks for changes on your pull request']);
  assert.deepEqual(await told('3', 'work_item.needs_human', { reason: 'pull request closed without merging' }), ['ann: Your pull request was closed without merging']);
  assert.deepEqual(await told('4', 'work_item.awaiting_review'), ['ann: Your pull request is approved by its reader', 'ben: A pull request is ready for review']);
  f.facts['7'].workItem.ownWork = { ...ownWork, handedOverAt: '2026-10-30T11:30:00Z' };
  assert.deepEqual(await told('5', 'work_item.needs_human'), ['ann: A Work Item needs you', 'ben: A Work Item needs you'], 'agents have it again');
});

test('each trigger occurrence is sent once, also when Ploeg events are read again', async () => {
  const f = fixture();
  const ann = f.user('ann');
  await optIn(f, ann, ['ntfy'], ['needs_you', 'question', 'review']);
  await f.notify.tick();
  f.facts['7'] = facts('Fix login', { shifts: [{ id: '3', closeReason: 'question_for_person: which locale?', budgetUsd: 10, spentUsd: 1, reservedUsd: 0 }] });
  f.facts['9'] = facts('Ship it');
  f.events.push(event('1', 'work_item.needs_human', '7'), event('2', 'work_item.awaiting_review', '9'), event('3', 'work_item.stale', '9'));
  await f.notify.tick();
  f.notify.store.setCursor('ploeg-events', '0', '2026-10-30T12:00:00Z');
  await f.notify.tick();
  const titles = f.sent.map(entry => JSON.parse(entry.body.toString()).title);
  assert.deepEqual(titles, ['A question waits for you', 'A pull request is ready for review', 'A Work Item needs you']);
  assert.ok(!f.sent.some(entry => readable(entry).includes('locale')));
});

test('work that ended with an answer says so, apart from work that got stuck', async () => {
  const f = fixture();
  const ann = f.user('ann');
  await optIn(f, ann, ['ntfy'], ['needs_you']);
  await f.notify.tick();
  const closed = (closeReason: string) => ({ shifts: [{ id: '3', closeReason, budgetUsd: 10, spentUsd: 1, reservedUsd: 0 }] });
  f.facts['7'] = facts('Which products have no VAT?', closed('nothing_changed'));
  f.facts['9'] = facts('Fix login', closed('fix_round_cap_reached'));
  f.events.push(event('1', 'work_item.needs_human', '7'), event('2', 'work_item.needs_human', '9'));
  await f.notify.tick();
  assert.deepEqual(f.sent.map(entry => JSON.parse(entry.body.toString()).title), ['An agent has an answer for you', 'A Work Item needs you']);
});

test('a question Ploeg asks before the first Run is a question notice, and never quotes it', async () => {
  const f = fixture();
  const ann = f.user('ann');
  await optIn(f, ann, ['ntfy'], ['question']);
  await f.notify.tick();
  f.facts['7'] = facts('Close early', { shifts: [] });
  f.events.push({ ...event('1', 'work_item.needs_human', '7'), detail: { reason: 'premise check: ask: Which day?' } });
  await f.notify.tick();
  assert.deepEqual(f.sent.map(entry => JSON.parse(entry.body.toString()).title), ['A question waits for you']);
  assert.ok(!f.sent.some(entry => readable(entry).includes('Which day')));
});

test('a budget notice names the highest share crossed once per Shift, never an amount', async () => {
  const f = fixture();
  const ann = f.user('ann');
  await optIn(f, ann, ['ntfy'], ['budget']);
  await f.notify.tick();
  f.facts['7'] = facts('Big refactor', { shifts: [{ id: '4', closeReason: '', budgetUsd: 20, spentUsd: 15, reservedUsd: 1.5 }] });
  f.events.push(event('1', 'outcome.pr_opened', '7'), event('2', 'outcome.pr_updated', '7'));
  await f.notify.tick();
  assert.equal(f.sent.length, 1);
  const sent = JSON.parse(f.sent[0].body.toString());
  assert.equal(sent.title, 'A Work Item used 80 % of its budget');
  assert.doesNotMatch(readable(f.sent[0]), /20|16\.5|\$/);
  f.facts['7'].shifts[0].spentUsd = 20;
  f.events.push(event('3', 'outcome.failed', '7'));
  await f.notify.tick();
  assert.equal(JSON.parse(f.sent[1].body.toString()).title, 'A Work Item used 100 % of its budget');
});

test('a tool-permission request notifies only the owner of the Linked Session', async () => {
  const f = fixture();
  const ann = f.user('ann');
  const bob = f.user('bob');
  for (const person of [ann, bob]) await optIn(f, person, ['ntfy'], ['question']);
  f.store.db.exec('CREATE TABLE IF NOT EXISTS linked_session_permissions (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, state TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL, body TEXT NOT NULL)');
  await f.notify.tick();
  f.store.db.prepare('INSERT INTO linked_session_permissions VALUES (?,?,?,?,?,?)').run('p1', 'session-abcdefgh', 'pending', '2026-10-30T13:00:00Z', '2026-10-30T12:00:00Z', JSON.stringify({ ownerId: 'ann', tool: 'Bash', summary: 'rm -rf /' }));
  await f.notify.tick();
  assert.equal(f.sent.length, 1);
  const sent = JSON.parse(f.sent[0].body.toString());
  assert.equal(sent.topic, f.notify.store.targets('ann', 'ntfy')[0].address.topic);
  assert.equal(sent.click, 'https://unfold.example.org/#linked-session/session-abcdefgh');
  assert.doesNotMatch(readable(f.sent[0]), /Bash|rm -rf/);
});

test('quiet hours hold a notice until they end, in the person\'s time zone', async () => {
  assert.equal(quietUntil({ start: '22:00', end: '07:00', timeZone: 'Europe/Amsterdam' }, Date.parse('2026-10-30T22:30:00Z')), Date.parse('2026-10-31T06:00:00Z'));
  assert.equal(quietUntil({ start: '22:00', end: '07:00', timeZone: 'Europe/Amsterdam' }, Date.parse('2026-10-30T12:00:00Z')), null);
  assert.equal(quietUntil({ start: '09:00', end: '17:00', timeZone: 'UTC' }, Date.parse('2026-10-30T16:59:30Z')), Date.parse('2026-10-30T17:00:00Z'));
  const f = fixture();
  const ann = f.user('ann');
  f.clock.now = Date.parse('2026-10-30T22:00:00Z');
  await optIn(f, ann, ['ntfy'], ['needs_you'], { start: '22:00', end: '07:00', timeZone: 'Europe/Amsterdam' });
  await f.notify.tick();
  f.facts['7'] = facts('Night work');
  f.events.push(event('1', 'work_item.needs_human'));
  await f.notify.tick();
  assert.equal(f.sent.length, 0);
  assert.equal(f.notify.store.recent('ann', 1)[0].nextAt, '2026-10-31T06:00:00.000Z');
  f.clock.now = Date.parse('2026-10-31T06:00:00Z');
  await f.notify.dispatch();
  assert.equal(f.sent.length, 1);
});

const night = { start: '22:00', end: '07:00', timeZone: 'UTC' };
const notice = (entry: Sent) => JSON.parse(entry.body.toString()) as { title: string; message: string; priority: number; click: string };
async function overnight(f: Fixture, happened: { id: string; action: string; state: string }[]) {
  const ann = f.user('ann');
  await optIn(f, ann, ['ntfy'], ['needs_you', 'question', 'review'], night);
  await f.notify.tick();
  f.clock.now = Date.parse('2026-10-30T23:00:00Z');
  happened.forEach(({ id, action, state }, at) => { f.facts[id] = { ...facts(`Task ${id}`), workItem: { title: `Task ${id}`, team: 'bronze', target: null, state } }; f.events.push({ ...event(String(at + 1), action, id), at: '2026-10-30T23:00:00Z' }); });
  await f.notify.tick();
  assert.equal(f.sent.length, 0, 'nothing goes out during quiet hours');
  return ann;
}

test('an account that is turned off hears nothing more, also not what quiet hours held, until it is on again', async () => {
  const f = fixture();
  const ann = await overnight(f, [{ id: '7', action: 'work_item.awaiting_review', state: 'awaiting_review' }]);
  const accounts = identityAccounts(f.store.db);
  accounts.disable(ann.id, 'administrator', 'Left');
  f.clock.now = Date.parse('2026-10-31T09:00:00Z');
  await f.notify.dispatch();
  f.facts['8'] = facts('Task 8');
  f.events.push({ ...event('2', 'work_item.needs_human', '8'), at: '2026-10-31T09:00:00Z' });
  await f.notify.tick();
  assert.deepEqual(f.sent, []);
  assert.deepEqual(f.notify.store.recent(ann.id, 5).map(entry => [entry.message.workItemId, entry.state, entry.lastError]), [['7', 'dropped', 'account_off']]);
  accounts.enable(ann.id);
  f.facts['9'] = facts('Task 9');
  f.events.push({ ...event('3', 'work_item.needs_human', '9'), at: '2026-10-31T09:00:00Z' });
  await f.notify.tick();
  assert.deepEqual(f.sent.map(entry => notice(entry).message), ['#9 Task 9 · Team bronze']);
});

test('after quiet hours a notice about work that moved on in the meantime is dropped, not sent', async () => {
  const f = fixture();
  await overnight(f, [{ id: '7', action: 'work_item.awaiting_review', state: 'awaiting_review' }, { id: '8', action: 'work_item.needs_human', state: 'needs_human' }]);
  f.facts['7'].workItem.state = 'done';
  f.clock.now = Date.parse('2026-10-31T07:00:00Z');
  await f.notify.dispatch();
  assert.deepEqual(f.sent.map(entry => notice(entry).message), ['#8 Task 8 · Team bronze']);
  assert.deepEqual(f.notify.store.recent('ann', 5).map(entry => [entry.message.workItemId, entry.state, entry.lastError]), [['8', 'delivered', ''], ['7', 'dropped', 'moved_on']]);
});

test('a notice whose Work Item cannot be read any more is still sent', async () => {
  const f = fixture();
  await overnight(f, [{ id: '7', action: 'work_item.awaiting_review', state: 'awaiting_review' }]);
  delete f.facts['7'];
  f.clock.now = Date.parse('2026-10-31T07:00:00Z');
  await f.notify.dispatch();
  assert.equal(f.sent.length, 1);
});

test('only the newest notice of the night about one Work Item is sent', async () => {
  const f = fixture();
  await overnight(f, [{ id: '7', action: 'work_item.needs_human', state: 'needs_human' }, { id: '7', action: 'work_item.awaiting_review', state: 'awaiting_review' }, { id: '7', action: 'work_item.needs_human', state: 'needs_human' }]);
  f.clock.now = Date.parse('2026-10-31T07:00:00Z');
  await f.notify.dispatch();
  assert.equal(f.sent.length, 1);
  assert.equal(f.notify.store.recent('ann', 5).filter(entry => entry.lastError === 'moved_on').length, 2);
});

test('several notices of one night become one summary that names what stopped agents first and opens Now', async () => {
  const f = fixture();
  await overnight(f, [...['1', '2', '3', '4', '5'].map(id => ({ id, action: 'work_item.awaiting_review', state: 'awaiting_review' })), { id: '6', action: 'work_item.needs_human', state: 'needs_human' }, { id: '9', action: 'work_item.awaiting_review', state: 'done' }]);
  f.clock.now = Date.parse('2026-10-31T07:00:00Z');
  await f.notify.dispatch();
  assert.equal(f.sent.length, 1);
  const summary = notice(f.sent[0]);
  assert.equal(summary.title, '6 notices from your quiet hours');
  assert.deepEqual(summary.message.split('\n'), ['1 needs you · 5 pull requests to review', '#6 Task 6 · Team bronze', '#1 Task 1 · Team bronze', '#2 Task 2 · Team bronze', '#3 Task 3 · Team bronze', '#4 Task 4 · Team bronze', 'and 1 more']);
  assert.equal(summary.click, 'https://unfold.example.org/#now');
  assert.equal(summary.priority, 4);
  assert.equal(f.notify.store.recent('ann', 10).filter(entry => entry.state === 'delivered').length, 6);
  assert.equal(await f.notify.dispatch(), 0, 'nothing is left to send');
});

test('changing quiet hours counts for the notices they already hold', async () => {
  const f = fixture();
  const ann = await overnight(f, ['1', '2', '3'].map(id => ({ id, action: 'work_item.awaiting_review', state: 'awaiting_review' })));
  f.clock.now = Date.parse('2026-10-31T05:30:00Z');
  await optIn(f, ann, ['ntfy'], ['review'], { ...night, end: '06:00' });
  await f.notify.dispatch();
  assert.equal(f.sent.length, 0);
  assert.equal(f.notify.store.recent('ann', 1)[0].nextAt, '2026-10-31T06:00:00.000Z', 'the page shows the new time');
  await optIn(f, ann, ['ntfy'], ['review']);
  await f.notify.dispatch();
  assert.deepEqual(f.sent.map(entry => notice(entry).title), ['3 notices from your quiet hours'], 'turning quiet hours off sends what they held');
});

test('a summary that cannot be sent keeps every notice for the next attempt', async () => {
  let status = 503;
  const f = fixture({ answer: () => ({ status }) });
  await overnight(f, ['1', '2', '3'].map(id => ({ id, action: 'work_item.awaiting_review', state: 'awaiting_review' })));
  f.clock.now = Date.parse('2026-10-31T07:00:00Z');
  await f.notify.dispatch();
  assert.equal(f.notify.store.recent('ann', 5).filter(entry => entry.state === 'pending').length, 3);
  status = 200;
  const failed = f.sent.length;
  f.clock.now += 60_000;
  await f.notify.dispatch();
  assert.equal(f.sent.length, failed + 1);
  assert.equal(f.notify.store.recent('ann', 5).filter(entry => entry.state === 'delivered').length, 3);
});

test('only work that stopped until somebody answers interrupts a person', async () => {
  const f = fixture();
  const ann = f.user('ann');
  await optIn(f, ann, ['ntfy'], ['needs_you', 'question', 'review']);
  await f.notify.tick();
  f.facts['7'] = facts('Ready');
  f.facts['8'] = facts('Stuck');
  f.events.push(event('1', 'work_item.awaiting_review', '7'), event('2', 'work_item.needs_human', '8'));
  await f.notify.tick();
  assert.deepEqual(f.sent.map(entry => [notice(entry).message.split(' ')[0], notice(entry).priority]), [['#7', 3], ['#8', 4]]);
});

test('a summary without anything that stopped agents does not interrupt', () => {
  const review = (id: string) => workItemMessage('review', { id, title: `Task ${id}` });
  assert.equal(summaryMessage([review('1'), review('2'), review('3')]).trigger, 'review');
  assert.equal(summaryMessage([review('1'), review('2'), workItemMessage('question', { id: '3', title: 'x' })]).trigger, 'needs_you');
});

test('the page learns that a person reads no Team, so no Work Item can tell them anything', async () => {
  const f = fixture({ readsNoTeam: user => user.id === 'vera' });
  const viewOf = async (user: User) => (await f.notify.route(user, 'GET', '/api/me/notifications', body({}))).body as { readsNoTeam: boolean };
  assert.equal((await viewOf(f.user('vera'))).readsNoTeam, true);
  assert.equal((await viewOf(f.user('ann'))).readsNoTeam, false);
});

test('a failed send is retried on the schedule and given up after the last attempt', async () => {
  let status = 503;
  const f = fixture({ answer: () => ({ status }) });
  const ann = f.user('ann');
  await optIn(f, ann, ['ntfy'], ['review']);
  await f.notify.tick();
  f.facts['9'] = facts('Ship it');
  f.events.push(event('1', 'work_item.awaiting_review', '9'));
  await f.notify.tick();
  let entry = f.notify.store.recent('ann', 1)[0];
  assert.equal(entry.state, 'pending');
  assert.equal(Date.parse(entry.nextAt) - f.clock.now, retrySchedule[0]);
  for (let step = 1; step <= retrySchedule.length; step++) { f.clock.now = Date.parse(f.notify.store.recent('ann', 1)[0].nextAt); await f.notify.dispatch(); }
  entry = f.notify.store.recent('ann', 1)[0];
  assert.equal(entry.state, 'dead');
  assert.equal(entry.attempts, retrySchedule.length + 1);
  status = 400;
  const failed = fixture({ answer: () => ({ status: 400 }) });
  const bob = failed.user('bob');
  await optIn(failed, bob, ['ntfy'], ['review']);
  await failed.notify.route(bob, 'POST', '/api/me/notifications/test', body({}));
  await failed.notify.dispatch();
  assert.equal(failed.notify.store.recent('bob', 1)[0].state, 'dead');
});

test('Web Push sends an RFC 8291 message with a VAPID header, and a 410 deletes the subscription', async () => {
  let status = 201;
  const f = fixture({ answer: () => ({ status }) });
  const ann = f.user('ann');
  const device = browser();
  await optIn(f, ann, ['web-push'], ['review']);
  const subscribed = await f.notify.route(ann, 'POST', '/api/me/notifications/channels/web-push/subscriptions', body(device.json)) as any;
  assert.equal(subscribed.status, 201);
  const push = subscribed.body.channels.find((channel: any) => channel.id === 'web-push');
  assert.equal(push.publicKey, vapid.publicKey);
  assert.deepEqual(push.subscriptions.map((entry: any) => entry.host), ['push.example.net']);
  await f.notify.tick();
  f.facts['9'] = facts('Ship it');
  f.events.push(event('1', 'work_item.awaiting_review', '9'));
  await f.notify.tick();
  const sent = f.sent[0];
  assert.equal(sent.url, device.json.endpoint);
  assert.equal(sent.headers['content-encoding'], 'aes128gcm');
  assert.equal(sent.headers.ttl, '86400');
  const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(sent.headers.authorization)!;
  assert.equal(key, vapid.publicKey);
  assert.equal(verifyVapidToken(token, vapid.publicKey)?.aud, 'https://push.example.net');
  const notice = JSON.parse(decryptPayload(sent.body, device.ecdh.getPrivateKey(), device.auth).toString());
  assert.deepEqual(notice, { title: 'A pull request is ready for review', body: '#9 Ship it · Team bronze', url: '/#work/9', tag: 'review-9' }, 'the service worker opens the route on its own origin');
  status = 410;
  f.events.push(event('2', 'work_item.awaiting_review', '9'));
  await f.notify.tick();
  assert.equal(f.notify.store.targets('ann', 'web-push').length, 0);
  assert.equal(f.notify.store.recent('ann', 1)[0].state, 'dropped');
});

test('a push endpoint must be HTTPS on a public host', () => {
  const device = browser();
  for (const endpoint of ['http://push.example.net/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://10.0.0.5/x', 'https://[::1]/x', 'https://169.254.169.254/latest']) {
    assert.throws(() => parseSubscription({ ...device.json, endpoint }), /public host/, endpoint);
  }
  assert.throws(() => parseSubscription({ ...device.json, keys: { p256dh: 'AAAA', auth: device.json.keys.auth } }), /keys/);
  assert.equal(parseSubscription(device.json).endpoint, device.json.endpoint);
  assert.equal(publicAddress('8.8.8.8'), true);
  assert.equal(publicAddress('192.168.1.10'), false);
  assert.equal(publicAddress('::ffff:10.0.0.1'), false);
});

test('a person can only remove their own subscription, and forgetting removes everything', async () => {
  const f = fixture();
  const ann = f.user('ann');
  const bob = f.user('bob');
  const added = await f.notify.route(ann, 'POST', '/api/me/notifications/channels/web-push/subscriptions', body(browser().json)) as any;
  await assert.rejects(f.notify.route(bob, 'DELETE', `/api/me/notifications/channels/web-push/subscriptions/${added.body.result.id}`, body(undefined)), { status: 404 });
  await optIn(f, ann, ['ntfy', 'web-push'], ['review']);
  await f.notify.route(ann, 'DELETE', '/api/me/notifications', body(undefined));
  assert.equal(f.notify.store.targets('ann', 'web-push').length, 0);
  assert.equal(f.notify.store.targets('ann', 'ntfy').length, 0);
  assert.deepEqual(f.notify.store.preferences('ann').channels, []);
});

test('the demo follows nothing and sends nothing, and says so', async () => {
  const f = fixture({ demo: true });
  const ann = f.user('ann');
  await optIn(f, ann, ['ntfy'], ['needs_you']);
  f.facts['7'] = facts('Fix login');
  f.events.push(event('1', 'work_item.needs_human'));
  f.notify.start();
  await f.notify.tick();
  const answer = await f.notify.route(ann, 'POST', '/api/me/notifications/test', body({})) as any;
  f.notify.stop();
  assert.deepEqual(answer.body, { demo: true, queued: 0, message: 'The demo sends no notifications.' });
  assert.equal(f.sent.length, 0);
  assert.equal(f.notify.store.cursor('ploeg-events'), undefined);
  assert.equal((await f.notify.route(ann, 'GET', '/api/me/notifications', body(undefined)) as any).body.demo, true);
});

test('the registry refuses a second channel with the same id, and lists only configured channels as available', () => {
  const store = new NotifyStore(new Store(':memory:'));
  const registry = new ChannelRegistry().register(new NtfyChannel(store, settings.ntfy, undefined, env)).register(new WebPushChannel(store, undefined, undefined, env));
  assert.deepEqual(registry.available(), ['ntfy']);
  assert.throws(() => registry.register(new NtfyChannel(store, undefined)), /already registered/);
  assert.equal(new NtfyChannel(store, settings.ntfy, undefined, {}).available(), false);
  assert.equal(new WebPushChannel(store, settings.webPush, undefined, { UNFOLD_VAPID_PUBLIC_KEY: vapid.publicKey, UNFOLD_VAPID_PRIVATE_KEY: generateVapidKeys().privateKey }).available(), false);
  assert.ok(fromBase64Url(vapid.publicKey).length === 65);
});

test('nobody receives anything until they choose a channel, even with moments chosen and the flag on', async () => {
  const f = fixture();
  f.user('never-chose');
  const ann = f.user('ann');
  const chose = await optIn(f, ann, [], ['needs_you', 'question', 'review', 'budget']) as any;
  assert.equal(chose.status, 200);
  assert.equal(f.notify.store.subscribers().length, 0);
  await f.notify.tick();
  f.facts['7'] = facts('Fix it');
  f.events.push(event('1', 'work_item.awaiting_review'), event('2', 'work_item.needs_human'));
  await f.notify.tick();
  assert.equal(f.sent.length, 0);
  const test = await f.notify.route(ann, 'POST', '/api/me/notifications/test', body({})) as any;
  assert.equal(test.body.queued, 0, 'not even a test notice goes out without a channel');
  assert.deepEqual(f.notify.store.recent('ann', 5), []);
});

test('each notice carries the route of its decision: the Work Item page, the session with the tool prompt, or the Notifications page', () => {
  const item = { id: '42', title: 'Fix the login' };
  for (const trigger of ['needs_you', 'question', 'review', 'budget'] as const) {
    const message = workItemMessage(trigger, item, 'https://unfold.example.org/', 0.8);
    assert.equal(message.route, 'work/42', trigger);
    assert.equal(message.url, 'https://unfold.example.org/#work/42', trigger);
  }
  assert.equal(handedOffMessage('question', item).route, 'work/42');
  assert.equal(permissionMessage('session-abcdefgh', undefined, 'r1').route, 'linked-session/session-abcdefgh');
  assert.equal(testMessage().route, 'settings/notifications');
  const unconfigured = workItemMessage('review', item);
  assert.equal(unconfigured.url, null, 'without a base URL no absolute link exists for ntfy, Slack or Teams');
  assert.equal(sameOriginLink(unconfigured), '/#work/42', 'Web Push still opens the Work Item on the origin it subscribed from');
  assert.equal(sameOriginLink({ url: 'https://unfold.example.org/#work/7' }), 'https://unfold.example.org/#work/7', 'a notice queued before routes existed keeps its URL');
});

const waits = (id: string, state = 'needs_human') => ({ workItem: { title: `Task ${id}`, team: 'bronze', target: null, state }, shifts: [] });
const receiptOf = (entry: Sent) => { const { topic, sequence_id: receipt } = JSON.parse(entry.body.toString()); return `https://ntfy.example.org/${topic}/${receipt}/clear`; };
async function waiting(f: Fixture, ids: string[], channels = ['ntfy']) {
  const ann = f.user('ann');
  await optIn(f, ann, channels, ['needs_you', 'question', 'review']);
  await f.notify.tick();
  for (const id of ids) { f.facts[id] = waits(id); f.events.push(event(String(f.events.length + 1), 'work_item.needs_human', id)); }
  await f.notify.tick();
  return ann;
}
const happens = (f: Fixture, id: string, action: string, state: string) => { f.facts[id] = waits(id, state); f.events.push(event(String(f.events.length + 1), action, id)); };

test('a notice leaves the phone once a colleague dealt with it, and the others stay', async () => {
  const f = fixture();
  await waiting(f, ['7', '8']);
  await f.notify.tick();
  assert.equal(f.sent.length, 2);
  assert.equal(f.cleared.length, 0, 'both still wait');
  happens(f, '7', 'work_item.resumed', 'running');
  await f.notify.tick();
  assert.deepEqual(f.cleared.map(entry => entry.url), [receiptOf(f.sent[0])]);
  assert.equal(f.cleared[0].headers.authorization, 'Bearer tk_test');
  await f.notify.tick();
  assert.equal(f.cleared.length, 1, 'once is enough');
  assert.equal(f.sent.length, 2, 'nothing new makes a sound');
});

test('Work Items are read again only when Ploeg reports something about them', async () => {
  const f = fixture();
  await waiting(f, ['7']);
  await f.notify.tick();
  f.facts['7'] = waits('7', 'running');
  await f.notify.tick();
  assert.equal(f.cleared.length, 0);
  f.events.push(event('2', 'run.started', '7'));
  await f.notify.tick();
  assert.equal(f.cleared.length, 1);
});

test('a notice about work that moved on while it was sent is taken back right after', async () => {
  const f = fixture();
  const ann = f.user('ann');
  await optIn(f, ann, ['ntfy'], ['needs_you']);
  await f.notify.tick();
  f.facts['7'] = waits('7', 'running');
  f.events.push(event('1', 'work_item.needs_human', '7'), event('2', 'work_item.resumed', '7'));
  await f.notify.tick();
  assert.equal(f.sent.length, 1);
  await f.notify.tick();
  assert.deepEqual(f.cleared.map(entry => entry.url), [receiptOf(f.sent[0])]);
});

test('what was dealt with while Unfold was down is taken back after the start', async () => {
  const f = fixture();
  await waiting(f, ['7', '8']);
  await f.notify.tick();
  f.facts['7'] = waits('7', 'done');
  await f.restarted().tick();
  assert.deepEqual(f.cleared.map(entry => entry.url), [receiptOf(f.sent[0])]);
});

test('a Work Item that cannot be read keeps its notice until it can be read again', async () => {
  const f = fixture();
  await waiting(f, ['7']);
  await f.notify.tick();
  delete f.facts['7'];
  f.events.push(event('2', 'work_item.resumed', '7'));
  await f.notify.tick();
  assert.equal(f.cleared.length, 0);
  f.facts['7'] = waits('7', 'running');
  await f.notify.tick();
  assert.equal(f.cleared.length, 1);
});

test('a newer notice about a Work Item takes the place of the older one', async () => {
  const f = fixture();
  await waiting(f, ['7']);
  f.events.push(event('2', 'work_item.resumed', '7'), event('3', 'work_item.needs_human', '7'));
  await f.notify.tick();
  await f.notify.tick();
  assert.equal(f.sent.length, 2);
  assert.deepEqual(f.cleared.map(entry => entry.url), [receiptOf(f.sent[0])]);
});

test('a summary stays until everything in it was dealt with', async () => {
  const f = fixture();
  await overnight(f, ['7', '8', '9', '10'].map(id => ({ id, action: 'work_item.needs_human', state: 'needs_human' })));
  f.clock.now = Date.parse('2026-10-31T08:00:00Z');
  await f.notify.tick();
  assert.equal(f.sent.length, 1);
  for (const id of ['7', '8', '9']) happens(f, id, 'work_item.resumed', 'running');
  await f.notify.tick();
  assert.equal(f.cleared.length, 0);
  happens(f, '10', 'work_item.closed', 'done');
  await f.notify.tick();
  assert.deepEqual(f.cleared.map(entry => entry.url), [receiptOf(f.sent[0])]);
});

test('a channel that cannot be reached is asked again, and an ntfy server that knows no clearing is asked once', async () => {
  let status = 201;
  const f = fixture({ answer: () => ({ status }) });
  await waiting(f, ['7', '8']);
  await f.notify.tick();
  status = 503;
  happens(f, '7', 'work_item.resumed', 'running');
  await f.notify.tick();
  await f.notify.tick();
  assert.equal(f.cleared.length, 2);
  status = 200;
  await f.notify.tick();
  await f.notify.tick();
  assert.equal(f.cleared.length, 3);
  status = 404;
  happens(f, '8', 'work_item.resumed', 'running');
  await f.notify.tick();
  await f.notify.tick();
  assert.equal(f.cleared.length, 4);
  assert.deepEqual(f.notify.store.shown(), []);
});

test('news that waits for nobody is never taken back, and a target that is gone leaves nothing behind', async () => {
  const f = fixture();
  const ann = await waiting(f, []);
  f.facts['7'] = waits('7', 'done');
  f.events.push(event('1', 'work_item.client_sign_off', '7', 'bronze', { decision: 'approved' }));
  await f.notify.tick();
  assert.deepEqual(f.notify.store.shown(), []);
  f.facts['8'] = waits('8');
  f.events.push(event('2', 'work_item.needs_human', '8'));
  await f.notify.tick();
  assert.equal(f.notify.store.shown().length, 1);
  f.notify.store.deleteTarget(f.notify.store.targets(ann.id, 'ntfy')[0].id);
  assert.deepEqual(f.notify.store.shown(), []);
});

test('a browser closes what was dealt with when the next notice arrives, because it would show a push without one', async () => {
  const f = fixture();
  const device = browser();
  const ann = f.user('ann');
  await optIn(f, ann, ['web-push'], ['needs_you', 'review']);
  await f.notify.route(ann, 'POST', '/api/me/notifications/channels/web-push/subscriptions', body(device.json));
  await f.notify.tick();
  const pushed = () => f.sent.map(entry => JSON.parse(decryptPayload(entry.body, device.ecdh.getPrivateKey(), device.auth).toString()));
  happens(f, '7', 'work_item.needs_human', 'needs_human');
  await f.notify.tick();
  happens(f, '7', 'work_item.resumed', 'running');
  await f.notify.tick();
  assert.equal(f.sent.length, 1, 'no push of its own');
  happens(f, '8', 'work_item.awaiting_review', 'awaiting_review');
  await f.notify.tick();
  assert.deepEqual(pushed().map(push => [push.tag, push.over]), [['needs_you-7', undefined], ['review-8', ['needs_you-7']]]);
  happens(f, '9', 'work_item.needs_human', 'needs_human');
  await f.notify.tick();
  assert.equal(pushed().at(-1).over, undefined, 'told once');
});
