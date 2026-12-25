import test from 'node:test';
import assert from 'node:assert/strict';
import { runAccount, withdrawalWords } from '../public/core/withdrawal.js';

const event = (at, shiftId, reason, who = {}) => ({ at, action: 'work_item.withdrawn', actor: 'operator:unfold:u-1', detail: { shiftId, reason }, ...who });
const run = (shiftId, reason, extra = {}) => ({ id: '9', shiftId, state: 'finished', outcome: null, startedAt: '2026-12-25T04:29:59Z', summary: `cancelled: work item withdrawn (${reason})`, ...extra });
const withdrawn = extra => withdrawalWords({ item: { state: 'withdrawn' }, ...extra });

test('a withdrawn Work Item names who cancelled it, or what happened in the tracker', () => {
  assert.equal(withdrawn({ events: [event('2026-12-25T04:42:53Z', '5', 'withdrawn_by_operator', { actorName: 'Robin' })] }), 'Robin cancelled the Work Item.');
  assert.equal(withdrawn({ events: [event('2026-12-25T04:42:53Z', '5', 'withdrawn_by_operator')] }), 'An operator cancelled the Work Item.');
  assert.equal(withdrawn({ shifts: [{ closeReason: 'withdrawn_by_operator' }] }), 'An operator cancelled the Work Item.', 'the attempt still says it when the audit log is cut off');
  assert.equal(withdrawn({ events: [event('2026-12-25T04:42:53Z', '5', 'withdrawn_unassigned', { actor: 'webhook:clickup' })] }), 'The task was unassigned from the Team.');
  assert.equal(withdrawn({ shifts: [{ closeReason: 'something new' }] }), 'Someone stopped this Work Item.');
  assert.equal(withdrawalWords({ item: { state: 'leased' }, events: [event('2026-12-25T04:42:53Z', '5', 'withdrawn_by_operator')] }), null, 'work that was handed back is not withdrawn any more');
});

test('the newest withdrawal counts, whatever order the events come in', () => {
  const events = [event('2026-12-25T06:00:00Z', '7', 'withdrawn_closed'), event('2026-12-25T04:42:53Z', '5', 'withdrawn_by_operator', { actorName: 'Robin' })];
  assert.equal(withdrawn({ events }), 'The task was closed in the tracker.');
  assert.equal(withdrawn({ events: events.toReversed() }), 'The task was closed in the tracker.');
});

test('a cancelled Run says who cancelled it and never shows a reason code', () => {
  const events = [event('2026-12-25T04:42:53Z', '5', 'withdrawn_by_operator', { actorName: 'Robin' }), event('2026-12-25T06:00:00Z', '7', 'withdrawn_by_operator', { actorName: 'Sam' })];
  assert.equal(runAccount(run('5', 'withdrawn_by_operator'), events), 'Robin cancelled the Work Item.', 'the withdrawal of its own attempt');
  assert.equal(runAccount(run('8', 'withdrawn_unassigned'), events), 'The task was unassigned from the Team.');
  assert.equal(runAccount(run('5', 'withdrawn_by_operator')), 'An operator cancelled the Work Item.');
});

test('every other account stays as it was written', () => {
  assert.equal(runAccount(run('5', '', { outcome: 'pr_opened', summary: 'cancelled the subscription mail (twice)' })), 'cancelled the subscription mail (twice)');
  assert.equal(runAccount(run('5', '', { summary: 'cancelled: the review was not needed' })), 'cancelled: the review was not needed');
  assert.equal(runAccount({ state: 'running' }), '');
});
