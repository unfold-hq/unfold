import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byTurn, handOverNote, takenOverBy } from '../public/core/hand-over.js';
import { runAttempts } from '../public/screens/work/records.js';

const run = (id, fields = {}) => ({ id: String(id), shiftId: '1', round: 1, role: 'builder', writes: true, shadow: false, state: 'finished', outcome: 'pr_opened', failureReason: null, ...fields });
const stuck = (id, fields) => run(id, { outcome: 'stuck', ...fields });

test('the next Run of the same step in the same Round took a stuck one over, and nothing else did', () => {
  const first = stuck(9), next = run(10, { agent: { id: 'ag-1', version: 1, name: 'Strong builder' } });
  assert.equal(takenOverBy(first, [next, first]), next, 'ids are numbers: 10 comes after 9');
  for (const other of [run(8), run(10, { role: 'reviewer' }), run(10, { round: 2 }), run(10, { shiftId: '2' }), run(10, { shadow: true })]) assert.equal(takenOverBy(first, [first, other]), null);
  assert.equal(takenOverBy(run(9, { outcome: 'failed' }), [next]), null, 'a failed Run is tried again by the same agent');
  assert.equal(takenOverBy(first, undefined), null);
});

test('a stuck Run names who goes on, and an agent Ploeg has not started yet has no name', () => {
  const next = { agent: { id: 'ag-1', version: 1, name: 'Strong builder' } };
  assert.deepEqual([run(2, next), run(2, { ...next, state: 'running' }), run(2, { state: 'pending' })].map(other => handOverNote(stuck(1), [stuck(1), other])), ['Strong builder went on with this step.', 'Strong builder goes on with this step.', 'Another agent goes on with this step.']);
  assert.equal(handOverNote(stuck(1), [stuck(1)]), '');
});

test('the attempts of an agent that took over are counted from one', () => {
  const runs = [run(1, { outcome: 'failed', failureReason: 'infra_node' }), stuck(2), run(3, { outcome: 'failed' }), run(4)];
  assert.deepEqual(byTurn(runs).map(turn => turn.map(({ id }) => id)), [['1', '2'], ['3', '4']]);
  assert.deepEqual([...runAttempts(runs)].map(([id, { attempt, total, machineFailures, next }]) => [id, attempt, total, machineFailures, next]), [['1', 1, 2, 0, 2], ['2', 2, 2, 1, null], ['3', 1, 2, 0, 2], ['4', 2, 2, 0, null]]);
  assert.equal(runAttempts([stuck(1), run(2)]).size, 0);
});
