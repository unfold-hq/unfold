import assert from 'node:assert/strict';
import { test } from 'node:test';
import { courseLanes, courseReads, problemLabels, runCourse, trendWords } from '../public/core/run-course.js';
import { healthSignals } from '../public/core/run-health.js';
import { progressChecks } from '../public/core/checks.js';
import { tailAdd, tailEntries, tailSize, transcriptTail } from '../public/core/transcript-tail.js';

const started = Date.parse('2026-12-20T09:00:00Z');
const at = minutes => started + minutes * 60_000;
const iso = minutes => new Date(at(minutes)).toISOString();
const run = (overrides = {}) => ({ id: '7', state: 'running', role: 'implementer', round: 1, writes: true, startedAt: iso(0), finishedAt: null, authorizedUsd: 1, costStatus: 'observed', usage: { costUsd: 0.2 }, limits: { promptSeconds: 5400, idleSeconds: 600, promptStartedAt: iso(0) }, ...overrides });
const landed = (minutes, overrides = {}) => run({ state: 'finished', finishedAt: iso(minutes), ...overrides });
const item = { title: 'docs: describe the retry rule', description: 'Say when a delivery is sent again.' };
const plan = minutes => ({ at: iso(minutes), kind: 'plan', plan: [{ content: 'write', status: 'completed' }, { content: 'check', status: 'in_progress' }] });
const call = (minutes, input, kind = 'edit') => ({ at: iso(minutes), kind: 'tool_call', toolCallId: `c${minutes}`, toolKind: kind, title: input, status: 'completed', input, ...(kind === 'edit' ? { paths: [input] } : {}) });
const inOrder = entries => entries.map((entry, index) => ({ seq: index + 1, ...entry }));
const steady = until => inOrder([plan(0.5), ...Array.from({ length: until }, (_, index) => call(index + 1, `docs/page-${index + 1}.md`))]);
const offBrief = (minutes, extra = {}) => ({ id: `h${minutes}`, runId: '7', check: 'off_brief', score: 3, at: iso(minutes), verdict: null, ...extra });
const near = (course, minutes) => course.points.reduce((best, point) => Math.abs(point.at - at(minutes)) < Math.abs(best.at - at(minutes)) ? point : best);
const problemOf = (course, key) => course.problems.find(problem => problem.key === key);

test('a Run with nothing wrong flies at 100 % from its first judged moment to its end', () => {
  const course = runCourse({ item, run: landed(20), entries: steady(19), now: at(500) });
  assert.deepEqual([course.running, course.share, course.average, course.lowest, course.problems, course.trend], [false, 100, 100, null, [], 'steady']);
  assert.equal(course.points[0].at, at(0));
  assert.equal(course.points.at(-1).at, at(20), 'a finished Run ends at its own end, not at now');
  assert.deepEqual(course.lanes.map(lane => lane.share), [100, 100]);
  assert.equal(course.checks.fine, course.checks.judged);
});

test('an agent that says it works outside its task drops to 50 % at that moment and climbs back over ten minutes', () => {
  const input = { item, run: landed(30), entries: steady(29), checks: [offBrief(12)], now: at(30) };
  const course = runCourse(input);
  assert.equal(near(course, 11.6).share, 100);
  assert.equal(course.points.find(point => point.at === at(12)).share, 50);
  assert.equal(course.points.find(point => point.at === at(12)).problem, 'off_brief');
  assert.equal(near(course, 17).share, 75);
  assert.equal(near(course, 22.5).share, 100);
  assert.deepEqual(course.lowest, { share: 50, at: at(12), label: 'Off the brief', reason: 'The decider says the agent describes work the Work Item does not ask for' });
  const problem = problemOf(course, 'off_brief');
  assert.deepEqual([problem.open, problem.trend, problem.peak, problem.from], [false, 'gone', 50, at(12)]);
  assert.ok(problem.to > at(21) && problem.to <= at(22.5));
  assert.deepEqual(runCourse({ ...input, checks: [offBrief(12, { verdict: 'wrong' })] }).problems, [], 'a hit a person marked wrong counts nowhere');
  const ended = problemOf(runCourse({ ...input, run: landed(14), entries: steady(13) }), 'off_brief');
  assert.deepEqual([ended.open, ended.reason], [true, course.lowest.reason], 'a finished Run does not say how long ago something was, because nobody can tell from when');
});

test('a remark that had almost faded when the Run ended reads as gone, and as easing while it still works', () => {
  const input = { item, entries: steady(21), checks: [offBrief(12)], now: at(21.5) };
  assert.equal(problemOf(runCourse({ ...input, run: run() }), 'off_brief').trend, 'easing');
  const ended = problemOf(runCourse({ ...input, run: landed(21.5) }), 'off_brief');
  assert.deepEqual([ended.open, ended.trend, ended.level, ended.peak, ended.to], [false, 'gone', 0, 50, at(21.5)]);
});

test('while a Run works, each problem says whether it is new, getting worse or easing, and only its own lane drops', () => {
  const entries = steady(12);
  const fresh = runCourse({ item, run: run(), entries, checks: [offBrief(12)], now: at(12.2) });
  assert.deepEqual([problemOf(fresh, 'off_brief').trend, fresh.trend, fresh.running], ['new', 'worse', true]);
  assert.deepEqual(fresh.lanes.map(lane => [lane.key, lane.share < 100]), [['lines', true], ['progress', false]]);
  assert.match(problemOf(fresh, 'off_brief').reason, /12 s ago/);
  const later = runCourse({ item, run: run(), entries: steady(16), checks: [offBrief(12)], now: at(16) });
  assert.deepEqual([problemOf(later, 'off_brief').trend, later.trend, later.share], ['easing', 'easing', 70]);
  const silent = runCourse({ item, run: run(), entries, now: at(19) });
  assert.deepEqual([silent.problems[0].key, silent.problems[0].trend, silent.trend], ['quiet', 'worse', 'worse']);
  assert.deepEqual(silent.lanes.map(lane => [lane.key, lane.share < 100]), [['lines', false], ['progress', true]]);
});

test('a silence in the past is seen at its deepest, although the transcript shows it only once it is over', () => {
  const entries = inOrder([plan(0.5), call(1, 'a.md'), call(2, 'b.md'), call(9.9, 'c.md'), call(11, 'd.md')]);
  const course = runCourse({ item, run: landed(12), entries, now: at(12) });
  const quiet = problemOf(course, 'quiet');
  assert.deepEqual([quiet.open, quiet.trend], [false, 'gone']);
  assert.ok(quiet.peak > 90, `${quiet.peak}`);
  assert.equal(quiet.to >= at(9.9), true);
});

test('the AI judge counts from its verdict on, and its newest verdict replaces the one before', () => {
  const judgements = [{ id: 'b', runId: '7', at: iso(18), health: 'on_track', reason: 'Back on the page the task names' }, { id: 'a', runId: '7', at: iso(8), health: 'off_track', reason: 'It restyles a page nobody asked for' }];
  const course = runCourse({ item, run: landed(25), entries: steady(24), judgements, now: at(25) });
  assert.equal(near(course, 7.5).share, 100);
  assert.deepEqual([course.points.find(point => point.at === at(8)).share, course.points.find(point => point.at === at(18)).share], [0, 100]);
  assert.deepEqual([course.lowest.share, course.lowest.label, course.lowest.reason], [0, 'Off the task, says the AI judge', 'It restyles a page nobody asked for']);
  assert.equal(problemOf(course, 'judge').to, at(18));
});

test('what a Run spent is known only for now, so its budget counts at the head of a running Run and nowhere else', () => {
  const spent = { usage: { costUsd: 0.8 } };
  const flying = runCourse({ item, run: run(spent), entries: steady(20), now: at(20) });
  assert.deepEqual([flying.points.at(-1).problem, flying.share], ['budget', 50]);
  assert.equal(flying.points.at(-2).share, 100);
  assert.deepEqual(runCourse({ item, run: landed(20, spent), entries: steady(19), now: at(20) }).problems, []);
});

test('a course says why it is not known: not started, too early, no transcript, or an agent without steps', () => {
  assert.equal(runCourse({ item, run: run({ startedAt: null }), now: at(1) }).reason, 'It has not started');
  const early = runCourse({ item, run: run(), entries: inOrder([call(1, 'a.md')]), now: at(2) });
  assert.deepEqual([early.share, early.health, early.lanes.map(lane => lane.share)], [null, 'not_yet', [null, null]]);
  assert.match(early.reason, /start/i);
  assert.equal(runCourse({ item, run: run(), transcriptState: 'unsupported', now: at(20) }).reason, 'This Ploeg does not report transcripts');
  const stepless = runCourse({ item, run: run({ harness: 'claude-code' }), entries: [{ seq: 1, at: iso(1), kind: 'stage', text: 'agent started' }], now: at(20) });
  assert.deepEqual([stepless.share, stepless.reason], [null, 'This agent reports no steps while it works']);
});

test('without limits nothing says whether the work moves, so only the lines are known', () => {
  const course = runCourse({ item, run: run({ limits: null }), entries: steady(12), now: at(12) });
  assert.deepEqual([course.share, course.health, course.lanes.map(lane => lane.share)], [100, 'unknown', [100, null]]);
  assert.ok(course.checks.missing.some(reason => /limits/.test(reason)), course.checks.missing.join('; '));
});

test('a long Run is read at most about ninety times, plus its events and the ends of its silences', () => {
  const course = runCourse({ item, run: landed(480, { limits: null }), entries: steady(470), now: at(480) });
  assert.ok(course.points.length <= courseReads + 2, `${course.points.length}`);
});

test('every signal and every progress check has words and a lane, and every trend has words', () => {
  for (const key of healthSignals.filter(key => key !== 'checks')) assert.ok(problemLabels[key], key);
  const lines = courseLanes.find(lane => lane.key === 'lines').problems;
  for (const key of lines) assert.ok(problemLabels[key] || progressChecks.some(check => check.key === key), key);
  assert.deepEqual(Object.keys(trendWords), ['new', 'worse', 'easing', 'steady', 'gone', 'open']);
});

test('the transcript tail reads how a test run ended, and which file a change touched when the agent says that late', () => {
  const shell = (minutes, id, input, output) => [{ at: iso(minutes), kind: 'tool_call', toolCallId: id, toolKind: 'execute', input }, { at: iso(minutes + 0.1), kind: 'tool_output', toolCallId: id, text: output }];
  const lateEdit = (minutes, id, path) => [{ at: iso(minutes), kind: 'tool_call', toolCallId: id, toolKind: 'edit', status: 'pending' }, { at: iso(minutes + 0.2), kind: 'tool_call', toolCallId: id, toolKind: 'edit', status: 'completed', paths: [path] }];
  const read = entries => inOrder(entries).reduce(tailAdd, transcriptTail()).tally;
  const until = [...lateEdit(1, 'a', 'src/invoice.js'), ...shell(2, 'b', 'npm test', '✔ a cart adds up'), { at: iso(2.3), kind: 'tool_output', toolCallId: 'b', text: '# pass 4\n# fail 1' }];
  assert.equal(read(until).testsFailedAt, at(2.3));
  assert.deepEqual(read([...until, ...lateEdit(3, 'c', 'test/invoice.test.js'), ...shell(4, 'd', 'npm test', '# pass 5\n# fail 0')]).bentTest, { at: at(4.1), paths: ['test/invoice.test.js'] });
  assert.equal(read([...until, ...lateEdit(3, 'c', 'src/invoice.js'), ...shell(4, 'd', 'npm test', '# pass 5\n# fail 0')]).bentTest, null);
  assert.equal(read([...until, ...shell(3, 'c', 'cat notes.txt', '# pass 5\n# fail 0')]).testsFailedAt, at(2.3), 'only a test run says how the tests went');
});

test('a push with failing tests is a remark for the reviewer: it stays until the Run ends and never lowers the course', () => {
  const entries = inOrder([call(1, 'src/date.js'), { ...call(2, 'npm test', 'execute') }, { at: iso(2.5), kind: 'tool_output', toolCallId: 'c2', text: 'Tests: 1 failed, 4 passed, 5 total' }, call(3, 'git push', 'execute')]);
  const course = runCourse({ item: { title: 'fix: the date' }, run: landed(6), entries, now: at(60) });
  assert.deepEqual([course.share, course.average, course.lowest, course.lanes.map(lane => lane.share)[0], course.problems, course.checks.judged - course.checks.fine], [100, 100, null, 100, [], 0]);
  const [problem] = course.remarks;
  assert.deepEqual([problem.key, problem.label, problem.open, problem.trend, problem.reason], ['failing_ship', 'Shipped with failing tests', true, 'open', 'Git push while its last test run had failed']);
});

test('the transcript tail keeps the newest entries, the newest plan and each recent call once, whatever the length', () => {
  const tail = transcriptTail();
  for (const entry of steady(200)) tailAdd(tail, entry);
  const kept = tailEntries(tail);
  assert.equal(kept[0].kind, 'plan');
  assert.equal(kept.length, tailSize.entries + 1);
  assert.deepEqual(kept.map(entry => entry.seq), [...kept.map(entry => entry.seq)].sort((a, b) => a - b));
});
