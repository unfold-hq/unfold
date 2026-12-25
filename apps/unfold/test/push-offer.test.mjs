import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { acceptedPreferences, followingPreferences, momentsFor, offeredTriggers, phoneQuery, phoneSized, proposedTriggers, pushOffer, pushOfferMarkup, reportOfferMarkup } from '../public/core/push-offer.js';
import { createPrefs } from '../public/core/prefs.js';
import { ntfyAppLink, recentNotices, subscribedPreferences } from '../public/views/notifications.js';

const view = (extra = {}) => ({
  enabled: true, demo: false,
  preferences: { channels: [], triggers: [], quietHours: null },
  channels: [{ id: 'ntfy', available: true }, { id: 'web-push', available: true, publicKey: 'BKey' }],
  ...extra,
});
const offered = (extra = {}) => pushOffer({ phone: true, answered: false, data: view(), pushReady: true, permission: 'default', ...extra });

test('a phone that chose no channel is offered Web Push in place', () => {
  assert.equal(offered(), 'push');
  assert.equal(offered({ permission: undefined }), 'push');
});

test('nothing is offered off a phone, once answered, in the demo, with the flag off, after a channel is chosen or when the browser refused', () => {
  assert.equal(offered({ phone: false }), null);
  assert.equal(offered({ answered: true }), null);
  assert.equal(offered({ data: view({ demo: true }) }), null);
  assert.equal(offered({ data: { enabled: false, demo: false } }), null);
  assert.equal(offered({ data: null }), null);
  assert.equal(offered({ data: view({ preferences: { channels: ['ntfy'], triggers: [] } }) }), null);
  assert.equal(offered({ permission: 'denied' }), null);
  assert.equal(offered({ data: view({ channels: [{ id: 'ntfy', available: false }, { id: 'web-push', available: false }] }) }), null, 'no channel is configured on this server');
});

test('a phone that cannot subscribe here is sent to the Notifications page instead', () => {
  assert.equal(offered({ pushReady: false }), 'settings');
  assert.equal(offered({ data: view({ channels: [{ id: 'ntfy', available: true }, { id: 'web-push', available: false }] }) }), 'settings');
});

test('accepting adds Web Push and the moments that need the person, and keeps what they chose before', () => {
  assert.deepEqual(offeredTriggers, ['needs_you', 'question', 'off_course', 'review']);
  assert.deepEqual(acceptedPreferences({ channels: [], triggers: [], quietHours: null }), { channels: ['web-push'], triggers: ['needs_you', 'question', 'off_course', 'review'], handedOff: true, reports: true, quietHours: null });
  const quiet = { start: '22:00', end: '07:00', timeZone: 'Europe/Amsterdam' };
  assert.deepEqual(acceptedPreferences({ channels: ['ntfy'], triggers: ['budget', 'review'], handedOff: false, reports: false, quietHours: quiet }), { channels: ['ntfy', 'web-push'], triggers: ['budget', 'review', 'needs_you', 'question', 'off_course'], handedOff: false, reports: false, quietHours: quiet });
  assert.deepEqual(followingPreferences({ channels: [], triggers: [], quietHours: null }), { channels: ['web-push'], triggers: [], handedOff: true, reports: true, quietHours: null }, 'who only follows a report chooses no other moment');
});

test('the offer says what it sends in plain words, with a clear Not now and no dialog', () => {
  const markup = pushOfferMarkup('push');
  assert.match(markup, /work needs you or asks you a question/);
  assert.match(markup, /ready for your review/);
  assert.match(markup, /data-action="now-push-accept"/);
  assert.match(markup, />Turn on</);
  assert.match(markup, /data-action="now-push-dismiss"/);
  assert.match(markup, />Not now</);
  assert.doesNotMatch(markup, /<dialog/);
  assert.match(pushOfferMarkup('settings'), /data-action="now-push-settings"/);
  assert.equal(pushOfferMarkup(null), '');
});

test('the offer appears only on the phone layout, and a matchMedia that throws reads as not a phone', () => {
  assert.equal(phoneQuery, '(max-width: 719.98px)');
  assert.equal(phoneSized({ matchMedia: query => ({ matches: query === phoneQuery }) }), true);
  assert.equal(phoneSized({ matchMedia: () => ({ matches: false }) }), false);
  assert.equal(phoneSized({}), false);
  assert.equal(phoneSized({ matchMedia: () => { throw new Error('no'); } }), false);
});

test('the Notifications page proposes the same moments until the person chose something', () => {
  assert.deepEqual(proposedTriggers(), offeredTriggers);
  assert.deepEqual(proposedTriggers({ channels: [], triggers: [] }), ['needs_you', 'question', 'off_course', 'review']);
  assert.deepEqual(proposedTriggers({ channels: ['ntfy'], triggers: [] }), [], 'a person who saved a channel without a moment keeps that choice');
  assert.deepEqual(proposedTriggers({ channels: [], triggers: ['budget'] }), ['budget']);
  assert.deepEqual(proposedTriggers({ channels: ['ntfy'], triggers: ['review'] }), ['review']);
  assert.deepEqual(proposedTriggers({}, [{ id: 'review' }, { id: 'report', administrators: true }]), ['needs_you', 'question', 'off_course', 'review', 'report'], 'an administrator also hears who is stuck');
});

test('the Notifications page says that a task assigned in the tracker is not a hand-off it follows', async () => {
  const page = await readFile(new URL('../public/views/notifications.js', import.meta.url), 'utf8');
  assert.match(page, /not a task you assign in the tracker itself/);
});

test('Recent shows each notice with its Work Item, a link to it and what became of it', () => {
  const notice = (extra = {}) => ({ id: 1, title: 'A pull request is ready for review', body: '#7 Show <b>VAT</b> · Team web', route: 'work/7', channel: 'ntfy', state: 'delivered', createdAt: '2026-10-30T12:00:00Z', nextAt: '2026-10-31T07:00:00Z', lastError: '', ...extra });
  const sent = recentNotices([notice()]);
  assert.match(sent, /<th scope="col">Notice<\/th>/);
  assert.match(sent, /A pull request is ready for review<br><a class="meta" href="#work\/7">#7 Show &lt;b&gt;VAT&lt;\/b&gt; · Team web<\/a>/);
  assert.match(sent, /Sent/);
  assert.doesNotMatch(sent, /until/);
  assert.match(recentNotices([notice({ state: 'pending' })]), /Waiting.*until <time/);
  assert.match(recentNotices([notice({ state: 'dropped', lastError: 'moved_on' })]), /Not sent.*Handled before it was sent/);
  assert.match(recentNotices([notice({ state: 'dead', lastError: 'http_403' })]), /Gave up.*http_403/);
  assert.match(recentNotices([]), /Nothing sent yet/);
});

test('the ntfy link opens the Android app on the person\'s own topic and server', () => {
  assert.equal(ntfyAppLink('https://ntfy.example.org/unfold-abc'), 'ntfy://ntfy.example.org/unfold-abc?display=Unfold');
  assert.equal(ntfyAppLink('http://ntfy.internal:8080/unfold-abc'), 'ntfy://ntfy.internal:8080/unfold-abc?display=Unfold&secure=false');
  assert.equal(ntfyAppLink('javascript:alert(1)'), null);
  assert.equal(ntfyAppLink(null), null);
});

test('the answer to the offer is remembered in this browser and refuses anything but accepted or declined', () => {
  const saved = new Map();
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  const first = createPrefs(() => storage);
  assert.equal(first.get('pushOffer'), null);
  assert.equal(first.set('pushOffer', 'later'), false);
  assert.equal(first.set('pushOffer', 'declined'), true);
  assert.equal(createPrefs(() => storage).get('pushOffer'), 'declined');
});

test('Now asks for the browser permission only from the Turn on tap, never on load', async () => {
  const now = await readFile(new URL('../public/views/now.js', import.meta.url), 'utf8');
  const push = await readFile(new URL('../public/core/push-offer.js', import.meta.url), 'utf8');
  assert.doesNotMatch(push, /requestPermission|showModal|confirm\(|alert\(/);
  assert.doesNotMatch(now, /requestPermission/);
  const accept = /async function acceptOffer\(\) \{[\s\S]*?\n\}/.exec(now)?.[0] ?? '';
  assert.match(accept, /subscribeBrowser\(/, 'the permission prompt comes from subscribeBrowser, called by the Turn on action');
  const load = /async function loadOffer\(\) \{[\s\S]*?\n\}/.exec(now)?.[0] ?? '';
  assert.doesNotMatch(load, /subscribeBrowser|Notification/);
});

test('whoever follows a report is offered a message about it, and nothing when there is no way to send one', () => {
  assert.match(reportOfferMarkup('push'), /when your report is answered or done.*data-action="report-tell".*Tell me here/s);
  assert.match(reportOfferMarkup('settings'), /data-action="report-tell-settings".*Choose how/s);
  assert.match(reportOfferMarkup('settings', { refused: true }), /This browser cannot get messages now.*Choose how/s);
  assert.equal(reportOfferMarkup(null), '');
});

test('an administrator is offered the moment agents stop starting, and nobody else sees it', () => {
  const administrators = [{ id: 'needs_you' }, { id: 'platform', administrators: true }];
  assert.deepEqual(momentsFor(administrators), ['needs_you', 'question', 'off_course', 'review', 'platform']);
  assert.deepEqual(momentsFor([{ id: 'needs_you' }]), offeredTriggers);
  assert.deepEqual(acceptedPreferences({ channels: [], triggers: [] }, administrators).triggers, ['needs_you', 'question', 'off_course', 'review', 'platform']);
  assert.match(pushOfferMarkup('push', { administrator: true }), /As an administrator you also hear when agents stop starting, a connection breaks or somebody is stuck and reported it/);
  assert.doesNotMatch(pushOfferMarkup('push'), /administrator/);
});

test('subscribing a browser turns Web Push on, with the moments the page showed ticked, and keeps what was chosen', () => {
  assert.deepEqual(subscribedPreferences({ preferences: { channels: [], triggers: [], quietHours: null }, triggers: [{ id: 'platform' }] }),
    { channels: ['web-push'], triggers: ['needs_you', 'question', 'off_course', 'review', 'platform'], handedOff: true, quietHours: null });
  assert.deepEqual(subscribedPreferences({ preferences: { channels: ['ntfy'], triggers: ['budget'], handedOff: false, quietHours: null }, triggers: [{ id: 'platform' }] }),
    { channels: ['ntfy', 'web-push'], triggers: ['budget'], handedOff: false, quietHours: null });
});
