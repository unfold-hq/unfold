import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeciderError, type Decider } from '../src/decider/decider.ts';
import { WatchedDecider, deciderFailure, readingCheck } from '../src/decider/watch.ts';
import { readPlatform } from '../src/notify/platform.ts';
import { StatusBoard } from '../src/status.ts';
import { Store } from '../src/store.ts';
import type { AppConfig, User } from '../src/types.ts';
import { readingMarkup } from '../public/views/status.js';

const now = Date.parse('2026-12-20T09:00:00Z');
const attempts = (outcomes: string[], ageMs = 0) => outcomes.map((failure, index) => ({ at: now - ageMs - (outcomes.length - index) * 1000, failure }));
const read = (outcomes: string[], admin = true) => readingCheck(attempts(outcomes), 'small', admin, now);
const times = (count: number, failure = '') => Array.from({ length: count }, () => failure);

test('three failures in a row mean that nobody reads along, and one answer that somebody does', () => {
  assert.equal(readingCheck([], 'small', true, now), null, 'nothing asked, nothing known');
  assert.equal(read(['timeout'])!.state, 'ok', 'one slow answer is no outage');
  assert.equal(read(times(2, 'timeout'))!.state, 'degraded');
  assert.equal(read(times(3, 'timeout'))!.state, 'down');
  assert.equal(read([...times(17), ...times(3, 'timeout')])!.state, 'down');
  assert.equal(read([...times(16, 'timeout'), ...times(4)])!.state, 'degraded');
  assert.equal(read([...times(18), 'timeout', ''])!.state, 'ok');
  assert.equal(readingCheck(attempts(times(5, 'timeout'), 25 * 3_600_000), 'small', true, now), null, 'yesterday says nothing about now');
});

test('an administrator reads what to do about each kind of failure, anybody else only what it means', () => {
  const next = (failure: string) => read(times(3, failure))!.next!;
  assert.match(next('timeout'), /longer than 30 seconds/);
  assert.match(next('unreachable'), /cannot reach it/);
  assert.match(next('gateway_401'), /key/);
  assert.match(next('gateway_404'), /does not know this model/);
  assert.match(next('gateway_429'), /requestsPerMinute/);
  assert.match(next('gateway_503'), /Its log says why/);
  assert.match(next('no_json_object'), /another model/);
  assert.equal(read(times(3, 'timeout'))!.detail, 'small: timeout');
  const everyone = read(times(3, 'timeout'), false)!;
  assert.deepEqual([everyone.next, everyone.detail], [undefined, undefined]);
  assert.match(everyone.summary, /nobody hears it/);
  assert.equal(read(times(3))!.next, undefined);
});

test('a watched decider answers and fails as the one inside it does, and remembers the last twenty', async () => {
  let failing: Error | null = null;
  const inner: Decider = { identity: { name: 'Local', model: 'small' }, async ask() { if (failing) throw failing; return { scores: { a: 1 }, decider: this.identity }; } };
  const watched = new WatchedDecider(inner, () => now);
  assert.deepEqual(watched.identity, inner.identity);
  assert.equal(watched.check(true), null);
  assert.deepEqual((await watched.ask('x', [{ key: 'a', question: 'b?' }])).scores, { a: 1 });
  failing = new DeciderError('gateway_503');
  for (let index = 0; index < 25; index += 1) await assert.rejects(watched.ask('x', []), failing);
  assert.deepEqual([watched.check(true)!.state, watched.check(true)!.asked, watched.check(true)!.missed], ['down', 20, 20]);
  assert.equal(deciderFailure(Object.assign(new Error('slow'), { name: 'TimeoutError' })), 'timeout');
  assert.equal(deciderFailure(new TypeError('fetch failed')), 'unreachable');
});

test('Status turns degraded, the page says what nobody hears now, and administrators are told once it does not answer', async () => {
  const live = { mode: 'live', runtime: { kind: 'opencode', backend: 'local', timeoutMs: 30_000 }, litellm: { adminUrl: 'http://gateway.test' } } as unknown as AppConfig;
  const report = async (outcomes: string[], role = 'admin') => new StatusBoard(live, new Store(':memory:'), () => [], { gateway: async () => true, ploeg: async () => 'ok', reading: admin => readingCheck(attempts(outcomes), 'small', admin, now) }).report({ id: 'u', name: 'ann', role } as User, new Date(now));
  const silent = await report(times(3, 'timeout'));
  assert.equal(silent.overall, 'degraded', 'work goes on without it');
  assert.match(readingMarkup(silent), /Nobody reads along with the agents/);
  assert.match(readingMarkup(silent), /longer than 30 seconds/);
  assert.doesNotMatch(readingMarkup(await report(times(3, 'timeout'), 'viewer')), /30 seconds|small/);
  const well = await report(times(3));
  assert.equal(well.overall, 'operational');
  assert.match(readingMarkup(well), /It read 3 of the last 3/);
  assert.equal('reading' in await report([]), false);
  assert.equal(readingMarkup({}), '');
  const platform = (value: Awaited<ReturnType<typeof report>>) => readPlatform(value, null, { gateway: true });
  assert.deepEqual(platform(silent).problems.map(problem => [problem.id, problem.title]), [['reading', 'The model that reads along does not answer']]);
  assert.match(platform(silent).problems[0]!.body, /Nobody hears it/);
  assert.deepEqual(platform(await report(times(2, 'timeout'))).problems, []);
  assert.deepEqual([platform(well).verdict('reading'), platform(silent).verdict('reading'), platform(await report([])).verdict('reading')], ['works', 'unknown', 'unknown']);
});
