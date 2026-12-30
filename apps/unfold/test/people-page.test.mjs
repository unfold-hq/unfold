import test from 'node:test';
import assert from 'node:assert/strict';

import { leavingCallout, peopleContent, personLine, removalConsequences } from '../public/views/people.js';

const now = new Date(2026, 11, 25, 9, 0).getTime();
const at = (day, hour) => new Date(2026, 11, day, hour, 30).toISOString();
const person = (extra = {}) => ({ id: 'olaf', name: 'olaf@example.org', role: 'admin', signIn: 'single sign-on', you: false, signedIn: { browsers: 0, editors: 0, until: null }, notices: [], off: null, removed: false, ...extra });
const view = (people, extra = {}) => ({ people, leaving: 'by_hand', sessionHours: 12, alerted: 1, auditDays: 400, ...extra });
const actions = markup => [...markup.matchAll(/data-action="(person-(?:on|off))"/g)].map(match => match[1]);

test('a line says where somebody is signed in and which notices reach them', () => {
  assert.equal(personLine(person(), now), 'Not signed in now. Gets no notices.');
  assert.equal(personLine(person({ signedIn: { browsers: 2, editors: 1, until: at(25, 14) }, notices: ['ntfy', 'Slack'] }), now), 'Signed in: 2 browsers and 1 editor, the last browser until 14:30. Gets notices in ntfy and Slack.');
  assert.equal(personLine(person({ signedIn: { browsers: 1, editors: 0, until: at(26, 2) } }), now), 'Signed in: 1 browser, the browser until tomorrow 02:30. Gets no notices.');
  assert.match(personLine(person({ off: { at: at(24, 8), by: 'identity provider' } }), now), /^Off since .*, by the identity provider\. Nobody can sign in with it\.$/);
});

test('you cannot turn yourself off, and an account the identity provider turned off turns on only there', () => {
  const off = by => ({ off: { at: at(24, 8), by } });
  assert.deepEqual(actions(peopleContent(view([person({ you: true }), person({ id: 'ann' })]))), ['person-off']);
  assert.deepEqual(actions(peopleContent(view([person(off('administrator'))]))), ['person-on']);
  assert.deepEqual(actions(peopleContent(view([person(off('identity provider'))]))), []);
});

test('the page says what to do when somebody leaves, and warns when nobody hears about an outage', () => {
  assert.match(leavingCallout(view([])), /in two places.*up to 12 hours/s);
  assert.doesNotMatch(leavingCallout(view([], { leaving: 'provider' })), /two places/);
  assert.match(leavingCallout(view([], { leaving: 'here' })), /Turn their account off here/);
  assert.match(peopleContent(view([], { alerted: 0 })), /No administrator hears when the platform stops/);
  for (const alerted of [1, null]) assert.doesNotMatch(peopleContent(view([], { alerted })), /No administrator hears/);
});

test('somebody who asks gets a copy, and is removed only once their account is off', () => {
  const off = { at: at(24, 8), by: 'administrator' };
  const people = [person({ id: 'ada', name: 'ada@example.org' }), person({ off }), person({ id: 'eva', name: 'Removed person 0a1b2c', off, removed: true })];
  const card = asked => peopleContent(view(people), asked).split('id="people-asked-card-title"')[1];
  const removes = markup => /data-action="person-remove"/.test(markup);
  assert.match(card(''), /href="\/api\/admin\/people\/olaf\/data"[^>]* download/, 'whoever left comes first');
  assert.ok(removes(card('')));
  assert.match(card('ada'), /people\/ada\/data"[^>]* download/);
  assert.match(card('ada'), /To remove ada@example\.org, turn the account off first\./);
  assert.ok(!removes(card('ada')) && !removes(card('eva')));
  assert.match(removalConsequences(30).join(' '), /until it is 30 days old: the audit trail/);
});
