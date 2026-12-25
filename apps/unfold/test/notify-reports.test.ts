import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NtfyChannel, type Transport } from '../src/notify/channels.ts';
import { parsePreferences } from '../src/notify/preferences.ts';
import { Notifications } from '../src/notify/service.ts';
import { notificationSettings } from '../src/notify/settings.ts';
import { NotifyStore } from '../src/notify/store.ts';
import type { ReportWorkState } from '../src/report-desk.ts';
import { ReportService, type ParsedReport } from '../src/reports.ts';
import { Store } from '../src/store.ts';
import type { AppConfig, User } from '../src/types.ts';

const iris: User = { id: 'viewer-iris', name: 'Iris', role: 'viewer' };
const eva: User = { id: 'admin-eva', name: 'Eva', role: 'admin' };
const ada: User = { id: 'admin-ada', name: 'Ada', role: 'admin' };
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org/' } });
const nightly = { start: '22:00', end: '07:00', timeZone: 'UTC' };

type Notice = { topic: string; title: string; message: string; click: string; priority: number };
type Choice = { triggers?: string[]; quietHours?: unknown; reports?: boolean };

async function told(t: TestContext) {
  const dataDir = await mkdtemp(join(tmpdir(), 'unfold-told-'));
  const store = new Store(join(dataDir, 'unfold.sqlite'));
  for (const user of [iris, eva, ada]) store.addUser({ ...user, passwordHash: 'unused' });
  const clock = { now: Date.parse('2026-12-25T08:00:00.000Z') };
  const work: Record<string, ReportWorkState> = {};
  const reports = new ReportService(store, { mode: 'live', dataDir } as unknown as AppConfig, '1.0.0', () => new Date(clock.now), { schedule: false, readWork: { seenBy: async (_user, id) => work[id], follow: async id => work[id] } });
  const sent: Notice[] = [];
  const transport: Transport = async (_url, _headers, body) => { sent.push(JSON.parse(body.toString())); return { status: 200 }; };
  const notify = new Notifications(store, { settings, baseUrl: 'https://unfold.example.org', clock: () => clock.now, enabled: async () => true, canRead: () => false, reports, channels: [new NtfyChannel(new NotifyStore(store), settings.ntfy, transport, {})] });
  t.after(async () => { notify.stop(); reports.stop(); store.close(); await rm(dataDir, { recursive: true, force: true }); });
  const topics = new Map<string, string>();
  const choose = async (user: User, choice: Choice = {}) => {
    const { body } = await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers: [], quietHours: null, ...choice })) as { body: any };
    topics.set(body.channels[0].topic, user.name);
    return body;
  };
  const after = async (ms: number) => { clock.now += ms; sent.length = 0; await notify.tick(); return sent.map(notice => [topics.get(notice.topic), notice.title]); };
  const report = (user: User, extra: Partial<ParsedReport> = {}) => reports.submit(user, { title: 'Approve does nothing', kind: 'broken', happened: 'I pressed it and nothing happened. The key is hunter2.', expected: '', context: { route: '#now' }, files: [], ...extra });
  return { reports, notify, sent, work, choose, after, report };
}

test('an administrator hears at once that somebody is stuck, and the notice opens that report', async t => {
  const { choose, after, report, sent } = await told(t);
  await choose(eva, { triggers: ['report'] });
  await choose(ada);
  const { id } = await report(iris, { impact: 'blocks' });
  assert.deepEqual(await after(minute), [['Eva', 'Somebody is stuck and reported it']], 'only the administrator who chose the moment');
  assert.deepEqual([sent[0].message, sent[0].click, sent[0].priority], ['Approve does nothing', `https://unfold.example.org/#reports/${id}`, 4]);
  assert(!JSON.stringify(sent).includes('hunter2') && !JSON.stringify(sent).includes('Iris'), 'a notice names neither the person nor what they wrote');
  assert.deepEqual(await after(minute), [], 'once');
});

test('nobody is told about their own report, and a person who is no administrator cannot hear about others', async t => {
  const { choose, after, report } = await told(t);
  const seen = await choose(eva, { triggers: ['report'] });
  const viewer = await choose(iris, { triggers: ['report'] });
  assert(seen.triggers.some((trigger: { id: string }) => trigger.id === 'report'));
  assert(!viewer.triggers.some((trigger: { id: string }) => trigger.id === 'report'), 'the page does not offer the moment to them');
  await report(eva, { impact: 'blocks' });
  assert.deepEqual(await after(minute), []);
  assert.deepEqual(await after(day), []);
});

test('a report that stops nobody interrupts nobody: after a day one notice names all that wait, at most once a day', async t => {
  const { choose, after, report, sent, reports } = await told(t);
  await choose(eva, { triggers: ['report'] });
  const first = await report(iris, { title: 'First' });
  assert.deepEqual(await after(23 * hour), []);
  assert.deepEqual(await after(hour), [['Eva', 'A report waits longer than a day for an answer']]);
  assert.deepEqual([sent[0].message, sent[0].click, sent[0].priority], ['First', `https://unfold.example.org/#reports/${first.id}`, 3]);
  const second = await report(iris, { title: 'Second' });
  assert.deepEqual(await after(day), [['Eva', '2 reports wait longer than a day for an answer']]);
  assert.deepEqual([sent[0].message, sent[0].click], ['First\nSecond', 'https://unfold.example.org/#reports']);
  assert.deepEqual(await after(3 * day), [], 'the same reports are not named again');
  reports.answer(eva, first.id, { text: 'Which browser?' });
  reports.answer(eva, second.id, { outcome: 'done' });
  await after(minute);
  await reports.reply(iris, first.id, 'Firefox.');
  assert.deepEqual(await after(day), [['Eva', 'A report waits longer than a day for an answer']], 'the reporter wrote again and nobody answered');
});

test('a reporter hears of the answer, of work they can check and of the end, but not that somebody looked or started', async t => {
  const { choose, after, report, reports, sent, work } = await told(t);
  await choose(iris);
  const { id } = await report(iris);
  reports.opened(eva, id);
  assert.deepEqual(await after(minute), []);

  await reports.answer(eva, id, { text: 'The password is hunter2.' });
  assert.deepEqual(await after(minute), [['Iris', 'Your report has an answer']]);
  assert.deepEqual([sent[0].message, sent[0].click, sent[0].priority], ['Approve does nothing', `https://unfold.example.org/#your-reports/${id}`, 3]);
  assert(!JSON.stringify(sent).includes('hunter2'), 'the answer stays in Unfold');
  reports.seen(iris);

  work['41'] = { state: 'leased' };
  await after(minute);
  await reports.startedWork(eva, id, '41');
  assert.deepEqual(await after(minute), [], 'their reports show that an agent works on it');
  work['41'] = { state: 'done', fix: { number: '7', url: 'https://forge.example/pulls/7', merged: true } };
  await after(minute);
  await reports.refreshWork(iris);
  assert.deepEqual(await after(0), [['Iris', 'Is it there now?']]);
  reports.seen(iris);

  await after(minute);
  await reports.reply(iris, id, 'Not on my phone.');
  await after(minute);
  await reports.answer(eva, id, { outcome: 'declined', text: 'The phone gets its own page.' });
  assert.deepEqual(await after(0), [['Iris', 'What you reported will not happen']]);
});

test('news somebody already saw is not sent after their quiet hours, and a report answered in the night wakes no administrator', async t => {
  const { choose, after, report, reports } = await told(t);
  await choose(eva, { triggers: ['report'], quietHours: nightly });
  await choose(iris, { quietHours: nightly });
  await after(15 * hour);
  const { id } = await report(iris, { impact: 'blocks' });
  assert.deepEqual(await after(minute), []);
  reports.answer(ada, id, { text: 'Try again now.' });
  assert.deepEqual(await after(minute), []);
  reports.seen(iris);
  assert.deepEqual(await after(9 * hour), []);
});

test('turning it off keeps it off, history is not sent, and Unfold closing a quiet report is no news', async t => {
  const { choose, after, report, reports, work } = await told(t);
  const quiet = await report(iris, { title: 'Quiet' });
  work['41'] = { state: 'done' };
  await reports.startedWork(eva, quiet.id, '41');
  await after(2 * day);
  await choose(iris);
  assert.deepEqual(await after(minute), [], 'what happened before is not sent');
  await after(14 * day);
  reports.tidy();
  assert.equal(reports.mine(iris)[0].closed, true);
  assert.deepEqual(await after(minute), []);

  const { id } = await report(iris);
  await after(minute);
  reports.answer(eva, id, { text: 'Thanks.' });
  await choose(iris, { reports: false });
  assert.deepEqual(await after(minute), []);
  assert.equal(parsePreferences({ reports: true }, []).reports, undefined);
  assert.equal(parsePreferences({ reports: false }, []).reports, false);
  assert.throws(() => parsePreferences({ reports: 'yes' }, []), /reports is true or false/);
});
