import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ResolveTasks } from '../src/linked-references.ts';
import type { PloegItem, PloegTrackerItems } from '../src/ploeg.ts';
import type { User } from '../src/types.ts';
import { findWorkItems, lookupCandidates } from '../src/work-item-lookup.ts';
import { application, login, request } from './api-support.ts';

const user: User = { id: 'u-sam', name: 'sam', role: 'viewer' };
const item = (id: string, provider: string, externalId: string, url: string): PloegItem => ({ id, provider, externalId, url, revision: '', team: 'delivery', state: 'done', title: `Work ${id}`, description: 'not shown', priority: 0, attempts: 1, infraFailures: 0, nextEligibleAt: '', origin: 'assignment', createdAt: '2026-03-01T09:00:00Z', updatedAt: '2026-03-02T09:00:00Z', target: null, pullRequest: null } as unknown as PloegItem);
const held = [
  item('7', 'clickup', '86c1abcde', 'https://app.clickup.com/t/86c1abcde'),
  item('9', 'clickup', '86c1abcde', 'https://app.clickup.com/t/86c1abcde'),
  item('12', 'vikunja', '77', 'https://tasks.example.org/tasks/77'),
  item('15', 'github', 'acme:shop:4', 'https://github.com/acme/shop/issues/4'),
];

function sources(resolved: { provider: string; externalId: string }[] = []) {
  const asked: string[] = [], candidates: unknown[] = [];
  return {
    asked, candidates,
    trackerItems: async (_user: User, provider: string, externalId: string): Promise<PloegTrackerItems> => { asked.push(`${provider} ${externalId}`); return { items: held.filter(entry => entry.provider === provider && entry.externalId === externalId), supported: true }; },
    resolve: (async (_user, wanted) => { candidates.push(...wanted); return resolved; }) satisfies ResolveTasks,
  };
}
const ids = async (text: string, from = sources()) => (await findWorkItems(user, text, from)).map(found => found.id);

test('a pasted link, key or id becomes the task it can name', () => {
  assert.deepEqual(lookupCandidates(' https://app.clickup.com/t/86c1abcde?comment=5#x '), [{ kind: 'url', host: 'app.clickup.com', path: '/t/86c1abcde' }]);
  assert.deepEqual(lookupCandidates('86c1abcde'), [{ kind: 'mark', id: '86c1abcde' }]);
  assert.deepEqual(lookupCandidates('cu-86c1abcde'), [{ kind: 'mark', id: '86c1abcde' }]);
  assert.deepEqual(lookupCandidates('agent/CU-86c1abcde'), [{ kind: 'mark', id: '86c1abcde' }]);
  assert.deepEqual(lookupCandidates('ops-12'), [{ kind: 'key', key: 'OPS-12' }]);
  assert.deepEqual(lookupCandidates('vik-77'), [{ kind: 'key', key: 'VIK-77' }]);
  assert.deepEqual(lookupCandidates('acme/shop#4'), [{ kind: 'issue', path: 'acme/shop', number: '4' }]);
  for (const text of ['', 'two words', 'report', 'https://', 'javascript:alert(1)', 'x'.repeat(501)]) assert.deepEqual(lookupCandidates(text), [], text.slice(0, 20));
});

test('a task Ploeg knows by its own id is found without asking the tracker, newest Work Item first', async () => {
  const from = sources();
  assert.deepEqual(await ids('CU-86c1abcde', from), ['9', '7']);
  assert.deepEqual(await ids('https://app.clickup.com/t/3001/86c1abcde', from), ['9', '7']);
  assert.deepEqual(await ids('VIK-77', from), ['12']);
  assert.deepEqual(await ids('https://github.com/Acme/Shop/issues/4', from), ['15']);
  assert.deepEqual(from.candidates, [], 'no tracker was read');
  const [found] = await findWorkItems(user, 'VIK-77', from);
  assert.deepEqual(found, { id: '12', title: 'Work 12', team: 'delivery', state: 'done', provider: 'vikunja', externalId: '77', url: 'https://tasks.example.org/tasks/77', updatedAt: '2026-03-02T09:00:00Z', pullRequestUrl: '' }, 'only what a result shows');
});

test('a link counts only for the tracker it points to', async () => {
  assert.deepEqual(await ids('https://tasks.example.org/tasks/77'), ['12']);
  assert.deepEqual(await ids('https://other.example.org/tasks/77'), [], 'the same number in another tracker is another task');
  assert.deepEqual(await ids('https://forge.example.org/acme/shop/issues/4'), []);
});

test('a key only the tracker knows is looked up in the person’s own task sources', async () => {
  const from = sources([{ provider: 'clickup', externalId: '86c1abcde' }]);
  assert.deepEqual(await ids('web-42', from), ['9', '7']);
  assert.deepEqual(from.candidates, [{ kind: 'key', key: 'WEB-42' }]);
  assert.deepEqual(await ids('WEB-43'), []);
});

test('GET /api/ploeg/find shows only the Work Items of Teams the person may see', async t => {
  const wire = (id: string, team: string) => ({ id, provider: 'clickup', externalId: '86c1abcde', revision: '1', team, state: 'done', title: `Work ${id}`, description: '', url: 'https://app.clickup.com/t/86c1abcde', priority: 0, attempts: 1, infraFailures: 0, nextEligibleAt: '2026-03-01T09:00:00Z', createdAt: '2026-03-01T09:00:00Z', updatedAt: '2026-03-02T09:00:00Z', target: null, pullRequest: null, latestShift: null, lease: null });
  const upstream = createServer((req, res) => { const url = new URL(req.url!, 'http://ploeg.invalid'); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(url.pathname.endsWith('/work-items') && url.searchParams.get('externalId') === '86c1abcde' ? { schemaVersion: '1.0', items: [wire('7', 'delivery'), wire('9', 'research')], nextCursor: null } : { schemaVersion: '1.0', items: [], teams: [], nextCursor: null })); });
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  process.env.LOOKUP_PLOEG_TOKEN = 'lookup-token-for-tests';
  const address = upstream.address() as { port: number };
  const server = await application('live', config => { config.ploeg = { url: `http://127.0.0.1:${address.port}`, tokenEnv: 'LOOKUP_PLOEG_TOKEN', teams: ['delivery'], userTeams: {} } as never; });
  t.after(() => server.close());
  const cookie = await login(server.url);
  const found = await request(server.url, '/api/ploeg/find?reference=CU-86c1abcde', cookie);
  assert.equal(found.status, 200, found.text);
  assert.deepEqual(found.body.items.map((entry: { id: string }) => entry.id), ['7']);
  assert.deepEqual((await request(server.url, '/api/ploeg/find?reference=CU-86c9zzzz9', cookie)).body.items, []);
  for (const query of ['', '?reference=', `?reference=${'x'.repeat(501)}`]) assert.equal((await request(server.url, `/api/ploeg/find${query}`, cookie)).status, 400, query.slice(0, 20));
  assert.equal((await request(server.url, '/api/ploeg/find?reference=CU-86c1abcde')).status, 401);
});
