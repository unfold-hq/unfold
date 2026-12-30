import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityPage } from '../public/screens/activity/page.js';
import { event, now } from './feeds-support.mjs';
import { wordsOn } from './words-support.mjs';

const draw = (view, options) => activityPage({ nextCursor: null, team: '', kind: '', ...view }, ['delivery'], { now, ...options });
const linesOf = html => [...html.matchAll(/id="activity-(?:event-)?((?:\d{4}-\d\d-\d\d-)?(?:event-)?\d+)"/g)].map(match => match[1]);
const ryan = { id: 'u-1', name: 'Ryan' };

test('Activity shows for each day one line for each Work Item, with the last thing that happened to it', () => {
  const events = [
    event(41, 'work_item.awaiting_review'), event(40, 'run.claimed', 'delivery', { detail: { role: 'implementer', round: 1, writes: true } }),
    event(39, 'work_item.queued', 'delivery', { workItemId: '106', workItemTitle: 'Explain the return costs' }), event(38, 'work_item.queued'),
  ];
  const html = draw({ events }), words = wordsOn(html);
  assert.deepEqual(linesOf(html), ['2026-09-10-105', '2026-09-10-106']);
  assert.match(words, /Today Round half-cent totals Ready for your review delivery 3 events \d\d:00/);
  assert.match(words, /Explain the return costs Queued delivery \d\d:00/);
  assert.match(html, /href="#work\/105"/);
  assert.match(words, /This is where the history starts\. 4 events loaded/);
  assert.doesNotMatch(html, /data-action="ploeg-feed-older"/);
  const open = draw({ events, unfolded: new Set(['2026-09-10-105']) });
  assert.deepEqual(linesOf(open), ['2026-09-10-105', '41', '40', '38', '2026-09-10-106']);
  assert.match(wordsOn(open), /Implementer started Round 1 as writer/);
});

test('Activity names the person who acted and leaves the agent to its Team, and escapes what Ploeg passed on', () => {
  const words = (entry, options) => wordsOn(draw({ events: [entry] }, options));
  assert.match(words(event(38, 'work_item.approved', 'delivery', { actor: 'operator:unfold:u-1', detail: { reason: 'Worth it' } }), { user: ryan }), /Approved\. Worth it You delivery/);
  assert.match(words(event(2, 'work_item.requeued', 'delivery', { actor: 'operator:unfold:u-2', actorName: 'Sam' }), { user: ryan }), /Sam delivery/);
  assert.doesNotMatch(words(event(1, 'run.claimed', 'delivery', { actor: 'team:delivery' }), { user: ryan }), /Agent · delivery/);
  const hostile = draw({ events: [event(40, 'work_item.proposed', 'delivery', { workItemTitle: '<img src=x onerror=alert(1)>', detail: { reason: '<b>now</b>' } })] });
  assert.doesNotMatch(hostile, /<img|<b>/);
  assert.match(wordsOn(draw({ events: [event(38, 'work_item.approved', 'delivery', { workItemTitle: '' })] })), /Work Item 105 Approved/);
});

test('a kind shows only its own events and says how many of the loaded ones those are', () => {
  const words = wordsOn(draw({ events: [event(40, 'work_item.proposed'), event(39, 'llm.reconciled'), event(38, 'work_item.approved')], nextCursor: '38', kind: 'spend' }));
  assert.match(words, /Spend settled/);
  assert.doesNotMatch(words, /Proposed by an agent/);
  assert.match(words, /Load older 3 events loaded, 1 of this kind/);
});

test('new events from a live check wait behind a button and never move the list', () => {
  const view = { events: [event(30), event(29)], nextCursor: '29' }, latest = { events: [event(33), event(32), event(31, 'llm.reconciled'), event(30)], nextCursor: '30' };
  const html = draw({ ...view, latest });
  assert.match(html, /data-action="activity-show-new"/);
  assert.match(wordsOn(html), /3 new events/);
  assert.match(wordsOn(html), /2 events loaded/);
  assert.match(wordsOn(draw({ ...view, kind: 'spend', latest })), /1 new event /);
  assert.match(wordsOn(draw({ ...view, latest: { events: [event(90), event(89)], nextCursor: '89' } })), /2\+ new events/);
  assert.doesNotMatch(draw({ ...view, latest: { events: [event(30)], nextCursor: null } }), /activity-show-new/);
});

test('an empty feed, a kind with no loaded events and a loading feed each say what is going on', () => {
  assert.match(wordsOn(draw({ events: [] })), /No activity yet/);
  const filtered = draw({ events: [event(1)], nextCursor: '1', team: 'delivery', kind: 'spend' });
  assert.match(filtered, /No spend events loaded[\s\S]*href="#activity\?team=delivery"/);
  assert.match(draw({ events: null }), /aria-busy="true"/);
});
