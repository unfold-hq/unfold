import test from 'node:test';
import assert from 'node:assert/strict';
import { PloegError, type PloegDetail, type RunCardView } from '../src/ploeg.ts';
import type { User } from '../src/types.ts';
import { workVersions } from '../src/work-versions.ts';

const user = { id: 'robin', name: 'Robin', role: 'viewer' } as User;
const now = Date.parse('2026-12-29T12:00:00Z');
const at = (minute: number) => new Date(Date.parse('2026-12-29T10:00:00Z') + minute * 60_000).toISOString();
const run = (role: string, from: number, to: number | null, fields: object = {}) => ({ role, shiftId: '1', round: 1, writes: role === 'implementer', state: to === null ? 'running' : 'finished', startedAt: at(from), finishedAt: to === null ? null : at(to), costStatus: 'settled', usage: { costUsd: 0.5 }, harness: 'openhands', harnessProfile: null, ...fields });
const linked = [{ workItemId: '7', harness: null, state: 'awaiting_review', trial: false, choice: null }, { workItemId: '8', harness: 'claude-code', state: 'leased', trial: true, choice: null }, { workItemId: '9', harness: 'acp/opencode', state: 'withdrawn', trial: false, choice: null }];
const work = (id: string, runs: object[], { item = {}, shifts = [{ openedAt: at(0), spentUsd: 0, closeReason: '' }], versions = linked as object[], events = [] as object[] } = {}) => ({ events, item: { id, state: linked.find(entry => entry.workItemId === id)?.state, ...item }, runs, shifts, versions }) as unknown as PloegDetail;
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
  const { versions, unread, canChoose } = await workVersions(ploeg(), user, '8', { now });
  assert.deepEqual([unread, canChoose], [0, null], 'this Ploeg takes no choice');
  assert.deepEqual(versions, [
    { workItemId: '7', agent: 'House builder (OpenHands)', onTrial: false, state: 'awaiting_review', closeReason: null, kept: [], startedAt: at(0), workSeconds: 26 * 60, rounds: 2, runs: 4, costUsd: 2, settled: false,
      pullRequest: { url: 'https://forge.example.org/7', number: 70, state: 'open', checks: 'success', files: 4, additions: 120, deletions: 8 }, chosen: null, choosable: false },
    { workItemId: '8', agent: 'Claude Code', onTrial: true, state: 'leased', closeReason: null, kept: [], startedAt: at(0), workSeconds: 7200, rounds: 1, runs: 1, costUsd: null, settled: false, pullRequest: null, chosen: null, choosable: false },
    { workItemId: '9', agent: 'OpenCode', onTrial: false, state: 'withdrawn', closeReason: 'another_version_merged', kept: [{ role: 'reviewer', name: 'Careful reviewer (OpenHands)' }], startedAt: at(5), workSeconds: 25 * 60, rounds: 1, runs: 2, costUsd: 1.25, settled: true, pullRequest: null, chosen: null, choosable: false },
  ]);
});

test('a version the person does not reach is counted and left out, and a task one agent builds has none', async () => {
  const { versions, unread } = await workVersions(ploeg(['9']), user, '7', { now });
  assert.deepEqual([versions.map(version => version.workItemId), unread], [['7', '8'], 1]);
  await assert.rejects(workVersions(ploeg(['7']), user, '7'), (error: PloegError) => error.status === 404);
  const alone = { ...ploeg(), detail: async () => ({ ...details[7], versions: undefined }) } as unknown as Parameters<typeof workVersions>[0];
  assert.deepEqual((await workVersions(alone, user, '7')).versions, []);
});

const operator = { ...user, role: 'operator' } as User;
const withdrawn = (reason: string, minute = 60) => ({ action: 'work_item.withdrawn', at: at(minute), detail: { reason } });
type Offered = { state?: string; awaitsChoice?: boolean; url?: string | null; play?: string; choice?: object | null; events?: object[] };
const offered = (one: Offered, other: Offered, third: Offered = { url: null, state: 'leased' }) => {
  const given: Record<string, Offered> = { 7: one, 8: other, 9: third };
  const versions = Object.entries(given).map(([workItemId, { state = 'awaiting_review', choice = null }]) => ({ workItemId, harness: null, state, trial: false, choice }));
  return {
    detail: async (_user: User, id: string) => {
      const { state = 'awaiting_review', awaitsChoice = true, url = `https://forge.example.org/${id}`, events = [] } = given[id];
      return work(id, [run('implementer', 0, 10)], { item: { state, awaitsChoice, ...(url ? { pullRequest: { url, number: Number(id) } } : {}) }, versions, events, shifts: [{ openedAt: at(0), spentUsd: 0, closeReason: 'review_approved' }] });
    },
    card: async (_user: User, id: string) => ({ card: { plays: given[id].url === null ? [] : [{ number: Number(id), url: `https://forge.example.org/${id}`, state: given[id].play ?? 'open' }] } }),
  } as unknown as Parameters<typeof workVersions>[0];
};
const choosable = async (reads: Parameters<typeof workVersions>[0], who = operator, id = '7') => (await workVersions(reads, who, id, { now })).versions.filter(version => version.choosable).map(version => version.workItemId);

test('every version with a pull request can be chosen, by whoever may change work', async () => {
  assert.deepEqual(await choosable(offered({}, {})), ['7', '8'], 'the third one has no pull request yet');
  assert.deepEqual(await choosable(offered({}, {}), user), []);
  assert.equal((await workVersions(offered({}, {}), user, '7', { now })).canChoose, false);
  assert.equal((await workVersions(offered({}, {}), operator, '7', { now })).canChoose, true);
});

test('after a choice the others can still be chosen until one is merged, and the page says who chose', async () => {
  const chosen = { choice: { at: at(90), by: 'robin' }, awaitsChoice: false };
  const stopped = { state: 'withdrawn', awaitsChoice: false, events: [withdrawn('unassigned', 50), withdrawn('another_version_chosen')] };
  const { versions } = await workVersions(offered(chosen, stopped), operator, '7', { now, nameOf: id => id === 'robin' ? 'Robin de Boer' : undefined });
  assert.deepEqual(versions.map(({ chosen, choosable, closeReason }) => [chosen?.by ?? null, choosable, closeReason]), [['Robin de Boer', false, 'review_approved'], [null, true, 'another_version_chosen'], [null, false, 'review_approved']]);
  assert.equal((await workVersions(offered(chosen, stopped), operator, '7', { now })).versions[0].chosen?.by, 'robin', 'a person without an account here keeps the id Ploeg recorded');
  assert.deepEqual(await choosable(offered({ ...chosen, state: 'done', play: 'merged' }, stopped)), []);
  assert.deepEqual(await choosable(offered({ ...chosen, state: 'withdrawn', events: [withdrawn('withdrawn_by_operator')] }, stopped)), ['7', '8'], 'work a person cancelled can be taken up again');
  assert.deepEqual(await choosable(offered({ state: 'withdrawn', events: [withdrawn('unassigned')] }, { state: 'withdrawn' })), [], 'a task that was taken back leaves nothing to choose');
  assert.deepEqual(await choosable(offered({}, { state: 'done', play: 'merged' })), ['7'], 'a task that started again after a merge has a choice again');
});
