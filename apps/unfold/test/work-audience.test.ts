import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';
import { Notifications, type NotifyPloeg } from '../src/notify/service.ts';
import { NtfyChannel } from '../src/notify/channels.ts';
import { NotifyStore } from '../src/notify/store.ts';
import { notificationSettings } from '../src/notify/settings.ts';

const at = '2026-12-25T05:00:00.000Z';
const everybody = () => true;

function fixture({ demo = false, off = [] }: { demo?: boolean; off?: string[] } = {}) {
  const store = new Store(':memory:');
  const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org' } });
  const channel = new NtfyChannel(new NotifyStore(store), settings.ntfy, async () => ({ status: 200 }), {});
  const notify = new Notifications(store, { settings, demo, baseUrl: 'https://unfold.example.org', clock: () => Date.parse(at), enabled: async user => !off.includes(user.id), canRead: () => true, ploeg: {} as NotifyPloeg, channels: [channel] });
  const person = (id: string, name: string): User => { const entry: User = { id, name, role: 'operator' }; store.addUser({ ...entry, passwordHash: 'unused' }); return entry; };
  const choose = async (user: User, triggers: string[]) => assert.equal((await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers }))).status, 200);
  const unsubscribe = (user: User) => { const kept = new NotifyStore(store); for (const target of kept.targets(user.id, 'ntfy')) kept.deleteTarget(target.id); };
  return { notify, person, choose, unsubscribe };
}

test('without a choice nobody hears that work waits, and the reader learns that they can', async () => {
  const { notify, person } = fixture();
  assert.deepEqual(await notify.workAudience(person('robin', 'Robin'), [everybody]), { you: false, others: [], untold: ['question', 'needs_you', 'review'], possible: true });
});

test('names who hears it, the reader apart, and the moments nobody chose', async () => {
  const { notify, person, choose } = fixture();
  const [robin, sam, alex] = [person('robin', 'Robin'), person('sam', 'Sam'), person('alex', 'Alex')];
  await choose(robin, ['question']);
  await choose(sam, ['question', 'needs_you']);
  await choose(alex, ['week']);
  assert.deepEqual(await notify.workAudience(robin, [everybody]), { you: true, others: ['Sam'], untold: ['review'], possible: true });
  assert.deepEqual(await notify.workAudience(alex, [everybody]), { you: false, others: ['Robin', 'Sam'], untold: ['review'], possible: true });
});

test('a choice without a channel that works reaches nobody', async () => {
  const { notify, person, choose, unsubscribe } = fixture();
  const sam = person('sam', 'Sam');
  await choose(sam, ['question', 'needs_you', 'review']);
  assert.deepEqual((await notify.workAudience(sam, [everybody]))?.untold, []);
  unsubscribe(sam);
  assert.deepEqual(await notify.workAudience(sam, [everybody]), { you: false, others: [], untold: ['question', 'needs_you', 'review'], possible: true });
});

test('work of a Team that none of those people can see counts as told to nobody', async () => {
  const { notify, person, choose } = fixture();
  const [robin, sam] = [person('robin', 'Robin'), person('sam', 'Sam')];
  await choose(sam, ['question', 'needs_you', 'review']);
  const only = (id: string) => (user: User) => user.id === id;
  assert.deepEqual(await notify.workAudience(robin, [only('sam')]), { you: false, others: ['Sam'], untold: [], possible: true });
  assert.deepEqual(await notify.workAudience(robin, [only('robin')]), { you: false, others: [], untold: ['question', 'needs_you', 'review'], possible: true });
  assert.deepEqual(await notify.workAudience(robin, [only('sam'), only('robin')]), { you: false, others: ['Sam'], untold: ['question', 'needs_you', 'review'], possible: true });
});

test('says nothing in the demo, without a Team, and to somebody without notifications', async () => {
  const demo = fixture({ demo: true });
  assert.equal(await demo.notify.workAudience(demo.person('robin', 'Robin'), [everybody]), undefined);
  const { notify, person } = fixture({ off: ['sam'] });
  assert.equal(await notify.workAudience(person('robin', 'Robin'), []), undefined);
  assert.equal(await notify.workAudience(person('sam', 'Sam'), [everybody]), undefined);
});
