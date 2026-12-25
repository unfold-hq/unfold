import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';
import type { PloegEvent } from '../src/ploeg.ts';
import { Notifications } from '../src/notify/service.ts';
import { NtfyChannel, type Transport } from '../src/notify/channels.ts';
import { NotifyStore } from '../src/notify/store.ts';
import { notificationSettings } from '../src/notify/settings.ts';

const env = { UNFOLD_NTFY_TOKEN: 'tk_test' };
const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org', tokenEnv: 'UNFOLD_NTFY_TOKEN' } });

function fixture(closeReason: string, handedOffBy: (id: string) => string[] = () => []) {
  const store = new Store(':memory:');
  const sent: { topic: string; title: string; message: string; click: string }[] = [];
  const transport: Transport = async (_url, _headers, body) => { sent.push(JSON.parse(body.toString())); return { status: 200 }; };
  const events: PloegEvent[] = [];
  const clock = { now: Date.parse('2026-12-25T09:00:00Z') };
  const ploeg = {
    latestEvents: async () => ({ lastCursor: '0' }),
    followEvents: async (after: string) => ({ events: events.filter(entry => BigInt(entry.id) > BigInt(after)), lastCursor: events.at(-1)?.id ?? after, more: false }),
    workItemFacts: async (id: string) => ({ workItem: { id, title: `Ticket ${id}`, team: Number(id) < 100 ? 'delivery' : 'marketing', target: null, provider: 'vikunja', externalId: `T-${id}` }, shifts: [{ id, closeReason, budgetUsd: 0, spentUsd: 0, reservedUsd: 0 }] }) as any,
  };
  const notify = new Notifications(store, { settings, baseUrl: 'https://unfold.example.org', clock: () => clock.now, ploeg, enabled: async () => true, canRead: () => true, handedOffBy: item => handedOffBy(item.id), channels: [new NtfyChannel(new NotifyStore(store), settings.ntfy, transport, env)] });
  const person = async (id: string, triggers: string[]): Promise<string> => {
    const user: User = { id, name: id, role: 'operator' };
    store.addUser({ ...user, passwordHash: 'unused' });
    await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers, quietHours: null }));
    return String(notify.store.targets(id, 'ntfy')[0].address.topic);
  };
  const stops = async (workItemId: string) => {
    events.push({ id: String(events.length + 1), at: new Date(clock.now).toISOString(), actor: 'ploeg', action: 'work_item.needs_human', workItemId, team: 'delivery', detail: {} });
    await notify.tick();
  };
  const heard = (topic: string) => sent.filter(notice => notice.topic === topic).map(notice => [notice.title, notice.message, notice.click]);
  return { notify, person, stops, heard, clock };
}

test('a queue that a spent shared budget stops tells a person twice, not once for every Work Item', async () => {
  const f = fixture('shared_budget_spent');
  const ann = await f.person('ann', ['needs_you']);
  await f.notify.tick();
  for (const id of ['1', '2', '3', '4', '5']) await f.stops(id);
  assert.deepEqual(f.heard(ann), [
    ['A Work Item needs you', 'A shared model budget is spent · #1 Ticket 1 · Team delivery · Vikunja T-1', 'https://unfold.example.org/#work/1'],
    ['More work stopped for the same reason', 'A shared model budget is spent · Team delivery · Now lists it all and can start it again together', 'https://unfold.example.org/#now'],
  ]);
  await f.stops('101');
  assert.equal(f.heard(ann).at(-1)?.[1], 'A shared model budget is spent · #101 Ticket 101 · Team marketing · Vikunja T-101', 'another Team is news');
  f.clock.now += 61 * 60_000;
  await f.stops('6');
  assert.equal(f.heard(ann).length, 4, 'an hour later it is news again');
});

test('whoever handed the work off hears it the same way', async () => {
  const f = fixture('writing_run_killed_repeatedly', id => id === '9' ? [] : ['ann']);
  const ann = await f.person('ann', []);
  await f.notify.tick();
  for (const id of ['1', '2', '3']) await f.stops(id);
  assert.deepEqual(f.heard(ann).map(([title, message]) => [title, message]), [
    ['Work you handed off needs you', 'The cluster kept stopping the agent · #1 Ticket 1 · Vikunja T-1'],
    ['More work you handed off stopped for the same reason', 'The cluster kept stopping the agent · Team delivery · Now lists it all and can start it again together'],
  ]);
});

test('work that stopped on its own account still gets a notice each', async () => {
  const f = fixture('fix_round_cap_reached');
  const ann = await f.person('ann', ['needs_you']);
  await f.notify.tick();
  for (const id of ['1', '2', '3']) await f.stops(id);
  assert.deepEqual(f.heard(ann).map(([, message]) => message), ['#1 Ticket 1 · Team delivery · Vikunja T-1', '#2 Ticket 2 · Team delivery · Vikunja T-2', '#3 Ticket 3 · Team delivery · Vikunja T-3']);
});
