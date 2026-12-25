import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';
import { silentChannels, silentForAll } from '../src/notify/arrival.ts';
import { NtfyChannel, type NotificationChannel, type SendOutcome } from '../src/notify/channels.ts';
import { readPlatform } from '../src/notify/platform.ts';
import { Notifications } from '../src/notify/service.ts';
import { notificationSettings } from '../src/notify/settings.ts';
import { NotifyStore, type UntoldNotice } from '../src/notify/store.ts';
import { whyNotSent } from '../public/core/notice-trouble.js';
import { ownSilenceMarkup, silenceFrom, silentNoticesMarkup } from '../public/core/silent-notices.js';
import { alertsMarkup } from '../public/views/status.js';

const minute = 60_000;
const start = Date.parse('2026-12-25T01:00:00.000Z');
const down: SendOutcome = { kind: 'retry', reason: 'ECONNREFUSED' };
const works: SendOutcome = { kind: 'delivered' };

function fixture({ demo = false } = {}) {
  const store = new Store(':memory:');
  const clock = { now: start };
  const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org' } });
  const stored = new NotifyStore(store);
  const answers: Record<string, SendOutcome | ((title: string, userId: string) => SendOutcome)> = { ntfy: works, pager: works };
  const sent: string[] = [];
  const channel = (id: string, label: string): NotificationChannel => {
    const ntfy = new NtfyChannel(stored, settings.ntfy, async () => ({ status: 200 }), {});
    return Object.assign(Object.create(ntfy) as NotificationChannel, {
      id, label,
      enable: (userId: string, at: string) => { stored.putTarget(userId, id, id, { topic: `${id}-${userId}` }, at, 1); },
      send: async (message: { title: string }, target: { userId: string }) => {
        const answer = answers[id];
        const outcome = typeof answer === 'function' ? answer(message.title, target.userId) : answer;
        if (outcome.kind === 'delivered') sent.push(`${id} ${target.userId}: ${message.title}`);
        return outcome;
      },
    });
  };
  const notify: Notifications = new Notifications(store, {
    settings, demo, baseUrl: 'https://unfold.example.org', clock: () => clock.now, enabled: async () => true, canRead: () => true,
    platform: async () => readPlatform({ checks: [] }, [], { gateway: false, notices: notify.standing() }),
    channels: [channel('ntfy', 'ntfy'), channel('pager', 'Pager')],
  });
  const person = (id: string, role: User['role'] = 'operator'): User => { const entry = { id, name: id, role }; store.addUser({ ...entry, passwordHash: 'unused' }); return entry; };
  const choose = async (user: User, channels: string[], triggers = user.role === 'admin' ? ['platform'] : ['needs_you']) => { assert.equal((await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels, triggers, quietHours: null }))).status, 200); return user; };
  const tryOut = async (user: User) => { await notify.route(user, 'POST', '/api/me/notifications/test', async () => ({})); };
  const pass = async (minutes: number) => { for (let passed = 0; passed < minutes; passed++) { clock.now += minute; await notify.tick(); } };
  return { notify, stored, answers, sent, clock, person, choose, tryOut, pass };
}

const untold = (extra: Partial<UntoldNotice> = {}): UntoldNotice => ({ channel: 'ntfy', userId: 'robin', state: 'pending', attempts: 2, createdAt: '2026-12-25T01:00:00.000Z', triedAt: '2026-12-25T01:01:00.000Z', reason: 'ECONNREFUSED', ...extra });

test('a channel is silent from the first notice that did not arrive, and one failed try is not enough', () => {
  assert.deepEqual(silentChannels([untold({ attempts: 1 })]), []);
  assert.deepEqual(silentChannels([
    untold(), untold({ userId: 'sam', createdAt: '2026-12-25T01:05:00.000Z', triedAt: '2026-12-25T01:06:00.000Z', state: 'dead', reason: 'http_503' }), untold({ channel: 'slack', attempts: 1 }),
  ]), [{ channel: 'ntfy', since: '2026-12-25T01:00:00.000Z', people: 2, waiting: 1, lost: 1, reason: 'http_503' }]);
});

test('an address that was refused is one person’s own fault, unless it happens to several', () => {
  const [one] = silentChannels([untold({ state: 'dead', reason: 'http_404' })]);
  assert.equal(silentForAll(one), false);
  assert.equal(silentForAll({ ...one, people: 2 }), true);
  assert.equal(silentForAll({ ...one, reason: 'ETIMEDOUT' }), true);
});

test('a person learns that their notices do not arrive, and no longer once one does', async () => {
  const { notify, answers, clock, person, choose, tryOut, pass } = fixture();
  const robin = await choose(person('robin'), ['ntfy']);
  assert.equal(await notify.silence(robin), undefined);
  answers.ntfy = down;
  const since = new Date(clock.now).toISOString();
  await tryOut(robin);
  await pass(1);
  assert.equal(await notify.silence(robin), undefined, 'the second try follows within a minute');
  assert.deepEqual(await notify.reachedOn('robin'), ['ntfy']);
  await pass(1);
  assert.deepEqual(await notify.silence(robin), { all: true, another: true, channels: [{ id: 'ntfy', label: 'ntfy', reason: 'ECONNREFUSED', since, waiting: 1, lost: 0, everybody: true }] });
  assert.deepEqual(await notify.reachedOn('robin'), [], 'nobody counts as told through a channel that carries nothing');
  await choose(person('sam'), ['ntfy']);
  assert.equal(notify.standing().silent[0].people, 2, 'everybody who chose the channel counts on it, also before a notice for them fails');
  const page = await notify.route(robin, 'GET', '/api/me/notifications', async () => ({}));
  assert.equal((page.body as { silence: { all: boolean } }).silence.all, true);
  answers.ntfy = works;
  await pass(3);
  assert.equal(await notify.silence(robin), undefined);
  assert.deepEqual(await notify.reachedOn('robin'), ['ntfy']);
});

test('what failed goes out at once when the same address works again', async () => {
  const { answers, sent, person, choose, tryOut, pass, clock } = fixture();
  const robin = await choose(person('robin'), ['ntfy']);
  answers.ntfy = down;
  await tryOut(robin);
  await pass(20);
  answers.ntfy = works;
  clock.now += 1000;
  await tryOut(robin);
  await pass(2);
  assert.equal(sent.length, 2, 'the first notice does not wait for the rest of its thirty minutes');
});

test('a channel that lost its phone or browser, or that the installation dropped, is named too', async () => {
  const { notify, stored, person, choose } = fixture();
  const robin = await choose(person('robin'), ['ntfy', 'pager']);
  stored.forgetTargets('ntfy');
  assert.deepEqual(await notify.silence(robin), { all: false, another: true, channels: [{ id: 'ntfy', label: 'ntfy', since: null, waiting: 0, lost: 0, reason: 'no_target', everybody: false }] });
  stored.setPreferences('robin', { ...stored.preferences('robin'), channels: ['carrier'] }, new Date(start).toISOString());
  assert.deepEqual(await notify.silence(robin), { all: true, another: true, channels: [{ id: 'carrier', label: 'carrier', since: null, waiting: 0, lost: 0, reason: 'channel_off', everybody: true }] });
});

test('nobody who asked for no notices is told, and the demo tells nobody', async () => {
  const { notify, person } = fixture();
  assert.equal(await notify.silence(person('sam')), undefined);
  const demo = fixture({ demo: true });
  assert.equal(await demo.notify.silence(await demo.choose(demo.person('robin'), ['ntfy'])), undefined);
});

test('an administrator hears on another channel that a channel is silent, and that it works again', async () => {
  const { notify, answers, sent, person, choose, tryOut, pass } = fixture();
  const ada = await choose(person('ada', 'admin'), ['ntfy', 'pager']);
  const robin = await choose(person('robin'), ['ntfy']);
  answers.ntfy = down;
  await tryOut(robin);
  await pass(8);
  assert.deepEqual(sent.splice(0), ['pager ada: Notices through ntfy do not arrive']);
  assert.equal((await notify.platformAudience(ada))?.you, true, 'the pager still reaches them');
  answers.ntfy = works;
  await pass(40);
  assert.deepEqual(sent.filter(entry => entry.includes('again')), ['pager ada: Notices through ntfy arrive again']);
  assert.ok(!sent.some(entry => entry.startsWith('ntfy ada')), 'the silent channel is not used to tell about itself');
});

test('with no other channel left nobody counts as told, and the problem opens no notice for later', async () => {
  const { notify, stored, answers, person, choose, tryOut, pass } = fixture();
  const ada = await choose(person('ada', 'admin'), ['ntfy']);
  answers.ntfy = down;
  await tryOut(ada);
  await pass(10);
  assert.deepEqual(await notify.platformAudience(ada), { told: 0, you: false, possible: true });
  assert.deepEqual(stored.recent('ada', 20).map(entry => entry.message.trigger), ['test']);
});

test('one person whose own address is refused is no news to administrators', async () => {
  const { notify, answers, sent, person, choose, tryOut, pass } = fixture();
  await choose(person('ada', 'admin'), ['pager']);
  const robin = await choose(person('robin'), ['ntfy']);
  answers.ntfy = { kind: 'failed', reason: 'http_403' };
  await tryOut(robin);
  await pass(8);
  assert.deepEqual(sent, []);
  assert.deepEqual(notify.standing().silent, []);
  assert.equal((await notify.silence(robin))?.channels[0].everybody, false);
});

const silent = { channel: 'ntfy', label: 'ntfy', since: '2026-12-25T01:00:00.000Z', people: 3, waiting: 4, lost: 1, reason: 'ECONNREFUSED' };
const own = { all: true, another: true, channels: [{ id: 'ntfy', label: 'ntfy', reason: 'ECONNREFUSED', since: silent.since, waiting: 1, lost: 0, everybody: true }] };
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('Now and Status say it once: to an administrator per channel, to a person about their own', () => {
  const forAdministrator = silentNoticesMarkup(silenceFrom({ ownSilence: own, silentChannels: [silent] }));
  assert.equal(forAdministrator.match(/class="callout"/g)?.length, 1);
  assert.match(text(forAdministrator), /Notices through ntfy do not arrive Nothing has arrived since .*: Unfold cannot reach it\. Check that it runs and that Unfold can connect to it\. You count on it, and so do 2 others\. 4 notices wait and go out once it works\. 1 notice was given up\./);
  const forPerson = silentNoticesMarkup(silenceFrom({ ownSilence: own }));
  assert.match(text(forPerson), /Your notices do not arrive ntfy: Unfold cannot reach it, since .*1 notice waits and goes out once it works\. Ask an administrator to look at it, or choose another channel\. Until then only Unfold itself shows what waits for you\./);
  assert.match(forPerson, /href="#settings\/notifications"/);
  assert.equal(silentNoticesMarkup(silenceFrom({ silentChannels: [] })), '');
  assert.equal(silentNoticesMarkup(null), '');
});

test('while another channel reaches a person, only the Notifications page says that one does not', () => {
  const partly = { all: false, another: false, channels: [{ ...own.channels[0], reason: 'no_target', since: null, waiting: 0, everybody: false }] };
  assert.equal(silentNoticesMarkup(silenceFrom({ ownSilence: partly })), '');
  assert.match(text(ownSilenceMarkup(partly, { partly: true })), /Some of your notices do not arrive ntfy: nothing of yours is connected to it\. Connect it again\. Open notifications$/);
  assert.match(text(ownSilenceMarkup(own, { repairs: true })), /Check that it runs and that Unfold can connect to it, or choose another channel\./);
});

test('Status does not advise to turn on notifications whose channel is silent', () => {
  const alerts = { told: 0, you: false, possible: true };
  assert.match(alertsMarkup({ alerts }), /Nobody is told when agents stop/);
  assert.equal(alertsMarkup({ alerts, ownSilence: own }), '');
});

test('why a notice did not arrive reads as a sentence', () => {
  assert.equal(whyNotSent('http_502'), 'it answers with an error');
  assert.equal(whyNotSent('http_413'), 'it answers with HTTP 413');
  assert.equal(whyNotSent('slack_token_revoked'), 'it refuses Unfold');
  assert.equal(whyNotSent('slack_msg_too_long'), 'it answers msg_too_long');
  assert.equal(whyNotSent('CERT_HAS_EXPIRED'), 'Unfold does not trust its certificate');
});
