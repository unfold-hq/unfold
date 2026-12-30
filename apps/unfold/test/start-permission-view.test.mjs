import test from 'node:test';
import assert from 'node:assert/strict';
import { amountText } from '../public/core/format.js';
import { startPermissionText } from '../public/core/start-permission.js';
import { hearsBack, permissionBody, permissionProblems, permissionValues } from '../public/core/start-permission-form.js';
import { permissionAgreement, permissionForm, permissionSection } from '../public/screens/projects/permissions.js';

const now = Date.parse('2026-12-25T10:00:00Z');
const offer = { project: 'Checkout', team: 'delivery', repositories: ['example/orders', 'example/checkout'], budgetUsd: 3 };
const permission = fields => ({ id: 'sp-00000000000a', person: 'Robin', mine: true, mayEnd: true, team: 'delivery', repositories: offer.repositories, perDay: 1, budgetUsd: 2, until: '2027-01-24', startedToday: 1, givenAt: '', statement: '', ...fields });
const hostile = '"><img src=x onerror=alert(1)>';

test('the settings say what the person allows, what colleagues allow, and is absent where no AI client can connect', () => {
  assert.equal(permissionSection({ permissions: null, mayEdit: true }), '');
  assert.equal(permissionSection({ permissions: [], mayEdit: false }), '', 'a viewer has nothing to do or read here');
  assert.match(permissionSection({ permissions: [], mayEdit: true }), /asks you to confirm each job it starts here\.[\s\S]*Start without asking/);
  const own = permissionSection({ permissions: [permission()], mayEdit: true });
  assert.match(own, /Yours start work here without asking: at most 1 job a day, each at most [^.]*2[.,]00 for one attempt, up to and including 24 Jan 2027\./);
  assert.match(own, /1 of 1 started today\.[\s\S]*Change[\s\S]*data-permission="sp-00000000000a" data-person=""/);
  const colleague = permission({ person: hostile, mine: false, mayEnd: false });
  const seen = permissionSection({ permissions: [colleague], mayEdit: false });
  assert.doesNotMatch(seen, /<img|start-permission-end|Start without asking/);
  assert.match(permissionSection({ permissions: [{ ...colleague, person: 'Kim', mayEnd: true }], mayEdit: true }), /Stop the AI clients of Kim from starting work here without asking/);
});

test('the person reads whether they hear about work their AI clients start', () => {
  const notices = (preferences, fields = {}) => ({ demo: false, channels: [{ id: 'ntfy', available: true }, { id: 'web-push', available: false }], preferences: { channels: [], ...preferences }, ...fields });
  assert.equal(hearsBack(notices({ channels: ['ntfy'] })), 'yes');
  for (const preferences of [{}, { channels: ['web-push'] }, { channels: ['ntfy'], handedOff: false }]) assert.equal(hearsBack(notices(preferences)), 'no', JSON.stringify(preferences));
  for (const silent of [null, notices({}, { demo: true }), notices({}, { channels: [] })]) assert.equal(hearsBack(silent), null);
  const card = found => permissionSection({ permissions: [permission()], mayEdit: true, notices: found });
  assert.match(card(notices({ channels: ['ntfy'] })), /You get a notice when their work needs you or its pull request is ready\./);
  assert.match(card(notices({})), /nothing tells you when it needs you\. <a href="#settings\/notifications">Turn on notifications<\/a>/);
  assert.match(card(null), /Their work shows on Now under Handed off by you\./);
  assert.doesNotMatch(permissionSection({ permissions: [], mayEdit: true, notices: notices({}) }), /Turn on notifications/, 'someone who allows nothing has nothing to hear about');
});

test('the form offers careful limits, or the ones that hold now, and names each one that cannot be saved', () => {
  assert.deepEqual(permissionValues(undefined, 3, now), { perDay: '3', budget: amountText(3), until: '2027-01-24' });
  assert.equal(permissionValues(undefined, null, now).budget, '', 'an amount nobody chose is not filled in');
  assert.deepEqual(permissionValues(permission(), 3, now), { perDay: '1', budget: amountText(2), until: '2027-01-24' });
  const right = { perDay: '3', budget: '1,50', until: '2027-01-24' };
  assert.deepEqual(permissionProblems(right, now), {});
  for (const perDay of ['', '0', '21', '1.5', 'x']) assert.deepEqual(Object.keys(permissionProblems({ ...right, perDay }, now)), ['permission-per-day'], perDay);
  for (const budget of ['', '0', '-1', 'x', '10001']) assert.deepEqual(Object.keys(permissionProblems({ ...right, budget }, now)), ['permission-budget'], budget);
  for (const until of ['', '2026-12-24', '2027-03-26']) assert.deepEqual(Object.keys(permissionProblems({ ...right, until }, now)), ['permission-until'], until);
  assert.deepEqual(permissionProblems({ ...right, until: '2027-03-25' }, now), {}, 'ninety days ahead is allowed');
});

test('the person reads the text that is sent, with what a day can cost and every repository', () => {
  const values = { perDay: '3', budget: '1,50', until: '2027-01-24' };
  const { statement, ...limits } = permissionBody(values, offer);
  assert.deepEqual(limits, { perDay: 3, budgetUsd: 1.5, until: '2027-01-24' });
  assert.equal(statement, startPermissionText({ ...offer, ...limits }));
  assert.match(statement, /at most 3 jobs a day, each for at most \$1\.50 for one attempt: \$4\.50 a day when every job needs one attempt\..*example\/orders.*example\/checkout/);
  assert.ok(permissionAgreement({ values, offer, now }).includes(statement));
  assert.match(permissionAgreement({ values: { ...values, perDay: '' }, offer, now }), /Fill in the three limits/);
  assert.doesNotMatch(permissionAgreement({ values, offer: { ...offer, project: hostile }, now }), /<img/);
});

test('the sheet waits, says what the project needs first, or lets the person agree', () => {
  const model = { values: permissionValues(undefined, 3, now), now, offer: null, message: '' };
  assert.doesNotMatch(permissionForm(model), /Allow this/);
  assert.match(permissionForm({ ...model, message: 'Choose a Team for this project first.' }), /Not possible yet[\s\S]*Choose a Team for this project first\./);
  assert.match(permissionForm({ ...model, offer }), /max="20"[\s\S]*min="2026-12-25" max="2027-03-25"[\s\S]*Allow this/);
});
