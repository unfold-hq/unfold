import assert from 'node:assert/strict';
import { test } from 'node:test';
import { repairCauses } from '../public/core/round-cause.js';
import { liveModel } from '../public/live/model.js';
import { liveSentence } from '../public/live/parts.js';
import { workView } from '../public/live/work-view.js';

const at = minutes => new Date(Date.UTC(2026, 11, 25, 1, 46 + minutes)).toISOString();
const run = (id, role, round, started, over = {}) => ({ id: String(id), shiftId: '22', team: 'web', role, round, writes: role === 'builder', state: started === null ? 'pending' : 'finished', startedAt: started === null ? null : at(started), finishedAt: started === null ? null : at(started + 5), outcome: started === null ? null : 'no_change_needed', verdict: '', summary: '', solution: '', usage: null, costStatus: 'unknown', ...over });
const attempt = ({ verdict = 'approve', events = [], truncated = false, last = null } = {}) => ({
  item: { id: '17', title: 'Register a site without a repository', provider: 'clickup', externalId: 't1', state: 'leased', createdAt: at(0) },
  shifts: [{ id: '22', openedAt: at(0), closedAt: null, closeReason: '', budgetUsd: 6 }],
  runs: [run(60, 'builder', 4, last), run(59, 'reviewer', 3, 23, { verdict }), run(56, 'builder', 2, 18, { outcome: 'pr_opened' }), run(54, 'tests', 1, 0, { verdict: 'approve' })],
  checkpoints: [], events, truncated: { shifts: false, runs: false, checkpoints: false, events: truncated },
});
const event = (action, minutes, over = {}) => ({ id: String(minutes), at: at(minutes), actor: 'operator:unfold:a', action, workItemId: '17', team: 'web', detail: {}, ...over });
const viewOf = detail => workView({ live: liveModel({ detail, now: Date.parse(at(40)) }), detail });

test('a repair after an approval is put down to the checks, the first build to nothing', () => {
  assert.deepEqual([...repairCauses(attempt())].map(([id, cause]) => [id, cause.kind]), [['60', 'checks']]);
});

test('a request for changes, by the reviewer or by a person, is named before the checks are', () => {
  assert.equal(repairCauses(attempt({ verdict: 'request_changes' })).get('60').kind, 'reviewer');
  assert.equal(repairCauses(attempt({ events: [event('review.changes_requested', 25)] })).get('60').kind, 'person');
  assert.equal(repairCauses(attempt({ events: [event('review.changes_requested', 5)] })).get('60').kind, 'checks', 'a request from before the last build was already worked on');
});

test('without a verdict, or with events left out, the cause stays open', () => {
  assert.equal(repairCauses(attempt({ verdict: '' })).size, 0);
  assert.equal(repairCauses(attempt({ truncated: true })).size, 0);
  assert.equal(repairCauses({}).size, 0);
});

test('the page says why an agent goes back to work, while it waits and once it ran', () => {
  const waiting = attempt();
  assert.equal(liveSentence(liveModel({ detail: waiting, now: Date.parse(at(40)) })).sub, 'The reviewer approved, but the checks on the pull request failed. Builder is queued; Ploeg starts it when a machine is free.');
  assert.match(viewOf(attempt({ last: 31 })).entries.filter(entry => entry.kind === 'run').at(-1).cause, /the checks on the pull request failed\./);
});

test('the log shows a note and an answer a person gave, with who reads the note', () => {
  const detail = attempt({ last: 31, events: [event('operator.note.added', 29, { actorName: 'Dana' }), event('question.answered', 17, { actorName: 'Robin' })] });
  detail.questions = [{ id: 'q1', runId: '54', shiftId: '22', role: 'tests', round: 1, to: 'person', text: 'Which fields?', answer: 'Only the id fields.', answeredBy: 'person', waitingForPerson: false }];
  const entries = viewOf(detail).entries;
  const note = entries.find(entry => entry.kind === 'note');
  assert.deepEqual([note.who, note.readBy.role, note.readBy.n], ['Dana', 'Builder', 4]);
  const reply = entries.find(entry => entry.kind === 'reply');
  assert.deepEqual([reply.who, reply.role, reply.question, reply.text], ['Robin', 'tests', 'Which fields?', 'Only the id fields.']);
  const unread = viewOf(attempt({ events: [event('operator.note.added', 29)] })).entries.find(entry => entry.kind === 'note');
  assert.deepEqual([unread.who, unread.readBy], ['Someone', null]);
});

