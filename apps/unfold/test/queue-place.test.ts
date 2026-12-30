import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { PloegClient, validatePloeg } from '../src/ploeg.ts';
import { queuePlaces } from '../src/queue-place.ts';
import { placeAdvice, placeReason, placeWord } from '../public/core/queue-line.js';
import { detailMarkup } from '../public/screens/work/detail.js';
import { workRow } from '../public/screens/work/list.js';
import { liveModel } from '../public/live/model.js';
import { liveSentence } from '../public/live/parts.js';

import { configuration } from './api-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };
const now = Date.parse('2026-10-27T12:00:00Z');
const item = (id: string, over: object = {}) => ({ id, title: `Task ${id}`, state: 'queued', priority: 0, createdAt: `2026-10-27T09:00:${id.padStart(2, '0')}Z`, ...over });
const run = (id: string, workItemId: string, role = 'builder') => ({ id, workItemId, role });
const order = (places: Map<string, { place: number }>) => [...places].sort(([, a], [, b]) => a.place - b.place).map(([id]) => id);

test('the highest priority starts first, then the oldest Run', () => {
  const places = queuePlaces([item('1'), item('2'), item('3', { priority: 3 })], [run('12', '1'), run('9', '2'), run('30', '3')], now);
  assert.deepEqual(order(places), ['3', '2', '1']);
  assert.deepEqual(places.get('1'), { place: 3, ahead: [{ workItemId: '3', title: 'Task 3' }, { workItemId: '2', title: 'Task 2' }] });
});

test('work without a Run yet stands in the order it came in', () => {
  assert.deepEqual(order(queuePlaces([item('5'), item('4')], [], now)), ['4', '5']);
});

test('a later Round with a higher priority goes before new work, and has no place of its own', () => {
  const places = queuePlaces([item('1'), item('2', { state: 'leased', priority: 2 })], [run('5', '1'), run('8', '2')], now);
  assert.deepEqual([...places], [['1', { place: 2, ahead: [{ workItemId: '2', title: 'Task 2' }] }]]);
});

test('Runs of different Roles never wait for each other', () => {
  const places = queuePlaces([item('1'), item('2')], [run('5', '1', 'tests'), run('6', '2', 'builder')], now);
  assert.deepEqual([...places.values()].map(entry => entry.place), [1, 1]);
});

test('work that waits for another task or a retry stands in no line', () => {
  const places = queuePlaces([item('1', { waitingFor: [{ externalId: 'x' }] }), item('2', { nextEligibleAt: '2026-10-27T13:00:00Z' }), item('3')], [], now);
  assert.deepEqual(order(places), ['3']);
});

test('a task the reader may not see is counted and not named', () => {
  const { place, ahead } = queuePlaces([item('1'), item('2'), item('3')], [], now, id => id !== '1').get('3')!;
  assert.deepEqual([place, ahead.map(entry => entry.workItemId)], [3, ['2']]);
});

function queued(queuePlace: object | undefined, over: object = {}): any {
  const detail = structuredClone(ploegDemo.details['103']);
  return { ...detail, item: { ...detail.item, provider: 'clickup', externalId: '86a', state: 'queued', nextEligibleAt: null, infraFailures: 0, latestShift: null, waitingFor: [], createdAt: '2026-10-27T09:00:00Z', updatedAt: '2026-10-27T09:00:00Z', ...(queuePlace ? { queuePlace } : {}), ...over }, shifts: [], runs: [], checkpoints: [], events: [], demo: false };
}
const third = { place: 3, ahead: [{ workItemId: '7', title: 'Fix <b>' }, { workItemId: '8', title: '' }] };
const page = (detail: any) => detailMarkup(detail, { lane: 'queued', team: '', detailId: detail.item.id, listHref: '#work', canCancel: true, sessions: [], userId: 'u1', now } as any);

test('the words name the place, what comes first and how to start sooner', () => {
  const words = (queuePlace: object, over: object = {}) => { const { item } = queued(queuePlace, over); return [placeWord(item), placeReason(item), placeAdvice(item)]; };
  assert.deepEqual(words(third), ['3rd in line', '“Fix <b>” and “Work Item 8” start first.', 'To let it start sooner, raise its priority in ClickUp: the highest priority starts first, then the oldest.']);
  assert.deepEqual(words({ place: 1, ahead: [] }), ['Next in line', 'It starts when a worker of the Team is free.', '']);
  assert.deepEqual(words({ place: 1, ahead: [] }, { roleWait: { role: 'builder', runs: [{ workItemId: '7', title: 'Fix it', startedAt: null }] } }), ['Next in line', 'The Team’s builder works on “Fix it” first.', '']);
  assert.equal(words({ place: 2, ahead: [third.ahead[0]] })[1], '“Fix <b>” starts first.');
  assert.deepEqual(words({ place: 12, ahead: [] }).slice(0, 2), ['12th in line', '11 tasks start first.']);
  assert.equal(words({ place: 4, ahead: third.ahead })[1], '“Fix <b>”, “Work Item 8” and 1 other task start first.');
  assert.deepEqual(words(third, { waitingFor: [{ externalId: 'x', title: 'Other', workItemId: null, provider: 'clickup' }] }), ['', '', '']);
  assert.deepEqual(words(third, { state: 'leased' }), ['', '', '']);
});

test('the Work Item page links what starts first and blames no worker for a busy line', () => {
  const html = page(queued(third));
  assert.match(html, /id="work-status-headline">Queued · 3rd in line</);
  assert.match(html, /3rd in line\. <a href="#work\/7">Fix &lt;b&gt;<\/a> and <a href="#work\/8">Work Item 8<\/a> start first\./);
  assert.match(html, /raise its priority in ClickUp/);
  assert.doesNotMatch(html, /No worker has picked this up/);
  assert.match(page(queued({ place: 1, ahead: [] })), /No worker has picked this up for 3 h/);
});

test('Now, the Queued lane and the live view say the same place', () => {
  const { item } = queued(third);
  const html = nowMarkup({ data: { demo: false, waiting: [], running: [], recent: [], active: [item], errors: {}, fetchedAt: item.createdAt }, error: null, loading: false, summary: { data: null, error: null } } as any, { userName: 'op' } as any, now);
  assert.match(html, /now-flight-state" title="“Fix &lt;b&gt;” and “Work Item 8” start first\.">3rd in line</);
  assert.match(workRow(item, { lane: 'queued', team: '' }), /3rd in line/);
  assert.deepEqual(liveSentence(liveModel({ detail: queued(third), now })), { head: '3rd in line.', sub: '“Fix <b>” and “Work Item 8” start first.', tone: 'neutral' });
});

async function ploeg(t: TestContext, more = false) {
  const team = ploegDemo.teams.find(entry => entry.id === ploegDemo.details['103'].item.team)!;
  const base = ploegDemo.details['103'].item;
  const line = [['41', 0], ['42', 0], ['43', 4]].map(([id, priority]) => ({ ...structuredClone(base), id, title: `Task ${id}`, priority, state: 'queued', nextEligibleAt: null, latestShift: null, waitingFor: [], externalId: `x${id}` }));
  const pending = line.map((entry, index) => ({ ...structuredClone(ploegDemo.runs[0]), id: String(900 + index), workItemId: entry.id, workItemTitle: entry.title, team: team.id, role: 'builder', state: 'pending', outcome: '', verdict: '', failureReason: '', startedAt: null, finishedAt: null }));
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://fixture.invalid');
    const key = path.pathname.replace('/api/v1/operator/', '');
    const answers: Record<string, object> = {
      teams: { teams: [team] }, 'work-items': { items: path.searchParams.get('state')?.includes('queued') ? line : [], nextCursor: null },
      'work-items/42': { ...structuredClone(ploegDemo.details['103']), item: line[1], shifts: [], runs: [], checkpoints: [], events: [] },
      runs: { runs: path.searchParams.get('state') === 'pending' ? pending : [], nextBefore: more && path.searchParams.get('state') === 'pending' ? '900' : null },
    };
    if (!answers[key]) { res.writeHead(500).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...answers[key] }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.UNFOLD_QUEUE_PLACE_TOKEN = 'queue-place-token';
  t.after(async () => { delete process.env.UNFOLD_QUEUE_PLACE_TOKEN; await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address(); assert(address && typeof address !== 'string');
  const config = validatePloeg({ url: `http://127.0.0.1:${address.port}`, tokenEnv: 'UNFOLD_QUEUE_PLACE_TOKEN' }, 'live')!;
  return { client: new PloegClient({ ...configuration('/unused', 'live'), ploeg: config }), team: team.id };
}

test('Unfold works the line out from what Ploeg lists, and Now shows it in that order', async t => {
  const { client, team } = await ploeg(t);
  assert.deepEqual((await client.now(admin, true)).active.map(row => [row.id, row.queuePlace?.place]), [['43', 1], ['41', 2], ['42', 3]]);
  assert.deepEqual((await client.detail(admin, '42', true)).item.queuePlace, { place: 3, ahead: [{ workItemId: '43', title: 'Task 43' }, { workItemId: '41', title: 'Task 41' }] });
  assert.deepEqual((await client.lane(admin, team, 'queued')).items.map(entry => entry.id), ['43', '41', '42']);
});

test('a line Unfold cannot read to the end gives no place', async t => {
  const { client } = await ploeg(t, true);
  assert.deepEqual((await client.now(admin, true)).active.map(row => row.queuePlace), [undefined, undefined, undefined]);
});
