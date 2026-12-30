import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freshRuns, groupSpend, infraNote, mergeRuns, roundSpan, runFilter, sinceRuns, sortRuns, workGroups } from '../public/core/runs-list.js';
import { run } from './feeds-support.mjs';

const space = '\u00a0';

test('Runs list running work first, then pending, then finished, newest first within each, and live pages merge in place', () => {
  const runs = [run({ id: '5' }), run({ id: '9', state: 'pending' }), run({ id: '3', state: 'running' }), run({ id: '7' }), run({ id: '4', state: 'running' })];
  assert.deepEqual(sortRuns(runs).map(entry => entry.id), ['4', '3', '9', '7', '5']);
  const merged = mergeRuns([run({ id: '3', state: 'running' }), run({ id: '2' })], [run({ id: '4', state: 'running' }), run({ id: '3', state: 'finished' })]);
  assert.deepEqual(merged.map(entry => [entry.id, entry.state]), [['3', 'finished'], ['2', 'finished'], ['4', 'running']]);
});

test('a fresh first page replaces the Runs in its range, so a Run that left a filter disappears and older pages stay', () => {
  const running = { runs: [run({ id: '71', state: 'running' }), run({ id: '70', state: 'running' })], nextBefore: null };
  assert.deepEqual(freshRuns(running, { runs: [run({ id: '71', state: 'running' })], nextBefore: null }), { runs: [run({ id: '71', state: 'running' })], nextBefore: null });
  assert.deepEqual(freshRuns(running, { runs: [], nextBefore: null }).runs, []);
  const paged = { runs: [run({ id: '60', state: 'running' }), run({ id: '59' }), run({ id: '58' }), run({ id: '40' }), run({ id: '39' })], nextBefore: '39' };
  const fresh = freshRuns(paged, { runs: [run({ id: '61' }), run({ id: '60' }), run({ id: '58' })], nextBefore: '58' });
  assert.deepEqual(fresh.runs.map(entry => [entry.id, entry.state]), [['61', 'finished'], ['60', 'finished'], ['58', 'finished'], ['40', 'finished'], ['39', 'finished']]);
  assert.equal(fresh.nextBefore, '39');
  assert.deepEqual(freshRuns({ runs: [run({ id: '5' })], nextBefore: null }, { runs: [run({ id: '9' }), run({ id: '8' })], nextBefore: '8' }), { runs: [run({ id: '9' }), run({ id: '8' })], nextBefore: '8' }, 'A page that does not reach the Runs on screen replaces them instead of hiding the Runs between');
  assert.deepEqual(freshRuns({ runs: [run({ id: '8' }), run({ id: '5' })], nextBefore: null }, { runs: [run({ id: '9' }), run({ id: '8' })], nextBefore: '8' }).runs.map(entry => entry.id), ['9', '8', '5']);
  assert.deepEqual(freshRuns(null, { runs: [run()], nextBefore: '61' }), { runs: [run()], nextBefore: '61' });
});

test('an outcome only filters finished Runs, a moment means finished since then, and a made-up moment is dropped', () => {
  assert.deepEqual(runFilter({ state: 'running', outcome: 'failed' }), { team: '', state: 'running', outcome: '' });
  assert.deepEqual(runFilter({ state: 'finished', outcome: 'failed' }), { team: '', state: 'finished', outcome: 'failed' });
  assert.deepEqual(runFilter({ outcome: 'stuck' }), { team: '', state: '', outcome: 'stuck' });
  assert.deepEqual(runFilter({ since: '2026-09-10T08:10:00Z', state: 'running' }), { team: '', state: 'finished', outcome: '', since: '2026-09-10T08:10:00.000Z' });
  assert.deepEqual(runFilter({ since: 'yesterday' }), { team: '', state: '', outcome: '' });
  const runs = [run({ id: '63', finishedAt: '2026-09-10T08:40:00Z' }), run({ id: '62', finishedAt: '2026-09-10T08:05:00Z' }), run({ id: '64', state: 'running', finishedAt: null })];
  assert.deepEqual(sinceRuns(runs, '2026-09-10T08:10:00.000Z').map(entry => entry.id), ['63']);
  assert.equal(sinceRuns(runs, '').length, 3);
});

test('finished Runs group by Work Item, the group with the newest Run first', () => {
  const runs = [run({ id: '70', workItemId: '300' }), run({ id: '69' }), run({ id: '68', workItemId: '300' }), run({ id: '67' })];
  assert.deepEqual(workGroups(sortRuns(runs)).map(group => [group.id, group.runs.map(entry => entry.id)]), [['300', ['70', '68']], ['205', ['69', '67']]]);
  assert.equal(roundSpan([run({ round: 3 }), run({ round: 1 })]), 'Rounds 1–3');
  assert.equal(roundSpan([run({ round: 2 })]), 'Round 2');
  assert.equal(roundSpan([run({ round: 0 })]), '');
});

test('the spend of a group adds what is known and names what is not', () => {
  assert.equal(groupSpend([run({ settledUsd: null, observedUsd: null })]), 'Spend not reported');
  assert.equal(groupSpend([run({ settledUsd: 0.4 }), run({ settledUsd: null, observedUsd: null })]), `US$${space}0,40 settled, 1 Run not reported`);
  assert.equal(groupSpend([run({ settledUsd: 1 }), run({ settledUsd: null, observedUsd: 0.2 })]), `US$${space}1,00 settled + US$${space}0,20 observed, not settled`);
});

test('a failure of the platform is explained once for a Work Item, each kind by name, until the Role ran again', () => {
  const lost = run({ id: '38', outcome: 'failed', failureReason: 'lease_lost' }), node = run({ id: '39', outcome: 'failed', failureReason: 'infra_node' });
  assert.equal(infraNote([run({ id: '40', outcome: 'failed', failureReason: 'lease_lost' }), node, lost]), 'Not the agent’s fault: the worker stopped responding (2 Runs), infrastructure stopped the Run (1 Run). It retries automatically. If it keeps happening, read what the Run reported: it names the machine, the image or the forge.');
  assert.equal(infraNote([run({ id: '39' }), lost]), 'Not the agent’s fault: the worker stopped responding (1 Run). Ploeg ran it again.');
  assert.equal(infraNote([run({ id: '39', role: 'reviewer' }), lost]), 'Not the agent’s fault. It retries automatically.', 'another Role that worked does not replace it');
  assert.equal(infraNote([run({ id: '40', outcome: 'failed', failureReason: 'infra_node' }), run({ id: '39' }), lost]), 'Not the agent’s fault. It retries automatically. If it keeps happening, read what the Run reported: it names the machine, the image or the forge.', 'only the failure that is still open is explained');
  assert.equal(infraNote([run(), run({ outcome: 'failed', failureReason: 'agent_error' })]), '');
});
