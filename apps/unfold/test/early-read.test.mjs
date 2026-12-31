import test from 'node:test';
import assert from 'node:assert/strict';
import { readBeforeBuild, verdictOf, withTaskVerdicts } from '../public/core/early-read.js';
import { workSteps } from '../public/core/work-steps.js';
import { ploegReview } from '../public/screens/work/review.js';
import { runResult } from '../public/screens/work/records.js';

const at = minute => new Date(Date.parse('2026-12-24T21:00:00Z') + minute * 60_000).toISOString();
const run = (id, role, from, extra = {}) => ({ id: String(id), workItemId: '7', shiftId: '1', role, round: id, writes: role === 'builder', state: 'finished', startedAt: from === null ? null : at(from), finishedAt: from === null ? null : at(from + 1), outcome: role === 'builder' ? 'pr_opened' : 'no_change_needed', verdict: role === 'builder' ? null : 'approve', findings: '', links: [], ...extra });
const detail = (runs, extra = {}) => ({ item: { id: '7', state: 'awaiting_review', createdAt: at(0), updatedAt: at(9) }, shifts: [{ id: '1', openedAt: at(0), closedAt: at(9), round: 3 }], runs, events: [], checkpoints: [], truncated: {}, ...extra });

test('an agent that read the task before the build says something about the task, not about the change', () => {
  const tests = run(1, 'tests', 1);
  const whole = detail([tests, run(2, 'builder', 3), run(3, 'reviewer', 5)]);
  assert.deepEqual(whole.runs.map(entry => runResult(entry, whole).label), ['Task is clear', 'PR opened', 'Agent approved']);
  assert.deepEqual(workSteps(whole, null, Date.parse(at(9))).steps.filter(step => step.kind === 'agent').map(step => [step.label, step.note]), [['Tests', 'Task is clear'], ['Builder', ''], ['Reviewer', 'Agent approved']]);
  const waiting = detail([tests, run(2, 'builder', null, { state: 'pending' })]);
  assert.equal(readBeforeBuild(tests, waiting), true, 'a builder that still waits for a worker comes later');
});

test('points for the builder do not leave the step of the first agent open', () => {
  const pointed = run(1, 'tests', 1, { verdict: 'request_changes' });
  const [, step] = workSteps(detail([pointed, run(2, 'builder', 3)]), null, Date.parse(at(9))).steps;
  assert.deepEqual([step.status, step.note], ['done', 'Points for the builder']);
  const [, , reviewer] = workSteps(detail([run(1, 'builder', 1), run(2, 'reviewer', 1.5, { verdict: 'request_changes' })]), null, Date.parse(at(9))).steps;
  assert.deepEqual([reviewer.status, reviewer.note], ['attention', 'Agent asked for changes']);
});

test('a change nobody reviewed never reads as approved because an agent found the task clear', () => {
  const unreviewed = ploegReview(detail([run(1, 'tests', 1), run(2, 'builder', 3)]));
  assert.equal(unreviewed.verdict, null);
  assert.equal(unreviewed.lastReader, null);
  assert.equal(ploegReview(detail([run(1, 'tests', 1), run(2, 'builder', 3), run(3, 'reviewer', 5)])).verdict, 'approve');
});

test('a verdict stays a review when somebody wrote before it, when nobody writes, or when older Runs are missing', () => {
  const reviewer = run(3, 'reviewer', 5);
  assert.equal(readBeforeBuild(reviewer, detail([run(2, 'builder', 3), reviewer, run(4, 'builder', 7)])), false, 'a fix after the review');
  assert.equal(readBeforeBuild(reviewer, detail([reviewer])), false, 'it may have read the pull request of somebody else');
  assert.equal(readBeforeBuild(reviewer, detail([reviewer, run(4, 'builder', 7)], { truncated: { runs: true } })), false);
  assert.equal(verdictOf(reviewer, null).short, 'Agent approved');
  assert.equal(verdictOf({ ...run(1, 'tests', 1), verdict: 'inconclusive' }, detail([run(1, 'tests', 1), run(2, 'builder', 3)])).short, 'Inconclusive');
});

test('a list keeps the Work Items apart and trusts only the first Round', () => {
  const told = withTaskVerdicts([run(1, 'tests', 1), run(2, 'builder', 3), run(3, 'reviewer', 5), run(4, 'builder', 7), run(1, 'tests', 1, { workItemId: '8' })]);
  assert.deepEqual(told.map(entry => entry.verdict), ['task_approve', null, 'approve', null, 'approve']);
  assert.deepEqual(withTaskVerdicts([run(3, 'reviewer', 5), run(4, 'builder', 7)]).map(entry => entry.verdict), ['approve', null], 'the first builder is older than the list');
});
