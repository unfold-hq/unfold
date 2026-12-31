import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backMessage, isAway, parseAway } from '../src/notify/away.ts';
import { NtfyChannel } from '../src/notify/channels.ts';
import type { WaitingWork } from '../src/notify/late-work.ts';
import { NotifyError } from '../src/notify/preferences.ts';
import { Notifications } from '../src/notify/service.ts';
import { notificationSettings } from '../src/notify/settings.ts';
import { NotifyStore } from '../src/notify/store.ts';
import { workItemMessage } from '../src/notify/triggers.ts';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';
import { awayCard, awayNotice, coverMarkup } from '../public/core/away.js';
import { configureFormat } from '../public/core/format.js';

configureFormat({ locale: 'nl' });
const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org' } });
const waits = (id: string, since: string, state: WaitingWork['state'] = 'awaiting_review'): WaitingWork => ({ id, title: `Task ${id}`, state, since });
const amsterdam = 'Europe/Amsterdam';
const monday = '2027-01-04';

function fixture(waiting: () => Promise<WaitingWork[]> = async () => []) {
  const store = new Store(':memory:');
  const clock = { now: Date.parse('2026-12-24T12:00:00Z') };
  const sent: { to: string; title: string; body: string }[] = [];
  const names = new Map<string, string>();
  const notify = new Notifications(store, {
    settings, clock: () => clock.now, canRead: () => true, waiting,
    ploeg: { latestEvents: async () => ({ lastCursor: '0' }), followEvents: async () => ({ events: [], lastCursor: '0', more: false }), workItemFacts: async () => ({ workItem: { state: 'awaiting_review' }, shifts: [] }) } as never,
    teams: async () => [{ team: 'web', reads: person => person.id !== 'vera' }, { team: 'shop', reads: person => person.id !== 'sam' }],
    channels: [new NtfyChannel(new NotifyStore(store), settings.ntfy, async (_url, _headers, body) => { const { topic, title, message } = JSON.parse(body.toString()); sent.push({ to: names.get(topic) ?? topic, title, body: message }); return { status: 200 }; }, {})],
  });
  const person = async (id: string, triggers = ['needs_you', 'question', 'review', 'late_work'], role: User['role'] = 'operator') => {
    const user: User = { id, name: id, role };
    store.addUser({ ...user, passwordHash: 'unused' });
    const { body } = await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers, quietHours: { start: '22:00', end: '07:00', timeZone: amsterdam } })) as { body: any };
    names.set(body.channels[0].topic, id);
    return user;
  };
  const away = (user: User, until: string) => notify.route(user, 'PUT', '/api/me/notifications/away', async () => ({ until, timeZone: amsterdam })) as Promise<{ status: number; body: any }>;
  const at = async (moment: string) => { clock.now = Date.parse(moment); await notify.tick(); return sent.splice(0); };
  return { notify, person, away, at, clock, store };
}

test('a person is away until eight in the morning of their first day back, where they are', () => {
  const away = { until: monday, timeZone: amsterdam };
  assert.deepEqual(['2026-12-24T12:00:00Z', '2027-01-04T06:59:00Z', '2027-01-04T07:00:00Z', '2027-01-20T12:00:00Z'].map(moment => isAway(away, Date.parse(moment))), [true, true, false, false]);
  assert.equal(isAway(undefined, 0), false);
});

test('the first day back is a real day after today, within a year', () => {
  const now = Date.parse('2026-12-24T23:30:00Z');
  const refused = (until: unknown, timeZone: unknown = amsterdam) => { try { return parseAway({ until, timeZone }, now); } catch (error) { return (error as NotifyError).code; } };
  assert.deepEqual(refused('2026-12-26'), { until: '2026-12-26', timeZone: amsterdam });
  assert.equal(refused('2026-12-25'), 'notify_away', 'it is the 25th there already');
  assert.deepEqual(['2027-02-30', '2028-01-04', '4 januari', '', 7, null].map(day => refused(day)), Array(6).fill('notify_away'));
  assert.equal(refused(monday, 'Mars/Base'), 'notify_time_zone');
  assert.equal(refused(monday, undefined === undefined ? null : ''), 'notify_time_zone');
});

test('nothing is sent while a person is away, and their first morning back brings one notice with what waits', async () => {
  const { person, away, at, notify, store } = fixture(async () => [waits('8', '2027-01-03T12:00:00Z', 'needs_human'), waits('7', '2026-12-28T12:00:00Z')]);
  const robin = await person('robin'), sam = await person('sam');
  assert.equal((await away(robin, monday)).body.preferences.away.until, monday);
  assert.equal(notify.awayUntil(robin), monday);
  assert.deepEqual((await at('2026-12-30T10:00:00Z')).map(({ to, title }) => [to, title]), [['sam', 'A piece of work waits longer than a day']]);
  assert.deepEqual(await at('2027-01-04T06:30:00Z'), []);
  const [back, ...rest] = (await at('2027-01-04T07:00:00Z')).filter(({ to }) => to === 'robin');
  assert.deepEqual([back.title, back.body, rest], ['Welcome back: 2 pieces of work wait in your Teams', 'Task 7: 6 days for a review\nTask 8: waits for an answer or a decision\nYou get your notices again from now on.', []]);
  assert.equal(notify.awayUntil(robin), undefined);
  assert.deepEqual((await at('2027-01-04T10:00:00Z')).map(({ to }) => to), ['sam'], 'the reminder of the same morning would say it twice');
  assert.deepEqual((await at('2027-01-05T10:00:00Z')).map(({ to }) => to).sort(), ['robin', 'sam'], 'and the day after everything is as before');
  assert.deepEqual(store.db.prepare('SELECT COUNT(*) AS n FROM notify_outbox WHERE user_id=? AND dedupe_key=?').get('robin', `back:${monday}`), Object.assign(Object.create(null), { n: 1 }));
  assert.equal(notify.awayUntil(sam), undefined);
});

test('what cannot be read is tried again that day, and the time away ends without it on the next', async () => {
  let readable = false;
  const { person, away, at, notify } = fixture(async () => { if (!readable) throw new Error('Ploeg is down'); return []; });
  const robin = await person('robin', ['review']);
  await away(robin, monday);
  assert.deepEqual(await at('2027-01-04T07:00:00Z'), []);
  readable = true;
  assert.deepEqual((await at('2027-01-04T07:10:00Z')).map(({ title, body }) => [title, body]), [['Welcome back: nothing waits', 'You get your notices again from now on.']]);
  readable = false;
  await away(robin, '2027-02-01');
  assert.deepEqual(await at('2027-02-02T09:00:00Z'), []);
  assert.equal((await notify.route(robin, 'GET', '/api/me/notifications', async () => ({})) as { body: any }).body.preferences.away, undefined);
});

test('a notice about work in the second Ploeg names it by the number people read, and still opens the right page', async () => {
  const { person, store, clock } = fixture();
  await person('robin');
  const outbox = new NotifyStore(store);
  outbox.enqueue('robin', 'ntfy', outbox.targets('robin', 'ntfy')[0].id, 'second', workItemMessage('review', { id: '1000000000109', title: 'Prices' }, 'https://unfold.example'), new Date(clock.now).toISOString());
  const [{ message }] = outbox.recent('robin', 1);
  assert.equal(message.body, '#2-109 Prices');
  assert.equal(message.url, 'https://unfold.example/#work/1000000000109');
});

test('a notice that waited when a person went away is not sent, and coming back early sends the next ones', async () => {
  const { person, away, at, notify, store, clock } = fixture();
  const robin = await person('robin');
  const outbox = new NotifyStore(store);
  const queue = (key: string) => outbox.enqueue('robin', 'ntfy', outbox.targets('robin', 'ntfy')[0].id, key, workItemMessage('review', { id: '7', title: 'Prices' }), new Date(clock.now).toISOString());
  clock.now = Date.parse('2026-12-24T22:30:00Z');
  queue('one');
  await away(robin, monday);
  assert.deepEqual(await at('2026-12-25T08:00:00Z'), []);
  assert.deepEqual(outbox.recent('robin', 5).map(({ state, lastError }) => [state, lastError]), [['dropped', 'away']]);
  assert.equal((await notify.route(robin, 'DELETE', '/api/me/notifications/away', async () => ({})) as { status: number }).status, 200);
  queue('two');
  assert.equal((await at('2026-12-25T08:01:00Z')).length, 1);
});

test('other choices keep the time away, and turning everything off forgets it', async () => {
  const { person, away, notify } = fixture();
  const robin = await person('robin');
  await away(robin, monday);
  const saved = await notify.route(robin, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers: ['review'], quietHours: null })) as { body: any };
  assert.deepEqual([saved.body.preferences.triggers, saved.body.preferences.away.until], [['review'], monday]);
  assert.equal((await notify.route(robin, 'DELETE', '/api/me/notifications', async () => ({})) as { body: any }).body.preferences.away, undefined);
});

test('the page says who hears about each Team meanwhile: not the person, not somebody else who is away, and nothing to a viewer', async () => {
  const { person, away, notify } = fixture();
  const robin = await person('robin'), sam = await person('sam');
  await person('vera', ['review']);
  const cover = async (user: User) => (await notify.route(user, 'GET', '/api/me/notifications', async () => ({})) as { body: any }).body.cover;
  assert.deepEqual(await cover(robin), [{ team: 'web', others: ['sam'], untold: [] }, { team: 'shop', others: ['vera'], untold: ['question', 'needs_you'] }]);
  await away(sam, monday);
  assert.deepEqual((await cover(robin))[0], { team: 'web', others: [], untold: ['question', 'needs_you', 'review'] });
  assert.equal(await cover(await person('client', ['review'], 'viewer')), undefined);
});

test('the notice of the first morning back names five and counts the rest and the answers to reports', () => {
  const work = Array.from({ length: 7 }, (_, at) => waits(String(at + 1), `2026-12-2${at}T09:00:00Z`));
  const message = backMessage(work, 2, monday, Date.parse('2027-01-04T07:00:00Z'), 'https://unfold.example.org');
  assert.equal(message.body.split('\n').length, 8);
  assert.match(message.body, /^Task 1: 14 days for a review\n[^]*\nand 2 more\n2 answers to what you reported\nYou get your notices again from now on\.$/);
  assert.equal(message.url, 'https://unfold.example.org/#now');
  assert.equal(backMessage(work.slice(0, 1), 0, monday, 0).route, 'work/1');
});

test('the card asks for a day, warns where nobody is told and names who is, with Teams alike in one line', () => {
  const now = new Date(2026, 11, 24, 23);
  const cover = [{ team: 'web', others: ['Sam', 'Vera'], untold: [] }, { team: 'shop', others: ['Sam', 'Vera'], untold: [] }, { team: '<b>', others: [], untold: ['review'] }, { team: 'mail', others: ['Sam'], untold: ['review'] }];
  const html = awayCard({ cover }, now);
  const day = html.match(/<input[^>]*name="until"[^>]*>/)?.[0] ?? '';
  for (const part of ['type="date"', 'required', 'min="2026-12-25"', 'max="2027-12-24"']) assert.ok(day.includes(part), part);
  assert.doesNotMatch(day, /value="2/);
  assert.match(html, /Hold my notices/);
  assert.doesNotMatch(html, /I am back/);
  assert.match(html, /While you are away nobody is told when work of Team &lt;b&gt; waits/);
  assert.match(html, /Unfold tells Sam and Vera when work of Teams web and shop waits for a person\./);
  assert.match(html, /Unfold tells Sam when work of Team mail waits for a person, but nobody when a pull request is ready for review\./);
  const gone = awayCard({ away: { until: monday }, cover: [] }, now);
  assert.match(gone, /You are away until Monday 4 Jan 2027\./);
  assert.match(gone, /value="2027-01-04"[^]*Change the day[^]*I am back/);
  assert.equal(coverMarkup(undefined), '');
  assert.match(awayNotice(monday), /You are away until Monday 4 Jan 2027[^]*data-action="now-away-end"/);
  assert.equal(awayNotice(null), '');
});
