import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { PloegClient, reviewRowsRead } from '../src/ploeg.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { configuration } from './api-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };
const conflicted = { url: 'https://forge.example.invalid/example/order-service/pulls/5', number: 5, mergeState: 'conflicted', baseBranch: 'main', headSha: 'abc123', checkedAt: '2026-10-03T09:00:00Z', agentVerdict: '', agentVerdictRound: null, humanChangesRequested: false, repairFollowUps: 0, reviews: [] };

async function ploegWith(t: TestContext, pullRequests: Record<string, unknown>) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  const bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const details = structuredClone(ploegDemo.details) as Record<string, { item: Record<string, unknown> }>;
  for (const [id, pullRequest] of Object.entries(pullRequests)) details[id].item.pullRequest = pullRequest;
  const paths: string[] = [];
  const server = createServer((req, res) => {
    paths.push(req.url!);
    if (req.headers.authorization !== `Bearer ${bearer}`) { res.writeHead(401).end(); return; }
    const url = new URL(req.url!, 'http://fixture.invalid');
    const send = (data: object) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    if (url.pathname.endsWith('/teams')) { send({ teams: ploegDemo.teams }); return; }
    if (url.pathname.endsWith('/runs')) { send({ runs: [], nextBefore: null }); return; }
    if (url.pathname.endsWith('/work-items')) {
      const items = Object.values(details).map(detail => detail.item).filter(item => item.team === url.searchParams.get('team') && (!url.searchParams.has('state') || item.state === url.searchParams.get('state')));
      send({ items, nextCursor: null }); return;
    }
    const id = url.pathname.split('/').at(-1)!;
    if (details[id]) { send(details[id]); return; }
    res.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[env]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  const client = new PloegClient({ ...configuration('/unused', 'live'), ploeg: { url: `http://127.0.0.1:${address.port}`, tokenEnv: env } });
  return { client, paths };
}

const detailReads = (paths: string[]) => paths.filter(path => /\/work-items\/105(\?|$)/.test(path)).length;

test('the Now projection carries a Work Item’s pull request merge state from the list, not from its detail', async t => {
  const { client, paths } = await ploegWith(t, { 105: conflicted });
  const now = await client.now(admin);
  const row = now.waiting.find(entry => entry.id === '105');
  assert.deepEqual(row?.pullRequest, { url: conflicted.url, number: 5, mergeState: 'conflicted', baseBranch: 'main', headSha: 'abc123', checkedAt: '2026-10-03T09:00:00Z' });
  assert.equal(row?.pullRequestUrl, conflicted.url, 'the pull request link comes from the list too');
  assert.equal(detailReads(paths), 1, `only the writer’s account comes from the detail, once: ${paths.join(' ')}`);
});

test('a draft pull request is passed on as one, and a ready one says nothing about it', async t => {
  const { client } = await ploegWith(t, { 105: { ...conflicted, mergeState: 'clean', draft: true } });
  assert.equal((await client.now(admin)).waiting.find(entry => entry.id === '105')?.pullRequest?.draft, true);
  const { client: ready } = await ploegWith(t, { 105: { ...conflicted, mergeState: 'clean', draft: false } });
  assert(!('draft' in ((await ready.now(admin)).waiting.find(entry => entry.id === '105')?.pullRequest ?? {})));
});

test('the Now projection carries the CI on a review row’s pull request head from its delivery facts, one read per row', async t => {
  const { client, paths } = await ploegWith(t, { 105: conflicted });
  const facts: string[] = [];
  const pull = (commitStatus: unknown, headSha = 'abc123') => ({ number: 5, url: conflicted.url, state: 'open', headSha, commitStatus });
  let served: unknown[] = [];
  Object.assign(client, {
    factsSupported: async () => true,
    workItemFacts: async (id: string) => { facts.push(id); return { runs: [{ writes: true }], pullRequests: served }; },
  });
  const cancelled = { state: 'failure', checks: [{ context: 'e2e / flux-local', state: 'failure' }], headSha: 'abc123', capturedAt: '2026-10-18T08:00:00Z' };
  served = [pull(cancelled)];
  const red = (await client.now(admin)).waiting.find(entry => entry.id === '105');
  assert.deepEqual(red?.ci, { state: 'failure', checks: [{ context: 'e2e / flux-local', state: 'failure' }] });
  assert.equal(red?.pullRequestUrl, conflicted.url);
  assert.deepEqual(facts, ['105'], 'one facts read for the review row');
  served = [pull(cancelled, 'def456')];
  assert.equal((await client.now(admin, true)).waiting.find(entry => entry.id === '105')?.ci, null, 'CI captured on an older head is not the head’s CI');
  served = [pull(null)];
  assert.equal((await client.now(admin, true)).waiting.find(entry => entry.id === '105')?.ci, null, 'no CI reported stays unreported');
  Object.assign(client, { workItemFacts: async () => { throw new Error('facts unavailable'); } });
  const unread = (await client.now(admin, true)).waiting.find(entry => entry.id === '105');
  assert.equal(unread?.ci, null, 'unreadable facts never invent a blocker');
  assert.equal(unread?.pullRequestUrl, conflicted.url);
  assert.equal(detailReads(paths), 1, `only the writer’s account comes from the detail, once: ${paths.join(' ')}`);
});

test('the parsed pull request tells a Ploeg that reported no merge state apart from one that has not checked yet', async t => {
  const { client } = await ploegWith(t, {
    105: { url: conflicted.url, agentVerdict: '', agentVerdictRound: null, humanChangesRequested: false, repairFollowUps: 0 },
    101: null,
  });
  const page = await client.items(admin, 'delivery', 'all', '0');
  const byId = Object.fromEntries(page.items.map(entry => [entry.id, entry]));
  assert.deepEqual(byId['105'].pullRequest, { url: conflicted.url, number: null, mergeState: null, baseBranch: null, headSha: '', checkedAt: null }, 'an older Ploeg sends a pull request without a merge state');
  assert.equal(byId['101'].pullRequest, null, 'null means the Work Item has no pull request');
  assert.equal('pullRequest' in byId['102'], false, 'a Ploeg that sends no field leaves it absent');
  const detail = await client.detail(admin, '105');
  assert.equal(detail.item.pullRequest?.mergeState, null);
});

test('a merged pull request carries when it merged', async t => {
  const { client } = await ploegWith(t, { 105: { ...conflicted, mergedAt: '2026-10-03T10:00:00Z' } });
  const page = await client.items(admin, 'delivery', 'all', '0');
  assert.equal(page.items.find(entry => entry.id === '105')?.pullRequest?.mergedAt, '2026-10-03T10:00:00Z');
});

test('an unsupported merge state is read as not reported, and a malformed pull request is refused', async t => {
  const { client } = await ploegWith(t, { 105: { ...conflicted, mergeState: 'mergeable-ish' } });
  const page = await client.items(admin, 'delivery', 'all', '0');
  assert.equal(page.items.find(entry => entry.id === '105')?.pullRequest?.mergeState, null);
  const broken = await ploegWith(t, { 105: { ...conflicted, number: 'five' } });
  await assert.rejects(broken.client.items(admin, 'delivery', 'all', '0'));
});

test('with more work to review than Now reads facts for, every row keeps its pull request and the latest changed are read', async t => {
  const { client } = await ploegWith(t, {});
  const facts: string[] = [];
  Object.assign(client, { factsSupported: async () => true, workItemFacts: async (id: string) => { facts.push(id); return { runs: [], pullRequests: [] }; } });
  const items = client.items.bind(client);
  const minutes = Array.from({ length: reviewRowsRead + 4 }, (_, index) => index);
  const template = (await items(admin, 'delivery', 'awaiting_review', '0')).items[0];
  const waiting = minutes.map(minute => ({ ...template, id: String(900 + minute), updatedAt: `2026-10-03T09:${String(minute).padStart(2, '0')}:00Z`, pullRequest: { url: `https://forge.example.invalid/example/order-service/pulls/${900 + minute}`, number: 900 + minute, mergeState: null, baseBranch: null, headSha: '', checkedAt: null } }));
  Object.assign(client, { items: async (...read: Parameters<typeof items>) => read[1] === 'delivery' && read[2] === 'awaiting_review' ? { ...await items(...read), items: waiting, nextCursor: null } : items(...read) });
  const rows = (await client.now(admin)).waiting.filter(entry => entry.state === 'awaiting_review' && Number(entry.id) >= 900);
  assert.equal(rows.length, waiting.length);
  assert.deepEqual(rows.filter(row => !row.pullRequestUrl.endsWith(`/pulls/${row.id}`)).map(row => row.id), [], 'no row loses its pull request');
  assert.deepEqual(facts.sort(), waiting.slice(-reviewRowsRead).map(row => row.id).sort(), 'the page lists the latest changed first, so those are read');
});

test('changes that wait for a review and touch the same code file name each other, on Now and for the Work Item', async t => {
  const { client } = await ploegWith(t, {});
  const files: Record<string, string[]> = { 901: ['package.json', 'docs/notes.md'], 902: ['package.json'], 903: ['src/cart.ts', 'docs/notes.md'], 904: ['package.json'], 905: ['package.json'] };
  const facts = (id: string) => ({ forge: 'gitlab', owner: 'acme', repo: id === '905' ? 'other' : 'shop', number: Number(id), url: `https://forge.example.invalid/acme/shop/-/merge_requests/${id}`, state: id === '904' ? 'merged' : 'open', baseBranch: 'main', headSha: 'abc', commitStatus: null, changedPaths: { headSha: 'abc', truncated: false, capturedAt: '2026-10-03T09:00:00Z', paths: files[id].map(path => ({ path, status: 'modified' })) } });
  const items = client.items.bind(client);
  const detail = client.detail.bind(client);
  const template = (await items(admin, 'delivery', 'awaiting_review', '0')).items[0];
  const target = { forge: 'gitlab', owner: 'acme', repo: 'shop', baseBranch: 'main' };
  const waiting = Object.keys(files).map(id => ({ ...template, id, title: `Work ${id}`, target, updatedAt: `2026-10-03T09:0${id.at(-1)}:00Z` }));
  Object.assign(client, {
    factsSupported: async () => true, workItemFacts: async (id: string) => ({ runs: [], pullRequests: files[id] ? [facts(id)] : [] }),
    items: async (...read: Parameters<typeof items>) => read[1] === 'delivery' && read[2] === 'awaiting_review' ? { ...await items(...read), items: waiting, nextCursor: null } : items(...read),
    detail: async (user: typeof admin, id: string) => { const found = structuredClone(await detail(user, '105')); found.runs = found.runs.map(run => ({ ...run, solution: run.writes ? `Change ${id}.` : '' })); return found; },
  });
  const rows = Object.fromEntries((await client.now(admin)).waiting.map(entry => [entry.id, entry]));
  assert.deepEqual(rows['901'].sameFiles, [{ workItemId: '902', title: 'Work 902', number: 902, order: 'unknown' }]);
  assert.deepEqual(rows['902'].sameFiles, [{ workItemId: '901', title: 'Work 901', number: 901, order: 'unknown' }]);
  assert.equal(rows['903'].sameFiles, undefined, 'a shared document says nothing');
  const beside = await client.waitingBeside(admin, { item: { ...template, id: '901', target } });
  assert.deepEqual(beside.map(entry => [entry.workItemId, entry.title, entry.number, entry.says]).sort(), ['902', '903', '904', '905'].map(id => [id, `Work ${id}`, Number(id), `Change ${id}.`]), 'every change that waits in the repository, without the Work Item itself');
  assert.deepEqual(await client.waitingBeside(admin, { item: { ...template, id: '901', target: null } }), [], 'work without a repository has nothing beside it');
});

test('what Ploeg found by merging a pull request on trial reaches Now and the Work Item, and an older Ploeg gives nothing', async t => {
  const beside = { number: 4, url: 'https://forge.example.invalid/example/order-service/pulls/4', head: 'def456', shared: ['src/order.ts'], conflicts: ['src/order.ts'], goesFirst: true };
  const fit = { headSha: 'abc123', checkedAt: '2026-10-03T09:00:00Z', untried: 1, beside: [beside, { number: 6, head: 'fed654', shared: ['src/order.ts'] }] };
  const read = async (pullRequest: object) => {
    const { client } = await ploegWith(t, { 105: { ...conflicted, mergeState: 'clean', ...pullRequest } });
    return [(await client.now(admin)).waiting.find(entry => entry.id === '105')!.pullRequest!.fit, (await client.detail(admin, '105')).item.pullRequest!.fit];
  };
  const parsed = { ...fit, beside: [beside, { number: 6, url: '', head: 'fed654', shared: ['src/order.ts'], conflicts: [], goesFirst: false }] };
  assert.deepEqual(await read({ fit }), [parsed, parsed]);
  assert.deepEqual(await read({ fit: { ...fit, asked: [4] } }), [{ ...parsed, asked: [4] }, { ...parsed, asked: [4] }], 'and for which ones the agent got a further turn');
  assert.deepEqual(await read({ fit: { ...fit, asked: [] } }), [parsed, parsed]);
  assert.deepEqual(await read({ fit: null }), [undefined, undefined]);
  assert.deepEqual(await read({}), [undefined, undefined]);
});

test('a row on Now names the order that Ploeg found, from both sides, and a colleague’s pull request by its address', async t => {
  const { client } = await ploegWith(t, {});
  const items = client.items.bind(client);
  const template = (await items(admin, 'delivery', 'awaiting_review', '0')).items[0];
  const target = { forge: 'gitlab', owner: 'acme', repo: 'shop', baseBranch: 'main' };
  const address = (number: number) => `https://forge.example.invalid/acme/shop/-/merge_requests/${number}`;
  const beside = (number: number, conflicts: string[], goesFirst: boolean) => ({ number, url: address(number), head: `head-${number}`, shared: ['src/cart.ts'], conflicts, goesFirst });
  const fits: Record<string, object | undefined> = { 901: undefined, 902: { headSha: 'head-902', checkedAt: '2026-10-03T09:00:00Z', untried: 0, beside: [beside(12, ['src/cart.ts'], true), beside(901, ['src/cart.ts'], true)] } };
  const waiting = Object.keys(fits).map(id => ({ ...template, id, title: `Work ${id}`, target, pullRequest: { url: address(Number(id)), number: Number(id), mergeState: 'clean', baseBranch: 'main', headSha: `head-${id}`, checkedAt: null, fit: fits[id] } }));
  const facts = (id: string) => ({ forge: 'gitlab', owner: 'acme', repo: 'shop', number: Number(id), url: address(Number(id)), state: 'open', baseBranch: 'main', headSha: `head-${id}`, commitStatus: null, changedPaths: { headSha: `head-${id}`, truncated: false, capturedAt: '2026-10-03T09:00:00Z', paths: [{ path: 'src/cart.ts', status: 'modified' }] } });
  Object.assign(client, {
    factsSupported: async () => true, workItemFacts: async (id: string) => ({ runs: [], pullRequests: fits[id] || id === '901' ? [facts(id)] : [] }),
    items: async (...read: Parameters<typeof items>) => read[1] === 'delivery' && read[2] === 'awaiting_review' ? { ...await items(...read), items: waiting, nextCursor: null } : items(...read),
  });
  const rows = Object.fromEntries((await client.now(admin)).waiting.map(entry => [entry.id, entry]));
  assert.deepEqual(rows['901'].sameFiles, [{ workItemId: '902', title: 'Work 902', number: 902, order: 'before' }]);
  assert.deepEqual(rows['902'].sameFiles, [{ workItemId: '901', title: 'Work 901', number: 901, order: 'after' }, { workItemId: '', title: '', number: 12, url: address(12), order: 'after' }]);
  assert.deepEqual((await client.waitingBeside(admin, { item: { ...template, id: '901', target } })).map(({ number, fit }) => [number, fit?.beside.length]), [[902, 2]]);
});

test('a row says why the agents stopped where the detail knows it, and gives the answer of an agent that changed nothing', async t => {
  const { client } = await ploegWith(t, {});
  const items = client.items.bind(client);
  const detail = client.detail.bind(client);
  const template = (await items(admin, 'delivery', 'awaiting_review', '0')).items[0];
  const stopped = (id: string, closeReason: string) => ({ ...template, id, state: 'needs_human' as const, latestShift: { ...template.latestShift!, closeReason } });
  const waiting = [stopped('911', 'run stuck: builder round 2'), stopped('912', 'nothing_changed')];
  const answer = 'This shop does not use lodash.';
  Object.assign(client, {
    items: async (...read: Parameters<typeof items>) => read[1] === 'delivery' && read[2] === 'needs_human' ? { ...await items(...read), items: waiting, nextCursor: null } : items(...read),
    detail: async (user: typeof admin, id: string) => {
      const found = structuredClone(await detail(user, '105'));
      const item = waiting.find(entry => entry.id === id);
      if (!item) return found;
      const shift = { ...found.shifts[0], closeReason: item.latestShift.closeReason };
      const writer = found.runs.find(run => run.writes)!;
      const empty = id === '911';
      return { ...found, item, shifts: [shift], runs: [{ ...writer, shiftId: shift.id, round: 2, role: 'builder', outcome: empty ? 'stuck' : 'no_changes', verdict: '', failureReason: null, summary: empty ? 'the writer opened a pull request without a change' : '', stuckReason: empty ? 'the pull request is empty: branch agent/T-1 is still at d6622b8, where the writer started' : '', solution: empty ? '' : answer }] };
    },
  });
  const rows = Object.fromEntries((await client.now(admin)).waiting.map(entry => [entry.id, entry]));
  assert.equal(rows['911'].stopped, 'The builder opened a pull request in Round 2 without a change in it.');
  assert.equal(rows['912'].change, answer);
  assert.equal(rows['912'].stopped, undefined);
});

test('a pull request carries the verdict of the latest agent reviewer, and none when there was none', async t => {
  const { client } = await ploegWith(t, { 105: { ...conflicted, agentVerdict: 'approve', agentVerdictRound: 3 }, 101: { ...conflicted, agentVerdict: 'maybe' } });
  const byId = Object.fromEntries((await client.items(admin, 'delivery', 'all', '0')).items.map(entry => [entry.id, entry]));
  assert.equal(byId['105'].pullRequest?.agentVerdict, 'approve');
  assert.equal('agentVerdict' in byId['101'].pullRequest!, false);
});
