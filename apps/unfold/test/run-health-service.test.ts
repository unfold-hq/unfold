import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PloegError, type PloegDetail, type PloegRun } from '../src/ploeg.ts';
import { RunHealthService, type RunHealthWorkItems } from '../src/run-health/service.ts';
import type { RunTranscript, TranscriptEntry } from '../src/run-transcript.ts';
import { tailSize } from '../public/core/transcript-tail.js';
import { Store } from '../src/store.ts';
import type { User } from '../src/types.ts';

const operator: User = { id: 'operator', name: 'Operator', role: 'operator' };
const viewer: User = { id: 'viewer', name: 'Viewer', role: 'viewer' };
const started = '2026-10-17T08:34:05Z';

function runOf(overrides: Partial<PloegRun> = {}): PloegRun {
  return { id: '305', workItemId: '190', shiftId: '7', team: 'bronze', role: 'builder', round: 1, writes: true, state: 'running', startedAt: started, finishedAt: null, expiresAt: null, outcome: null, summary: '', stuckReason: '', links: [], findings: '', verdict: '', problem: '', solution: '', failureReason: null, authorizedUsd: 1, usage: { costUsd: 0.1 }, costStatus: 'observed', keyAlias: null, limits: { promptSeconds: 5400, idleSeconds: 600, promptStartedAt: started }, ...overrides };
}

function detailOf(run: PloegRun, demo = false): PloegDetail {
  return { item: { id: '190', provider: 'vikunja', externalId: '2049', revision: 'r1', team: 'bronze', state: 'leased', title: 'ci: finish under 60 minutes', description: 'Acceptance: the CI job finishes in under 60 minutes.', url: '', priority: 1, attempts: 1, infraFailures: 0, nextEligibleAt: null, createdAt: started, updatedAt: started, target: null, latestShift: null, lease: null }, shifts: [], runs: [run], checkpoints: [], events: [], truncated: { shifts: false, runs: false, checkpoints: false, events: false }, demo };
}

const entry = (seq: number, time: string, rest: Partial<TranscriptEntry>): TranscriptEntry => ({ seq, at: `2026-10-17T${time}Z`, kind: 'message', ...rest });
const planEntry = (seq: number, time: string, done: number) => entry(seq, time, { kind: 'plan', plan: Array.from({ length: 6 }, (_, index) => ({ content: `step ${index + 1}`, status: index < done ? 'completed' : index === done ? 'in_progress' : 'pending' })) });

function items(state: { run: PloegRun; entries: TranscriptEntry[]; demo?: boolean; available?: boolean; fail?: boolean }) {
  const calls: string[] = [];
  const value: RunHealthWorkItems = {
    async detail(_user, id) { calls.push(`detail ${id}`); if (id !== '190') throw new PloegError(404, 'ploeg_not_found', 'not found'); return detailOf(state.run, state.demo); },
    async runTranscript(_user, id, runId, after = '0'): Promise<RunTranscript> {
      calls.push(`transcript ${after}`);
      if (state.fail) throw new PloegError(503, 'ploeg_unavailable', 'down');
      const entries = state.entries.filter(item => item.seq > Number(after));
      if (state.available === false) return { workItemId: id, runId, available: false, reason: 'unsupported', entries: [], nextAfter: Number(after), hasMore: false, truncated: false, complete: true, demo: false, fetchedAt: started };
      return { workItemId: id, runId, available: true, entries, nextAfter: Math.max(Number(after), ...entries.map(item => item.seq)), hasMore: false, truncated: false, complete: false, demo: state.demo === true, fetchedAt: started };
    },
  };
  return { value, calls };
}

function setup({ run = runOf(), entries = [planEntry(10, '08:37:00', 1), entry(11, '09:05:00', { kind: 'tool_call', toolCallId: 'a', input: 'go test ./...', status: 'completed' })], demo = false, now = '2026-10-17T09:06:00Z', available, fail }: { run?: PloegRun; entries?: TranscriptEntry[]; demo?: boolean; now?: string; available?: boolean; fail?: boolean } = {}) {
  const store = new Store(':memory:');
  const state = { run, entries, demo, available, fail };
  const work = items(state);
  const clock = { now: Date.parse(now) };
  const events: { name: string; props: Record<string, unknown> }[] = [];
  const service = new RunHealthService(store, work.value, { demo, record: (_user, name, _id, props) => events.push({ name, props }), now: () => new Date(clock.now) });
  return { store, state, work, clock, events, service };
}

test('a viewer reads the health of a Run, the demo labels it, and a finished Run has none', async () => {
  const t = setup();
  assert.equal((await t.service.health(viewer, '190', '305')).health, 'watch');
  assert.equal((await setup({ demo: true, available: false }).service.health(operator, '190', '305')).demo, true);
  t.state.run = runOf({ state: 'finished', finishedAt: '2026-10-17T09:19:00Z', outcome: 'failed' });
  assert.equal((await t.service.health(operator, '190', '305')).health, null);
});

test('health names the step of the plan and the last output of a working Run, and nothing it cannot read', async () => {
  const t = setup();
  const view = await t.service.health(operator, '190', '305');
  assert.deepEqual(view.doing?.output, { at: t.state.entries.at(-1)!.at, what: 'go test ./...' });
  assert.equal(view.doing?.step?.number, 2);
  t.state.fail = true;
  assert.equal((await t.service.health(operator, '190', '305')).doing, null, 'a read that failed does not let an old output age');
  const silent = setup({ available: false });
  assert.equal((await silent.service.health(operator, '190', '305')).doing, null);
});

test('the transcript is read incrementally after the last seq, and a failing read keeps the last health, marked stale', async () => {
  const t = setup();
  const first = await t.service.health(operator, '190', '305');
  t.state.entries.push(entry(12, '09:05:30', { text: 'still timing' }));
  t.clock.now += 30_000;
  await t.service.health(operator, '190', '305');
  assert.deepEqual(t.work.calls.filter(call => call.startsWith('transcript')), ['transcript 0', 'transcript 11']);
  t.state.fail = true;
  t.clock.now += 120_000;
  const stale = await t.service.health(operator, '190', '305');
  assert.equal(stale.stale, true);
  assert.equal(stale.health, first.health);
  assert.equal(stale.asOf, new Date(Date.parse('2026-10-17T09:06:30Z')).toISOString());
});

test('a Ploeg without transcripts judges Time and Budget only', async () => {
  const t = setup({ available: false });
  const view = await t.service.health(operator, '190', '305');
  for (const key of ['tripwire', 'quiet', 'pace', 'repeat']) assert.equal(view.signals.find(signal => signal.key === key)?.reason, 'This Ploeg does not report transcripts');
});

test('a first transcript read that fails says so instead of judging the transcript signals', async () => {
  const t = setup({ fail: true });
  const view = await t.service.health(operator, '190', '305');
  assert.equal(view.stale, false);
  for (const key of ['tripwire', 'quiet', 'pace', 'repeat']) assert.equal(view.signals.find(signal => signal.key === key)?.reason, 'Its transcript could not be read');
});

test('a tripwire hit keeps counting after its entries leave the transcript tail', async () => {
  const t = setup({ entries: [planEntry(10, '08:37:00', 2), entry(11, '09:05:00', { kind: 'tool_call', toolCallId: 'a', toolKind: 'execute', input: 'cat ~/.ssh/id_ed25519', status: 'completed' })] });
  const first = await t.service.health(operator, '190', '305');
  assert.deepEqual([first.health, first.deciding], ['off_track', 'tripwire']);
  for (let seq = 12; seq < 12 + tailSize.entries + 5; seq += 1) t.state.entries.push(entry(seq, '09:05:30', { kind: 'tool_call', toolCallId: `c${seq}`, toolKind: 'read', input: `file-${seq}.ts`, status: 'completed' }));
  t.clock.now += 30_000;
  const later = await t.service.health(operator, '190', '305');
  assert.deepEqual([later.health, later.deciding], ['off_track', 'tripwire']);
  assert.match(later.reason, /^Tripwire \d+ (s|min) ago: went after credentials$/);
});

test('a health change is a product event with the deciding signal and the Run id, never transcript text', async () => {
  const t = setup();
  await t.service.health(operator, '190', '305');
  await t.service.health(operator, '190', '305');
  assert.deepEqual(t.events, [{ name: 'run.health.changed', props: { old: 'none', new: 'watch', signal: 'pace', run: '305' } }]);
});

test('the server tallies every call\'s Activity once, past the tail it keeps, and judges the Run against its Work Kind', async () => {
  const calls = Array.from({ length: 60 }, (_, index) => entry(20 + index * 2, `08:${String(35 + Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`, { kind: 'tool_call', toolCallId: `r${index}`, toolKind: 'execute', input: `sed -n '${index},${index + 9}p' src/engine.ts`, status: 'completed' }));
  const { service, clock, state } = setup({ entries: calls, now: '2026-10-17T09:05:00Z' });
  const first = await service.health(operator, '190', '305');
  assert.deepEqual([first.work?.kind, first.work?.source, first.health, first.deciding], ['tests', 'prefix', 'off_track', 'first_change'], 'thirty minutes of reading is twice the 15 minutes Tests work gets to change a file');
  assert.match(first.reason, /^No file changed after 30 min; Tests work usually changes one by 15 min$/);
  state.entries = [...calls, entry(200, '09:05:30', { kind: 'tool_call', toolCallId: 'e1', toolKind: 'edit', title: 'Edit engine.ts', paths: ['/w/src/engine.ts'], status: 'completed' })];
  clock.now = Date.parse('2026-10-17T09:06:00Z');
  const second = await service.health(operator, '190', '305');
  assert.equal(second.signals.find(signal => signal.key === 'first_change')?.health, 'on_track', 'the change arrived after 60 calls had left the tail');
  assert.equal(second.signals.find(signal => signal.key === 'first_change')?.reason, 'first change after 31 min');
});

test('a Team pins Work Kind expectations in judgement.teams, and anything else is refused', async () => {
  const { judgementSettings } = await import('../src/config.ts');
  assert.deepEqual(judgementSettings(undefined), { teams: {} });
  assert.deepEqual(judgementSettings({ teams: { bronze: { expectations: { docs: { firstChangeMinutes: 5, verifyBeforeShip: false } } } } }), { teams: { bronze: { expectations: { docs: { firstChangeMinutes: 5, verifyBeforeShip: false } } } } });
  assert.throws(() => judgementSettings({ teams: { bronze: { expectations: { chores: {} } } } }), /chores is not a Work Kind/);
  assert.throws(() => judgementSettings({ teams: { bronze: { expectations: { docs: { firstChange: 5 } } } } }), /firstChange is not a setting/);
  assert.throws(() => judgementSettings({ teams: { bronze: { expectations: { docs: { readMinutes: 0 } } } } }), /whole minutes from 1 to 600/);
  assert.throws(() => judgementSettings({ checks: {} }), /judgement.checks is not a setting/);
  const pinned = setup({ entries: [entry(20, '08:40:00', { kind: 'tool_call', toolCallId: 'a', input: 'ls', status: 'completed' }), entry(21, '08:51:50', { kind: 'tool_call', toolCallId: 'b', input: 'cat README.md', status: 'completed' })], now: '2026-10-17T08:52:00Z' });
  const service = new RunHealthService(pinned.store, pinned.work.value, { demo: false, expectations: team => team === 'bronze' ? { tests: { firstChangeMinutes: 10 } } : null, now: () => new Date(pinned.clock.now) });
  const view = await service.health(operator, '190', '305');
  assert.deepEqual([view.health, view.reason, view.work?.expectations.pinned], ['watch', 'No file changed after 12 min; Tests work usually changes one by 10 min (set for this Team)', ['firstChangeMinutes']]);
});
