import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';
import type { PloegEvent } from '../src/ploeg.ts';
import { Notifications } from '../src/notify/service.ts';
import type { NotificationChannel } from '../src/notify/channels.ts';
import type { NotificationMessage } from '../src/notify/triggers.ts';
import { CourseAlertStore } from '../src/run-health/alert-store.ts';
import { CorrectionStore } from '../src/corrections/store.ts';

const at = '2026-12-20T09:11:00.000Z';
const run = (id: string, team = 'bronze') => ({ id, workItemId: '42', team, role: 'implementer', round: 1 });
const found = (problem: string) => ({ problem, reason: 'The same command ran 5 times in the last 10 tool calls', since: '2026-12-20T09:07:00.000Z' });

async function fixture() {
  let clock = Date.parse(at);
  let [ploegAway, arrives] = [false, true];
  const store = new Store(':memory:');
  const sent: { to: string; message: NotificationMessage }[] = [];
  const channel: NotificationChannel = { id: 'desk', label: 'Desk', available: () => true, describe: () => ({}), enable: userId => { notify.store.putTarget(userId, 'desk', userId, {}, at, 1); }, send: async (message, target) => { if (!arrives) return { kind: 'failed', reason: 'refused' }; sent.push({ to: target.userId, message }); return { kind: 'delivered' }; } };
  const events: PloegEvent[] = [];
  const notify = new Notifications(store, {
    baseUrl: 'https://unfold.example.org', clock: () => clock, channels: [channel], enabled: async () => true,
    canRead: (user, team) => user.role === 'admin' || team === 'bronze',
    handedOffBy: () => ['ann'],
    ploeg: { latestEvents: async () => ({ lastCursor: '0' }), followEvents: async after => ({ events: events.filter(event => Number(event.id) > Number(after)), lastCursor: events.at(-1)?.id ?? after, more: false }), workItemFacts: async () => { if (ploegAway) throw new Error('Ploeg is away'); return ({ workItem: { title: 'Describe the retry rule', team: 'bronze', target: null, provider: 'clickup', externalId: '86c0abc12', url: '' }, shifts: [] }) as never; } },
  });
  const join = async (id: string, triggers: string[], handedOff = true, quietHours: object | null = null) => {
    const user: User = { id, name: id, role: 'operator' };
    store.addUser({ ...user, passwordHash: 'unused' });
    await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['desk'], triggers, quietHours, handedOff }));
  };
  const alerts = new CourseAlertStore(store);
  const corrections = new CorrectionStore(store);
  const parks = (moment: string) => { events.push({ id: String(events.length + 1), at: moment, actor: 'ploeg', action: 'work_item.needs_human', workItemId: '42', team: 'bronze', detail: {} }); };
  await notify.tick();
  return { notify, alerts, corrections, parks, sent, join, until: (moment: string) => { clock = Date.parse(moment); }, ploegIsAway: (away: boolean) => { ploegAway = away; }, noticesArrive: (arrive: boolean) => { arrives = arrive; } };
}

test('who handed the work off hears that the agent goes off course, and so does who chose it, each once', async () => {
  const f = await fixture();
  await f.join('ann', ['off_course']);
  await f.join('bob', ['off_course']);
  await f.join('cat', ['needs_you']);
  await f.notify.tick();
  f.alerts.raise(run('7'), found('repeat'), at);
  await f.notify.tick();
  await f.notify.tick();
  assert.deepEqual(f.sent.map(({ to, message }) => [to, message.title]).sort(), [['ann', 'Work you handed off goes off course'], ['bob', 'An agent goes off course']]);
  const { message } = f.sent.find(({ to }) => to === 'bob')!;
  assert.deepEqual([message.body, message.route, message.tag], ['Runs the same command again and again · #42 Describe the retry rule · Team bronze · ClickUp #86c0abc12', 'work/42', 'off_course-7']);
});

test('one Run calls once whatever else goes wrong, and once more for a tripwire', async () => {
  const f = await fixture();
  await f.join('ann', []);
  await f.notify.tick();
  f.alerts.raise(run('7'), found('repeat'), at);
  await f.notify.tick();
  f.alerts.raise(run('7'), found('churn'), at);
  await f.notify.tick();
  assert.equal(f.sent.length, 1);
  f.alerts.raise(run('7'), found('tripwire'), at);
  await f.notify.tick();
  f.alerts.end('7-repeat', 'course', at);
  f.alerts.raise(run('7'), found('repeat'), at);
  await f.notify.tick();
  assert.deepEqual(f.sent.map(({ message }) => message.body.split(' · ')[0]), ['Runs the same command again and again', 'Did something an agent should not do']);
});

test('an alert that ended before anybody was told sends nothing, and somebody who turned handed-off notices off hears nothing', async () => {
  const f = await fixture();
  await f.join('ann', [], false);
  await f.join('bob', ['off_course']);
  await f.notify.tick();
  f.alerts.raise(run('7'), found('repeat'), at);
  f.alerts.end('7-repeat', 'course', at);
  await f.notify.tick();
  assert.deepEqual(f.sent, []);
  f.alerts.raise(run('8'), found('repeat'), at);
  await f.notify.tick();
  assert.deepEqual(f.sent.map(({ to }) => to), ['bob']);
});

test('after quiet hours a person hears only of the agents that are still off course', async () => {
  const f = await fixture();
  await f.join('bob', ['off_course'], true, { start: '09:00', end: '10:00', timeZone: 'UTC' });
  await f.notify.tick();
  f.alerts.raise(run('7'), found('repeat'), at);
  f.alerts.raise(run('8'), found('churn'), at);
  await f.notify.tick();
  assert.equal(f.sent.length, 0, 'nothing goes out during quiet hours');
  f.alerts.end('7-repeat', 'run', at);
  f.until('2026-12-20T10:01:00.000Z');
  await f.notify.tick();
  assert.deepEqual(f.sent.map(({ message }) => message.tag), ['off_course-8']);
});

test('a notice waits for a Ploeg that is away, and is still sent once', async () => {
  const f = await fixture();
  await f.join('bob', ['off_course']);
  await f.notify.tick();
  f.alerts.raise(run('7'), found('repeat'), at);
  f.ploegIsAway(true);
  await f.notify.tick();
  await f.notify.tick();
  assert.equal(f.sent.length, 0);
  f.alerts.raise(run('8'), found('churn'), at);
  f.ploegIsAway(false);
  await f.notify.tick();
  await f.notify.tick();
  assert.deepEqual(f.sent.map(({ message }) => message.tag), ['off_course-7', 'off_course-8']);
});

test('who was told is counted per Run: a notice in quiet hours waits, and one that never arrives told nobody', async () => {
  const f = await fixture();
  const told = () => f.notify.store.toldOffCourse(at);
  f.alerts.raise(run('6'), found('repeat'), at);
  await f.notify.tick();
  assert.deepEqual([...told()], [], 'nobody asked for it');
  await f.join('ann', []);
  await f.join('bob', ['off_course']);
  await f.join('cat', ['off_course'], true, { start: '09:00', end: '10:00', timeZone: 'UTC' });
  f.alerts.raise(run('7'), found('repeat'), at);
  await f.notify.tick();
  f.alerts.raise(run('7'), found('tripwire'), at);
  await f.notify.tick();
  assert.deepEqual([...told()], [['7', { now: 2, later: 1, missed: 0 }]]);
  f.noticesArrive(false);
  f.alerts.raise(run('8', 'silver'), found('repeat'), at);
  f.alerts.raise(run('9'), found('repeat'), at);
  await f.notify.tick();
  assert.deepEqual(told().get('9'), { now: 0, later: 1, missed: 2 });
  assert.deepEqual([...f.notify.store.toldOffCourse('2026-12-20T09:12:00.000Z')], []);
});

const correction = { workItemId: '42', team: 'bronze', shiftId: '3', runId: '7', userId: 'ann', note: 'Leave the login page alone', requestedAt: at };

test('work that stops only to go on with a correction calls nobody, and work that stops later does', async () => {
  const f = await fixture();
  await f.join('ann', []);
  await f.join('bob', ['needs_you']);
  await f.notify.tick();
  const { id } = f.corrections.add(correction);
  f.until('2026-12-20T09:12:10.000Z');
  f.parks('2026-12-20T09:12:00.000Z');
  await f.notify.tick();
  f.corrections.sent(id, 2, '2026-12-20T09:12:12.000Z');
  await f.notify.tick();
  assert.deepEqual(f.sent, []);
  f.until('2026-12-20T09:30:10.000Z');
  f.parks('2026-12-20T09:30:00.000Z');
  await f.notify.tick();
  assert.deepEqual(f.sent.map(({ to }) => to).sort(), ['ann', 'bob']);
});

test('whoever corrected an agent hears it once when the words did not arrive, and nobody else does', async () => {
  const f = await fixture();
  await f.join('ann', ['needs_you']);
  await f.join('bob', ['needs_you']);
  await f.notify.tick();
  const { id } = f.corrections.add(correction);
  f.corrections.failed(id, 'The agent did not stop within half an hour.', '2026-12-20T09:41:00.000Z');
  f.until('2026-12-20T09:41:05.000Z');
  await f.notify.tick();
  await f.notify.tick();
  assert.deepEqual(f.sent.map(({ to, message }) => [to, message.title, message.route]), [['ann', 'Your correction did not reach the agent', 'work/42']]);
  assert.doesNotMatch(JSON.stringify(f.sent), /login page/, 'the words stay in Unfold');
});
