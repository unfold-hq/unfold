import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterClosed, afterOffered, afterOpened, mayOffer, offerMemory } from '../public/core/help-offer.js';

const none = offerMemory(null);
const newcomer = { today: '2026-12-25', firstVisit: true };
const regular = { today: '2026-12-25', firstVisit: false };

test('a newcomer gets one offer, and a regular only when stuck', () => {
  assert(mayOffer('new', none, newcomer));
  assert(!mayOffer('new', none, regular));
  assert(mayOffer('stuck', none, regular));
  assert(!mayOffer('new', afterOpened(none), newcomer), 'somebody who found Help needs no introduction');
});

test('Help offers itself once a day, and stops for good after a close or three offers nobody took', () => {
  const offered = afterOffered(none, '2026-12-25');
  assert(!mayOffer('stuck', offered, regular));
  assert(mayOffer('stuck', offered, { ...regular, today: '2026-12-26' }));
  assert(!mayOffer('stuck', afterClosed(offered), { ...regular, today: '2026-12-26' }));
  const passedBy = ['2026-12-25', '2026-12-26', '2026-12-27'].reduce(afterOffered, none);
  assert(!mayOffer('stuck', passedBy, { ...regular, today: '2026-12-28' }));
  assert(mayOffer('stuck', afterOpened(passedBy), { ...regular, today: '2026-12-28' }), 'opening Help shows that it is welcome');
});

test('anything else in storage counts as no memory', () => {
  for (const stored of ['', 'x', '[]', '7', 'null', '{"day":3,"ignored":"many","off":1}']) assert.deepEqual(offerMemory(stored), none, stored);
  const kept = afterClosed(afterOffered(none, '2026-12-25'));
  assert.deepEqual(offerMemory(JSON.stringify(kept)), kept);
});
