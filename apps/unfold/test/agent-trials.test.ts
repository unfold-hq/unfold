import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { trialCounts, trialsOn, TrialStore } from '../src/agent-trials.ts';
import type { FactsRun, WorkItemFacts } from '../src/cards/facts.ts';

const at = '2026-12-29T10:00:00.000Z', later = '2026-12-29T11:00:00.000Z';
const builder = { project: '', team: 'delivery', role: 'builder' };
const one = 'tr-000000000001', other = 'tr-000000000002';

test('a step has one trial, that ends once and can go on with the same id', () => {
  const store = new TrialStore(new DatabaseSync(':memory:'));
  store.start('default', { ...builder, agent: 'ag-1' }, 'Kim', at);
  const [first] = store.list('default');
  assert.match(first.id, /^tr-[0-9a-f]{12}$/);
  assert.deepEqual(first, { id: first.id, ...builder, agent: 'ag-1', tasks: 5, startedAt: at });
  store.start('default', { ...builder, agent: 'ag-2' }, 'Kim', later);
  const [second] = store.list('default');
  assert.deepEqual([store.list('default').length, second.agent, second.id === first.id], [1, 'ag-2', false], 'the next one takes its place');
  assert.equal(store.goOn('default', builder, first.id), false, 'while another is on trial there');
  store.end('default', builder, later, 'ag-1');
  assert.equal(store.list('default').length, 1, 'only the trial of the agent that is named ends');
  store.end('default', builder, later);
  assert.deepEqual(store.list('default'), []);
  assert.deepEqual([store.goOn('other', builder, first.id), store.goOn('default', { ...builder, role: 'reviewer' }, first.id), store.goOn('default', builder, first.id)], [false, false, true], 'only where it was');
  assert.deepEqual(store.list('default'), [first]);
  assert.equal(store.goOn('default', builder, first.id), true, 'one that runs keeps running');
  store.start('default', { ...builder, project: 'cp-1', agent: 'ag-1' }, 'Kim', at);
  store.forgetProject('cp-1');
  assert.deepEqual(store.list('default').map(({ project }) => project), ['']);
  store.forgetAgent('ag-1');
  assert.deepEqual([store.list('default'), store.goOn('default', builder, first.id)], [[], false]);
});

test('a project has its own trials, and those of every project where it chose nobody itself', () => {
  const trial = (id: string, project: string, role: string, agent: string) => ({ id, project, team: 'delivery', role, agent, tasks: 5, startedAt: at });
  const trials = [trial(one, '', 'builder', 'ag-1'), trial(other, '', 'reviewer', 'ag-2')];
  const on = (project: string, own: string[] = [], stands: [string, string][] = [], all = trials) => [...trialsOn(all, { project, team: 'delivery' }, { own: new Set(own), stands: new Map(stands) })].map(([role, { id }]) => `${role} ${id}`);
  assert.deepEqual(on(''), [`builder ${one}`, `reviewer ${other}`]);
  assert.deepEqual(on('cp-1', ['builder']), [`reviewer ${other}`]);
  assert.deepEqual(on('', ['builder']), [`builder ${one}`, `reviewer ${other}`], 'who stands there for every project is no choice against its own trial');
  assert.deepEqual(on('', [], [['builder', 'ag-1']]), [`reviewer ${other}`], 'an agent is not tried next to itself');
  assert.deepEqual(on('cp-1', ['builder'], [], [...trials, trial('tr-3', 'cp-1', 'builder', 'ag-3')]), [`reviewer ${other}`, 'builder tr-3']);
  assert.deepEqual([...trialsOn(trials, { project: '', team: 'docs' }, { own: new Set(), stands: new Map() })], []);
});

const run = (fields: Partial<FactsRun>) => ({ shiftId: '1', role: 'reviewer', round: 1, writes: false, state: 'finished', ...fields }) as FactsRun;
const item = (runs: FactsRun[], mergedAt: string | null = null) => ({ runs, pullRequests: [{ mergedAt }] }) as unknown as WorkItemFacts;

test('a trial counts its tasks, how often it agreed, and how often its version was merged', () => {
  const tried = (fields: Partial<FactsRun> = {}) => run({ shadow: true, trial: one, verdict: 'approve', ...fields });
  const built = (fields: Partial<FactsRun> = {}) => run({ role: 'builder', writes: true, trial: other, round: 0, ...fields });
  assert.deepEqual(trialCounts([
    item([run({ verdict: 'approve' }), tried(), run({ role: 'security', verdict: 'request_changes' })]),
    item([run({ verdict: 'request_changes' }), tried(), run({ round: 2, verdict: 'approve' })], at),
    item([run({ verdict: 'approve' }), tried({ verdict: undefined, state: 'running' })]),
    item([run({ verdict: undefined }), tried()]),
    item([built(), built({ round: 2 })], at), item([built()]),
    item([run({ verdict: 'approve' }), run({ shadow: true, role: 'second-reviewer', verdict: 'approve' }), tried({ trial: 'somebody-elses' })]),
  ]), [{ trial: one, tasks: 4, compared: 2, same: 1, merged: 0 }, { trial: other, tasks: 2, compared: 0, same: 0, merged: 1 }]);
});
