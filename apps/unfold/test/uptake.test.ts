import test from 'node:test';
import assert from 'node:assert/strict';
import { application, login, request } from './api-support.ts';
import { hashPassword } from '../src/auth.ts';
import { Store, type StoredProductEvent } from '../src/store.ts';
import { readUptake, smallestGroup } from '../src/uptake.ts';
import { helpAndNotices } from '../public/screens/insights/people.js';
import { wordsOn as text } from './words-support.mjs';

const now = Date.parse('2026-12-25T12:00:00.000Z');
const event = (actor: string, name: string, props: StoredProductEvent['props'] = {}, extra: Partial<StoredProductEvent> = {}): StoredProductEvent => ({ tenantId: 'default', actor, session: 's', name, screen: '', props, at: '2026-12-25T09:00:00.000Z', ...extra });
const people = Array.from({ length: smallestGroup }, (_, index) => `person-${index}`);
const recorded = (events: StoredProductEvent[]) => { const store = new Store(':memory:'); store.recordProductEvents(events); return store; };

test('nothing is shown while nobody used Help, the practice round or a notice', () => {
  const uptake = readUptake(recorded([event('ann', 'screen.viewed')]), '7d', now);
  assert.deepEqual(uptake.notices, { state: 'none' });
  assert.equal(helpAndNotices(uptake, '7 days'), '');
  assert.equal(helpAndNotices(undefined, '7 days'), '');
});

test('notices are counted per moment, and one person who opens the same one twice counts once', () => {
  const uptake = readUptake(recorded([
    ...people.map(person => event(person, 'notice.sent', { trigger: 'question' })),
    event('person-0', 'notice.sent', { trigger: 'budget' }),
    event('person-0', 'notice.opened', { trigger: 'question' }, { workItemId: 7 }),
    event('person-0', 'notice.opened', { trigger: 'question' }, { workItemId: 7, at: '2026-12-25T10:00:00.000Z' }),
    event('person-1', 'notice.opened', { trigger: 'question' }, { workItemId: 7 }),
    event('person-1', 'notice.sent', { trigger: 'question' }, { at: '2026-12-10T09:00:00.000Z' }),
    event('person-1', 'notice.opened', { trigger: 'made-up' }),
  ]), '7d', now);
  assert.deepEqual(uptake.notices, { state: 'counted', sent: 6, opened: 2, moments: [
    { trigger: 'question', label: 'A question or tool permission waits for you', sent: 5, opened: 2 },
    { trigger: 'budget', label: 'A Work Item crossed a budget threshold', sent: 1, opened: 0 },
  ] });
  const shown = text(helpAndNotices(uptake, '7 days'));
  assert.match(shown, /Notices opened 2 of 6 4 notices left unopened\./);
  assert.match(shown, /A Work Item crossed a budget threshold 0 of 1 opened/);
  assert.doesNotMatch(shown, /Nobody opened/, 'one unopened notice says nothing about a moment');
});

test('a moment nobody opens is named, with the place to turn it off', () => {
  const uptake = readUptake(recorded(people.map(person => event(person, 'notice.sent', { trigger: 'budget' }))), '7d', now);
  const markup = helpAndNotices(uptake, '7 days');
  assert.match(text(markup), /Nobody opened a notice about: A Work Item crossed a budget threshold\. Everybody turns their own moments on and off under Notifications/);
  assert.match(markup, /href="#settings\/notifications"/);
});

test('an opened notice that arrived before the window never makes more opened than arrived', () => {
  const uptake = readUptake(recorded([
    ...people.map(person => event(person, 'notice.sent', { trigger: 'review' })),
    ...[...people, 'person-9'].map(person => event(person, 'notice.opened', { trigger: 'review' }, { workItemId: 3 })),
  ]), '24h', now);
  assert(uptake.notices.state === 'counted');
  assert.deepEqual([uptake.notices.sent, uptake.notices.opened], [5, 5]);
  assert.match(text(helpAndNotices(uptake, '7 days')), /5 of 5 Every notice was opened/);
});

test('below five people no count of notices or people leaves the server', () => {
  const uptake = readUptake(recorded([
    ...people.slice(1).flatMap(person => [event(person, 'notice.sent', { trigger: 'question' }), event(person, 'help.opened', { from: 'button' })]),
  ]), '7d', now);
  assert.deepEqual(uptake.notices, { state: 'few' });
  assert.equal(uptake.help.people, null);
  const shown = text(helpAndNotices(uptake, '7 days'));
  assert.match(shown, /Notices opened Not shown Counted once 5 people get them, so nobody can be picked out/);
  assert.match(shown, /Help opened 4 Practice/);
  assert.doesNotMatch(shown, /By \d+ people/);
});

test('Help shows what was read most in its own words, and what found no answer', () => {
  const uptake = readUptake(recorded([
    ...people.map(person => event(person, 'help.opened', { from: 'button' })),
    event('person-0', 'help.answered', { guide: 'stop' }), event('person-1', 'help.answered', { guide: 'stop' }),
    event('person-1', 'help.answered', { guide: 'a-guide-that-is-gone' }),
    event('person-2', 'help.missed'),
    event('person-2', 'practice.started'), event('person-3', 'practice.started'), event('person-3', 'practice.finished', { seconds: 60, caught: true }),
  ]), '30d', now);
  assert.deepEqual(uptake.help, { opened: 5, people: 5, unanswered: 1, asked: [{ guide: 'stop', count: 2 }, { guide: 'a-guide-that-is-gone', count: 1 }] });
  assert.deepEqual(uptake.practice, { started: 2, finished: 1 });
  const shown = text(helpAndNotices(uptake, '7 days'));
  assert.match(shown, /Help opened 5 By 5 people\. 1 search found no answer\./);
  assert.match(shown, /Stop work 2 times/);
  assert.match(shown, /Practice rounds finished 1 2 started/);
  assert.doesNotMatch(shown, /a-guide-that-is-gone/);
});

test('only an administrator reads the counts, for one of the three windows, and a browser cannot claim a notice arrived', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const posted = await request(app.url, '/api/insight/events', { method: 'POST', cookie, body: { events: [{ name: 'help.opened', props: { from: 'button' } }, { name: 'notice.sent', props: { trigger: 'question' } }] } });
  assert.deepEqual(posted.body, { accepted: 1, dropped: 1 });
  const read = await request(app.url, '/api/insight/uptake', { cookie });
  assert.equal(read.status, 200, read.text);
  assert.deepEqual([read.body.window, read.body.notices, read.body.help.opened], ['7d', { state: 'none' }, 1]);
  assert.equal((await request(app.url, '/api/insight/uptake?window=1y', { cookie })).body.error.code, 'uptake_window');
  app.app.store.addUser({ id: 'operator-olga', name: 'olga@example.test', role: 'operator', passwordHash: await hashPassword('operator-password-2718') });
  const operator = await login(app.url, 'olga@example.test', 'operator-password-2718');
  assert.equal((await request(app.url, '/api/insight/uptake', { cookie: operator.cookie })).status, 403);
});
