import assert from 'node:assert/strict';
import { test } from 'node:test';
import { application, request } from './api-support.ts';
import { Store } from '../src/store.ts';
import type { PloegDetail } from '../src/ploeg.ts';
import type { RunTranscript, TranscriptEntry } from '../src/run-transcript.ts';
import type { User } from '../src/types.ts';
import { courseLimits, RunCourseService, type CourseReading } from '../src/run-health/course.ts';

const started = Date.parse('2026-12-20T09:00:00Z');
const iso = (minutes: number) => new Date(started + minutes * 60_000).toISOString();
const user = { id: 'u', name: 'u', role: 'operator' } as unknown as User;
const run = (id: string, from: number, to: number | null) => ({ id, workItemId: '42', team: 'bronze', role: 'implementer', round: 1, writes: true, state: to === null ? 'running' : 'finished', startedAt: iso(from), finishedAt: to === null ? null : iso(to), usage: null, limits: { promptSeconds: 5400, idleSeconds: 600, promptStartedAt: iso(from) } });
const entry = (seq: number, minutes: number): TranscriptEntry => ({ seq, at: iso(minutes), kind: 'tool_call', toolCallId: `c${seq}`, toolKind: 'edit', status: 'completed', input: `docs/${seq}.md`, paths: [`docs/${seq}.md`] } as TranscriptEntry);

function setup({ runs, entries, pageSize = 500, reading = 'active' as CourseReading, available = true }: { runs: ReturnType<typeof run>[]; entries: Record<string, TranscriptEntry[]>; pageSize?: number; reading?: CourseReading; available?: boolean }) {
  const store = new Store(':memory:');
  const reads: string[] = [];
  const state = { minutes: 60, failing: false };
  const workItems = {
    async detail() { return { item: { id: '42', team: 'bronze', title: 'docs: describe the retry rule', description: '' }, runs, demo: false } as unknown as PloegDetail; },
    async runTranscript(_user: User, workItemId: string, runId: string, after = '0'): Promise<RunTranscript> {
      reads.push(`${runId}@${after}`);
      if (state.failing) throw new Error('Ploeg is away');
      if (!available) return { workItemId, runId, available: false, reason: 'unsupported', message: '', entries: [], nextAfter: 0, hasMore: false, truncated: false, complete: true, demo: false, fetchedAt: '' };
      const left = (entries[runId] ?? []).filter(each => each.seq > Number(after));
      const page = left.slice(0, pageSize);
      return { workItemId, runId, available: true, entries: page, nextAfter: page.at(-1)?.seq ?? Number(after), hasMore: left.length > page.length, truncated: false, complete: left.length <= page.length && runs.find(each => each.id === runId)!.state !== 'running', demo: false, fetchedAt: '' };
    },
  };
  const service = new RunCourseService(store, workItems, { demo: false, reading: async () => reading, judging: async () => false, now: () => new Date(started + state.minutes * 60_000) });
  return { service, store, reads, state };
}

test('the course covers every started Run, oldest first, over all transcript pages, and a finished Run is read once', async () => {
  const entries = { '8': Array.from({ length: 12 }, (_, index) => entry(index + 1, 25 + index)), '7': Array.from({ length: 12 }, (_, index) => entry(index + 1, 1 + index)) };
  const { service, reads } = setup({ runs: [run('8', 24, 38), run('7', 0, 14)], entries, pageSize: 5 });
  const first = await service.course(user, '42');
  assert.deepEqual(first.runs.map(each => each.runId), ['7', '8']);
  assert.deepEqual([first.reading, first.judging, first.demo], ['active', false, false]);
  assert.ok(first.runs.every(each => each.share === 100 && each.points.length > 10));
  assert.deepEqual(reads.filter(each => each.startsWith('7@')), ['7@0', '7@5', '7@10']);
  await service.course(user, '42');
  assert.equal(reads.length, 6, 'both Runs ended, so nothing is read again');
});

test('a running Run is read on from its cursor, at most every five seconds, and once more after it ends', async () => {
  const entries = { '7': Array.from({ length: 10 }, (_, index) => entry(index + 1, 1 + index)) };
  const runs = [run('7', 0, null)];
  const { service, reads, state } = setup({ runs, entries });
  state.minutes = 11;
  const flying = await service.course(user, '42');
  assert.equal(flying.runs[0]!.running, true);
  assert.equal(await service.course(user, '42').then(course => course.runs[0]!.points.length), flying.runs[0]!.points.length);
  assert.deepEqual(reads, ['7@0'], 'a second viewer within five seconds gets the same answer');
  state.minutes += courseLimits.freshMs / 60_000;
  entries['7'].push(entry(11, 11.05));
  await service.course(user, '42');
  assert.deepEqual(reads, ['7@0', '7@10']);
  Object.assign(runs[0]!, { state: 'finished', finishedAt: iso(11.1) });
  const ended = await service.course(user, '42');
  assert.deepEqual([ended.runs[0]!.running, reads.length], [false, 3]);
  await service.course(user, '42');
  assert.equal(reads.length, 3);
});

test('a decider hit or a verdict that comes later changes the course of a finished Run', async () => {
  const { service, store } = setup({ runs: [run('7', 0, 14)], entries: { '7': Array.from({ length: 12 }, (_, index) => entry(index + 1, 1 + index)) } });
  assert.equal((await service.course(user, '42')).runs[0]!.lowest, null);
  store.recordTripwire({ runId: '7', workItemId: '42', team: 'bronze', cursor: 12, screened: 1, missed: 0, transcript: 'available', seen: [], updatedAt: iso(14) }, [{ id: '7-6-off_brief', runId: '7', workItemId: '42', team: 'bronze', seq: 6, at: iso(6), check: 'off_brief', score: 3, decider: { name: 'd', model: 'm' }, excerpt: 'x', verdict: null, verdictAt: null }]);
  const course = (await service.course(user, '42')).runs[0]!;
  assert.deepEqual([course.lowest?.share, course.lowest?.label], [50, 'Off the brief']);
  store.setTripwireVerdict('7-6-off_brief', 'wrong', 'u', iso(15));
  assert.equal((await service.course(user, '42')).runs[0]!.lowest, null, 'marked wrong, it no longer counts');
});

test('a Ploeg without transcripts or a failed read says so, and a later read that works draws the course', async () => {
  const none = await setup({ runs: [run('7', 0, 14)], entries: {}, available: false }).service.course(user, '42');
  assert.deepEqual([none.runs[0]!.share, none.runs[0]!.reason], [null, 'This Ploeg does not report transcripts']);
  const { service, state } = setup({ runs: [run('7', 0, 14)], entries: { '7': Array.from({ length: 12 }, (_, index) => entry(index + 1, 1 + index)) } });
  state.failing = true;
  assert.equal((await service.course(user, '42')).runs[0]!.reason, 'Its transcript could not be read');
  state.failing = false;
  assert.equal((await service.course(user, '42')).runs[0]!.share, 100);
});

test('the demo shows an illustrative course, labelled demo, that agrees with the running Run\'s health', async t => {
  const api = await application('demo');
  t.after(() => api.close());
  const flying = await request(api.url, '/api/ploeg/work-items/102/course');
  assert.equal(flying.status, 200, flying.text);
  assert.deepEqual([flying.body.demo, flying.body.reading, flying.body.judging], [true, 'off', false]);
  const health = await request(api.url, '/api/ploeg/work-items/102/runs/51/health');
  assert.equal(flying.body.runs[0].health, health.body.health);
  assert.ok(flying.body.runs[0].lowest.share < 60);
  const landed = await request(api.url, '/api/ploeg/work-items/105/course');
  assert.deepEqual(landed.body.runs.map((each: { runId: string; running: boolean }) => [each.runId, each.running]), [['50', false], ['53', false]]);
  assert.deepEqual((await request(api.url, '/api/ploeg/work-items/110/course')).body.runs, []);
  assert.equal((await request(api.url, '/api/ploeg/work-items/999999/course')).status, 404);
  assert.equal((await request(api.url, '/api/ploeg/work-items/102/course', { method: 'POST', body: {} })).status, 405);
});
