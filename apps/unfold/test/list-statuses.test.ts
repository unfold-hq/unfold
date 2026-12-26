import assert from 'node:assert/strict';
import test from 'node:test';
import { matchListStatuses, type ListStatuses } from '../src/list-statuses.ts';
import { PloegOperatorRefusal } from '../src/ploeg.ts';
import type { PloegBindResult } from '../src/ploeg-connection-api.ts';

const answer = (problem = ''): PloegBindResult => ({ binding: null, created: false, checks: [{ id: 'scope_readable', status: 'ok', text: 'The List is readable.' }, { id: 'statuses_exist', status: problem ? 'problem' : 'ok', text: problem }] });

/** A Ploeg whose List has these statuses, answering a dry run as pkg/trackerbinding/probe.go does. */
function ploeg(names: string[], { takesActive = true } = {}) {
  const asked: ListStatuses[] = [];
  return { asked, dryRun: async (statuses: ListStatuses) => {
    asked.push(statuses);
    if (statuses.active && !takesActive) throw new PloegOperatorRefusal(400, 'invalid_request', 'statuses maps awaiting_review, needs_human and done to tracker status names of 1 to 200 characters.', {});
    const absent = Object.values(statuses).filter(name => !names.includes(name));
    return answer(absent.length ? `the Scope has no status ${absent.sort().map(name => JSON.stringify(name)).join(', ')}` : '');
  } };
}

test('a List with the usual statuses is matched', async () => {
  const list = ploeg(['to do', 'in progress', 'in review', 'blocked', 'complete']);
  assert.deepEqual((await matchListStatuses(list.dryRun)).statuses, { active: 'in progress', awaiting_review: 'in review', needs_human: 'blocked', done: 'complete' });
  assert.equal(list.asked.length, 2);
});

test('a status the List lacks is looked for under its next name and then left out', async () => {
  const list = ploeg(['to do', 'in progress', 'review', 'done']);
  const { statuses, dry } = await matchListStatuses(list.dryRun);
  assert.deepEqual(statuses, { active: 'in progress', awaiting_review: 'review', done: 'done' });
  assert.equal(dry.checks.every(check => check.status === 'ok'), true, 'the dry run it returns is the accepted one');
  assert.equal(list.asked.length, 3);
});

test('a List that names its review status For review gets its tasks moved there', async () => {
  const { statuses } = await matchListStatuses(ploeg(['backlog', 'doing', 'for review', 'done']).dryRun);
  assert.deepEqual(statuses, { active: 'doing', awaiting_review: 'for review', done: 'done' });
});

test('a List that tells merged from done gets a merged task moved to merged, so a person still tests and closes it', async () => {
  const { statuses } = await matchListStatuses(ploeg(['to do', 'doing', 'for review', 'merged', 'testing', 'done']).dryRun);
  assert.deepEqual(statuses, { active: 'doing', awaiting_review: 'for review', done: 'merged' });
});

test('a List without any of the names, and a refusal Unfold cannot read, end without statuses', async () => {
  assert.deepEqual((await matchListStatuses(ploeg(['open', 'closed']).dryRun)).statuses, {});
  const rounds: ListStatuses[] = [];
  const { statuses } = await matchListStatuses(async asked => { rounds.push(asked); return answer(Object.keys(asked).length ? 'a status is missing' : ''); });
  assert.deepEqual([statuses, rounds.length], [{}, 2]);
});

test('a Ploeg without a status for work in progress gets the other three', async () => {
  assert.deepEqual((await matchListStatuses(ploeg(['in progress', 'in review', 'blocked', 'complete'], { takesActive: false }).dryRun)).statuses, { awaiting_review: 'in review', needs_human: 'blocked', done: 'complete' });
});

test('another refusal is passed on', async () => {
  await assert.rejects(matchListStatuses(async () => { throw new PloegOperatorRefusal(409, 'conflicts_with_static', 'A static route decides this Scope.', {}); }), (error: unknown) => error instanceof PloegOperatorRefusal && error.code === 'conflicts_with_static');
});
