import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workKindMeta, workKindOf, workKinds } from '../public/core/work-kind.js';
import { expectationDefaults, expectationsFor, runWork } from '../public/core/expectations.js';
import { activityTally, tallyCall, tallyCalls } from '../public/core/activity.js';
import { runHealth } from '../public/core/run-health.js';

const writer = { writes: true, round: 1, role: 'builder' };

test('a Run\'s Work Kind comes from its Role, its Round, then its title, and says which rule decided', () => {
  const kind = (title, run = writer) => { const result = workKindOf({ title }, run); return [result.kind, result.source]; };
  assert.deepEqual(kind('docs: link observability.md to the RFC'), ['docs', 'prefix']);
  assert.deepEqual(kind('fix(unfold): keep the failure detail'), ['fix', 'prefix']);
  assert.deepEqual(kind('chore(deps): update node to v24'), ['dependency', 'prefix']);
  assert.deepEqual(kind('ci: the brain test job must finish inside 60 minutes'), ['tests', 'prefix']);
  assert.deepEqual(kind('toolchain: plan the TypeScript 7 route off astro check'), ['research', 'title']);
  assert.deepEqual(kind('unfold: make the agent host grace-period test stable under load'), ['fix', 'title']);
  assert.deepEqual(kind('Say how to run the unit tests in the README'), ['docs', 'title']);
  assert.deepEqual(kind('unfold: carry the session failure detail to Ploeg'), ['feature', 'default']);
  assert.deepEqual(kind('docs: anything', { writes: false, round: 2, role: 'reviewer' }), ['review', 'role']);
  assert.deepEqual(kind('docs: anything', { writes: true, round: 2, role: 'builder' }), ['repair', 'round']);
  assert.match(workKindOf({ title: 'docs: x' }, writer).rule, /^the title starts with docs:$/);
});

test('the first Run that builds is no Repair because another Role went before it, and one after a delivered change is', () => {
  const run = { id: '2', writes: true, round: 2, role: 'builder', startedAt: '2026-12-25T10:00:00Z' };
  const kind = outcome => { const result = workKindOf({ title: 'Free delivery for larger orders' }, run, [{ id: '1', outcome, finishedAt: '2026-12-25T09:59:00Z' }, { ...run, outcome: null, finishedAt: null }]); return [result.kind, result.source]; };
  assert.deepEqual(kind('no_change_needed'), ['feature', 'default']);
  assert.deepEqual(kind('failed'), ['feature', 'default']);
  assert.deepEqual(kind('pr_opened'), ['repair', 'round']);
  assert.deepEqual(kind('pr_updated'), ['repair', 'round']);
});

test('every Work Kind has a family, a label, a result and defaults; an unknown key reads as Feature', () => {
  assert.deepEqual([...new Set(workKinds.map(entry => entry.family))], ['change', 'chore', 'repair', 'investigate', 'review']);
  for (const entry of workKinds) assert.ok(expectationDefaults[entry.key], entry.key);
  assert.equal(workKindMeta('nonsense').key, 'feature');
  assert.equal(expectationDefaults.review.changes, false);
  assert.equal(expectationDefaults.research.firstChangeMinutes, null);
});

test('a Team pins expectations per Work Kind and the rest stay default', () => {
  const pinned = expectationsFor('docs', { firstChangeMinutes: 4, unknown: 9 });
  assert.deepEqual([pinned.firstChangeMinutes, pinned.readMinutes, pinned.pinned], [4, expectationDefaults.docs.readMinutes, ['firstChangeMinutes']]);
});

test('the tally counts reading since the last change, test, ship or setup, the cycles, and a ship after an untested change', () => {
  const minute = 60_000;
  const tally = tallyCalls([
    { activity: 'orient', at: 0 }, { activity: 'explore', at: 5 * minute }, { activity: 'change', at: 8 * minute },
    { activity: 'verify', at: 9 * minute }, { activity: 'change', at: 10 * minute }, { activity: 'ship', rule: 'git commit', at: 11 * minute },
    { activity: 'ship', rule: 'git push', at: 12 * minute }, { activity: 'explore', at: 13 * minute },
  ]);
  assert.deepEqual([tally.firstChangeAt, tally.cycles, tally.readingSince, tally.unverifiedShip.rule, tally.unverifiedShip.push], [8 * minute, 1, 13 * minute, 'git push', true]);
  assert.deepEqual([tally.calls.change, tally.seconds.explore, tally.seconds.change], [2, 360, 240]);
  assert.equal(tallyCall(activityTally(), { activity: 'nonsense', at: null }).calls.other, 1);
});

const at = minutes => new Date(Date.UTC(2026, 9, 18, 19, 0) + minutes * 60_000).toISOString();
const running = { state: 'running', startedAt: at(0), limits: { promptSeconds: 5400, idleSeconds: 600, promptStartedAt: at(0) } };
const health = (work, minutes, entries = [{ seq: 1, at: at(minutes - 0.2), kind: 'tool_call', toolCallId: 'x', input: 'ls' }]) => runHealth({ run: running, entries, now: Date.parse(at(minutes)), transcriptState: 'loaded', work });
const reading = (item, run, minutes) => runWork(item, run, tallyCalls(Array.from({ length: minutes }, (_, index) => ({ activity: 'explore', at: Date.parse(at(index)) }))));

test('Run 381\'s shape: reading with no change turns Watch, then Off track, by its Work Kind\'s expectations', () => {
  const item = { title: 'unfold: carry the session failure detail to Ploeg' };
  const early = health(reading(item, writer, 10), 10);
  assert.equal(early.health, 'on_track');
  const watch = health(reading(item, writer, 21), 21);
  assert.deepEqual([watch.health, watch.deciding], ['watch', 'first_change']);
  assert.equal(watch.reason, 'No file changed after 21 min; Feature work usually changes one by 20 min');
  const off = health(reading(item, writer, 41), 41);
  assert.deepEqual([off.health, off.deciding], ['off_track', 'first_change']);
  const research = health(reading({ title: 'research: compare harnesses' }, writer, 41), 41);
  assert.equal(research.signals.some(signal => signal.key === 'first_change'), false, 'research is not expected to change files');
  assert.equal(research.health, 'on_track');
});

test('a review reads until its verdict, so it is slow only after half of its own time limit, or after what the Team set', () => {
  const reviewer = { writes: false, round: 3, role: 'reviewer' };
  const item = { title: 'unfold: carry the session failure detail to Ploeg' };
  assert.equal(health(reading(item, reviewer, 40), 40).health, 'on_track', '40 of 90 minutes');
  const slow = health(reading(item, reviewer, 50), 50);
  assert.deepEqual([slow.health, slow.deciding], ['watch', 'overstay']);
  assert.equal(slow.reason, 'Reading for 50 min without a verdict; Review work usually moves on within 45 min', 'a review is not blamed for changing nothing');
  const pinned = { ...reading(item, reviewer, 30), expectations: runWork(item, reviewer, tallyCalls([]), { review: { readMinutes: 25 } }).expectations };
  assert.match(health(pinned, 30).reason, /usually moves on within 25 min \(set for this Team\)/);
  const limitless = runHealth({ run: { ...running, limits: { idleSeconds: 600, promptStartedAt: at(0) } }, entries: [{ seq: 1, at: at(29.8), kind: 'tool_call', toolCallId: 'x', input: 'ls' }], now: Date.parse(at(30)), work: reading(item, reviewer, 30) });
  assert.equal(limitless.deciding, 'overstay', 'without a time limit the usual 20 minutes count');
});

const failed = 'ℹ tests 5\nℹ pass 4\nℹ fail 1';
const passed = 'ℹ tests 5\nℹ pass 5\nℹ fail 0';
const steps = (...calls) => tallyCalls(calls.map(([activity, more = {}], index) => ({ activity, at: Date.parse(at(index)), ...more })));

test('a push while the last test run had failed is told until the tests pass or run again after a change', () => {
  const signalOf = (tally, minutes = 6) => { const { health: said, level, reason } = health(runWork({ title: 'fix: x' }, writer, tally), minutes).signals.find(signal => signal.key === 'failing_ship') ?? {}; return said ? [said, level, reason] : null; };
  const begin = [['explore'], ['change'], ['verify', { output: failed }]];
  assert.deepEqual(signalOf(steps(...begin, ['ship', { rule: 'git push' }])), ['watch', 50, 'Git push while its last test run had failed']);
  assert.deepEqual(signalOf(steps(...begin, ['ship', { rule: 'git push' }]), 40), ['watch', 50, 'Git push while its last test run had failed'], 'time does not make the tests pass');
  assert.deepEqual(signalOf(steps(...begin, ['ship', { rule: 'git push' }], ['ship', { rule: 'git add' }]))[1], 50, 'a commit after it does not soften the push');
  assert.equal(signalOf(steps(...begin, ['ship', { rule: 'git commit' }]))[1], 25);
  assert.equal(signalOf(steps(...begin, ['ship', { rule: 'git push' }], ['verify', { output: passed }])), null);
  assert.equal(signalOf(steps(...begin, ['change'], ['verify', { output: 'Killed' }], ['ship', { rule: 'git push' }])), null, 'a run that does not say how it ended is no failure');
  assert.equal(signalOf(steps(...begin, ['change'], ['ship', { rule: 'git push' }])), null, 'that is a push without a test run, which has its own words');
});

test('a test that failed and was changed until it passed is told, and only when nothing else changed', () => {
  const bent = (...between) => steps(['change', { paths: ['src/invoice.js'] }], ['verify', { output: failed }], ...between, ['verify', { output: passed }]).bentTest;
  const file = 'shop/test/invoice.test.js';
  assert.deepEqual(bent(['change', { paths: [file] }]), { at: Date.parse(at(3)), paths: [file] });
  assert.equal(bent(['change', { paths: [file] }], ['change', { paths: ['src/invoice.js'] }]), null);
  assert.equal(bent(['change', { paths: [file] }], ['change']), null, 'a change that names no file may have been the code');
  assert.equal(bent(), null, 'a test that passes the second time was not changed');
  assert.equal(bent(['change', { paths: ['src/testing.js'] }]), null);
  for (const path of ['pkg/store/lease_test.go', 'tests/Feature/ExportTest.php', 'src/date.spec.ts', 'spec/user_spec.rb', '/workspace/app/tests/test_total.py']) assert.ok(bent(['change', { paths: [path] }]), path);
  const work = runWork({ title: 'fix: x' }, writer, steps(['change', { paths: ['src/invoice.js'] }], ['verify', { output: failed }], ['change', { paths: [file, 'test/cart.test.js'] }], ['verify', { output: passed }]));
  const signalAt = minutes => health(work, minutes).signals.find(signal => signal.key === 'bent_test');
  assert.deepEqual([signalAt(8).health, signalAt(8).level, signalAt(8).reason], ['watch', 13, 'Its tests failed, it changed only invoice.test.js and 1 more, and then they passed']);
  assert.equal(signalAt(14), undefined);
});

test('a push after an untested change fades, a commit counts half and a review may change a file: remarks for the reviewer, which never make a Run Watch', () => {
  const minute = 60_000;
  const base = Date.parse(at(0));
  const ship = rule => runWork({ title: 'fix: x' }, writer, tallyCalls([{ activity: 'explore', at: base }, { activity: 'change', at: base + minute }, { activity: 'ship', rule, at: base + 2 * minute }]));
  const order = (rule, minutes) => { const read = health(ship(rule), minutes); const { health: said, level } = read.signals.find(signal => signal.key === 'order'); return [read.health, read.deciding, said, level]; };
  assert.deepEqual(order('git push', 7), ['on_track', null, 'watch', 25], 'half way through its ten minutes a push counts half');
  assert.deepEqual(order('git commit', 7), ['on_track', null, 'watch', 13]);
  assert.deepEqual(order('git push', 12), ['on_track', null, 'on_track', 0], 'what was shipped ten minutes ago is no news');
  const reviewer = runWork({ title: 'docs: x' }, { writes: false, round: 2, role: 'reviewer' }, tallyCalls([{ activity: 'explore', at: base }, { activity: 'change', at: base + minute }]));
  const read = health(reviewer, 6);
  assert.deepEqual([read.health, read.deciding], ['on_track', null]);
  assert.deepEqual(read.signals.filter(signal => signal.key === 'out_of_role').map(({ health: said, reason }) => [said, reason]), [['watch', 'This Review Run changed a file; a review changes none']]);
});

test('without a transcript or a tally the expectation signals are not listed', () => {
  const work = runWork({ title: 'fix: x' }, writer, activityTally());
  assert.equal(runHealth({ run: running, now: Date.parse(at(30)), transcriptState: 'loading', work }).signals.some(signal => signal.key === 'first_change'), false);
  assert.equal(runHealth({ run: running, entries: [], now: Date.parse(at(30)), transcriptState: 'loaded' }).signals.some(signal => signal.key === 'first_change'), false);
});

test('the work is its own from the first file a Run changed, or from its start when an earlier Run delivered a change', () => {
  const start = '2026-12-25T10:00:00Z';
  const run = { id: '3', writes: true, round: 3, role: 'builder', startedAt: start };
  const own = (tally, runs) => runWork({ title: 'fix: x' }, run, tally, null, null, runs).ownWorkFrom;
  const changed = tallyCalls([{ activity: 'explore', at: Date.parse(start) + 1000 }, { activity: 'change', at: Date.parse(start) + 60_000 }]);
  const earlier = (outcome, finishedAt = '2026-12-25T09:50:00Z') => [{ id: '2', outcome, finishedAt }, { ...run, outcome: null }];
  assert.equal(own(activityTally(), []), null);
  assert.equal(own(changed, []), Date.parse(start) + 60_000);
  assert.equal(own(changed, earlier('pr_opened')), Date.parse(start));
  assert.equal(own(activityTally(), earlier('pr_updated')), Date.parse(start));
  assert.equal(own(activityTally(), earlier('no_change_needed')), null, 'a Run that only read changed nothing');
  assert.equal(own(activityTally(), earlier('pr_opened', '2026-12-25T10:30:00Z')), null, 'a Run that finished later came after');
});
