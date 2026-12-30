import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryFigures } from '../public/core/delivery-figures.js';

const now = Date.parse('2026-10-10T12:00:00Z');
const hour = 3600;
const span = (seconds, running = false) => ({ seconds, workingSeconds: seconds, running });
const play = (number, extra = {}) => ({ number, url: `https://forge.example/pulls/${number}`, state: 'merged', ci: null, timeline: null, ...extra });
const flowLines = card => deliveryFigures(card, { now }).flow.map(({ label, value, detail }) => [label, value, detail]);

test('a figure Ploeg left out reads as not reported, never as zero', () => {
  const figures = deliveryFigures({ state: 'drafting', totals: {}, plays: [], roles: [] }, { now });
  assert.deepEqual([figures.tokens.value, figures.runTime.value, figures.change.value], ['Not reported', 'Not reported', 'No pull request yet']);
  assert.deepEqual([figures.pullRequest, figures.approval, figures.roles, figures.flow], [null, null, '', []]);
});

test('a demo Work Item says that no model was called', () => {
  assert.deepEqual(deliveryFigures({ demo: true, totals: { inputTokens: 5 } }, { now }).tokens, { value: 'None', detail: 'Demo · no model calls', known: false });
});

test('while a Run is running, tokens and time are what it used so far', () => {
  const { tokens, runTime } = deliveryFigures({ live: { runSeconds: 720, inputTokens: 12000, usageComplete: false }, totals: { runSeconds: 60, inputTokens: 1 } }, { now });
  assert.match(tokens.value, /^12\S* in$/);
  assert.equal(tokens.detail, 'So far, while a Run is running · Some Runs did not report usage');
  assert.deepEqual([runTime.live, runTime.known], [true, true]);
});

test('the change adds up all pull requests, and the latest one is the pull request of the Work Item', () => {
  const figures = deliveryFigures({ plays: [play(12, { state: 'open', ci: { state: 'success' }, additions: 4, deletions: 1, changedFiles: 2 }), play(9, { state: 'closed', additions: 6, deletions: 2, changedFiles: 1 }), play(8, {})], steward: { name: 'sam', source: 'approver' }, roles: [{ role: 'builder', runs: 2 }, { role: 'reviewer', runs: 1 }] }, { now });
  assert.deepEqual(figures.change, { known: true, partial: true, addText: '+10', delText: '−3', filesText: '3 files' });
  assert.equal(figures.pullRequest.number, 12);
  assert.deepEqual([figures.approval, figures.roles], [{ name: 'sam', detail: 'Approved the pull request' }, 'builder ×2 · reviewer ×1']);
});

test('merged work shows its lead time, first answer, way to production and the time its last pull request was open', () => {
  const answered = { readyAt: '2026-10-01T08:00:00Z', firstFeedbackAt: '2026-10-01T10:00:00Z', toFirstFeedbackSeconds: 2 * hour, openToMergeSeconds: 3 * hour };
  const card = { state: 'merged', plays: [play(1, { timeline: answered }), play(2, { timeline: { ...answered, toFirstFeedbackSeconds: null, openToMergeSeconds: hour } })], flow: { leadTime: span(26 * hour), cycleTime: span(5 * hour), timeToProduction: { environment: 'production', seconds: hour, workingSeconds: hour }, blockedSeconds: hour } };
  assert.deepEqual(flowLines(card).map(([label, value]) => [label, value]), [['Lead time', '1 d 2 h'], ['First feedback', '2 h'], ['To production', '1 h'], ['Open → merge', '1 h']]);
});

test('work in review waits for its first answer, and shows time it was blocked', () => {
  const card = { state: 'in_review', plays: [play(3, { state: 'open', timeline: { readyAt: '2026-10-10T10:00:00Z', firstFeedbackAt: null, toFirstFeedbackSeconds: null, openToMergeSeconds: null } })], flow: { cycleTime: span(3 * hour, true), blockedSeconds: hour, blockedWorkingSeconds: hour } };
  assert.deepEqual(flowLines(card), [['First feedback', 'waiting 2 h', 'since ready on #3'], ['Cycle time', '3 h', 'so far'], ['Blocked', '1 h', '']]);
});
