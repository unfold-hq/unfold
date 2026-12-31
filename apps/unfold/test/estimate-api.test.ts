import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { hashPassword } from '../src/auth.ts';
import { RefinementStore } from '../src/refinement/store.ts';
import type { Essence, Refinement, Story } from '../src/refinement/types.ts';
import type { User } from '../src/types.ts';
import { application, login, request } from './api-support.ts';

const story = (id: string, more: Partial<Story> = {}): Story => ({
  id, epicId: 'e-1', title: `Story ${id}`, role: '', want: '', soThat: '', value: { outcome: '', basis: 'assumed' }, kind: 'crud', worth: 'must', clarity: 'clear', size: 'normal',
  acceptance: ['It works'], outOfScope: [], systems: [], covers: [], evidence: [], assumes: [], dependsOn: [], state: 'approved', version: 1, outdated: false, written: true, changedBy: '', approvedBy: 'po', workItemId: '', ...more,
});
const refinement = (stories: Story[]): Refinement => ({
  id: 'rf-000000000001', tenant: 'default', projectId: '', name: 'Portal', client: 'Example', language: 'en', brief: '', stage: 'stories', work: null, failure: null, materials: [], skipped: [], unread: [], facts: [], essence: null, questions: [],
  epics: [{ id: 'e-1', title: 'Orders', outcome: 'Orders arrive by themselves' }], stories, readAt: '', model: '', use: { calls: 0, inputTokens: 0, outputTokens: 0 }, example: false, createdAt: '2026-01-01', createdBy: 'po', updatedAt: '2026-01-01', updatedBy: 'po',
});
const work = Array.from({ length: 120 }, (_, at) => ({ title: `Piece ${at}`, kind: 'crud', size: 'normal', group: `client-${at % 2}`, startedAt: `2025-01-${String(1 + at % 28).padStart(2, '0')}`, estimated: 4, spent: at % 3 ? 4 : 7 }));
const money = { rateCents: 10_000, roundToCents: 50_000 };
const path = '/api/refinements/rf-000000000001/estimate';

async function office(t: TestContext) {
  const app = await application('live');
  t.after(() => app.close());
  const store = new RefinementStore(app.app.store.db);
  store.save(refinement([story('st-1'), story('st-2', { worth: 'could' })]));
  const as = async (id: string, role: User['role']) => {
    const password = randomBytes(24).toString('hex');
    app.app.store.addUser({ id, name: id, role, passwordHash: await hashPassword(password) });
    const { cookie } = await login(app.url, id, password);
    return (method: string, address: string, body?: object) => request(app.url, address, { method, cookie, ...(body ? { body } : {}) });
  };
  return { store, admin: await as('boss', 'admin'), operator: await as('dev', 'operator'), viewer: await as('guest', 'viewer') };
}

test('there is no amount until the agency said how it estimates', async t => {
  const { admin, operator } = await office(t);
  assert.deepEqual((await operator('GET', path)).body, { ready: false, mayEdit: true, missing: 'rules', waiting: 0 });
  assert.equal((await operator('PUT', '/api/estimate-rules/default', { work, ...money })).status, 403);
  const set = await admin('PUT', '/api/estimate-rules/default', { work, ...money });
  assert.equal(set.status, 200);
  assert.equal(set.body.rules.proof.byHistory.tries, 2);
  const made = (await operator('GET', path)).body;
  assert.equal(made.ready, true);
  assert.equal(made.estimate.amountCents.expected, 100_000);
});

test('hours a person gives count until the Story changes', async t => {
  const { admin, operator, store } = await office(t);
  await admin('PUT', '/api/estimate-rules/default', { work, ...money });
  const given = (await operator('PATCH', path, { given: { 'st-1': 20 } })).body;
  assert.equal(given.estimate.stories[0].basis, 'person');
  assert.equal(given.estimate.stories[0].givenBy, 'dev');
  store.save(refinement([story('st-1', { version: 2 }), story('st-2')]));
  const later = (await operator('GET', path)).body;
  assert.equal(later.estimate.stories[0].basis, 'history');
  assert.equal(later.estimate.stories[0].outdated, true);
});

test('leaving a Story out lowers the amount and comes back', async t => {
  const { admin, operator } = await office(t);
  await admin('PUT', '/api/estimate-rules/default', { work, ...money });
  const whole = (await operator('GET', path)).body.estimate.amountCents.expected;
  assert.equal((await operator('PATCH', path, { dropped: ['st-2'] })).body.estimate.amountCents.expected, whole / 2);
  assert.equal((await operator('PATCH', path, { dropped: [] })).body.estimate.amountCents.expected, whole);
});

test('a wish costs what the amount moves by once it is taken in, and later it stands in the client document', async t => {
  const { admin, operator, viewer, store } = await office(t);
  await admin('PUT', '/api/estimate-rules/default', { work, ...money });
  const wish = { id: 'w-1', ask: 'A map', asideId: '', title: 'Map', question: '', options: [], answer: '', epic: { id: 'e-2', title: 'Map', outcome: 'Everyone is on a map' }, stories: [story('st-3', { epicId: 'e-2', state: 'proposed' }), story('st-4', { epicId: 'e-2', state: 'proposed', dependsOn: ['st-1'] })], took: [], changes: [], already: [], state: 'open' as const, by: 'po', at: '2026-01-01' };
  store.save({ ...refinement([story('st-1'), story('st-2')]), wishes: [wish] });
  const before = (await operator('GET', path)).body.estimate, [price] = before.wishes;
  assert.ok(price.byCents > 0 && !price.uncertain);
  const decide = (state: string) => operator('POST', '/api/refinements/rf-000000000001/wishes/w-1', { state });
  await decide('later');
  const later = (await viewer('GET', path)).body;
  assert.deepEqual([later.offer.postponed.map((entry: { what: string }) => entry.what), 'estimate' in later], [['Map'], false]);
  assert.equal('cents' in later.offer.postponed[0], false);
  assert.equal((await operator('PATCH', path, { laterPrices: 'yes' })).status, 400);
  assert.equal((await operator('PATCH', path, { laterPrices: true })).body.offer.postponed[0].cents, price.byCents);
  assert.equal((await viewer('GET', path)).body.offer.postponed[0].cents, price.byCents);
  await decide('taken');
  const taken = (await operator('GET', path)).body;
  assert.deepEqual([taken.estimate.safe.amountCents, taken.estimate.safe.amountCents - before.safe.amountCents, taken.estimate.wishes, taken.offer.postponed], [price.amountCents, price.byCents, [], []]);
});

test('someone who may only look sees no rate, hours or proof and changes nothing', async t => {
  const { admin, viewer } = await office(t);
  await admin('PUT', '/api/estimate-rules/default', { work, ...money });
  assert.deepEqual(Object.keys((await viewer('GET', path)).body).sort(), ['mayEdit', 'offer', 'payback', 'ready']);
  assert.equal((await viewer('PATCH', path, { dropped: ['st-2'] })).status, 403);
  assert.equal((await viewer('GET', '/api/estimate-rules/default')).status, 403);
});

test('wrong input is refused with the reason', async t => {
  const { admin, operator } = await office(t);
  assert.equal((await admin('PUT', '/api/estimate-rules/default', money)).status, 400);
  assert.match((await admin('PUT', '/api/estimate-rules/default', { ...money, work: work.slice(0, 10) })).body.error.message, /at least 60/);
  assert.equal((await admin('PUT', '/api/estimate-rules/elsewhere', { work, ...money })).status, 404);
  await admin('PUT', '/api/estimate-rules/default', { work, ...money });
  for (const wrong of [{ given: { 'st-1': -1 } }, { given: { 'st-9': 4 } }, { dropped: ['st-9'] }, { budgetCents: 0 }, { yearlyWorthCents: 'much' }]) assert.equal((await operator('PATCH', path, wrong)).status, 400);
});

test('removing a refinement removes what was decided about its amount', async t => {
  const { admin, operator, store } = await office(t);
  await admin('PUT', '/api/estimate-rules/default', { work, ...money });
  await operator('PATCH', path, { yearlyWorthCents: 1_000_000 });
  assert.equal((await operator('DELETE', '/api/refinements/rf-000000000001')).status, 200);
  store.save(refinement([story('st-1')]));
  assert.equal((await operator('GET', path)).body.choices.yearlyWorthCents, null);
});

test('a person sets the hours a week, the dates and how the client hears the amount, and wrong ones are refused', async t => {
  const { admin, operator } = await office(t);
  await admin('PUT', '/api/estimate-rules/default', { work, ...money, pace: { hoursPerWeek: 10, spread: 0.3, projects: 4 } });
  const first = (await operator('GET', path)).body;
  assert.equal(first.estimate.timeline.paceBy, 'history');
  const planned = (await operator('PATCH', path, { hoursPerWeek: 20, startOn: '2027-01-18', deadlineOn: '2027-05-01', offerAs: 'range' })).body;
  assert.equal(planned.estimate.timeline.paceBy, 'person');
  assert.equal(planned.offer.startOn, '2027-01-18');
  assert.ok(planned.offer.amountCents.low < planned.offer.amountCents.high);
  for (const wrong of [{ startOn: '2027-02-30' }, { deadlineOn: 'soon' }, { offerAs: 'guess' }, { hoursPerWeek: 0 }]) assert.equal((await operator('PATCH', path, wrong)).status, 400);
  assert.equal((await admin('PUT', '/api/estimate-rules/default', { pace: { hoursPerWeek: 0, spread: 0.3, projects: 4 } })).status, 400);
});

test('the agency sets what comes beside the work and how long a sprint takes, and the client sees them', async t => {
  const { admin, operator } = await office(t);
  await admin('PUT', '/api/estimate-rules/default', { work, ...money, pace: { hoursPerWeek: 10, spread: 0.3, projects: 4 } });
  const bare = (await operator('GET', path)).body.offer;
  assert.deepEqual([bare.once, bare.monthly, bare.sprints], [[], [], null]);
  const beside = { once: [{ name: 'Setting up', cents: 30_000 }], monthly: [{ name: 'Hosting', cents: 5_000 }] };
  assert.equal((await admin('PUT', '/api/estimate-rules/default', { ...beside, sprintWeeks: 2, from: ' Bureau ' })).status, 200);
  const { offer } = (await operator('GET', path)).body;
  assert.deepEqual({ once: offer.once, monthly: offer.monthly }, beside);
  assert.equal(offer.from, 'Bureau');
  assert.deepEqual(offer.sprints, { count: Math.ceil(offer.weeks / 2), weeks: 2 });
  for (const wrong of [{ sprintWeeks: 0 }, { from: 3 }, { monthly: [{ name: '', cents: 1 }] }, { once: [{ name: 'Hosting', cents: 0 }] }]) assert.equal((await admin('PUT', '/api/estimate-rules/default', wrong)).status, 400);
});

test('an approved Story that is written again stays in the amount until somebody decides on it, and never on the sheet', async t => {
  const { admin, operator } = await office(t), stories = '/api/refinements/rf-000000000001/stories', decide = '/api/refinements/rf-000000000001/decide';
  await admin('PUT', '/api/estimate-rules/default', { work, ...money });
  const amount = async () => (await operator('GET', path)).body.estimate;
  const before = await amount();
  const changed = (await operator('PATCH', `${stories}/st-1`, { version: 1, size: 'large' })).body.refinement.stories[0];
  assert.deepEqual([changed.state, changed.lastApproved], ['proposed', { title: 'Story st-1', kind: 'crud', size: 'normal', acceptance: ['It works'] }]);
  const again = await amount();
  assert.equal(again.amountCents.expected, before.amountCents.expected);
  assert.equal(again.readiness.say === 'agree', false);
  assert.deepEqual(again.attention.filter((one: { code: string }) => ['approve_again', 'stories_waiting'].includes(one.code)), [{ code: 'approve_again', storyIds: ['st-1'] }]);
  assert.deepEqual((await operator('GET', '/api/refinements/rf-000000000001/sheet')).body.stories.map((one: Story) => one.id), ['st-2']);
  const approved = (await operator('POST', decide, { stories: ['st-1'], state: 'approved' })).body.refinement.stories[0];
  assert.equal('lastApproved' in approved, false);
  assert.equal((await amount()).amountCents.expected, again.amountCents.expected);
  await operator('POST', decide, { stories: ['st-1'], state: 'left_out' });
  assert.ok((await amount()).amountCents.expected < before.amountCents.expected);
});

const contracts = { name: 'Contracts', address: 'https://contracts.example.test/new?client={client}&amount={amount}&months={months}&start={start}&from={link}#scope={scope}' };
const contractPath = '/api/refinements/rf-000000000001/contract', rulesPath = '/api/estimate-rules/default';
const planned = { hoursPerWeek: 2, startOn: '2027-01-18' };

test('an administrator sets where contracts are made, once, and an address that is not safe to open is refused', async t => {
  const { admin, operator } = await office(t);
  assert.equal((await admin('PUT', rulesPath, { work, ...money })).body.rules.contract, null);
  assert.deepEqual((await admin('PUT', rulesPath, { contract: { ...contracts, name: ' Contracts ' } })).body.rules.contract, contracts);
  assert.deepEqual((await admin('PUT', rulesPath, { rateCents: 12_000 })).body.rules.contract, contracts);
  assert.deepEqual((await operator('GET', path)).body.contract.place, contracts);
  const address = (text: string) => ({ contract: { name: 'Contracts', address: text } });
  for (const wrong of [
    address('contracts'), address('http://contracts.example.test/new'), address('javascript:alert(1)'), address('https://someone:secret@contracts.example.test/'), address('https://{client}.example.test/new'), address('https://contracts.example.test:{amount}/new'),
    address('https://contracts.example.test/new?hours={hours}'), address('https://contracts.example.test/new?text={scope}'), address(`https://contracts.example.test/${'a'.repeat(2000)}`), { contract: { ...contracts, name: ' ' } }, { contract: 'https://contracts.example.test/' },
  ]) assert.equal((await admin('PUT', rulesPath, wrong)).status, 400, JSON.stringify(wrong).slice(0, 120));
  assert.equal((await admin('PUT', rulesPath, address('http://localhost:9000/new?client={client}'))).status, 200);
  assert.equal((await admin('PUT', rulesPath, { contract: null })).body.rules.contract, null);
  assert.equal((await operator('GET', path)).body.contract.place, null);
});

test('a contract that was opened keeps its amount, its dates and its work, and says what changed since', async t => {
  const { admin, operator, store } = await office(t);
  const essence: Essence = { purpose: '', people: [], core: [], screens: [{ id: 'sc-1', name: 'Orders', does: '', evidence: [] }], hidden: [], setAside: [] };
  store.save({ ...refinement([story('st-1'), story('st-2', { worth: 'could', value: { outcome: 'Every order stands on one list', basis: 'assumed' }, covers: ['sc-1'] })]), essence });
  await admin('PUT', rulesPath, { work, ...money, contract: contracts });
  const { contract: first, offer } = (await operator('PATCH', path, planned)).body;
  assert.equal(first.made, null);
  assert.deepEqual([first.terms.amountCents, first.terms.weeks, first.terms.startOn, first.terms.endsOn], [offer.amountCents.high, offer.weeks, '2027-01-18', offer.endsOn]);
  const opened = await operator('POST', contractPath, first.terms), { made } = opened.body.contract;
  assert.equal(opened.status, 200);
  assert.deepEqual([made.place, made.by, made.amountCents, made.endsOn, made.changed], ['Contracts', 'dev', first.terms.amountCents, first.terms.endsOn, []]);
  assert.ok(Date.parse(made.at));
  assert.equal('contract' in opened.body.choices, false);
  const changed = async (input: object) => (await operator('PATCH', path, input)).body.contract.made.changed;
  assert.deepEqual(await changed({ startOn: '2027-01-25' }), ['time']);
  assert.deepEqual(await changed({ startOn: '2027-01-18' }), []);
  assert.deepEqual(await changed({ excludes: ['Hosting'] }), ['work']);
  assert.deepEqual(await changed({ excludes: null, dropped: ['st-2'] }), ['amount', 'time', 'work']);
  assert.deepEqual(await changed({ dropped: [], offerAs: 'range' }), ['amount']);
  assert.deepEqual(await changed({ offerAs: null }), []);
  assert.equal((await operator('DELETE', contractPath)).body.contract.made, null);
});

test('a contract is not kept with figures that somebody else changed meanwhile, without one amount or without a place', async t => {
  const { admin, operator } = await office(t);
  await admin('PUT', rulesPath, { work, ...money, contract: contracts });
  const { terms } = (await operator('PATCH', path, planned)).body.contract;
  await operator('PATCH', path, { dropped: ['st-2'] });
  const late = await operator('POST', contractPath, terms);
  assert.deepEqual([late.status, late.body.error.code], [409, 'estimate_changed']);
  assert.equal((await operator('GET', path)).body.contract.made, null);
  const range = (await operator('PATCH', path, { dropped: [], offerAs: 'range' })).body.contract;
  assert.equal(range.terms, null);
  assert.deepEqual([(await operator('POST', contractPath, terms)).body.error.code], ['estimate_invalid']);
  await operator('PATCH', path, { offerAs: null });
  await admin('PUT', rulesPath, { contract: null });
  assert.deepEqual([(await operator('POST', contractPath, terms)).body.error.code], ['estimate_invalid']);
  assert.equal((await operator('GET', contractPath)).status, 405);
});

test('someone who may only look neither sees nor opens a contract', async t => {
  const { admin, operator, viewer } = await office(t);
  await admin('PUT', rulesPath, { work, ...money, contract: contracts });
  const { terms } = (await operator('GET', path)).body.contract;
  assert.equal('contract' in (await viewer('GET', path)).body, false);
  assert.equal((await viewer('POST', contractPath, terms)).status, 403);
  assert.equal((await viewer('DELETE', contractPath)).status, 403);
  assert.equal((await operator('POST', '/api/refinements/rf-00000000000f/contract', terms)).status, 404);
});
