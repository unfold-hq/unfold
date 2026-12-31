import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Notifications } from '../src/notify/service.ts';
import { notificationSettings } from '../src/notify/settings.ts';
import { NotifyStore } from '../src/notify/store.ts';
import { NtfyChannel } from '../src/notify/channels.ts';
import { weekDue, weekMessage, type WeekReading } from '../src/notify/week.ts';
import { interrupting } from '../src/notify/triggers.ts';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';

const reading = (extra: Partial<WeekReading> = {}): WeekReading => ({ merged: 7, undone: 0, more: false, pace: { workItems: 7, agentSeconds: 740, personSeconds: 18_300 }, ownWork: { merged: 0, working: 0 }, awaitingReview: 8, needsHuman: 3, stopped: 0, ...extra });
const monday = '2026-12-21';
const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org', tokenEnv: 'UNFOLD_NTFY_TOKEN' } });
const env = { UNFOLD_NTFY_TOKEN: 'tk_test' };

function fixture(week: (user: User) => Promise<WeekReading>, start: string) {
  const store = new Store(':memory:');
  const clock = { now: Date.parse(start) };
  const sent: { to: string; title: string; message: string; priority: number; click: string }[] = [];
  const notify = new Notifications(store, {
    settings, baseUrl: 'https://unfold.example.org', clock: () => clock.now, canRead: () => true, week,
    channels: [new NtfyChannel(new NotifyStore(store), settings.ntfy, async (_url, _headers, body) => { const notice = JSON.parse(body.toString()); sent.push({ to: notice.topic, title: notice.title, message: notice.message, priority: notice.priority, click: notice.click }); return { status: 200 }; }, env)],
  });
  const person = async (id: string, triggers: string[], timeZone?: string) => {
    const user: User = { id, name: id, role: 'viewer' };
    store.addUser({ ...user, passwordHash: 'unused' });
    await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers, quietHours: timeZone ? { start: '22:00', end: '07:00', timeZone } : null }));
    return user;
  };
  const at = async (moment: string) => { clock.now = Date.parse(moment); await notify.tick(); return sent.splice(0); };
  return { notify, person, at, sent };
}

test('the week tells what people finished themselves, and does not count what they work on as waiting', () => {
  const said = (extra: Partial<WeekReading>) => { const message = weekMessage(reading(extra), monday); return message && `${message.title}. ${message.body}`; };
  assert.match(said({ ownWork: { merged: 2, working: 1 } })!, /^7 pieces of work were merged in the past week\..*People finished 2 more themselves\..*2 for an answer or a decision/);
  const onlyPeople = { merged: 0, awaitingReview: 0, needsHuman: 1, pace: { workItems: 0, agentSeconds: null, personSeconds: null } };
  assert.match(said({ ...onlyPeople, ownWork: { merged: 1, working: 1 } })!, /^1 piece of work was merged in the past week\. People finished 1 themselves\./);
});

test('it is time from eight on Monday morning in the time zone of the person, and on no other day', () => {
  assert.equal(weekDue(Date.parse('2026-12-21T06:59:00Z'), 'Europe/Amsterdam'), null);
  assert.equal(weekDue(Date.parse('2026-12-21T07:00:00Z'), 'Europe/Amsterdam'), monday);
  assert.equal(weekDue(Date.parse('2026-12-21T22:59:00Z'), 'Europe/Amsterdam'), monday);
  assert.equal(weekDue(Date.parse('2026-12-22T10:00:00Z'), 'Europe/Amsterdam'), null);
  assert.equal(weekDue(Date.parse('2026-12-21T07:00:00Z'), 'America/New_York'), null, 'it is still night there');
});

test('the summary says what was merged, who kept it waiting and what waits now, and names no amount', () => {
  const message = weekMessage(reading(), monday, 'https://unfold.example.org')!;
  assert.deepEqual([message.title, message.body, message.url], ['7 pieces of work were merged in the past week', 'Typically agents worked 12 min on one and it waited 5 h 5 min for a person. Waiting now: 8 for a review and 3 for an answer or a decision.', 'https://unfold.example.org/#insights']);
  assert.equal(interrupting(message), false);
  assert.doesNotMatch(`${message.title}${message.body}`, /US\$|\$|€/);
  assert.equal(weekMessage(reading({ merged: 1, pace: { workItems: 1, agentSeconds: 600, personSeconds: 20 }, awaitingReview: 0, needsHuman: 0 }), monday)!.body, 'Agents worked 10 min on it and it hardly waited for a person. Nothing waits for a person now.');
  assert.equal(weekMessage(reading({ more: true }), monday)!.title, 'At least 7 pieces of work were merged in the past week');
});

test('the summary says when part of what was merged was undone later', () => {
  assert.match(weekMessage(reading({ undone: 2 }), monday)!.body, /^2 of them were undone later\. Typically/);
  assert.match(weekMessage(reading({ merged: 1, undone: 1 }), monday)!.body, /^It was undone later\./);
});

test('a week without a merge still says what waits, and a week without anything says nothing', () => {
  const none = { merged: 0, pace: { workItems: 0, agentSeconds: null, personSeconds: null } };
  const message = weekMessage(reading({ ...none, needsHuman: 0 }), monday)!;
  assert.deepEqual([message.title, message.body], ['Nothing was merged in the past week', 'Waiting now: 8 for a review.']);
  assert.equal(weekMessage(reading({ ...none, awaitingReview: 0, needsHuman: 0 }), monday), null);
  assert.equal(weekMessage(reading({ ...none, awaitingReview: 0, needsHuman: 0, stopped: 2 }), monday)!.body, 'Waiting now: 2 because agents kept failing.');
  assert.equal(weekMessage(reading({ ...none, stopped: 2 }), monday)!.body, 'Waiting now: 8 for a review, 3 for an answer or a decision and 2 because agents kept failing.');
});

test('whoever chose it gets one summary per Monday of what they may read, and nobody else does', async () => {
  const asked: string[] = [];
  const f = fixture(async user => { asked.push(user.id); return reading({ merged: user.id === 'ann' ? 7 : 2 }); }, '2026-12-20T12:00:00Z');
  await f.person('ann', ['week'], 'Europe/Amsterdam');
  await f.person('bob', ['week'], 'America/New_York');
  await f.person('vera', ['review']);
  assert.deepEqual(await f.at('2026-12-21T06:30:00Z'), []);
  const first = await f.at('2026-12-21T07:05:00Z');
  assert.deepEqual(first.map(notice => [notice.title, notice.priority, notice.click]), [['7 pieces of work were merged in the past week', 3, 'https://unfold.example.org/#insights']]);
  assert.deepEqual((await f.at('2026-12-21T13:05:00Z')).map(notice => notice.title), ['2 pieces of work were merged in the past week']);
  assert.deepEqual(await f.at('2026-12-21T15:00:00Z'), []);
  assert.deepEqual(asked, ['ann', 'bob'], 'the figures are read once per person');
  assert.equal((await f.at('2026-12-28T14:00:00Z')).length, 2, 'the next Monday brings the next one');
});

test('a summary that cannot be read is tried again the same Monday and not on Tuesday', async t => {
  t.mock.method(console, 'error', () => {});
  let down = true;
  const f = fixture(async () => { if (down) throw new Error('Ploeg did not answer'); return reading(); }, '2026-12-20T12:00:00Z');
  await f.person('ann', ['week'], 'Europe/Amsterdam');
  assert.deepEqual(await f.at('2026-12-21T08:00:00Z'), []);
  down = false;
  assert.equal((await f.at('2026-12-21T08:05:00Z')).length, 1);
  down = true;
  assert.deepEqual(await f.at('2026-12-28T08:00:00Z'), []);
  down = false;
  assert.deepEqual(await f.at('2026-12-29T08:00:00Z'), []);
});
