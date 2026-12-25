import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NtfyChannel } from '../src/notify/channels.ts';
import { lateWorkMessage, reminderDue, type WaitingWork } from '../src/notify/late-work.ts';
import { Notifications } from '../src/notify/service.ts';
import { notificationSettings } from '../src/notify/settings.ts';
import { NotifyStore } from '../src/notify/store.ts';
import { interrupting } from '../src/notify/triggers.ts';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';

const tuesday = '2026-12-22';
const atNine = Date.parse('2026-12-22T09:00:00Z');
const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org', tokenEnv: 'UNFOLD_NTFY_TOKEN' } });
const waits = (id: string, since: string, state: WaitingWork['state'] = 'awaiting_review', title = `Task ${id}`): WaitingWork => ({ id, title, state, since });

function fixture(waiting: (user: User) => Promise<WaitingWork[]>) {
  const store = new Store(':memory:');
  const clock = { now: 0 };
  const sent: string[] = [];
  const notify = new Notifications(store, {
    settings, clock: () => clock.now, enabled: async () => true, canRead: () => true, waiting,
    channels: [new NtfyChannel(new NotifyStore(store), settings.ntfy, async (_url, _headers, body) => { sent.push(JSON.parse(body.toString()).title); return { status: 200 }; }, { UNFOLD_NTFY_TOKEN: 'tk_test' })],
  });
  const person = async (id: string, triggers: string[], timeZone?: string) => {
    const user: User = { id, name: id, role: 'viewer' };
    store.addUser({ ...user, passwordHash: 'unused' });
    await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers, quietHours: timeZone ? { start: '22:00', end: '07:00', timeZone } : null }));
  };
  const at = async (moment: string) => { clock.now = Date.parse(moment); await notify.tick(); return sent.splice(0); };
  return { notify, person, at };
}

test('it is time from nine in the morning of the person, on working days', () => {
  assert.equal(reminderDue(Date.parse('2026-12-22T07:59:00Z'), 'Europe/Amsterdam'), null);
  assert.equal(reminderDue(Date.parse('2026-12-22T08:00:00Z'), 'Europe/Amsterdam'), tuesday);
  assert.equal(reminderDue(Date.parse('2026-12-26T12:00:00Z'), 'Europe/Amsterdam'), null, 'Saturday');
  assert.equal(reminderDue(Date.parse('2026-12-27T12:00:00Z'), 'Europe/Amsterdam'), null, 'Sunday');
});

test('the notice names what waits longest first, how long and for what, and leaves out what is new', () => {
  const work = [waits('1', '2026-12-22T08:00:00Z'), waits('2', '2026-12-21T08:00:00Z', 'needs_human'), waits('3', '2026-12-17T09:00:00Z', 'awaiting_review', 'Say what free delivery still takes'), waits('4', '2026-12-18T09:00:00Z', 'stale'), waits('5', '2026-12-21T08:30:00Z')];
  const message = lateWorkMessage(work, tuesday, atNine, 'https://unfold.example.org')!;
  assert.deepEqual([message.title, message.body, message.url], [
    '4 pieces of work wait longer than a day',
    'Say what free delivery still takes: 5 days for a review\nTask 4: 4 days because agents kept failing\nTask 2: 1 day for an answer or a decision\nand 1 more',
    'https://unfold.example.org/#now',
  ]);
  assert.equal(interrupting(message), false);
});

test('one piece of work opens its own page, and nothing is said while nothing waits that long', () => {
  const message = lateWorkMessage([waits('7', '2026-12-20T09:00:00Z')], tuesday, atNine)!;
  assert.deepEqual([message.title, message.body, message.route], ['A piece of work waits longer than a day', 'Task 7: 2 days for a review', 'work/7']);
  assert.equal(lateWorkMessage([waits('8', '2026-12-22T08:00:00Z')], tuesday, atNine), null);
  assert.equal(lateWorkMessage([], tuesday, atNine), null);
});

test('whoever chose it is told once every working day for as long as work waits, and nobody else is', async () => {
  let work = [waits('1', '2026-12-17T09:00:00Z')];
  const asked: string[] = [];
  const { notify, person, at } = fixture(async user => { asked.push(user.id); return work; });
  await person('robin', ['late_work']);
  await person('sam', ['review']);
  assert.deepEqual(await at('2026-12-18T08:30:00Z'), []);
  assert.deepEqual(await at('2026-12-18T09:05:00Z'), ['A piece of work waits longer than a day']);
  assert.deepEqual(await at('2026-12-18T15:00:00Z'), [], 'once that day');
  assert.deepEqual(await at('2026-12-20T09:05:00Z'), [], 'not on a Sunday');
  assert.deepEqual(await at('2026-12-21T09:05:00Z'), ['A piece of work waits longer than a day']);
  work = [];
  assert.deepEqual(await at('2026-12-22T09:05:00Z'), [], 'somebody picked it up');
  assert.deepEqual([...new Set(asked)], ['robin']);
  notify.stop();
});

test('a morning on which Ploeg cannot be read is tried again later that day', async () => {
  let down = true;
  const { notify, person, at } = fixture(async () => { if (down) throw new Error('Ploeg is down'); return [waits('1', '2026-12-17T09:00:00Z')]; });
  await person('robin', ['late_work']);
  assert.deepEqual(await at('2026-12-21T09:05:00Z'), []);
  down = false;
  assert.deepEqual(await at('2026-12-21T11:00:00Z'), ['A piece of work waits longer than a day']);
  notify.stop();
});
