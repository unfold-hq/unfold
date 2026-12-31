import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { User } from '../src/types.ts';
import { PloegError, type PloegDetail, type PloegTakeOver } from '../src/ploeg.ts';
import { Store } from '../src/store.ts';
import { TakeOver, type TakeOverPloeg } from '../src/take-over.ts';
import { Corrections, correctionLimits } from '../src/corrections/service.ts';
import { correctionBriefing } from '../src/person-notes.ts';
import { correctionLimit } from '../public/core/correction.js';
import { application, request } from './api-support.ts';

const started = Date.parse('2026-12-20T09:00:00Z');
const ann: User = { id: 'ann', name: 'Ann', role: 'operator' };
const vic: User = { id: 'vic', name: 'Vic', role: 'viewer' };
const note = 'Leave the login page alone, only fix the total.';

function setup({ harness = 'acp', path = undefined as string | undefined } = {}) {
  const state = { seconds: 0, takeOver: null as PloegTakeOver | null, item: 'active', calls: [] as [string, Record<string, unknown>][], failing: null as Error | null, refusing: null as Error | null, account: true, shifts: ['3'] };
  const now = () => new Date(started + state.seconds * 1000);
  const held = (stands: PloegTakeOver['state']) => ({ id: '1', state: stands, by: 'ann', shiftId: '3', round: 2, branch: 'agent/42', requestedAt: now().toISOString() }) as unknown as PloegTakeOver;
  const detail = () => ({
    demo: false, item: { id: '42', team: 'bronze', title: 'Fix the total', state: state.item, target: null }, events: [], takeOver: state.takeOver,
    shifts: state.shifts.map((id, index) => ({ id, openedAt: now().toISOString(), closedAt: index < state.shifts.length - 1 || state.item === 'needs_human' ? now().toISOString() : null })),
    runs: state.item === 'active' ? [{ id: '7', shiftId: state.shifts.at(-1), role: 'implementer', round: 2, state: 'running', harness }] : [],
  }) as unknown as PloegDetail;
  const ploeg = {
    detail: async () => { if (state.failing) throw state.failing; return detail(); },
    takeOver: async (_user: User, _id: string, command: Record<string, unknown>) => { state.calls.push(['take-over', command]); if (state.refusing) throw state.refusing; state.takeOver = held('yielding'); return {} as never; },
    requeue: async (_user: User, _id: string, command: Record<string, unknown>) => { state.calls.push(['requeue', command]); if (state.refusing) throw state.refusing; state.takeOver = held('handed_back'); state.item = 'active'; state.shifts.push('4'); return { fromRound: 2 } as never; },
  } as unknown as TakeOverPloeg;
  const store = new Store(path ?? ':memory:');
  const lines: string[] = [];
  const corrected: string[] = [];
  const build = () => new Corrections(store, ploeg, new TakeOver(ploeg), { demo: false, user: id => state.account && id === 'ann' ? ann : undefined, name: () => 'Ann', now, log: line => lines.push(line), corrected: (_user, item, run) => { corrected.push(`${item} ${run}`); } });
  const parks = () => { state.takeOver = held('taken_over'); state.item = 'needs_human'; };
  return { state, store, build, corrections: build(), parks, lines, corrected };
}

test('a correction stops the agent, waits for it, and hands the work back with the words, with nobody watching', async () => {
  const f = setup();
  const { correction } = await f.corrections.correct(ann, '42', { note: `  ${note}  ` });
  assert.deepEqual([correction!.state, correction!.note, correction!.by, correction!.name, correction!.runId], ['stopping', note, 'ann', 'Ann', '7']);
  assert.deepEqual(f.corrected, ['42 7'], 'a correction says the alert was right');
  assert.deepEqual([...f.corrections.underway()], ['42']);
  f.state.seconds = 40;
  await f.corrections.tick();
  assert.deepEqual(f.state.calls.map(([name]) => name), ['take-over'], 'the agent is still on its last step');
  f.parks();
  await f.corrections.tick();
  const [, back] = f.state.calls;
  assert.deepEqual([back![0], back![1].resume, back![1].note, back![1].expectedState], ['requeue', true, `${note}\n\n${correctionBriefing}`, 'needs_human']);
  assert.deepEqual([f.corrections.of('42')!.state, f.corrections.of('42')!.round, f.corrections.underway().size], ['sent', 2, 0]);
  await f.corrections.tick();
  assert.equal(f.state.calls.length, 2, 'a correction is passed on once');
});

test('a restart of Unfold loses no correction, also when it stopped before Ploeg was asked', async () => {
  const f = setup();
  await f.corrections.correct(ann, '42', { note });
  f.parks();
  await f.build().tick();
  assert.equal(f.corrections.of('42')!.state, 'sent');

  const g = setup();
  g.corrections.store.add({ workItemId: '42', team: 'bronze', shiftId: '3', runId: '7', userId: 'ann', note, requestedAt: new Date(started).toISOString() });
  await g.build().tick();
  assert.deepEqual([g.state.calls.map(([name]) => name), g.corrections.of('42')!.state], [['take-over'], 'stopping']);
});

test('what cannot be corrected is refused at once and leaves nothing behind', async () => {
  const refused = async (f: ReturnType<typeof setup>, user: User, text: string, code: string) => assert.rejects(f.corrections.correct(user, '42', { note: text }), (error: PloegError) => error.code === code);
  const f = setup();
  await refused(f, vic, note, 'forbidden');
  await refused(f, ann, '   ', 'correction_note');
  await refused(f, ann, 'x'.repeat(3801), 'correction_note');
  await refused(setup({ harness: 'claude-code' }), ann, note, 'yield_unsupported');
  f.state.item = 'done';
  await refused(f, ann, note, 'nothing_running');
  assert.equal(f.corrections.of('42'), null);
  f.state.item = 'active';
  await f.corrections.correct(ann, '42', { note });
  await refused(f, ann, 'And the header too.', 'correction_pending');
});

test('the longest correction and what Unfold adds fit the note of a hand-back', () => {
  assert.ok(correctionLimit + 2 + correctionBriefing.length <= 4096);
});

test('Ploeg out of reach is tried again, a refusal is told after a few tries', async () => {
  const f = setup();
  await f.corrections.correct(ann, '42', { note });
  f.state.failing = new PloegError(503, 'ploeg_unavailable', 'Ploeg could not be reached.');
  for (let round = 0; round < correctionLimits.refusals + 3; round++) await f.corrections.tick();
  assert.equal(f.corrections.of('42')!.state, 'stopping');
  f.state.failing = null;
  f.parks();
  f.state.refusing = new PloegError(409, 'ploeg_requeue_budget', 'The budget is spent.');
  for (let round = 0; round < correctionLimits.refusals; round++) { assert.equal(f.corrections.of('42')!.state, 'stopping'); await f.corrections.tick(); }
  assert.deepEqual([f.corrections.of('42')!.state, f.corrections.of('42')!.reason], ['failed', 'The budget is spent.']);
  assert.ok(f.lines.every(line => !line.includes(note)), 'the log never carries the words');
});

test('a correction ends in plain words when the attempt ends another way, the agent never stops or the account is gone', async () => {
  const ending = async (change: (f: ReturnType<typeof setup>) => void) => { const f = setup(); await f.corrections.correct(ann, '42', { note }); change(f); await f.corrections.tick(); return [f.corrections.of('42')!.state, f.corrections.of('42')!.reason]; };
  assert.deepEqual(await ending(f => { f.state.takeOver!.state = 'ended'; }), ['failed', 'The attempt ended another way before the agent stopped.']);
  assert.deepEqual(await ending(f => { f.state.seconds = 31 * 60; }), ['failed', 'The agent did not stop within half an hour.']);
  assert.deepEqual(await ending(f => { f.state.account = false; }), ['failed', 'The account that sent it no longer has access.']);
  assert.deepEqual(await ending(f => { f.state.takeOver!.state = 'handed_back'; }), ['sent', '']);
});

test('the demo takes a correction and stops nothing', async t => {
  const api = await application('demo');
  t.after(() => api.close());
  const running = (await request(api.url, '/api/ploeg/now')).body.running[0].workItemId;
  const { status, body } = await request(api.url, `/api/ploeg/work-items/${running}/correction`, { method: 'POST', body: { note } });
  assert.deepEqual([status, body], [202, { correction: null, demo: true }]);
  assert.equal((await request(api.url, `/api/ploeg/work-items/${running}/correction`, { method: 'POST', body: {} })).status, 400);
  assert.equal((await request(api.url, `/api/ploeg/work-items/${running}/correction`)).status, 405);
  assert.equal((await request(api.url, `/api/ploeg/work-items/${running}`)).body.correction, null);
});
