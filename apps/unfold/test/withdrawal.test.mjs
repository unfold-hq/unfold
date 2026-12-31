import test from 'node:test';
import assert from 'node:assert/strict';
import { runAccount, unpushedReason, withdrawalWords } from '../public/core/withdrawal.js';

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

test('a Run a person stopped says who stopped it and where its work is, never what git printed', () => {
  const took = { at: '2026-12-25T06:23:05Z', action: 'operator.work_item.taken_over', actor: 'operator:unfold:u-1', actorName: 'Robin', detail: { shiftId: '7', round: 2 } };
  const stopped = summary => run('7', '', { outcome: 'yielded', summary });
  const refused = stopped('A person took over the Run; its work in progress could not be put on agent/T-1: git push to agent/T-1 was refused: To https://forge.example/o/r.git\n ! [rejected] 24bfd09 -> agent/T-1 (non-fast-forward)\nhint: Updates were rejected');
  assert.equal(runAccount(refused, [took]), 'Robin stopped this agent. What it had not pushed yet could not be put on the branch.');
  assert.match(unpushedReason(refused), /^git push to agent\/T-1 was refused: [\s\S]*hint: Updates were rejected$/, 'whoever looks into it still gets the reason');
  const saved = stopped('A person took over the Run; its work in progress is on agent/T-1 at 8c229caf4bcd');
  assert.deepEqual([runAccount(saved, [took]), unpushedReason(saved)], ['Robin stopped this agent. What it had made is on the branch.', '']);
  assert.equal(runAccount(stopped('A person took over the Run before it changed anything'), [took]), 'Robin stopped this agent before it changed anything.');
  assert.equal(runAccount(saved, [{ ...took, detail: { shiftId: '5' } }]), 'A person stopped this agent. What it had made is on the branch.', 'somebody who took over another attempt did not stop this one');
});
