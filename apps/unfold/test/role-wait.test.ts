import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { PloegClient, validatePloeg } from '../src/ploeg.ts';
import { roleWaitSentence } from '../public/core/role-wait.js';
import { workerWait } from '../public/core/slow-start.js';
import { detailMarkup } from '../public/ploeg.js';
import { liveModel } from '../public/live/model.js';
import { liveSentence } from '../public/live/parts.js';
import { nowMarkup } from '../public/now.js';
import { configuration } from './api-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };
const now = Date.parse('2026-10-27T12:00:00Z');
const asked = '2026-10-27T09:00:00Z';
const busy = { role: 'reviewer', runs: [{ workItemId: '105', title: 'Fix the <total>', startedAt: '2026-10-27T11:00:00Z' }] };

function waiting(roleWait: object | null = busy, state = 'pending'): any {
  const detail = structuredClone(ploegDemo.details['103']);
  const run = { ...structuredClone(ploegDemo.details['101'].runs[0]), role: 'reviewer', round: 3, state, outcome: '', finishedAt: null, startedAt: state === 'running' ? asked : null };
  return { ...detail, item: { ...detail.item, state: 'leased', nextEligibleAt: null, infraFailures: 0, latestShift: null, createdAt: asked, updatedAt: asked, ...(roleWait ? { roleWait } : {}) }, shifts: [], runs: [run], checkpoints: [], events: [], demo: false, fetchedAt: asked };
}
const page = (detail: any) => detailMarkup(detail, { lane: 'leased', team: '', detailId: detail.item.id, listHref: '#work', canCancel: true, sessions: [], userId: 'u1', now } as any);

test('the Work Item page links the work that comes first and never sends anyone to the workers', () => {
  const html = page(waiting());
  assert.match(html, /id="work-status-headline">Waiting for the reviewer · Round 3</);
  assert.match(html, /The Team’s reviewer works on <a href="#work\/105">Fix the &lt;total&gt;<\/a> \(since \d\d:\d\d\) first\. Ploeg starts this by itself after that\./);
  assert.match(html, /Nothing is needed now\./);
  assert.doesNotMatch(html, /No worker has picked this up|is waiting for a worker/);
  assert.equal(workerWait(waiting(), now), null);
});

test('without known work ahead of it, a long wait still points at the workers', () => {
  assert.match(page(waiting(null)), /No worker has picked this up for 3 h/);
  assert.equal(workerWait(waiting(null), now), 3 * 3600);
});

test('several agents of the Role are counted, and a Run without a title is named by its Work Item', () => {
  const more = { role: 'builder', runs: [{ workItemId: '7', title: '', startedAt: null }, busy.runs[0], busy.runs[0]] };
  assert.equal(roleWaitSentence(waiting(more).item), 'The Team’s builder works on Work Item 7 and 2 other tasks first. Ploeg starts this by itself after that.');
  assert.equal(roleWaitSentence({ ...waiting().item, state: 'needs_human' }), '');
});

test('the live view and Now say the same, and a Work Item that runs says nothing of it', () => {
  const sentence = liveSentence(liveModel({ detail: waiting(), now }));
  assert.equal(sentence.head, 'Waiting for the reviewer.');
  assert.match(sentence.sub, /The Team’s reviewer works on “Fix the <total>”/);
  assert.doesNotMatch(liveSentence(liveModel({ detail: waiting(busy, 'running'), now })).head, /Waiting/);
  const { item } = waiting();
  const html = nowMarkup({ data: { demo: false, waiting: [], running: [], recent: [], active: [item], errors: {}, fetchedAt: asked }, error: null, loading: false, summary: { data: null, error: null } } as any, { userName: 'op' } as any, now);
  assert.match(html, /now-flight-state">Waiting for the reviewer/);
  assert.match(html, /works on “Fix the &lt;total&gt;”/);
  assert.doesNotMatch(html, /Between Runs/);
});

async function ploeg(t: TestContext, runs: object[]) {
  const detail = structuredClone(ploegDemo.details['103']);
  const item = { ...detail.item, state: 'leased' };
  const team = ploegDemo.teams.find(entry => entry.id === item.team)!;
  const pending = { ...structuredClone(ploegDemo.details['101'].runs[0]), id: '900', workItemId: '103', role: 'reviewer', state: 'pending', outcome: '', startedAt: null, finishedAt: null };
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://fixture.invalid');
    const key = path.pathname.replace('/api/v1/operator/', '');
    const state = path.searchParams.get('state');
    const answers: Record<string, object> = {
      teams: { teams: [team] }, 'work-items': { items: state === 'leased' ? [item] : [], nextCursor: null }, 'work-items/103': { ...detail, item, runs: [pending] },
      runs: { runs: runs.filter(run => (run as { state: string }).state === state), nextBefore: null },
    };
    if (!answers[key]) { res.writeHead(500).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...answers[key] }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.UNFOLD_ROLE_WAIT_TOKEN = 'role-wait-token';
  t.after(async () => { delete process.env.UNFOLD_ROLE_WAIT_TOKEN; await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address(); assert(address && typeof address !== 'string');
  const config = validatePloeg({ url: `http://127.0.0.1:${address.port}`, tokenEnv: 'UNFOLD_ROLE_WAIT_TOKEN' }, 'live')!;
  return new PloegClient({ ...configuration('/unused', 'live'), ploeg: config });
}

function row(id: string, workItemId: string, role: string, state: string, startedAt: string | null, title = '') {
  const team = ploegDemo.details['103'].item.team;
  return { ...structuredClone(ploegDemo.runs[0]), id, workItemId, workItemTitle: title, team, role, state, outcome: '', verdict: '', failureReason: '', startedAt, finishedAt: null };
}

test('Unfold reads who is busy from the Runs of the same Team and Role, the longest working first', async t => {
  const client = await ploeg(t, [row('900', '103', 'reviewer', 'pending', null), row('12', '105', 'reviewer', 'running', '2026-10-27T11:30:00Z', 'Second'), row('11', '104', 'reviewer', 'running', '2026-10-27T11:00:00Z', 'First'), row('13', '106', 'builder', 'running', asked, 'Other Role')]);
  const expected = { role: 'reviewer', runs: [{ workItemId: '104', title: 'First', startedAt: '2026-10-27T11:00:00Z' }, { workItemId: '105', title: 'Second', startedAt: '2026-10-27T11:30:00Z' }] };
  assert.deepEqual((await client.detail(admin, '103', true)).item.roleWait, expected);
  assert.deepEqual((await client.now(admin, true)).active[0].roleWait, expected);
});

test('a Role nobody works in blames no other work', async t => {
  const client = await ploeg(t, [row('900', '103', 'reviewer', 'pending', null), row('13', '106', 'builder', 'running', asked)]);
  assert.equal((await client.detail(admin, '103', true)).item.roleWait, undefined);
  assert.equal((await client.now(admin, true)).active[0].roleWait, undefined);
});
