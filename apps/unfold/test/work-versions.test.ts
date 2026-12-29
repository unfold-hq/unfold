import test from 'node:test';
import assert from 'node:assert/strict';
import { PloegError, type PloegDetail, type RunCardView } from '../src/ploeg.ts';
import type { User } from '../src/types.ts';
import { workVersions } from '../src/work-versions.ts';

const user = { id: 'robin', name: 'Robin', role: 'viewer' } as User;
const now = Date.parse('2026-12-29T12:00:00Z');
const at = (minute: number) => new Date(Date.parse('2026-12-29T10:00:00Z') + minute * 60_000).toISOString();
const run = (role: string, from: number, to: number | null, fields: object = {}) => ({ role, shiftId: '1', round: 1, writes: role === 'implementer', state: to === null ? 'running' : 'finished', startedAt: at(from), finishedAt: to === null ? null : at(to), costStatus: 'settled', usage: { costUsd: 0.5 }, harness: 'openhands', harnessProfile: null, ...fields });
const linked = [{ workItemId: '7', harness: null, state: 'awaiting_review', trial: false }, { workItemId: '8', harness: 'claude-code', state: 'leased', trial: true }, { workItemId: '9', harness: 'acp/opencode', state: 'withdrawn', trial: false }];
const work = (id: string, runs: object[], { item = {}, shifts = [{ openedAt: at(0), spentUsd: 0, closeReason: '' }], versions = linked as object[] } = {}) => ({ item: { id, state: linked.find(entry => entry.workItemId === id)?.state, ...item }, runs, shifts, versions }) as unknown as PloegDetail;
const house = { id: 'ag-2', version: 1, name: 'House builder' };
const details: Record<string, PloegDetail> = {
  7: work('7', [run('implementer', 0, 10, { agent: house }), run('reviewer', 10, 15), run('implementer', 20, 30, { round: 2, agent: house }), run('reviewer', 30, 31, { round: 2 }), { state: 'pending', startedAt: null }], { item: { pullRequest: { url: 'https://forge.example.org/7', number: 70 } } }),
  8: work('8', [run('implementer', 0, null, { harness: 'claude-code', costStatus: 'unknown', usage: null })], { item: { harness: 'claude-code' } }),
  9: work('9', [run('implementer', 5, 25, { harness: 'acp', harnessProfile: 'opencode' }), run('reviewer', 25, 30, { agent: { id: 'ag-1', version: 2, name: 'Careful reviewer' } })], { item: { harness: 'acp/opencode' }, shifts: [{ openedAt: at(0), spentUsd: 1.25, closeReason: 'another_version_merged' }] }),
};
const plays: Record<string, object[]> = { 7: [{ number: 69, url: 'https://forge.example.org/old' }, { number: 70, url: 'https://forge.example.org/7', state: 'open', ci: { state: 'success' }, changedFiles: 4, additions: 120, deletions: 8 }] };
const ploeg = (missing: string[] = []) => ({
  detail: async (_user: User, id: string) => { if (missing.includes(id)) throw new PloegError(404, 'ploeg_not_found', 'gone'); return details[id]; },
  card: async (_user: User, id: string) => { if (!plays[id]) throw new PloegError(503, 'cards_facts_unavailable', 'older'); return { card: { plays: plays[id] } } as unknown as RunCardView; },
}) as unknown as Parameters<typeof workVersions>[0];

test('each version says who made it, what came of it, how long the agents worked and what it cost', async () => {
  const { versions, unread } = await workVersions(ploeg(), user, '8', false, now);
  assert.equal(unread, 0);
  assert.deepEqual(versions, [
    { workItemId: '7', agent: 'House builder (OpenHands)', onTrial: false, state: 'awaiting_review', closeReason: null, kept: [], startedAt: at(0), workSeconds: 26 * 60, rounds: 2, runs: 4, costUsd: 2, settled: false,
      pullRequest: { url: 'https://forge.example.org/7', number: 70, state: 'open', checks: 'success', files: 4, additions: 120, deletions: 8 } },
    { workItemId: '8', agent: 'Claude Code', onTrial: true, state: 'leased', closeReason: null, kept: [], startedAt: at(0), workSeconds: 7200, rounds: 1, runs: 1, costUsd: null, settled: false, pullRequest: null },
    { workItemId: '9', agent: 'OpenCode', onTrial: false, state: 'withdrawn', closeReason: 'another_version_merged', kept: [{ role: 'reviewer', name: 'Careful reviewer (OpenHands)' }], startedAt: at(5), workSeconds: 25 * 60, rounds: 1, runs: 2, costUsd: 1.25, settled: true, pullRequest: null },
  ]);
});

test('a version the person does not reach is counted and left out, and a task one agent builds has none', async () => {
  const { versions, unread } = await workVersions(ploeg(['9']), user, '7', false, now);
  assert.deepEqual([versions.map(version => version.workItemId), unread], [['7', '8'], 1]);
  await assert.rejects(workVersions(ploeg(['7']), user, '7'), (error: PloegError) => error.status === 404);
  const alone = { ...ploeg(), detail: async () => ({ ...details[7], versions: undefined }) } as unknown as Parameters<typeof workVersions>[0];
  assert.deepEqual((await workVersions(alone, user, '7')).versions, []);
});
