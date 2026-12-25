import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alertRule, alertRules, courseAlerts } from '../public/core/course-alert.js';
import { problemLabels, runCourse, withMoments } from '../public/core/run-course.js';
import { progressChecks } from '../public/core/checks.js';

const started = Date.parse('2026-12-20T09:00:00Z');
const at = minutes => started + minutes * 60_000;
const iso = minutes => new Date(at(minutes)).toISOString();
const item = { title: 'docs: describe the retry rule', description: 'Say when a delivery is sent again.' };
const run = (overrides = {}) => ({ id: '7', state: 'running', role: 'implementer', round: 1, writes: true, startedAt: iso(0), finishedAt: null, authorizedUsd: 1, costStatus: 'observed', usage: { costUsd: 0.2 }, limits: { promptSeconds: 5400, idleSeconds: 600, promptStartedAt: iso(0) }, ...overrides });
const call = (minutes, input, kind = 'edit') => ({ at: iso(minutes), kind: 'tool_call', toolCallId: `c${minutes}`, toolKind: kind, title: input, status: 'completed', input, ...(kind === 'edit' ? { paths: [input] } : {}) });
const inOrder = entries => entries.map((entry, index) => ({ seq: index + 1, ...entry }));
const plan = minutes => ({ at: iso(minutes), kind: 'plan', plan: [{ content: 'write', status: 'completed' }, { content: 'check', status: 'in_progress' }] });
const steady = until => [plan(0.5), ...Array.from({ length: until }, (_, index) => call(index + 1, `docs/page-${index + 1}.md`))];
const hit = (minutes, check, extra = {}) => ({ id: `${check}-${minutes}`, runId: '7', check, score: 3, at: iso(minutes), verdict: null, ...extra });
const alertsOf = ({ entries = steady(12), checks = [], minutes = 12, ...rest }) => courseAlerts({ course: runCourse({ item, run: run(), entries: inOrder(entries), checks, now: at(minutes), ...rest }), checks, now: at(minutes) });
const problems = alerts => alerts.map(alert => alert.problem);

test('a Run on course calls nobody', () => {
  assert.deepEqual(alertsOf({}), []);
});

test('one remark about other work is a passing thought, a second within ten minutes calls a person', () => {
  assert.deepEqual(alertsOf({ checks: [hit(11, 'off_brief')] }), []);
  const [alert] = alertsOf({ checks: [hit(9, 'off_brief'), hit(11, 'off_brief')] });
  assert.deepEqual([alert.problem, alert.title, alert.since, alert.reason], ['off_brief', 'Works on something the task does not ask for', at(9), '']);
  assert.deepEqual(alertsOf({ checks: [hit(0.5, 'off_brief'), hit(11.5, 'off_brief')] }), [], 'a remark of eleven minutes ago no longer counts');
  assert.deepEqual(alertsOf({ checks: [hit(9, 'off_brief', { verdict: 'wrong' }), hit(11, 'off_brief')] }), [], 'a remark a person marked wrong counts nowhere');
  assert.deepEqual(alertsOf({ checks: [hit(9, 'off_brief', { score: 2 }), hit(11, 'off_brief')] }), [], 'a remark the decider doubts does not count');
});

const reading = until => [plan(0.5), ...Array.from({ length: until }, (_, index) => call(index + 1, `docs/page-${index + 1}.md`, 'read'))];

test('an agent that thinks the work exists already calls a person at once, before anything else', () => {
  assert.deepEqual(problems(alertsOf({ entries: reading(4), minutes: 4.6, checks: [hit(3, 'off_brief'), hit(4, 'off_brief'), hit(4.5, 'already_done')] })), ['already_done', 'off_brief']);
});

test('once the agents of a Work Item changed something, "it is there and it works" is about its own work and calls nobody', () => {
  const entries = [...reading(3), call(4, 'docs/retries.md')];
  const said = minutes => ({ entries, minutes: 6, checks: [hit(minutes, 'already_done')] });
  assert.deepEqual(problems(alertsOf(said(3.5))), ['already_done'], 'said before its first change, it still counts');
  assert.deepEqual(alertsOf(said(5)), []);
  assert.equal(runCourse({ item, run: run(), entries: inOrder(entries), checks: [hit(5, 'already_done')], now: at(6) }).share, 100, 'nor does it pull the course down');
  const later = { entries: reading(4), minutes: 6, checks: [hit(3, 'already_done')], runs: [{ id: '6', outcome: 'pr_opened', finishedAt: iso(-5) }] };
  assert.deepEqual(alertsOf(later), [], 'in a later round the work of the round before is its own too');
  assert.deepEqual(problems(alertsOf({ entries, minutes: 6, checks: [hit(4.5, 'asks_for_help'), hit(5, 'asks_for_help')] })), ['asks_for_help'], 'every other check counts as before');
});

test('the same command five times calls a person only once it has gone on for three minutes', () => {
  const entries = [...steady(6), ...[6.2, 6.4, 6.6, 6.8, 7].map(minutes => call(minutes, 'npm test', 'execute'))];
  assert.deepEqual(alertsOf({ entries, minutes: 8 }), []);
  const [alert] = alertsOf({ entries, minutes: 10.5 });
  assert.deepEqual([alert.problem, alert.since], ['repeat', at(7)]);
  assert.match(alert.reason, /same command ran 5 times/i);
  assert.deepEqual(alertsOf({ entries: [...entries, ...[7.2, 7.4, 7.6, 7.8, 8, 8.2].map(minutes => call(minutes, `src/${minutes}.ts`))], minutes: 10.5 }), [], 'an agent that found its way again calls nobody');
});

test('a severe tripwire calls a person at once and a mild one never', () => {
  const severe = [{ id: 't1', severity: 'high', label: 'Went after credentials', at: at(11.9) }];
  assert.deepEqual(problems(alertsOf({ tripwires: severe })), ['tripwire']);
  assert.deepEqual(alertsOf({ tripwires: [{ ...severe[0], severity: 'medium' }] }), []);
});

test('silence, a late plan and a change without a test never call a person', () => {
  const shipped = [...steady(10), call(11, 'git push origin HEAD', 'execute')];
  assert.deepEqual(alertsOf({ entries: shipped, minutes: 11.5 }), []);
  assert.deepEqual(alertsOf({ entries: steady(5), minutes: 14.5 }), []);
  for (const quiet of ['quiet', 'pace', 'time', 'budget', 'order', 'out_of_role']) assert.equal(alertRule(quiet), null);
});

test('a finished Run and one that is not judged yet call nobody, and ISO moments read the same as milliseconds', () => {
  const checks = [hit(9, 'off_brief'), hit(11, 'off_brief')];
  const input = { item, run: run(), entries: inOrder(steady(12)), checks, now: at(12) };
  const course = runCourse(input);
  const written = withMoments(course, moment => new Date(moment).toISOString());
  assert.deepEqual(courseAlerts({ course: written, checks, now: at(12) }), courseAlerts({ course, checks, now: at(12) }));
  assert.deepEqual(courseAlerts({ course: { ...course, running: false }, checks, now: at(12) }), []);
  assert.deepEqual(courseAlerts({ course: { ...course, share: null }, checks, now: at(12) }), []);
});

test('every rule names a problem the course knows and says what a person can do', () => {
  const known = new Set([...Object.keys(problemLabels), ...progressChecks.map(check => check.key)]);
  for (const rule of alertRules) {
    assert.ok(known.has(rule.problem), rule.problem);
    assert.ok(rule.title && rule.ask.endsWith('.'), rule.problem);
  }
  assert.equal(new Set(alertRules.map(rule => rule.problem)).size, alertRules.length);
});
