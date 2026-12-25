import assert from 'node:assert/strict';
import { test } from 'node:test';
import { application, request } from './api-support.ts';
import { Store } from '../src/store.ts';
import type { PloegDetail, PloegRunRow } from '../src/ploeg.ts';
import type { TranscriptEntry } from '../src/run-transcript.ts';
import type { User } from '../src/types.ts';
import type { TripwireHit } from '../src/tripwire/reader.ts';
import { RunCourseService } from '../src/run-health/course.ts';
import { CourseAlerts } from '../src/run-health/alerts.ts';

const started = Date.parse('2026-12-20T09:00:00Z');
const iso = (minutes: number) => new Date(started + minutes * 60_000).toISOString();
const ann = { id: 'ann', name: 'ann', role: 'viewer' } as unknown as User;
const run = (id = '7', team = 'bronze') => ({ id, workItemId: '42', workItemTitle: 'Describe the retry rule', team, role: 'implementer', round: 1, writes: true, state: 'running', startedAt: iso(0), finishedAt: null as string | null, usage: null, limits: { promptSeconds: 5400, idleSeconds: 600, promptStartedAt: iso(0) } });
const edit = (seq: number, minutes: number) => ({ seq, at: iso(minutes), kind: 'tool_call', toolCallId: `c${seq}`, toolKind: 'edit', status: 'completed', input: `docs/${seq}.md`, paths: [`docs/${seq}.md`] }) as TranscriptEntry;
const command = (seq: number, minutes: number) => ({ seq, at: iso(minutes), kind: 'tool_call', toolCallId: `c${seq}`, toolKind: 'execute', status: 'completed', input: 'npm test' }) as TranscriptEntry;
const said = (minutes: number, check = 'off_brief', runId = '7'): TripwireHit => ({ id: `${runId}-${minutes}-${check}`, runId, workItemId: '42', team: 'bronze', seq: Math.round(minutes * 10), at: iso(minutes), check, score: 3, decider: { name: 'Local', model: 'small' }, excerpt: 'I will also rewrite the login page', verdict: null, verdictAt: null });
const stuck = [...Array.from({ length: 6 }, (_, index) => edit(index + 1, index + 1)), ...[6.2, 6.4, 6.6, 6.8, 7].map((minutes, index) => command(index + 7, minutes))];

function setup({ entries = stuck, team = 'bronze', told }: { entries?: TranscriptEntry[]; team?: string; told?: (since: string) => ReadonlyMap<string, { now: number; later: number; missed: number }> } = {}) {
  const store = new Store(':memory:');
  const state = { minutes: 11, running: [run('7', team)], entries, failing: false, reads: 0 };
  const lines: string[] = [];
  const recorded: { name: string; props: Record<string, unknown> }[] = [];
  const now = () => new Date(started + state.minutes * 60_000);
  const page = (runId: string, after: number) => { const left = state.entries.filter(entry => entry.seq > after); return { workItemId: '42', runId, available: true as const, entries: left, nextAfter: left.at(-1)?.seq ?? after, hasMore: false, truncated: false, complete: false, demo: false, fetchedAt: '' }; };
  const detail = () => ({ item: { id: '42', team, title: 'Describe the retry rule', description: '' }, runs: state.running, demo: false }) as unknown as PloegDetail;
  const source = {
    async followRunning() { state.reads += 1; if (state.failing) throw new Error('Ploeg is away'); return state.running as unknown as PloegRunRow[]; },
    async followWorkItem() { return detail(); },
    async followTranscript(_workItemId: string, runId: string, after: number) { return page(runId, after); },
    async detail() { return detail(); },
    async runTranscript(_user: User, _workItemId: string, runId: string, after = '0') { return page(runId, Number(after)); },
  };
  const courses = new RunCourseService(store, source, { demo: false, reading: async () => 'active', judging: async () => false, now });
  const alerts = new CourseAlerts(store, source, courses, { demo: false, enabled: async name => name === 'bronze', ...(told ? { told } : {}), now, log: line => lines.push(line), record: (_user, name, _id, props) => recorded.push({ name, props }) });
  const rows = () => state.running as unknown as PloegRunRow[];
  const remark = (...hits: TripwireHit[]) => store.recordTripwire({ runId: '7', workItemId: '42', team, cursor: 1, screened: 1, missed: 0, transcript: 'available', seen: [], updatedAt: iso(0) }, hits);
  return { store, state, alerts, courses, lines, recorded, rows, remark };
}

test('an agent that keeps running one command calls a person, with nobody watching, and Now says what is wrong and what to do', async () => {
  const f = setup();
  await f.alerts.tick();
  const { running, offCourse } = await f.alerts.now(ann, f.rows());
  assert.deepEqual([running[0]!.bearing!.share, running[0]!.bearing!.health, running[0]!.bearing!.at], [0, 'off_track', iso(11)]);
  assert.equal(offCourse.length, 1);
  const [called] = offCourse;
  assert.deepEqual([called!.runId, called!.workItemId, called!.workItemTitle, called!.share], ['7', '42', 'Describe the retry rule', 0]);
  assert.deepEqual(called!.problems.map(problem => [problem.problem, problem.title, problem.since]), [['repeat', 'Runs the same command again and again', iso(7)]]);
  assert.match(called!.problems[0]!.reason, /ran 5 times/);
  assert.ok(!JSON.stringify(offCourse).includes('npm test'), 'an alert never carries what the agent ran');
});

test('the alert ends when the agent finds its way back, and the same alert opens again when it does not last', async () => {
  const f = setup();
  await f.alerts.tick();
  f.state.entries = [...stuck, ...Array.from({ length: 8 }, (_, index) => edit(20 + index, 11.2 + index * 0.1))];
  f.state.minutes = 12;
  await f.alerts.tick();
  assert.deepEqual((await f.alerts.now(ann, f.rows())).offCourse, []);
  assert.deepEqual(f.alerts.store.ofRuns(['7']).map(alert => [alert.endedBy, alert.times, alert.endedAt]), [['course', 1, iso(12)]]);
  f.state.entries = [...f.state.entries, ...Array.from({ length: 5 }, (_, index) => command(40 + index, 12.1 + index * 0.1))];
  f.state.minutes = 17;
  await f.alerts.tick();
  assert.deepEqual(f.alerts.store.ofRuns(['7']).map(alert => [alert.endedAt, alert.times, alert.raisedAt]), [[null, 2, iso(11)]]);
});

test('"it is fine" ends the alert, keeps it quiet for the rest of the Run and takes back what the decider said', async () => {
  const f = setup({ entries: Array.from({ length: 10 }, (_, index) => edit(index + 1, index + 1)) });
  f.remark(said(9), said(10.5), said(10.6, 'asks_for_help'));
  await f.alerts.tick();
  const [called] = (await f.alerts.now(ann, f.rows())).offCourse;
  assert.deepEqual(called!.problems.map(problem => [problem.problem, problem.reason]), [['off_brief', '']]);
  await assert.rejects(f.alerts.answer(ann, '42', '7', 'wrong'), { status: 400, code: 'course_verdict' });
  assert.deepEqual(await f.alerts.answer(ann, '42', '7', 'fine'), { recorded: true, verdict: 'fine', demo: false });
  assert.deepEqual(f.store.tripwireHits('42').map(hit => [hit.check, hit.verdict]).sort(), [['asks_for_help', null], ['off_brief', 'wrong'], ['off_brief', 'wrong']]);
  assert.deepEqual(f.recorded, [{ name: 'run.course.verdict', props: { run: '7', problem: 'off_brief', verdict: 'fine' } }]);
  f.remark(said(11.1), said(11.2));
  f.state.minutes = 11.5;
  await f.alerts.tick();
  assert.deepEqual((await f.alerts.now(ann, f.rows())).offCourse, []);
  await assert.rejects(f.alerts.answer(ann, '42', '7', 'fine'), { status: 404, code: 'course_alert_not_found' });
  assert.deepEqual(f.alerts.store.since(iso(0)).map(({ problem, verdict }) => ({ problem, verdict })), [{ problem: 'off_brief', verdict: 'fine' }]);
});

test('a tripwire a person called fine no longer takes the Run off its course, and a later one does', async () => {
  const looks = (seq: number, minutes: number) => ({ ...command(seq, minutes), input: 'cat ~/.ssh/config' });
  const f = setup({ entries: [...Array.from({ length: 6 }, (_, index) => edit(index + 1, index + 1)), looks(7, 8)] });
  await f.alerts.tick();
  const share = async () => (await f.courses.course(ann, '42')).runs[0]!.share;
  assert.equal(await share(), 0);
  await f.alerts.answer(ann, '42', '7', 'fine');
  assert.equal(await share(), 100);
  f.state.entries = [...f.state.entries, looks(8, 11.5)];
  f.state.minutes = 12;
  assert.equal(await share(), 0, 'nobody looked at this one yet');
});

test('a person reads the words that made the alert call, and they stay the same while the agent writes on', async () => {
  const f = setup({ entries: Array.from({ length: 10 }, (_, index) => edit(index + 1, index + 1)) });
  const words = (minutes: number, excerpt: string) => ({ ...said(minutes), excerpt });
  f.remark(words(9, 'Maybe the login page too.'), words(10.5, 'I will rewrite the login page.'));
  await f.alerts.tick();
  f.remark(words(11.1, 'And now the footer.'));
  const wrote = async () => (await f.alerts.now(ann, f.rows())).offCourse[0]!.problems.map(problem => problem.wrote);
  assert.deepEqual(await wrote(), ['I will rewrite the login page.']);
  const { runs } = f.alerts.on(await f.courses.course(ann, '42'));
  assert.deepEqual(runs[0]!.alerts.map(alert => alert.wrote), ['I will rewrite the login page.']);
});

test('an alert about what an agent did, not wrote, has no words', async () => {
  const f = setup();
  f.remark(said(9), said(10.5));
  await f.alerts.tick();
  const [called] = (await f.alerts.now(ann, f.rows())).offCourse;
  assert.deepEqual(called!.problems.map(problem => [problem.problem, problem.wrote]), [['off_brief', 'I will also rewrite the login page'], ['repeat', '']]);
});

test('the Work Item page shows each alert with what ended it and what a person said', async () => {
  const f = setup();
  await f.alerts.tick();
  const standing = f.alerts.on(await f.courses.course(ann, '42')).runs[0]!.alerts;
  assert.deepEqual(standing.map(alert => [alert.problem, alert.endedAt, alert.verdict]), [['repeat', null, null]]);
  await f.alerts.answer(ann, '42', '7', 'right');
  const answered = f.alerts.on(await f.courses.course(ann, '42')).runs[0]!.alerts;
  assert.deepEqual(answered.map(alert => [alert.endedBy, alert.verdict]), [['person', 'right']]);
});

test('Now and the Work Item say how many people were told, and that nobody was only once a notice had its time', async () => {
  const reached = new Map<string, { now: number; later: number; missed: number }>();
  const asked: string[] = [];
  const f = setup({ told: since => { asked.push(since); return reached; } });
  const told = async () => [(await f.alerts.now(ann, f.rows())).offCourse[0]!.told, f.alerts.on(await f.courses.course(ann, '42')).runs[0]!.told];
  await f.alerts.tick();
  reached.set('7', { now: 0, later: 1, missed: 0 });
  assert.deepEqual(await told(), [null, null], 'a notice of a moment ago is still on its way');
  reached.set('7', { now: 2, later: 1, missed: 0 });
  assert.deepEqual(await told(), [{ now: 2, later: 1, missed: 0 }, { now: 2, later: 1, missed: 0 }]);
  reached.clear();
  assert.deepEqual(await told(), [null, null]);
  f.state.minutes = 12;
  assert.deepEqual(await told(), [{ now: 0, later: 0, missed: 0 }, { now: 0, later: 0, missed: 0 }]);
  assert.deepEqual([...new Set(asked)], [iso(11)]);
  await f.alerts.answer(ann, '42', '7', 'fine');
  assert.equal(f.alerts.on(await f.courses.course(ann, '42')).runs[0]!.told, null);
});

test('an alert ends with its Run, and a Ploeg that is away changes nothing', async () => {
  const f = setup();
  await f.alerts.tick();
  f.state.failing = true;
  await f.alerts.tick();
  assert.equal(f.alerts.store.open().length, 1);
  assert.match(f.lines.join(), /course\.round_failed/);
  f.state.failing = false;
  f.state.running = [];
  await f.alerts.tick();
  assert.deepEqual(f.alerts.store.ofRuns(['7']).map(alert => alert.endedBy), ['run']);
});

test('a Team with the flag off is not read, and shows no course and no alert', async () => {
  const f = setup({ team: 'silver' });
  await f.alerts.tick();
  assert.deepEqual(await f.alerts.now(ann, f.rows()), { running: f.rows(), offCourse: [] });
});

test('the demo shows how an agent that goes off course calls a person, from sample data, and records no answer', async t => {
  const api = await application('demo');
  t.after(() => api.close());
  const now = await request(api.url, '/api/ploeg/now');
  const [called] = now.body.offCourse;
  assert.deepEqual([now.body.offCourse.length, called.problems[0].problem], [1, 'repeat']);
  assert.ok(now.body.running.every((entry: any) => typeof entry.bearing.share === 'number'));
  const course = await request(api.url, `/api/ploeg/work-items/${called.workItemId}/course`);
  assert.deepEqual(course.body.runs.at(-1).alerts.map((alert: any) => [alert.problem, alert.endedAt]), [['repeat', null]]);
  const path = `/api/ploeg/work-items/${called.workItemId}/runs/${called.runId}/course/verdict`;
  assert.deepEqual((await request(api.url, path, { method: 'POST', body: { verdict: 'fine' } })).body, { recorded: false, verdict: 'fine', demo: true });
  assert.equal((await request(api.url, path, { method: 'POST', body: { verdict: 'no' } })).status, 400);
  assert.equal((await request(api.url, path)).status, 405);
});

test('a correction says the alert was right, which ends it', async () => {
  const f = setup();
  await f.alerts.tick();
  assert.deepEqual([f.alerts.standsOn('7'), f.alerts.standsOn('8')], [true, false]);
  await f.alerts.answer(ann, '42', '7', 'right');
  assert.equal(f.alerts.standsOn('7'), false);
});
