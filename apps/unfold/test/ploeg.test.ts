import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { PloegClient, PloegError, contextInput, cursorAt, demoContextRefusal, nowStateCap, parseCard, parseContextItem, validatePloeg, type PloegDetail } from '../src/ploeg.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { hashPassword } from '../src/auth.ts';
import { application, configuration, login, request } from './api-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };

async function upstream(t: TestContext) {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  let bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const seen: { path: string; authorized: boolean; method: string }[] = [];
  const details = structuredClone(ploegDemo.details);
  const cards: Record<string, unknown> = {};
  let intercept: ((req: IncomingMessage, res: ServerResponse) => boolean) | undefined;
  const server = createServer((req, res) => {
    seen.push({ path: req.url!, authorized: req.headers.authorization === `Bearer ${bearer}`, method: req.method! });
    if (intercept?.(req, res)) return;
    if (req.headers.authorization !== `Bearer ${bearer}`) { res.writeHead(401).end(); return; }
    const url = new URL(req.url!, 'http://fixture.invalid');
    const send = (data: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data as object }));
    if (url.pathname.endsWith('/teams')) { send({ teams: ploegDemo.teams }); return; }
    if (url.pathname.endsWith('/runs') && url.searchParams.get('state') === 'pending') { send({ runs: [], nextBefore: null }); return; }
    if (url.pathname.endsWith('/work-items')) {
      const descending = url.searchParams.get('order') === 'desc';
      const wanted = url.searchParams.get('state')?.split(',');
      const items = Object.values(details).map(detail => detail.item).filter(item => item.team === url.searchParams.get('team') && (!wanted || wanted.includes(item.state)) && (descending ? !url.searchParams.has('before') || BigInt(item.id) < BigInt(url.searchParams.get('before')!) : BigInt(item.id) > BigInt(url.searchParams.get('after') || '0'))).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1) * (descending ? -1 : 1));
      const limit = Number(url.searchParams.get('limit') || 25);
      send({ items: items.slice(0, limit), nextCursor: items.length > limit ? items[limit - 1].id : null }); return;
    }
    const cardPath = /\/work-items\/([0-9]+)\/card$/.exec(url.pathname);
    if (cardPath) { if (cards[cardPath[1]]) res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: 1, card: cards[cardPath[1]] })); else res.writeHead(404).end(); return; }
    const id = url.pathname.split('/').at(-1)!;
    if (details[id]) { send(details[id]); return; }
    res.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[env]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  const config = { url: `http://127.0.0.1:${address.port}`, tokenEnv: env };
  return { config, seen, details, cards, get token() { return bearer; }, rotate() { bearer = randomBytes(24).toString('hex'); process.env[env] = bearer; }, intercept(handler: typeof intercept) { intercept = handler; } };
}

function client(config: NonNullable<ReturnType<typeof validatePloeg>>) { return new PloegClient({ ...configuration('/unused', 'live'), ploeg: config }); }

test('operator configuration stores only environment references and explicit team access', () => {
  const config = validatePloeg({ url: 'https://ploeg.example.test/base/', tokenEnv: 'PLOEG_OPERATOR_TOKEN', teams: ['delivery'], userTeams: { operator: ['delivery'] } }, 'live');
  assert.equal(config?.url, 'https://ploeg.example.test/base');
  assert.deepEqual(config?.userTeams, { operator: ['delivery'] });
  assert.throws(() => validatePloeg({ url: 'https://ploeg.example.test', token: randomBytes(24).toString('hex') }, 'live'), /credentials/);
  for (const url of ['ftp://ploeg.example.test', 'https://user:pass@ploeg.example.test', 'https://ploeg.example.test?token=x', 'https://ploeg.example.test/#x', 'https://ploeg.example.test/%2fescape']) assert.throws(() => validatePloeg({ url, tokenEnv: 'PLOEG_TOKEN' }, 'live'));
  assert.throws(() => validatePloeg({ url: 'https://ploeg.example.test' }, 'live'), /tokenEnv/);
  assert.throws(() => validatePloeg({ url: 'https://ploeg.example.test', tokenEnv: 'bad-env-name' }, 'live'), /environment variable/);
  assert.throws(() => validatePloeg({ url: 'https://ploeg.example.test', demo: true }, 'live'), /demo mode/);
  assert.throws(() => validatePloeg({ url: 'https://ploeg.example.test', tokenEnv: 'PLOEG_TOKEN', teams: ['delivery\nresearch'] }, 'live'), /team names/);
});

test('live operator projection reads all lanes, complete evidence and honest unknown costs with bounded caching', async t => {
  const upstreamApi = await upstream(t);
  const ploeg = client(upstreamApi.config);
  const overview = await ploeg.overview(admin);
  assert.equal(overview.demo, false);
  assert.equal(overview.available, true);
  assert.equal(overview.teams[0].paused, null);
  assert.equal(overview.lanes?.needs_human.items[0].id, '101');
  assert.equal(overview.lanes?.leased.items[0].id, '102');
  assert.equal(overview.lanes?.queued.items[0].id, '103');
  assert.deepEqual(overview.lanes?.awaiting_review.items.map(item => item.id), ['105']);
  assert(upstreamApi.seen.some(call => call.path.includes('state=awaiting_review')));
  assert(upstreamApi.seen.some(call => /[?&]state=stale(&|$)/.test(call.path)), 'Stopped retrying is a lane of its own');
  assert.equal(upstreamApi.seen.length, 9, 'the Teams, seven lanes and the waiting Runs that put the queue in order');
  await ploeg.overview(admin);
  assert.equal(upstreamApi.seen.length, 9);
  await ploeg.overview(admin, undefined, true);
  assert.equal(upstreamApi.seen.length, 17);
  upstreamApi.rotate();
  await ploeg.overview(admin);
  assert.equal(upstreamApi.seen.length, 26, 'rotating the consumer credential invalidates cached scope');
  const detail = await ploeg.detail(admin, '101');
  assert.equal(detail.demo, false);
  assert.equal(detail.runs[0].costStatus, 'unknown');
  assert.equal(detail.runs[0].usage, null);
  assert.equal(detail.checkpoints.length, 1);
  assert.equal(detail.events.length, 7);
  assert.equal(detail.shifts.length, 1);
  assert(upstreamApi.seen.every(call => call.authorized && call.method === 'GET'));
});

test('HTTP projection authenticates and intersects local user mapping with deployment and upstream team scope', async t => {
  const upstreamApi = await upstream(t);
  const server = await application('live', config => { config.ploeg = { ...upstreamApi.config, teams: ['delivery'], userTeams: { reader: ['delivery', 'research'], other: ['research'] } }; });
  t.after(() => server.close());
  assert.equal((await request(server.url, '/api/ploeg')).status, 401);
  assert.equal(upstreamApi.seen.length, 0);
  const password = randomBytes(24).toString('hex');
  for (const id of ['reader', 'other', 'unmapped']) server.app.store.addUser({ id, name: id, role: 'viewer', passwordHash: await hashPassword(password) });
  const reader = await login(server.url, 'reader', password);
  const other = await login(server.url, 'other', password);
  const unmapped = await login(server.url, 'unmapped', password);
  const administrator = await login(server.url);
  assert.equal((await request(server.url, '/api/ploeg', unmapped)).status, 403);
  const view = await request(server.url, '/api/ploeg', reader);
  assert.equal(view.status, 200);
  assert.deepEqual(view.body.teams.map((team: { id: string }) => team.id), ['delivery']);
  assert.deepEqual((await request(server.url, '/api/ploeg', administrator)).body.teams.map((team: { id: string }) => team.id), ['delivery']);
  assert.equal((await request(server.url, '/api/ploeg/work-items/101', reader)).status, 200);
  assert.equal((await request(server.url, '/api/ploeg/work-items/104', reader)).status, 404);
  assert.equal((await request(server.url, '/api/ploeg/work-items/101', other)).status, 404);
  assert.equal((await request(server.url, '/api/ploeg?team=research', administrator)).status, 404);
  assert.equal((await request(server.url, '/api/ploeg/work-items?team=research', reader)).status, 404);
  assert.equal((await request(server.url, '/api/ploeg/work-items/101', { ...administrator, method: 'POST' })).status, 405);
  assert.equal((await request(server.url, '/api/ploeg/work-items?team=delivery&cursor=1e4', reader)).status, 400);
  assert.equal((await request(server.url, '/api/ploeg/work-items?team=delivery&state=unknown', reader)).status, 400);
  assert.equal((await request(server.url, '/api/bootstrap', administrator)).text.includes(upstreamApi.token), false);
  assert.equal(server.app.store.listSessions().length, 0, 'reading external work must not create execution records');
});

test('a state filter of active asks Ploeg for leased, and a Work Item Ploeg sends as active comes back as leased', async t => {
  const upstreamApi = await upstream(t);
  const ploeg = client(upstreamApi.config);
  const asked: string[] = [];
  upstreamApi.intercept((req, res) => {
    if (!req.url?.includes('work-items?')) return false;
    asked.push(new URL(req.url, 'http://ploeg.test').searchParams.get('state') ?? '');
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', items: [{ ...upstreamApi.details['103'].item, state: 'active' }], nextCursor: null })); return true;
  });
  const page = await ploeg.items(admin, 'delivery', 'active', '0', true);
  assert.deepEqual(asked, ['leased']);
  assert.deepEqual(page.items.map(item => item.state), ['leased']);
  await assert.rejects(ploeg.items(admin, 'delivery', 'borrowed'), /valid Ploeg state/);
});

test('the summary reads active and heldUsd from a newer Ploeg and leased and reservedUsd from the pinned one', async t => {
  const upstreamApi = await upstream(t);
  const older = summaryTeam('delivery', 2);
  older.workItems.leased = 3;
  const newer = structuredClone(older) as any;
  newer.team = 'research';
  newer.workItems.active = 3;
  newer.spend.heldUsd = 0.5;
  const newest = structuredClone(newer) as any;
  newest.team = 'ops';
  delete newest.workItems.leased;
  delete newest.spend.reservedUsd;
  upstreamApi.intercept((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    if (url.pathname.endsWith('/summary')) return reply(res, 200, { generatedAt: '2026-09-10T09:00:00Z', window: url.searchParams.get('window'), teams: [older, newer, newest], totals: {} });
    if (url.pathname.endsWith('/unsettled-accounts')) return reply(res, 200, { generatedAt: '2026-09-10T09:00:00Z', accounts: [], totals: { runs: 0, heldUsd: 0 } });
    return false;
  });
  const ploeg = new PloegClient({ ...configuration('/unused', 'live'), ploeg: { ...upstreamApi.config, teams: ['delivery', 'research', 'ops'] } });
  const summary = await ploeg.summary(admin, '7d', true);
  assert.deepEqual(summary.teams.map(team => [team.team, team.workItems.leased, team.spend.reservedUsd]), [['delivery', 3, 0.5], ['research', 3, 0.5], ['ops', 3, 0.5]]);
});

test('an Ask\'s spend keeps every Cost Status Ploeg reports, the observed of a newer Ploeg as well as the provisional of the pinned one', async t => {
  const upstreamApi = await upstream(t);
  let status = 'observed';
  upstreamApi.intercept((req, res) => {
    if (!req.url?.includes('/asks/')) return false;
    return reply(res, 200, { schemaVersion: '1.0', ask: { state: 'finished', spend: { costStatus: status, usd: status === 'unknown' ? null : 0.01 } } });
  });
  const ploeg = client(upstreamApi.config);
  for (status of ['observed', 'provisional', 'settled', 'unknown']) assert.equal((await ploeg.askSpend(admin, '101', 'a-1')).costStatus, status);
});

test('the open and closed lanes list newest first and page backwards with before', async t => {
  const upstreamApi = await upstream(t);
  for (let n = 0; n < 27; n++) {
    const id = String(9007199254740993n + BigInt(n));
    const detail = structuredClone(upstreamApi.details['103']);
    detail.item.id = id; detail.item.state = n % 2 ? 'done' : 'queued'; detail.events = [];
    upstreamApi.details[id] = detail;
  }
  const ploeg = client(upstreamApi.config);
  const ids = (items: { id: string }[]) => items.map(item => BigInt(item.id));
  const open = await ploeg.items(admin, 'delivery', 'open');
  assert.equal(open.items[0].id, '9007199254741019');
  assert(ids(open.items).every((id, index, all) => index === 0 || id < all[index - 1]), 'open is newest first');
  assert(open.items.every(item => !['done', 'withdrawn'].includes(item.state)));
  const closed = await ploeg.items(admin, 'delivery', 'closed');
  assert.equal(closed.items[0].id, '9007199254741018');
  assert(closed.items.every(item => ['done', 'withdrawn'].includes(item.state)));
  assert(ids(closed.items).every((id, index, all) => index === 0 || id < all[index - 1]), 'closed is newest first');
  const requests = upstreamApi.seen.filter(entry => entry.path.includes('/work-items?')).map(entry => new URL(entry.path, 'http://fixture.invalid').searchParams);
  assert.deepEqual(requests.map(query => [query.get('order'), query.get('state'), query.has('after')]), [['desc', 'ingested,queued,leased,needs_human,awaiting_review,stale,proposed', false], ['desc', 'done,withdrawn', false]]);
  const older = await ploeg.items(admin, 'delivery', 'open', open.nextCursor ?? open.items.at(-1)!.id);
  assert(older.items.every(item => BigInt(item.id) < BigInt(open.items.at(-1)!.id)), 'the next page holds only older Work Items');
  assert.equal(upstreamApi.seen.at(-1)?.path.includes(`before=${open.nextCursor ?? open.items.at(-1)!.id}`), true);
  await assert.rejects(ploeg.items(admin, 'delivery', 'constructor'), /valid Ploeg state/, 'a filter name is never looked up on the prototype');
});

test('opaque bigint cursors paginate and unexpected team records or cross-item evidence fail closed', async t => {
  const upstreamApi = await upstream(t);
  for (let n = 0; n < 27; n++) {
    const id = String(9007199254740993n + BigInt(n));
    const detail = structuredClone(upstreamApi.details['103']);
    detail.item.id = id; detail.events = [];
    upstreamApi.details[id] = detail;
  }
  const ploeg = client(upstreamApi.config);
  const first = await ploeg.items(admin, 'delivery', 'queued');
  assert.equal(first.items.length, 25);
  assert.equal(typeof first.nextCursor, 'string');
  const second = await ploeg.items(admin, 'delivery', 'queued', first.nextCursor!);
  assert.equal(second.items.length, 3);
  assert.equal(second.nextCursor, null);
  assert.equal(second.items.at(-1)?.id, '9007199254741019');
  upstreamApi.intercept((req, res) => {
    if (!req.url?.includes('work-items?')) return false;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', items: [upstreamApi.details['104'].item], nextCursor: null })); return true;
  });
  await assert.rejects(ploeg.items(admin, 'delivery', 'all', '0', true), /unsupported operator response/);
  upstreamApi.intercept(undefined);
  upstreamApi.details['101'].runs[0].team = 'research';
  await assert.rejects(ploeg.detail(admin, '101'), /unsupported operator response/);
});

test('projection strips unknown fields, credential-bearing links and audit data, including an echoed consumer credential', async t => {
  const upstreamApi = await upstream(t);
  const detail = upstreamApi.details['101'] as PloegDetail & { token?: string };
  detail.token = upstreamApi.token;
  detail.item.title = `Echo ${upstreamApi.token}`;
  detail.item.url = `https://tracker.example.test/task?token=${upstreamApi.token}`;
  detail.runs[0].links = ['javascript:alert(1)', 'https://user:pass@tracker.example.test/task', 'https://tracker.example.test/changes/1'];
  detail.events[0].detail = { reason: `Echo ${upstreamApi.token}`, environment: { other: 'private' }, secret: 'private', role: 'reviewer' };
  const result = await client(upstreamApi.config).detail(admin, '101');
  assert.equal(JSON.stringify(result).includes(upstreamApi.token), false);
  assert.equal('token' in result, false);
  assert.equal(result.item.url, '');
  assert.deepEqual(result.runs[0].links, ['https://tracker.example.test/changes/1']);
  assert.deepEqual(result.events[0].detail, { reason: 'Echo [redacted]', role: 'reviewer' });
});

test('a reverted Work Item names the pull request that did it, and stands without it when the facts are out of reach', async t => {
  const upstreamApi = await upstream(t);
  const facts = JSON.parse(readFileSync(new URL('./fixtures/cards/service/attribution-flow.json', import.meta.url), 'utf8')).world[0];
  const detail = upstreamApi.details['105'];
  facts.workItem.id = '105';
  facts.pullRequests[0].reverts = [31, 12].map(number => ({ forge: 'github', owner: 'example', repo: 'app', number, mergeCommitSha: 'd'.repeat(40), mergedAt: '2026-12-25T07:53:00Z', mergedBy: null, matchedBy: 'title', detectedAt: '2026-12-25T07:53:02Z' }));
  Object.assign(detail.item, { state: 'done', pullRequest: { ...detail.item.pullRequest, number: facts.pullRequests[0].number, mergedAt: '2026-12-24T16:02:00Z' } });
  const asked = () => upstreamApi.seen.filter(call => call.path.endsWith('/facts')).length;
  let answers = true;
  upstreamApi.intercept((req, res) => {
    if (!req.url!.endsWith('/work-items/105/facts') || !answers) return false;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', facts }));
    return true;
  });
  const ploeg = client(upstreamApi.config);
  assert.equal((await ploeg.detail(admin, '105')).revertedBy, undefined);
  assert.equal(asked(), 0, 'work that is still in asks Ploeg nothing more');
  detail.events.unshift({ ...detail.events[0], id: '9001', action: 'pull_request.reverted', detail: {} });
  assert.deepEqual((await ploeg.detail(admin, '105', true)).revertedBy, { number: 31, mergedAt: '2026-12-25T07:53:00Z' });
  answers = false;
  const alone = await ploeg.detail(admin, '105', true);
  assert.equal(alone.revertedBy, undefined);
  assert.equal(alone.events[0].action, 'pull_request.reverted');
});

test('the tasks a queued Work Item waits for reach its page and Now', async t => {
  const upstreamApi = await upstream(t);
  const dependency = { provider: 'vikunja', externalId: '41', title: 'Collect the contact details', kind: 'blocked_by', workItemId: '101', firstSeenAt: '2026-09-20T10:00:00Z', checkedAt: '2026-09-20T10:05:00Z' };
  Object.assign(upstreamApi.details['103'].item, { waitingFor: [dependency, { ...dependency, externalId: '42', workItemId: null }] });
  const expected = [{ provider: 'vikunja', externalId: '41', title: 'Collect the contact details', workItemId: '101' }, { provider: 'vikunja', externalId: '42', title: 'Collect the contact details', workItemId: null }];
  const ploeg = client(upstreamApi.config);
  assert.deepEqual((await ploeg.detail(admin, '103')).item.waitingFor, expected);
  const { active } = await ploeg.now(admin);
  assert.deepEqual(active.find(row => row.id === '103')?.waitingFor, expected);
  assert.equal(active.some(row => row.id !== '103' && 'waitingFor' in row), false);
});

test('what Ploeg asks before the first Run reaches the Work Item and its Now row as a question', async t => {
  const upstreamApi = await upstream(t);
  const premiseCheck = { verdict: 'ask', question: 'Which day do we close early?', reason: 'The task names no day.', model: 'free-model', attempts: 1, checkedAt: '2026-09-20T10:05:00Z' };
  const parked = { state: 'needs_human', latestShift: null, premiseCheck };
  Object.assign(upstreamApi.details['103'].item, parked);
  Object.assign(upstreamApi.details['103'], { shifts: [], runs: [] });
  const ploeg = client(upstreamApi.config);
  assert.deepEqual((await ploeg.detail(admin, '103')).item.premiseCheck, { verdict: 'ask', question: 'Which day do we close early?', reason: 'The task names no day.', checkedAt: '2026-09-20T10:05:00Z' });
  const row = (await ploeg.now(admin)).waiting.find(entry => entry.id === '103');
  assert.equal(row?.question?.text, 'Which day do we close early?');
  assert.equal(row?.question?.beforeStart, 'ask');
});

test('unsupported versions, redirects, oversized payloads and observed costs without usage remain unavailable', async t => {
  const upstreamApi = await upstream(t);
  const ploeg = client(upstreamApi.config);
  upstreamApi.intercept((_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '2.0', teams: [] })); return true; });
  assert.equal((await ploeg.overview(admin)).available, false);
  upstreamApi.intercept((_req, res) => { res.writeHead(302, { location: 'http://127.0.0.1:1/forbidden' }).end(); return true; });
  assert.equal((await ploeg.overview(admin, undefined, true)).available, false);
  upstreamApi.intercept((_req, res) => { res.writeHead(200, { 'content-type': 'application/json', 'content-length': 16_777_217 }).end('{}'); return true; });
  assert.match((await ploeg.overview(admin, undefined, true)).message, /16 MiB/);
  upstreamApi.intercept(undefined);
  upstreamApi.details['101'].runs[0].costStatus = 'observed';
  await assert.rejects(ploeg.detail(admin, '101'), /unsupported operator response/);
  upstreamApi.details['101'].runs[0].usage = { costUsd: 0.003, inputTokens: 80 };
  assert.equal((await ploeg.detail(admin, '101', true)).runs[0].usage?.costUsd, 0.003);
  delete process.env[upstreamApi.config.tokenEnv];
  assert.equal((await ploeg.overview(admin)).available, false);
});

test('demo operator records are explicitly illustrative and never dispatch, while unconfigured live stays unavailable', async t => {
  const demo = await application(); t.after(() => demo.close());
  const view = await request(demo.url, '/api/ploeg');
  assert.equal(view.body.demo, true);
  assert.match(view.body.message, /Illustrative.*not executed.*no model calls/);
  assert.deepEqual(view.body.lanes.awaiting_review.items.map((item: { id: string }) => item.id), ['105']);
  const review = await request(demo.url, '/api/ploeg/work-items/105');
  assert.equal(review.body.demo, true);
  assert(review.body.shifts.every((shift: { spentUsd: number; reservedUsd: number }) => shift.spentUsd === 0 && shift.reservedUsd === 0));
  assert(review.body.runs.every((run: { costStatus: string; usage: unknown }) => run.costStatus === 'unknown' && run.usage === null));
  const detail = await request(demo.url, '/api/ploeg/work-items/101');
  assert.equal(detail.body.demo, true);
  assert.equal(detail.body.runs[0].costStatus, 'unknown');
  assert.equal(detail.body.runs[0].usage, null);
  assert.equal(demo.app.store.listSessions().length, 0);
  const live = new PloegClient(configuration('/unused', 'live'));
  assert.equal((await live.overview(admin)).configured, false);
});

test('a response started before consumer credential rotation cannot restore old cached team access', async t => {
  const upstreamApi = await upstream(t);
  const ploeg = client(upstreamApi.config);
  let markStarted!: () => void;
  let releaseResponse!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  const release = new Promise<void>(resolve => { releaseResponse = resolve; });
  let count = 0;
  upstreamApi.intercept((_req, res) => {
    const first = ++count === 1;
    const finish = () => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', teams: [ploegDemo.teams[first ? 0 : 1]] }));
    if (first) { markStarted(); void release.then(finish); } else finish();
    return true;
  });
  const old = ploeg.teams(admin).then(() => assert.fail('old access was restored'), error => assert.match(error.message, /credential changed/));
  await started;
  upstreamApi.rotate();
  assert.deepEqual((await ploeg.teams(admin)).map(team => team.id), ['research']);
  releaseResponse(); await old;
  assert.deepEqual((await ploeg.teams(admin)).map(team => team.id), ['research']);
  assert.equal(upstreamApi.seen.length, 2);
});

test('a work item whose pull request awaits review is a valid Ploeg state', async t => {
  const upstreamApi = await upstream(t);
  const item = upstreamApi.details['101'].item;
  item.state = 'awaiting_review';
  const page = await client(upstreamApi.config).items(admin, item.team, 'awaiting_review');
  assert.deepEqual(page.items.map(entry => [entry.id, entry.state]), [['101', 'awaiting_review'], ['105', 'awaiting_review']]);
});

test('a pull request that agents rebased waits once on a person, as its newest work', async t => {
  const upstreamApi = await upstream(t);
  const ploeg = client(upstreamApi.config);
  const before = await ploeg.waitingOnPeople(admin);
  const task = upstreamApi.details['105'].item;
  const rebase = structuredClone(upstreamApi.details['105']);
  Object.assign(rebase.item, { id: '905', title: `Rebase onto main: ${task.title}` });
  Object.assign(rebase.item.latestShift!, { workItemId: '905', closedAt: '2027-01-02T10:00:00Z' });
  upstreamApi.details['905'] = rebase;
  const after = await client(upstreamApi.config).waitingOnPeople(admin);
  assert(before.some(item => item.id === '105'));
  assert.deepEqual([after.length, after.some(item => item.id === '105'), after.some(item => item.id === '905')], [before.length, false, true]);
});

const summaryTeam = (team: string, awaitingReview: number) => ({ team, workItems: { queued: 1, leased: 0, awaitingReview, needsHuman: 0, proposed: 1, withdrawn: 0, done: 4, stale: 0 }, runs: { pending: 0, running: 1, finished: 5, failed: 1, stuck: 1 }, spend: { settledUsd: 1.25, reservedUsd: 0.5 }, lastActivityAt: '2026-09-10T08:00:00Z' });
const listRun = (id: string, workItemId: string, team: string) => ({ id, workItemId, workItemTitle: `Work ${workItemId}`, externalRef: '', team, role: 'builder', round: 1, writes: true, state: 'finished', outcome: 'failed', verdict: '', failureReason: 'timeout', startedAt: '2026-09-10T08:00:00Z', finishedAt: '2026-09-10T08:10:00Z', durationSeconds: 600, authorizedUsd: 2, settledUsd: null, usage: { inputTokens: 0, outputTokens: 0, models: [] } });
const reply = (res: ServerResponse, status: number, data: object) => { res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data })); return true; };

test('a writer’s problem and solution pass through, and a Ploeg that predates them reads as empty rather than failing', async t => {
  const upstreamApi = await upstream(t);
  const ploeg = client(upstreamApi.config);
  const writer = upstreamApi.details['105'].runs.find(run => run.writes)!;
  assert.match((await ploeg.detail(admin, '105')).runs.find(run => run.id === writer.id)!.problem, /half cent/);
  for (const run of upstreamApi.details['109'].runs) { delete (run as Partial<typeof run>).problem; delete (run as Partial<typeof run>).solution; }
  const older = await ploeg.detail(admin, '109');
  assert(older.runs.length > 0 && older.runs.every(run => run.problem === '' && run.solution === ''));
  (upstreamApi.details['114'].runs[0] as { problem: unknown }).problem = 42;
  await assert.rejects(ploeg.detail(admin, '114'), /unsupported operator response/, 'a present value must still be text');
});

test('an older Ploeg without the activity routes reports unsupported instead of failing', async t => {
  const upstreamApi = await upstream(t);
  const server = await application('live', config => { config.ploeg = upstreamApi.config; });
  t.after(() => server.close());
  const administrator = await login(server.url);
  for (const path of ['/api/ploeg/summary?window=7d', '/api/ploeg/runs', '/api/ploeg/events']) {
    const result = await request(server.url, path, administrator);
    assert.equal(result.status, 501, path);
    assert.equal(result.body.error.code, 'ploeg_unsupported');
    assert.match(result.body.error.message, /does not provide activity data yet/);
  }
  upstreamApi.intercept((req, res) => req.url!.includes('/events?') ? reply(res, 400, { error: { code: 'invalid_request', message: 'Unknown, empty or repeated query parameter.' } }) : false);
  assert.equal((await request(server.url, '/api/ploeg/events?refresh=1', administrator)).body.error.code, 'ploeg_unsupported', 'an events route that rejects order=desc is an older Ploeg');
  assert.equal((await request(server.url, '/api/ploeg', administrator)).status, 200, 'the lanes still work');
  const unconfigured = await application('live');
  t.after(() => unconfigured.close());
  assert.equal((await request(unconfigured.url, '/api/ploeg/summary', await login(unconfigured.url))).body.error.code, 'ploeg_unconfigured');
});

test('history names the colleague behind an account id and leaves an unknown one as it is', async t => {
  const upstreamApi = await upstream(t);
  const event = (id: string, actor: string) => ({ id, at: '2026-09-10T08:00:00Z', actor, action: 'work_item.requeued', workItemId: '101', team: 'delivery', detail: {} });
  const attribution = { consumer: 'unfold', actor: '26f4b63fffd2ff0755e36948', via: 'browser', proof: 'asserted' };
  const events = [{ ...event('503', 'operator:unfold:26f4b63fffd2ff0755e36948'), detail: { attribution } }, event('502', 'operator:unfold:gone'), event('501', 'team:delivery')];
  upstreamApi.intercept((req, res) => new URL(req.url!, 'http://fixture.invalid').pathname.endsWith('/events') ? reply(res, 200, { events, nextCursor: null, lastCursor: '503' }) : false);
  const server = await application('live', config => { config.ploeg = upstreamApi.config; });
  t.after(() => server.close());
  server.app.store.addUser({ id: '26f4b63fffd2ff0755e36948', name: 'Sam', role: 'operator', passwordHash: await hashPassword(randomBytes(24).toString('hex')) });
  const answer = await request(server.url, '/api/ploeg/events', await login(server.url));
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(answer.body.events.map((entry: { actorName?: string }) => entry.actorName), ['Sam', undefined, undefined]);
  assert.deepEqual(answer.body.events[0].detail, { attribution: { consumer: 'unfold', actor: '26f4b63fffd2ff0755e36948', via: 'browser' } }, 'the page needs who acted and through what');
});

test('summary, Runs and events are scoped to the caller’s teams, and events gain Work Item titles', async t => {
  const upstreamApi = await upstream(t);
  upstreamApi.intercept((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    if (url.pathname.endsWith('/summary')) return reply(res, 200, { generatedAt: '2026-09-10T09:00:00Z', window: url.searchParams.get('window'), teams: [summaryTeam('delivery', 2), summaryTeam('research', 3)], totals: {} });
    if (url.pathname.endsWith('/runs')) return reply(res, 200, { runs: [listRun('31', '105', 'delivery'), listRun('30', '104', 'research')], nextBefore: '30' });
    if (url.pathname.endsWith('/events')) return reply(res, 200, { events: [{ id: '501', at: '2026-09-10T08:00:00Z', actor: 'ploegd', action: 'shift.closed', workItemId: '105', team: 'delivery', detail: { reason: 'plan_exhausted' } }, { id: '499', at: '2026-09-10T07:30:00Z', actor: 'ploegd', action: 'run.claimed', workItemId: '101', team: 'delivery', detail: {} }, { id: '500', at: '2026-09-10T07:00:00Z', actor: 'ploegd', action: 'run.claimed', workItemId: '104', team: 'research', detail: {} }], nextCursor: '500', lastCursor: '501', hasMore: true, consistency: 'snapshot' });
    return false;
  });
  const server = await application('live', config => { config.ploeg = { ...upstreamApi.config, userTeams: { reader: ['delivery'] } }; });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  server.app.store.addUser({ id: 'reader', name: 'reader', role: 'viewer', passwordHash: await hashPassword(password) });
  const reader = await login(server.url, 'reader', password);
  const administrator = await login(server.url);

  const scoped = await request(server.url, '/api/ploeg/summary?window=30d', reader);
  assert.equal(scoped.status, 200, scoped.text);
  assert.deepEqual(scoped.body.teams.map((team: { team: string }) => team.team), ['delivery']);
  assert.equal(scoped.body.totals.workItems.awaitingReview, 2, 'totals cover only the teams the caller can see');
  assert.equal((await request(server.url, '/api/ploeg/summary?window=30d', administrator)).body.totals.workItems.awaitingReview, 5);
  assert.equal((await request(server.url, '/api/ploeg/summary?window=1y', reader)).status, 400);

  const runs = await request(server.url, '/api/ploeg/runs?state=finished&outcome=failed&before=40', reader);
  assert.deepEqual(runs.body.runs.map((run: { id: string }) => run.id), ['31']);
  assert.equal(runs.body.nextBefore, '30');
  assert.equal(runs.body.runs[0].usage.inputTokens, 0);
  assert(upstreamApi.seen.some(call => call.path === '/api/v1/operator/runs?limit=100&state=finished&outcome=failed&before=40'));
  const before = upstreamApi.seen.length;
  assert.equal((await request(server.url, '/api/ploeg/runs?state=running&outcome=failed', reader)).status, 400, 'only finished Runs have an outcome');
  assert.equal((await request(server.url, '/api/ploeg/runs?team=research', reader)).status, 404);
  assert.equal(upstreamApi.seen.length, before);

  const events = await request(server.url, '/api/ploeg/events?before=600', reader);
  assert.equal(events.status, 200, events.text);
  assert.deepEqual(events.body.events.map((entry: { id: string }) => entry.id), ['501', '499']);
  assert.deepEqual(events.body.events.map((entry: { workItemTitle: string }) => entry.workItemTitle), ['Work 105', 'Review the rounding acceptance criteria'], 'titles come from Runs already read, or else from the Work Item');
  assert.equal(events.body.nextCursor, '500');
  assert(upstreamApi.seen.some(call => call.path === '/api/v1/operator/events?order=desc&limit=100&before=600'));
  assert.equal((await request(server.url, '/api/ploeg/events?before=abc', reader)).status, 400);
  assert(upstreamApi.seen.every(call => call.method === 'GET'));
});

test('a list that starts at a time finds its cursor by halving the ids', async () => {
  const day = 86_400_000;
  const entries = Array.from({ length: 5000 }, (_, index) => ({ id: String((5000 - index) * 7), at: (5000 - index) % 11 ? new Date((5000 - index) * day).toISOString() : null }));
  let reads = 0;
  const newestBefore = async (cursor?: string) => { reads++; return entries.filter(entry => !cursor || BigInt(entry.id) < BigInt(cursor)).slice(0, 5); };
  const first = async (until: number) => { const cursor = await cursorAt(until, newestBefore); return entries.find(entry => entry.at !== null && (!cursor || BigInt(entry.id) < BigInt(cursor)))?.at; };
  assert.equal(await first(1200 * day), new Date(1200 * day).toISOString(), 'the moment itself belongs to the list');
  assert.equal(await first(1200 * day + 1), new Date(1200 * day).toISOString());
  assert.equal(await first(1210 * day), new Date(1209 * day).toISOString(), 'an entry without a time is passed over');
  assert(reads < 60, `${reads} reads of 5,000 entries`);
  assert.equal(await cursorAt(6000 * day, newestBefore), undefined, 'everything is older');
  assert.equal(await first(0), undefined, 'the list starts after the time asked for');
  assert.equal(await cursorAt(day, async () => []), undefined, 'an empty list');
});

test('Runs and events start at a past moment instead of at the newest', async t => {
  const upstreamApi = await upstream(t);
  const at = (id: number) => new Date(Date.UTC(2026, 0, 1) + id * 3_600_000).toISOString();
  const ids = Array.from({ length: 2000 }, (_, index) => 2000 - index);
  upstreamApi.intercept((req, res) => {
    const { pathname, searchParams } = new URL(req.url!, 'http://fixture.invalid');
    const page = ids.filter(id => !searchParams.get('before') || id < Number(searchParams.get('before'))).slice(0, Number(searchParams.get('limit')));
    const next = page.length && page.at(-1)! > 1 ? String(page.at(-1)) : null;
    if (pathname.endsWith('/runs')) return reply(res, 200, { runs: page.map(id => ({ ...listRun(String(id), '101', 'delivery'), startedAt: at(id), finishedAt: at(id) })), nextBefore: next });
    if (pathname.endsWith('/events')) return reply(res, 200, { events: page.map(id => ({ id: String(id), at: at(id), actor: 'ploegd', action: 'run.claimed', workItemId: '101', team: 'delivery', detail: {} })), nextCursor: next, lastCursor: '2000' });
    return false;
  });
  const server = await application('live', config => { config.ploeg = upstreamApi.config; });
  t.after(() => server.close());
  const administrator = await login(server.url);
  const until = encodeURIComponent(at(700));
  const events = await request(server.url, `/api/ploeg/events?until=${until}`, administrator);
  assert.equal(events.status, 200, events.text);
  assert.deepEqual([events.body.events[0].id, events.body.events.length, events.body.nextCursor], ['700', 100, '601']);
  const runs = await request(server.url, `/api/ploeg/runs?until=${until}`, administrator);
  assert.equal(runs.status, 200, runs.text);
  assert.deepEqual([runs.body.runs[0].id, runs.body.nextBefore], ['700', '601']);
  assert.equal((await request(server.url, `/api/ploeg/runs?until=${encodeURIComponent(at(9000))}`, administrator)).body.runs[0].id, '2000', 'a moment after the newest Run lists from the newest');
  for (const query of ['until=yesterday', 'until=2026', `until=${until}&before=40`]) for (const list of ['runs', 'events']) assert.equal((await request(server.url, `/api/ploeg/${list}?${query}`, administrator)).status, 400, `${list}?${query}`);
});

test('proposed work lists every team’s proposals with the Work Item whose Run proposed them', async t => {
  const upstreamApi = await upstream(t);
  for (const id of ['106', '107']) { const entry = upstreamApi.details[id].item as Partial<PloegDetail['item']>; delete entry.sourceWorkItemId; delete entry.createdKind; delete entry.ready; }
  upstreamApi.intercept((req, res) => req.url!.endsWith('/runs/53') ? reply(res, 200, { run: { id: '53', workItemId: '105' } }) : false);
  const page = await client(upstreamApi.config).proposed(admin);
  assert.deepEqual(page.items.map(entry => entry.id), ['106', '107'], 'newest proposal first');
  const [delivery, research] = page.items;
  assert.equal(delivery.sourceWorkItemId, '105');
  assert.equal(delivery.sourceTitle, 'Round half-cent totals consistently');
  assert.equal(research.sourceWorkItemId, undefined, 'a Run lookup that fails leaves the source unreported');
  assert.equal(research.createdKind, undefined);
});

test('Work Item decisions go through an authenticated, CSRF-guarded, role- and team-scoped proxy', async t => {
  const upstreamApi = await upstream(t);
  const posts: { path: string; actor?: string; acting?: string; body: string }[] = [];
  let status = 200;
  upstreamApi.intercept((req, res) => {
    if (req.method !== 'POST') return false;
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      posts.push({ path: req.url!, actor: req.headers['x-ploeg-actor'] as string, acting: req.headers['x-ploeg-acting-user'] as string, body: Buffer.concat(chunks).toString('utf8') });
      if (status !== 200) { reply(res, status, { error: { code: 'not_proposed', message: 'Only a proposed Work Item can be approved or rejected.' } }); return; }
      const id = req.url!.split('/').at(-2);
      reply(res, 200, req.url!.endsWith('/cancel') ? { cancellation: { workItemId: id, state: 'withdrawn', withdrawn: true, shiftId: '13', cancelledRuns: 1, stoppedRuns: 2, keysBlocked: false } } : { decision: { workItemId: Number(id), team: 'delivery', state: req.url!.endsWith('/approve') ? 'queued' : 'withdrawn', approved: req.url!.endsWith('/approve') } });
    });
    return true;
  });
  const server = await application('live', config => { config.ploeg = { ...upstreamApi.config, userTeams: { watcher: ['delivery'], op: ['delivery'] } }; });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  server.app.store.addUser({ id: 'watcher', name: 'watcher', role: 'viewer', passwordHash: await hashPassword(password) });
  server.app.store.addUser({ id: 'op', name: 'op', role: 'operator', passwordHash: await hashPassword(password) });
  const watcher = await login(server.url, 'watcher', password);
  const op = await login(server.url, 'op', password);
  const decide = (id: string, decision: string, session?: { cookie: string }, body: unknown = {}, csrf = true) => request(server.url, `/api/ploeg/work-items/${id}/${decision}`, { method: 'POST', body, csrf, ...session });

  assert.equal((await decide('106', 'approve')).status, 401);
  assert.equal((await decide('106', 'approve', op, {}, false)).body.error.code, 'csrf');
  assert.equal((await decide('106', 'approve', watcher)).status, 403);
  assert.equal((await decide('106', 'reject', op)).status, 400, 'a rejection needs a reason');
  assert.equal((await decide('107', 'approve', op)).status, 404, 'another team’s Work Item is not found');
  assert.equal((await decide('105', 'approve', op)).status, 409, 'only proposed work can be approved');
  assert.equal((await request(server.url, '/api/ploeg/work-items/106', { method: 'POST', body: {}, ...op })).status, 405);
  assert.equal((await request(server.url, '/api/ploeg/work-items/106/delete', { method: 'POST', body: {}, ...op })).status, 405);
  assert.equal(posts.length, 0, 'refused decisions never reach Ploeg');

  const approved = await decide('106', 'approve', op);
  assert.equal(approved.status, 200, approved.text);
  assert.deepEqual(approved.body, { workItemId: '106', team: 'delivery', state: 'queued', demo: false });
  const rejected = await decide('106', 'reject', op, { reason: '  Duplicate of DEMO-3  ' });
  assert.equal(rejected.body.state, 'withdrawn');
  const cancelled = await decide('105', 'cancel', op);
  assert.equal(cancelled.status, 200, cancelled.text);
  assert.deepEqual(cancelled.body, { workItemId: '105', team: 'delivery', state: 'withdrawn', demo: false, withdrawn: true, shiftId: '13', cancelledRuns: 1, stoppedRuns: 2, keysBlocked: false, message: '' }, 'Ploeg’s cancellation result reaches the browser, including an unconfirmed key block');
  assert.deepEqual(posts, [
    { path: '/api/v1/operator/work-items/106/approve', actor: 'op', acting: 'op', body: '{}' },
    { path: '/api/v1/operator/work-items/106/reject', actor: 'op', acting: 'op', body: '{"reason":"Duplicate of DEMO-3"}' },
    { path: '/api/v1/operator/work-items/105/cancel', actor: 'op', acting: 'op', body: '' },
  ]);
  status = 409;
  const conflict = await decide('106', 'approve', op);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'ploeg_decision_conflict');
  const owned = await decide('105', 'cancel', op);
  assert.equal(owned.status, 409);
  assert.equal(owned.body.error.code, 'ploeg_decision_conflict');
  assert.match(owned.body.error.message, /workbench session drives it\. Cancel that session instead/);
  assert.equal(server.app.store.listSessions().length, 0);
});

test('a cancellation from an older Ploeg without result counts reports them as unknown, never as zero', async t => {
  const upstreamApi = await upstream(t);
  let cancellation: Record<string, unknown> = { workItemId: '102', state: 'withdrawn' };
  upstreamApi.intercept((req, res) => req.method === 'POST' ? reply(res, 200, { cancellation }) : false);
  const ploeg = client(upstreamApi.config);
  assert.deepEqual(await ploeg.decide(admin, '102', 'cancel'), { workItemId: '102', team: 'delivery', state: 'withdrawn', demo: false, withdrawn: null, shiftId: null, cancelledRuns: null, stoppedRuns: null, keysBlocked: null, message: '' });
  cancellation = { workItemId: 102, state: 'needs_human', withdrawn: false, shiftId: null, cancelledRuns: 0, stoppedRuns: 0, keysBlocked: true, message: 'Nothing was live.' };
  assert.deepEqual(await ploeg.decide(admin, '102', 'cancel'), { workItemId: '102', team: 'delivery', state: 'needs_human', demo: false, withdrawn: false, shiftId: null, cancelledRuns: 0, stoppedRuns: 0, keysBlocked: true, message: 'Nothing was live.' }, 'a Work Item with nothing live keeps its state and says so');
  cancellation = { workItemId: '102', state: 'withdrawn', withdrawn: 'yes', shiftId: '../1', cancelledRuns: -1, stoppedRuns: 1.5, keysBlocked: 'no', message: 7 };
  assert.deepEqual(await ploeg.decide(admin, '102', 'cancel'), { workItemId: '102', team: 'delivery', state: 'withdrawn', demo: false, withdrawn: null, shiftId: null, cancelledRuns: null, stoppedRuns: null, keysBlocked: null, message: '' }, 'malformed counts are unknown, not zero');
  cancellation = { workItemId: '103', state: 'withdrawn' };
  await assert.rejects(ploeg.decide(admin, '102', 'cancel'), /unsupported operator response/);
});

const unsettledAccount = (runId: string, workItemId: string, team: string, heldUsd: number, since: string) => ({ runId, workItemId, team, accountState: 'unknown', heldUsd, since });

test('the summary carries the Runs whose hold Ploeg cannot release, scoped and summed from the caller’s rows', async t => {
  const upstreamApi = await upstream(t);
  let unsettled: (res: ServerResponse) => boolean = res => reply(res, 200, { generatedAt: '2026-09-10T09:00:00Z', accounts: [unsettledAccount('41', '101', 'delivery', 1.5, '2026-09-10T06:00:00Z'), unsettledAccount('42', '102', 'research', 9, '2026-09-10T06:30:00Z'), unsettledAccount('43', '105', 'delivery', 1.5, '2026-09-10T07:00:00Z'), unsettledAccount('44', '109', 'delivery', 1.5, '2026-09-10T08:00:00Z')], totals: { count: 4, heldUsd: 13.5 } });
  upstreamApi.intercept((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    if (url.pathname.endsWith('/summary')) return reply(res, 200, { generatedAt: '2026-09-10T09:00:00Z', window: url.searchParams.get('window'), teams: [summaryTeam('delivery', 2), summaryTeam('research', 3)], totals: {} });
    if (url.pathname.endsWith('/unsettled-accounts')) return unsettled(res);
    return false;
  });
  const server = await application('live', config => { config.ploeg = { ...upstreamApi.config, userTeams: { reader: ['delivery'] } }; });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  server.app.store.addUser({ id: 'reader', name: 'reader', role: 'viewer', passwordHash: await hashPassword(password) });
  const reader = await login(server.url, 'reader', password);
  const administrator = await login(server.url);

  const scoped = await request(server.url, '/api/ploeg/summary?window=24h', reader);
  assert.equal(scoped.status, 200, scoped.text);
  assert.equal(scoped.body.unsettledError, null);
  assert.deepEqual(scoped.body.unsettled.accounts.map((entry: { runId: string }) => entry.runId), ['41', '43', '44']);
  assert.equal(scoped.body.unsettled.count, 3);
  assert.equal(scoped.body.unsettled.heldUsd, 4.5, 'the total is summed from the rows the caller may see, not taken from Ploeg');
  assert.deepEqual(scoped.body.unsettled.accounts[0], { runId: '41', workItemId: '101', team: 'delivery', accountState: 'unknown', heldUsd: 1.5, since: '2026-09-10T06:00:00Z' });
  assert(upstreamApi.seen.some(call => call.path === '/api/v1/operator/unsettled-accounts'), 'Unfold asks without query parameters');
  const all = await request(server.url, '/api/ploeg/summary?window=24h&refresh=1', administrator);
  assert.equal(all.body.unsettled.count, 4);
  assert.equal(all.body.unsettled.heldUsd, 13.5);

  unsettled = res => reply(res, 200, { generatedAt: '2026-10-10T22:00:00Z', accounts: [{ ...unsettledAccount('264', '184', 'delivery', 0.25, '2026-10-10T20:01:39Z'), accountState: 'blocked' }], totals: { count: 1, heldUsd: 0.25 } });
  const stuck = await request(server.url, '/api/ploeg/summary?window=24h&refresh=1', reader);
  assert.equal(stuck.body.unsettledError, null, 'a blocked account Ploeg still holds is a valid row, not a malformed list');
  assert.equal(stuck.body.unsettled.accounts[0].accountState, 'blocked');
  assert.equal(stuck.body.unsettled.heldUsd, 0.25);

  unsettled = res => reply(res, 200, { generatedAt: '2026-10-18T10:00:00Z', accounts: [{ ...unsettledAccount('301', '184', 'delivery', 0.05, '2026-10-18T08:00:00Z'), workItemId: null }], totals: { count: 1, heldUsd: 0.05 } });
  const chatHold = await request(server.url, '/api/ploeg/summary?window=24h&refresh=1', reader);
  assert.equal(chatHold.body.unsettledError, null, 'a Run outside any Work Item, such as a chat message (Ploeg ADR-0115), is a valid row');
  assert.equal(chatHold.body.unsettled.accounts[0].workItemId, null);

  unsettled = res => { res.writeHead(503).end(); return true; };
  const failed = await request(server.url, '/api/ploeg/summary?window=7d&refresh=1', reader);
  assert.equal(failed.status, 200, 'a failed unsettled read never fails the summary');
  assert.equal(failed.body.unsettled, null);
  assert.equal(failed.body.unsettledError.code, 'ploeg_unavailable');
  assert.equal(failed.body.teams.length, 1);

  unsettled = res => { res.writeHead(404).end(); return true; };
  const older = await request(server.url, '/api/ploeg/summary?window=30d&refresh=1', reader);
  assert.equal(older.status, 200);
  assert.equal(older.body.unsettled, null);
  assert.equal(older.body.unsettledError.code, 'ploeg_unsupported');

  unsettled = res => reply(res, 200, { generatedAt: '2026-09-10T09:00:00Z', accounts: [{ ...unsettledAccount('45', '101', 'delivery', -1, '2026-09-10T06:00:00Z') }], totals: { count: 1, heldUsd: -1 } });
  const malformed = await request(server.url, '/api/ploeg/summary?window=24h&refresh=1', reader);
  assert.equal(malformed.status, 200);
  assert.equal(malformed.body.unsettled, null, 'a malformed list is not shown as zero');
  assert.equal(malformed.body.unsettledError.code, 'ploeg_unavailable');
});

test('the demo reports no unsettled Runs and never asks Ploeg', async t => {
  const demo = await application(); t.after(() => demo.close());
  const summary = await request(demo.url, '/api/ploeg/summary?window=24h');
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.body.unsettled, { count: 0, heldUsd: 0, accounts: [] });
  assert.equal(summary.body.unsettledError, null);
});

test('the demo serves illustrative activity with zero spend, pages events and keeps decisions local', async t => {
  const demo = await application(); t.after(() => demo.close());
  const summary = await request(demo.url, '/api/ploeg/summary?window=7d');
  assert.equal(summary.body.demo, true);
  assert.deepEqual(summary.body.totals.spend, { settledUsd: 0, reservedUsd: 0 });
  const pages = async <T>(path: string, key: 'runs' | 'events', cursor: 'nextBefore' | 'nextCursor'): Promise<T[][]> => {
    const all: T[][] = [];
    for (let next: string | null = ''; next !== null;) {
      const page = await request(demo.url, `${path}${next ? `?before=${next}` : ''}`);
      assert.equal(page.status, 200, page.text);
      all.push(page.body[key]);
      next = page.body[cursor];
    }
    return all;
  };
  const runPages = await pages<{ id: string; settledUsd: number | null; observedUsd: number | null; usage: unknown; outcome: string }>('/api/ploeg/runs', 'runs', 'nextBefore');
  const runs = runPages.flat();
  assert.equal(runPages[0].length, ploegDemo.pageSize);
  assert.equal(runs.length, ploegDemo.runs.length);
  assert(runs.every(run => (run.settledUsd === 0 || run.settledUsd === null) && run.observedUsd === null && run.usage === null), 'the demo settles nothing and observes nothing');
  assert.deepEqual([...new Set(runs.map(run => run.outcome))].sort(), ['', 'failed', 'no_change_needed', 'pr_opened', 'pr_updated', 'stuck']);
  const eventPages = await pages<{ id: string }>('/api/ploeg/events', 'events', 'nextCursor');
  assert.equal(eventPages[0].length, ploegDemo.pageSize);
  assert(eventPages.length > 2, 'the feed pages more than once');
  assert.equal(new Set(eventPages.flat().map(entry => entry.id)).size, ploegDemo.events.length, 'paging repeats and drops nothing');
  assert.equal((await request(demo.url, '/api/ploeg/events?team=research')).body.events.every((entry: { team: string }) => entry.team === 'research'), true);
  assert.deepEqual((await request(demo.url, '/api/ploeg/proposed')).body.items.map((entry: { id: string }) => entry.id), ['106', '107']);
  const approved = await request(demo.url, '/api/ploeg/work-items/106/approve', { method: 'POST' });
  assert.deepEqual(approved.body, { workItemId: '106', team: 'delivery', state: 'queued', demo: true });
  assert.deepEqual((await request(demo.url, '/api/ploeg/proposed')).body.items.map((entry: { id: string }) => entry.id), ['107']);
  const cancelled = await request(demo.url, '/api/ploeg/work-items/105/cancel', { method: 'POST' });
  assert.equal(cancelled.status, 200, cancelled.text);
  assert.deepEqual({ ...cancelled.body, message: undefined }, { workItemId: '105', team: 'delivery', state: 'awaiting_review', demo: true, withdrawn: false, shiftId: null, cancelledRuns: 0, stoppedRuns: 0, keysBlocked: null, message: undefined });
  assert.match(cancelled.body.message, /Illustrative demo record\. Nothing was cancelled/);
  assert.equal((await request(demo.url, '/api/ploeg/work-items/105')).body.item.state, 'awaiting_review', 'a demo cancel changes nothing');
  assert.equal(demo.app.store.listSessions().length, 0);
});

test('the demo exercises every needs-you reason with Ploeg’s own sentences and the Runs behind them', async t => {
  const demo = await application(); t.after(() => demo.close());
  const parked = ploegDemo.items.filter(item => item.state === 'needs_human');
  assert.deepEqual(parked.map(item => item.latestShift?.closeReason).sort(), ['Illustrative escalation to a human reviewer.', 'budget exhausted: pool 0.04, spent 0.00, reserved 0.00', 'fix_round_cap_reached', 'plan_exhausted', 'run stuck: builder round 2', 'writing_run_killed_repeatedly']);
  assert.deepEqual([...new Set(parked.map(item => item.team))], ['delivery', 'research']);
  for (const item of parked) {
    const detail = await request(demo.url, `/api/ploeg/work-items/${item.id}`);
    assert.equal(detail.status, 200, detail.text);
    const reason = detail.body.events.find((entry: { action: string }) => entry.action === 'work_item.needs_human')?.detail.reason;
    assert.match(reason ?? '', /^(shift stopped: |the |plan complete; )/, `${item.id} carries Ploeg’s needs-human sentence`);
    const closeReason = item.latestShift!.closeReason;
    const stuck = /^run stuck: (\w+) round (\d+)$/.exec(closeReason);
    if (stuck) assert(detail.body.runs.some((run: { role: string; round: number; outcome: string; stuckReason: string }) => run.role === stuck[1] && run.round === Number(stuck[2]) && run.outcome === 'stuck' && run.stuckReason), `${item.id} has the stuck Run the close reason names`);
    if (closeReason === 'writing_run_killed_repeatedly') {
      const writers = detail.body.runs.filter((run: { writes: boolean; failureReason: string | null }) => run.writes && ['infra_node', 'lease_lost'].includes(run.failureReason ?? ''));
      assert.equal(writers.length, 10, 'ten infrastructure kills');
      assert.match(reason, /killed 10 times in round 1/);
    }
    if (closeReason.startsWith('budget exhausted')) {
      const [pool, spent, reserved] = [...closeReason.matchAll(/\d+\.\d+/g)].map(match => Number(match[0]));
      const shift = detail.body.shifts[0];
      assert.deepEqual([pool, spent, reserved], [shift.budgetUsd, shift.spentUsd, shift.reservedUsd], 'the close reason quotes the Shift’s own zero spend, never sample amounts');
      assert(pool < 0.05, 'a pool below the least Ploeg authorizes is what parks a Shift that spent nothing');
      assert(detail.body.runs.every((run: { startedAt: string | null; summary: string }) => run.startedAt === null && run.summary.startsWith('cancelled: shift closed (budget exhausted')), 'no Run started, so no model was called');
    }
    if (!closeReason.startsWith('run stuck:') && detail.body.runs.some((run: { outcome: string }) => run.outcome === 'stuck')) assert.match(closeReason, /^Illustrative /, `${item.id}: a stuck Run without a run-stuck close reason is the free-text escalation`);
    if (closeReason === 'fix_round_cap_reached') assert.deepEqual(detail.body.runs.filter((run: { shadow?: boolean }) => !run.shadow).map((run: { round: number; verdict: string }) => [run.round, run.verdict]).reverse(), [[1, ''], [2, 'request_changes'], [3, ''], [4, 'request_changes']]);
    assert.equal(detail.body.events[0].action, 'work_item.needs_human', `${item.id}: the newest event is the park`);
  }
  const escalation = ploegDemo.details['101'];
  assert.equal(escalation.item.provider, 'demo');
  assert.deepEqual(escalation.runs.filter(entry => entry.outcome === 'stuck').map(entry => [entry.role, entry.round, entry.stuckReason]), [['reviewer', 1, 'The acceptance criteria need a human decision.']], 'DEMO-1 keeps its free-text escalation with a reviewer stuck in Round 1');
  const unrouted = parked.find(item => item.target === null)!;
  assert.equal(unrouted.provider, 'vikunja');
  for (const markup of ['<p>', '<ul><li>', '<strong>', '<a href="https://']) assert(unrouted.description.includes(markup), `the unrouted brief is Vikunja HTML with ${markup}`);
  const brief = await request(demo.url, `/api/ploeg/work-items/${unrouted.id}`);
  assert.match(brief.body.item.descriptionMarkdown, /^Customers ask for the VAT amount[\s\S]*\*\*Acceptance criteria\*\*[\s\S]*- Each order line[\s\S]*\[VAT per line proposal\]\(https:\/\/docs\.example\.invalid\/vat-per-line\)/);
  assert.deepEqual(['stale', 'done', 'withdrawn'].map(state => ploegDemo.items.some(item => item.state === state)), [true, true, true]);
  const approved = ploegDemo.items.find(item => item.state === 'done' && item.latestShift?.closeReason === 'review_approved')!;
  assert.deepEqual(ploegDemo.details[approved.id].runs.map(run => [run.round, run.verdict]).reverse(), [[1, ''], [2, 'request_changes'], [3, ''], [4, 'approve']], 'a Round ladder with both verdicts');
  assert.equal(ploegDemo.details[approved.id].events[0].action, 'work_item.done');
  assert(ploegDemo.details[approved.id].events.some(entry => entry.action === 'work_item.awaiting_review'));
  const rejected = ploegDemo.items.find(item => item.state === 'done' && item.provider === 'ploeg')!;
  assert.equal(ploegDemo.details[rejected.id].events[0].action, 'work_item.rejected', 'done also covers a rejected proposal');
});

test('demo records stay illustrative: no spend, no model calls, and every record passes the live parser', async t => {
  for (const detail of Object.values(ploegDemo.details)) {
    assert(detail.shifts.every(shift => shift.spentUsd === 0 && shift.reservedUsd === 0), detail.item.id);
    assert(detail.runs.every(run => run.usage === null && run.costStatus === 'unknown' && run.authorizedUsd === 0 && run.keyAlias === null), detail.item.id);
    assert(detail.events.every(entry => !entry.action.startsWith('llm.')), 'the demo mints no model keys');
    const feed = ploegDemo.events.filter(entry => entry.workItemId === detail.item.id).map(({ workItemTitle: _title, ...entry }) => entry);
    assert.deepEqual(detail.events, feed, `${detail.item.id}: the detail timeline is its slice of the feed`);
  }
  assert(ploegDemo.items.every(item => /illustrative|sample data/i.test(item.description)), 'every description says it is illustrative');
  const ids = ploegDemo.events.map(entry => BigInt(entry.id));
  assert(ids.every((id, index) => index === 0 || id < ids[index - 1]), 'the feed is newest first by id');
  assert(ploegDemo.events.every((entry, index) => index === 0 || entry.at <= ploegDemo.events[index - 1].at), 'ids follow time');
  const newest = Date.parse(ploegDemo.events[0].at);
  assert(newest <= Date.now() && Date.now() - newest < 30 * 60_000, 'the newest event happened minutes ago, not on a fixed date');
  const upstreamApi = await upstream(t);
  const ploeg = client(upstreamApi.config);
  for (const id of Object.keys(ploegDemo.details)) assert.equal((await ploeg.detail(admin, id)).item.id, id);
  for (const team of ploegDemo.teams) {
    const listed: string[] = [];
    let after: string | null = '0';
    while (after !== null) { const page = await ploeg.items(admin, team.id, 'all', after); listed.push(...page.items.map(item => item.id)); after = page.nextCursor; }
    assert.deepEqual(listed.sort(), ploegDemo.items.filter(item => item.team === team.id).map(item => item.id).sort(), `${team.id}: every demo Work Item passes the live parser`);
  }
});

test('the Now projection lists waiting work, running Runs and recent Runs across the caller’s teams', async (t) => {
  const upstreamApi = await upstream(t);
  upstreamApi.intercept((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    if (!url.pathname.endsWith('/runs')) return false;
    const rows = url.searchParams.get('state') === 'running'
      ? [{ ...listRun('40', '102', 'delivery'), state: 'running', outcome: '', settledUsd: null, finishedAt: null, durationSeconds: null, observedUsd: null, reservedModels: [] }]
      : [listRun('31', '105', 'delivery'), listRun('30', '104', 'research')];
    return reply(res, 200, { runs: rows, nextBefore: null });
  });
  const now = await client(upstreamApi.config).now(admin);
  assert.equal(now.demo, false);
  assert.deepEqual(now.teams, ['delivery', 'research']);
  assert.deepEqual(now.waiting.map(entry => entry.id), ['105', '111', '101', '112', '109', '108', '110', '107', '106'], 'awaiting review, then needs human, then proposed, each oldest first');
  assert.equal(now.waiting[0].team, 'delivery');
  assert.equal(now.waiting[0].spentUsd, 0, 'the latest Shift spend travels with the row');
  assert.equal(now.waiting[0].pullRequestUrl, 'https://forge.example.invalid/example/order-service/pulls/5');
  assert.equal(now.waiting[1].pullRequestUrl, '', 'only awaiting-review rows carry a pull request link');
  assert.deepEqual(now.active.map(entry => [entry.id, entry.state]), [['102', 'leased'], ['104', 'queued'], ['103', 'queued']], 'leased, then queued, each oldest first');
  assert(now.active.every(entry => entry.provider && entry.externalId), 'active rows carry the tracker identity the task tree keys on');
  assert.deepEqual(now.running.map(run => run.id), ['40']);
  assert.equal(now.running[0].observedUsd, null, 'an unobserved Run reports null, never zero');
  assert.deepEqual(now.running[0].reservedModels, []);
  assert.deepEqual(now.recent.map(run => run.id), ['31', '30']);
  assert.deepEqual([now.runningTruncated, now.recentTruncated], [false, false], 'a page without a cursor is the whole list');
  assert.deepEqual(now.truncatedStates, [], 'every waiting and active state fits');
  assert.deepEqual(now.errors, {});
});

test('Now pages each waiting state to the end, so 26 items awaiting review in each of two teams all appear', async (t) => {
  const upstreamApi = await upstream(t);
  const template = upstreamApi.details['105'];
  const added: string[] = [];
  for (const [offset, team] of [[0, 'delivery'], [100, 'research']] as const) {
    for (let index = 0; index < 26; index++) {
      const id = String(9000 + offset + index);
      const copy = structuredClone(template);
      copy.item = { ...copy.item, id, team, externalId: `extra-${id}`, title: `Extra review ${id}`, createdAt: '2026-09-01T00:00:00Z', latestShift: null };
      upstreamApi.details[id] = copy;
      added.push(id);
    }
  }
  const now = await client(upstreamApi.config).now(admin);
  assert.equal(now.errors.waiting, undefined);
  const reviews = now.waiting.filter(entry => entry.state === 'awaiting_review').map(entry => entry.id);
  for (const id of added) assert(reviews.includes(id), `${id} is listed`);
  assert.equal(reviews.length, added.length + 1, 'the 26th item of each team is not dropped');
  assert.deepEqual(now.truncatedStates, [], 'a state read to its last page is not truncated');
  const reads = upstreamApi.seen.filter(entry => entry.path.includes('state=awaiting_review') && entry.path.includes('team=delivery'));
  assert.equal(reads.length, 2, 'the second page is read with the first page’s cursor');
});

test('Now stops reading a state at its cap and names that state as truncated', async (t) => {
  const upstreamApi = await upstream(t);
  let served = 0;
  upstreamApi.intercept((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    if (!url.pathname.endsWith('/work-items') || url.searchParams.get('state') !== 'needs_human' || url.searchParams.get('team') !== 'delivery') return false;
    const after = BigInt(url.searchParams.get('after') || '0');
    const items = Array.from({ length: 25 }, (_, index) => {
      const id = String(20000n + after + BigInt(index) + 1n);
      served++;
      return { ...structuredClone(upstreamApi.details['101'].item), id, team: 'delivery', externalId: `capped-${id}`, latestShift: null };
    });
    return reply(res, 200, { schemaVersion: '1.0', items, nextCursor: items.at(-1)!.id });
  });
  const now = await client(upstreamApi.config).now(admin);
  const needs = now.waiting.filter(entry => entry.state === 'needs_human' && entry.team === 'delivery');
  assert.equal(needs.length, nowStateCap, 'Now lists up to the cap and no further');
  assert.equal(served, nowStateCap, 'Now stops asking once the cap is reached');
  assert.deepEqual(now.truncatedStates, ['needs_human']);
});

test('Now says what the writer changed on the rows ready for review, and reads each once until it changes', async (t) => {
  const upstreamApi = await upstream(t);
  const ready = upstreamApi.details['105'];
  const writer = ready.runs.find(run => run.writes)!;
  ready.item.pullRequest = { url: 'https://forge.example.com/demo/checkout/pulls/5', number: 5, mergeState: 'clean', baseBranch: 'main', headSha: 'a'.repeat(40), checkedAt: '2027-01-01T00:00:00Z' };
  writer.solution = 'The invoice shows the VAT per rate.\n\n### For developers\n- src/invoice.js';
  const ploeg = client(upstreamApi.config);
  const row = async () => (await ploeg.now(admin, true)).waiting.find(entry => entry.id === '105')!;
  const reads = () => upstreamApi.seen.filter(entry => /\/work-items\/105(\?|$)/.test(entry.path)).length;
  assert.equal((await row()).change, 'The invoice shows the VAT per rate.');
  const once = reads();
  writer.solution = 'Something newer.';
  assert.equal((await row()).change, 'The invoice shows the VAT per rate.');
  assert.equal(reads(), once, 'an unchanged Work Item is not read again');
  ready.item.updatedAt = '2027-01-02T00:00:00Z';
  assert.equal((await row()).change, 'Something newer.');
  const waiting = (await ploeg.now(admin, true)).waiting;
  assert(waiting.filter(entry => entry.state !== 'awaiting_review').every(entry => entry.change === undefined));
});

test('Now rows carry the close reason, attempts, routing, priority and Shift money that the list payload already has', async (t) => {
  const upstreamApi = await upstream(t);
  const parked = upstreamApi.details['101'].item;
  parked.target = null;
  parked.attempts = 3;
  parked.infraFailures = 2;
  parked.priority = 4;
  parked.latestShift = { ...parked.latestShift!, round: 4, closeReason: 'fix_round_cap_reached', budgetUsd: 3, spentUsd: 2.5, reservedUsd: 0.25, closedAt: '2026-09-10T08:00:00Z' };
  const now = await client(upstreamApi.config).now(admin);
  const row = now.waiting.find(entry => entry.id === '101')!;
  assert.equal(row.provider, parked.provider);
  assert.equal(row.externalId, parked.externalId);
  assert.equal(row.priority, 4);
  assert.equal(row.attempts, 3);
  assert.equal(row.infraFailures, 2);
  assert.equal(row.target, null, 'an unresolved repository stays null so the browser can say "Not routed"');
  assert.equal(row.closeReason, 'fix_round_cap_reached');
  assert.deepEqual(row.latestShift, { round: 4, branch: 'demo/rounding-review', closeReason: 'fix_round_cap_reached', budgetUsd: 3, spentUsd: 2.5, reservedUsd: 0.25, closedAt: '2026-09-10T08:00:00Z' });
  assert.equal(row.spentUsd, 2.5, 'the existing spentUsd field is kept');
  for (const entry of now.waiting) {
    const source = upstreamApi.details[entry.id].item;
    assert.deepEqual(entry.target, source.target, entry.id);
    assert.equal(entry.closeReason, source.latestShift?.closeReason || null, entry.id);
    assert.equal(entry.latestShift?.round ?? null, source.latestShift?.round ?? null, entry.id);
    assert.equal('description' in entry, false, 'Now rows stay small: the brief is read from the Work Item');
  }
  const proposal = now.waiting.find(entry => entry.state === 'proposed' && entry.sourceWorkItemId)!;
  assert.equal(proposal.createdKind, upstreamApi.details[proposal.id].item.createdKind);
  assert.equal(proposal.sourceTitle, upstreamApi.details[proposal.sourceWorkItemId!].item.title);
  const unshifted = structuredClone(upstreamApi.details['105'].item);
  upstreamApi.details['105'].item.latestShift = null;
  const bare = (await client(upstreamApi.config).now(admin)).waiting.find(entry => entry.id === '105')!;
  assert.equal(bare.closeReason, null);
  assert.equal(bare.latestShift, null);
  assert.equal(bare.spentUsd, null);
  upstreamApi.details['105'].item = unshifted;
});

test('a Ploeg group that fails reports an error and never masquerades as an empty list', async (t) => {
  const upstreamApi = await upstream(t);
  upstreamApi.intercept((req, res) => new URL(req.url!, 'http://fixture.invalid').pathname.endsWith('/runs') ? reply(res, 503, { error: { code: 'unavailable', message: 'Planned outage.' } }) : false);
  const now = await client(upstreamApi.config).now(admin);
  assert.deepEqual(now.running, []);
  assert.deepEqual(now.recent, []);
  assert.match(now.errors.running ?? '', /Ploeg could not provide/);
  assert.match(now.errors.recent ?? '', /Ploeg could not provide/);
  assert.deepEqual([now.runningTruncated, now.recentTruncated], [false, false], 'a failed group never claims more Runs');
  assert.equal(now.errors.waiting, undefined, 'a healthy group carries no error');
  assert.deepEqual(now.waiting.map(entry => entry.id), ['105', '111', '101', '112', '109', '108', '110', '107', '106'], 'the healthy groups still return their work');
});

test('a Run that asked a person says so on its Work Item and on Now, and other Runs keep their outcome', async t => {
  const upstreamApi = await upstream(t);
  const detail = upstreamApi.details['108'];
  detail.item.latestShift!.closeReason = 'question_for_person';
  detail.shifts[0].closeReason = 'question_for_person';
  const question = { shiftId: detail.shifts[0].id, role: 'implementer', round: 1, answer: null, answeredBy: null };
  Object.assign(detail, { questions: [
    { ...question, id: 'q45-1', runId: '45', to: 'person', text: 'Must a Saturday order say Tuesday?', waitingForPerson: true },
    { ...question, id: 'q47-1', runId: '47', to: 'next_run', text: 'Is the wording final?', waitingForPerson: false },
  ] });
  const runs = [{ ...listRun('45', '108', 'delivery'), outcome: 'no_change_needed' }, { ...listRun('31', '105', 'delivery'), outcome: 'no_change_needed' }];
  upstreamApi.intercept((req, res) => new URL(req.url!, 'http://fixture.invalid').pathname.endsWith('/runs') ? reply(res, 200, { runs, nextBefore: null }) : false);
  const ploeg = client(upstreamApi.config);
  assert.deepEqual((await ploeg.detail(admin, '108')).runs.map(run => [run.id, run.askedPerson]), [['47', undefined], ['45', true]]);
  const now = await ploeg.now(admin);
  assert.equal(now.waiting.find(entry => entry.id === '108')?.question?.text, 'Must a Saturday order say Tuesday?');
  assert.deepEqual(now.recent.map(run => [run.id, run.askedPerson]), [['45', true], ['31', undefined]]);
});

test('the Now page is scoped to the caller’s teams and refuses a user without team access', async (t) => {
  const upstreamApi = await upstream(t);
  const server = await application('live', config => { config.ploeg = { ...upstreamApi.config, userTeams: { reader: ['delivery'] } }; });
  t.after(() => server.close());
  assert.equal((await request(server.url, '/api/ploeg/now')).status, 401);
  const password = randomBytes(24).toString('hex');
  for (const id of ['reader', 'unmapped']) server.app.store.addUser({ id, name: id, role: 'viewer', passwordHash: await hashPassword(password) });
  const reader = await login(server.url, 'reader', password);
  const denied = await request(server.url, '/api/ploeg/now', await login(server.url, 'unmapped', password));
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'ploeg_scope');
  const view = await request(server.url, '/api/ploeg/now', reader);
  assert.equal(view.status, 200, JSON.stringify(view.body));
  assert.deepEqual(view.body.teams, ['delivery']);
  assert.deepEqual(view.body.waiting.map((entry: { id: string }) => entry.id), ['105', '101', '112', '109', '108', '106']);
  assert.deepEqual(view.body.active.map((entry: { id: string }) => entry.id), ['102', '103'], 'queued and leased work is scoped too');
  assert(view.body.waiting.every((entry: { team: string }) => entry.team === 'delivery'));
});

test('the demo Now projection names its limitation and never invents model calls or spend', async (t) => {
  const demo = await application('demo');
  t.after(() => demo.close());
  const now = await request(demo.url, '/api/ploeg/now');
  assert.equal(now.status, 200);
  assert.equal(now.body.demo, true);
  assert.deepEqual(now.body.teams, ['delivery', 'research']);
  assert.deepEqual(now.body.waiting.map((entry: { id: string }) => entry.id), ['105', '111', '101', '112', '109', '108', '110', '107', '106']);
  assert.deepEqual([...new Set(now.body.waiting.map((entry: { team: string }) => entry.team))], ['delivery', 'research'], 'waiting work spans both teams');
  assert(now.body.waiting.every((entry: { latestShift: { spentUsd: number; reservedUsd: number } | null }) => !entry.latestShift || (entry.latestShift.spentUsd === 0 && entry.latestShift.reservedUsd === 0)));
  assert(now.body.running.every((run: { observedUsd: number | null; reservedModels: string[]; usage: unknown }) => run.observedUsd === null && run.reservedModels.length === 0 && run.usage === null));
  assert(now.body.recent.every((run: { settledUsd: number | null; startedAt: string | null }) => run.settledUsd === 0 || (run.settledUsd === null && run.startedAt === null)), 'a finished demo Run settles zero; one that never started reports no settlement');
  assert.equal(now.body.recentTruncated, true, 'the demo holds more finished Runs than its first page');
  assert.equal(now.body.runningTruncated, false);
  assert.deepEqual(now.body.errors, {});
});

function liveCard(id: string, team = 'delivery') {
  return {
    workItemId: id, title: 'Retry sandbox claims', externalRef: 'VIK-1612', url: 'https://tracker.example.test/tasks/1612', team,
    target: { forge: 'forgejo', owner: 'acme', repo: 'unfold' }, style: { skin: 'unfold-native', theme: null }, state: 'in_review',
    rarity: 'legendary', finish: 'holo', grade: 9, condition: 'cracked',
    steward: { name: 'ryan', source: 'approver' }, roster: [{ name: 'ryan', roles: ['reviewer'] }],
    roles: [{ role: 'builder', writes: true, runs: 3, costUsd: 0.58, inputTokens: 12100000, outputTokens: 88000 }],
    plays: [{ number: 57, url: 'https://forge.example.test/acme/unfold/pulls/57', state: 'open', shiftId: 113, branch: 'ploeg/138', headSha: 'abc', mergedAt: null, closedAt: null, additions: 214, deletions: 38, changedFiles: 6, ci: { state: 'success', checks: [{ context: 'verify', state: 'success' }] }, reviews: [{ reviewer: 'ryan', state: 'approved', receivedAt: '2026-10-01T10:30:00Z', headSha: 'abc' }] }],
    totals: { costUsd: 0.58, authorizedUsd: 2, costStatus: 'observed', inputTokens: 12100000, outputTokens: 88000, usageComplete: false, runs: 3, failedRuns: 1, rounds: 1, shifts: 1, firstRunAt: '2026-10-01T09:00:00Z', lastRunAt: '2026-10-01T09:35:00Z', runSeconds: 2100 },
    events: [{ at: '2026-10-01T09:00:00Z', kind: 'minted', actor: 'team:delivery', detail: { secret: 'private', number: 57 } }],
    demo: false,
    presentation: { glow: true },
  };
}

function cardInput() { return { token: randomBytes(16).toString('hex'), cards: {} as Record<string, unknown> }; }
async function parsedCard(input: ReturnType<typeof cardInput>, id: string) {
  const card = parseCard(input.cards[id]);
  if (card.workItemId !== id) throw new PloegError(404, 'ploeg_not_found', 'Ploeg work item not found in your authorized teams.');
  return { card, demo: false };
}

test('the browser card parser passes a contract grade and condition through validated, and nulls any other shape', async () => {
  const upstreamApi = cardInput();
  const grade = { formula: '2026.1', overall: 8.5, provisional: true, subgrades: { reliability: 10, durability: 8.5, delivery: 9, review: 8, extra: 3 }, label: null, qualifiers: ['HF', 'ZZ'], inputs: { secret: upstreamApi.token } };
  const condition = { state: 'mended', cracks: [{ id: 'c1', bug: { workItemId: 140, ref: 'VIK-1642', title: 'Lease renewal raced the watcher', note: 'x' }, severity: 'S2', share: 'primary', discovery: 'discovered', proposedAt: '2026-09-20T10:00:00Z', confirmedAt: '2026-09-21T10:00:00Z', confirmedBy: ['iris', 'sam'], disputed: false, mended: { at: '2026-09-25T10:00:00Z', by: 'ryan', pr: 68, bySteward: true } }] };
  upstreamApi.cards['101'] = { ...liveCard('101'), rarity: 'legendary', grade, condition };
  const view = await parsedCard(upstreamApi, '101');
  assert.equal(view.card.rarity, null, 'a rarity that is a bare word is dropped');
  assert.deepEqual(view.card.grade, { formula: '2026.1', overall: 8.5, provisional: true, subgrades: { reliability: 10, durability: 8.5, delivery: 9, review: 8 }, label: null, qualifiers: ['HF'] }, 'known subgrades and qualifiers only; inputs are not passed on');
  assert.deepEqual(view.card.condition, { state: 'mended', cracks: [{ id: 'c1', bug: { workItemId: '140', ref: 'VIK-1642', title: 'Lease renewal raced the watcher' }, severity: 'S2', share: 'primary', discovery: 'discovered', proposedAt: '2026-09-20T10:00:00Z', confirmedAt: '2026-09-21T10:00:00Z', confirmedBy: ['iris', 'sam'], disputed: false, mended: { at: '2026-09-25T10:00:00Z', by: 'ryan', pr: 68, bySteward: true } }] });
  assert.equal(JSON.stringify(view).includes(upstreamApi.token), false);
  for (const [bad, why] of [[{ ...grade, overall: 8.4 }, 'off the half-step scale'], [{ ...grade, overall: 11 }, 'above 10'], [{ ...grade, label: 'platinum' }, 'an unknown label'], [{ ...grade, formula: '' }, 'no formula'], [{ ...grade, provisional: 'yes' }, 'a provisional flag that is not a boolean'], [9, 'a bare number']] as const) {
    upstreamApi.cards['101'] = { ...liveCard('101'), grade: bad };
    assert.equal((await parsedCard(upstreamApi, '101')).card.grade, null, `a grade with ${why} is dropped`);
  }
  for (const [bad, why] of [[{ ...condition, state: 'shattered' }, 'an unknown state'], [{ ...condition, cracks: [{ ...condition.cracks[0], severity: 'S9' }] }, 'an unknown severity'], [{ ...condition, cracks: [{ ...condition.cracks[0], confirmedAt: 'soon' }] }, 'a time that is not a time'], ['cracked', 'a bare string']] as const) {
    upstreamApi.cards['101'] = { ...liveCard('101'), condition: bad };
    assert.equal((await parsedCard(upstreamApi, '101')).card.condition, null, `a condition with ${why} is dropped`);
  }
  upstreamApi.cards['101'] = { ...liveCard('101'), grade: null, condition: null };
  assert.deepEqual([(await parsedCard(upstreamApi, '101')).card.grade, (await parsedCard(upstreamApi, '101')).card.condition], [null, null]);
  const inputs = { reliability: { crackWeight: 0, reverted: false }, durability: { daysLive: 3, liveSince: '2026-10-01T12:00:00Z', reverts: 0, hotfixes: 0, survival: null }, delivery: { budgetShare: null, defectBounces: 0, extraPlays: 0, failedRuns: 0 }, review: { ciFirstGreen: null, findings: null, changeRequests: 2, reviewRounds: 3, reworkRounds: 1 }, notCollected: ['review.findings'], missing: ['delivery.budgetShare', 'nonsense'] };
  upstreamApi.cards['101'] = { ...liveCard('101'), grade: { ...grade, formula: '2026.3', qualifiers: [], inputs } };
  const rated = (await parsedCard(upstreamApi, '101')).card.grade;
  assert.equal(rated?.formula, '2026.3');
  assert.deepEqual([rated?.inputs?.review.reworkRounds, rated?.inputs?.missing], [1, ['delivery.budgetShare']], 'rework rounds and the inputs Ploeg missed pass through, unknown names dropped');
  const { missing: _sent, ...older } = inputs;
  upstreamApi.cards['101'] = { ...liveCard('101'), grade: { ...grade, formula: '2026.2', qualifiers: [], inputs: older } };
  assert.equal(Object.hasOwn((await parsedCard(upstreamApi, '101')).card.grade?.inputs ?? {}, 'missing'), false, 'an older Ploeg that sends no missing list is not read as complete evidence');
  upstreamApi.cards['101'] = { ...liveCard('101'), style: { skin: 'forge', theme: null } };
  assert.deepEqual((await parsedCard(upstreamApi, '101')).card.style, { skin: 'forge', theme: null }, 'a Work Target can choose the forge skin');
  upstreamApi.cards['101'] = { ...liveCard('101'), style: { skin: 'arcade', theme: null } };
  assert.deepEqual((await parsedCard(upstreamApi, '101')).card.style, { skin: 'arcade', theme: null }, 'a Work Target can choose a DOM skin pack');
});

test('the browser card parser passes a contract rarity through, drops fields it does not know, and nulls a rarity it cannot read', async () => {
  const upstreamApi = cardInput();
  const rarity = { formula: '2026.1', predicted: 'epic', revealed: 'rare', tier: 'rare', score: 61.4, percentile: 91.2, cohort: { target: 'acme/unfold', quarter: '2026Q4', size: 57, region: 'eu' }, inputs: { reach: { modules: 4, repos: 1 }, sensitive: { files: 2, paths: ['src/auth/session.ts', 'migrations/0042.sql'] }, novelty: { share: 0.5, files: 6, novel: 3 }, size: { countedLines: 252 }, set: null, truncated: false, notCollected: ['complexity', 'estimate'], secret: upstreamApi.token }, revealedAt: '2026-10-01T12:00:00Z', mood: 'shiny' };
  upstreamApi.cards['101'] = { ...liveCard('101'), rarity };
  const view = await parsedCard(upstreamApi, '101');
  assert.deepEqual(view.card.rarity, { formula: '2026.1', predicted: 'epic', revealed: 'rare', tier: 'rare', score: 61.4, percentile: 91.2, cohort: { target: 'acme/unfold', quarter: '2026Q4', size: 57 }, inputs: { reach: { modules: 4, repos: 1 }, sensitive: { files: 2, paths: ['src/auth/session.ts', 'migrations/0042.sql'] }, novelty: { share: 0.5, files: 6, novel: 3 }, size: { countedLines: 252 }, set: null, truncated: false, notCollected: ['complexity', 'estimate'] }, revealedAt: '2026-10-01T12:00:00Z' });
  assert.equal(JSON.stringify(view).includes(upstreamApi.token), false, 'an unknown input is not passed on');
  for (const [bad, why] of [[{ ...rarity, tier: 'mythic' }, 'an unknown tier'], [{ ...rarity, score: 140 }, 'a score above 100'], [{ ...rarity, percentile: 0 }, 'a percentile of zero'], [{ ...rarity, cohort: { ...rarity.cohort, quarter: '2026-Q4' } }, 'a quarter in another form'], [{ ...rarity, revealedAt: 'at release' }, 'a time that is not a time'], [{ ...rarity, inputs: { ...rarity.inputs, novelty: { share: 1.5, files: 6, novel: 3 } } }, 'a share above one'], ['legendary', 'a bare word']] as const) {
    upstreamApi.cards['101'] = { ...liveCard('101'), rarity: bad };
    assert.equal((await parsedCard(upstreamApi, '101')).card.rarity, null, `a rarity with ${why} is dropped`);
  }
  upstreamApi.cards['101'] = { ...liveCard('101'), rarity: null };
  assert.equal((await parsedCard(upstreamApi, '101')).card.rarity, null, 'an older Ploeg sends null');
  const { rarity: _absent, ...older } = liveCard('101');
  upstreamApi.cards['101'] = older;
  assert.equal((await parsedCard(upstreamApi, '101')).card.rarity, null, 'an absent rarity reads null');
});

test('the browser card parser keeps unknowns absent, drops a rarity it cannot read and a sent finish, and drops a grade or condition it cannot read', async () => {
  const upstreamApi = cardInput();
  upstreamApi.cards['101'] = liveCard('101');
  const view = await parsedCard(upstreamApi, '101');
  assert.equal(view.demo, false);
  assert.equal(view.card.workItemId, '101');
  assert.deepEqual([view.card.rarity, view.card.finish, view.card.grade, view.card.condition], [null, 'matte', null, null]);
  assert.equal('presentation' in view.card, false, 'presentation fields are not passed on');
  assert.equal(view.card.plays[0].shiftId, '113');
  assert.equal(view.card.plays[0].mergedBy, '');
  assert.equal(view.card.totals.cacheReadInputTokens, undefined, 'an unreported count stays absent, never zero');
  assert.equal(view.card.totals.turns, undefined);
  assert.equal(view.card.totals.usageComplete, false);
  assert.deepEqual(view.card.events[0].detail, { number: 57 });
  assert.equal('release' in view.card, false, 'an older Ploeg without releases keeps release absent');
  assert.equal('deployments' in view.card, false);
  assert.equal('live' in view.card, false, 'an older Ploeg without live usage keeps live absent');
  upstreamApi.cards['101'] = { ...liveCard('101'), live: { runningRuns: 1, observedAt: '2026-10-01T13:32:00Z', runSeconds: 2040, costUsd: 0.27, inputTokens: 10418740, outputTokens: 127480, usageComplete: true, extra: 'x' } };
  assert.deepEqual((await parsedCard(upstreamApi, '101')).card.live, { runningRuns: 1, observedAt: '2026-10-01T13:32:00Z', runSeconds: 2040, costUsd: 0.27, inputTokens: 10418740, outputTokens: 127480, usageComplete: true }, 'live usage passes through validated, unknown keys stripped');
  upstreamApi.cards['101'] = { ...liveCard('101'), live: { runningRuns: 1, observedAt: '2026-10-01T13:32:00Z', runSeconds: 60, usageComplete: false } };
  assert.equal('costUsd' in (await parsedCard(upstreamApi, '101')).card.live!, false, 'an unread gateway keeps live cost absent, never zero');
  upstreamApi.cards['101'] = { ...liveCard('101'), live: null };
  assert.equal((await parsedCard(upstreamApi, '101')).card.live, null);
  upstreamApi.cards['101'] = { ...liveCard('101'), live: { runningRuns: 1, usageComplete: true } };
  await assert.rejects(parsedCard(upstreamApi, '101'), /unsupported operator response/, 'live usage needs its run time');
  upstreamApi.cards['101'] = { ...liveCard('101'), finish: 'infinity', release: { at: '2026-09-01T10:00:00Z', source: 'deploy', environment: 'Production' }, deployments: [{ environment: 'Production', firstDeployedAt: '2026-09-01T10:00:00Z', sha: 'abc123', url: `https://ci.example.test/run/9?token=${upstreamApi.token}` }, { environment: 'test', firstDeployedAt: '2026-08-31T10:00:00Z', sha: 'abc123', url: 'https://ci.example.test/run/8', extra: 'x' }, { environment: '', sha: 'abc' }] };
  const deployed = await parsedCard(upstreamApi, '101');
  assert.equal(deployed.card.finish, 'matte', 'Unfold computes the finish and ignores Ploeg\'s');
  assert.deepEqual(deployed.card.release, { at: '2026-09-01T10:00:00Z', source: 'deploy', environment: 'production' });
  assert.deepEqual(deployed.card.deployments, [{ environment: 'production', firstDeployedAt: '2026-09-01T10:00:00Z', sha: 'abc123', url: '' }, { environment: 'test', firstDeployedAt: '2026-08-31T10:00:00Z', sha: 'abc123', url: 'https://ci.example.test/run/8' }], 'environments lowercased, secret links and unnamed entries dropped, unknown keys stripped');
  upstreamApi.cards['101'] = { ...liveCard('101'), plays: [{ ...liveCard('101').plays[0], deployments: [{ environment: 'test', firstDeployedAt: '2026-08-31T10:00:00Z', sha: 'b'.repeat(40), url: 'https://ci.example.test/run/7' }] }], release: null, deployments: [] };
  assert.deepEqual((await parsedCard(upstreamApi, '101')).card.plays[0].deployments, [{ environment: 'test', firstDeployedAt: '2026-08-31T10:00:00Z', sha: 'b'.repeat(40), url: 'https://ci.example.test/run/7' }], 'per-play deployments pass through validated');
  assert.deepEqual([(await parsedCard(upstreamApi, '101')).card.release, (await parsedCard(upstreamApi, '101')).card.deployments], [null, []]);
  upstreamApi.cards['101'] = { ...liveCard('101'), release: { at: '2026-09-01T10:00:00Z', source: 'merge' } };
  assert.deepEqual((await parsedCard(upstreamApi, '101')).card.release, { at: '2026-09-01T10:00:00Z', source: 'merge', environment: 'production' });
  upstreamApi.cards['101'] = { ...liveCard('101'), release: { at: 'soon', source: 'deploy' } };
  await assert.rejects(parsedCard(upstreamApi, '101'), /unsupported operator response/, 'a release needs a time');
  upstreamApi.cards['101'] = { ...liveCard('101'), url: `https://tracker.example.test/task?token=${upstreamApi.token}`, style: { skin: '../../evil', theme: 'acme-blue' } };
  const sanitized = await parsedCard(upstreamApi, '101');
  assert.equal(sanitized.card.url, '');
  assert.deepEqual(sanitized.card.style, { skin: 'unfold-native', theme: 'acme-blue' });
  assert.equal(JSON.stringify(sanitized).includes(upstreamApi.token), false);
  const manual = { ...liveCard('101'), target: null, plays: [{ number: 58, reviews: [{ reviewer: 'ryan', state: 'commented' }], ci: { state: 'pending', checks: [], headSha: 'def', capturedAt: '2026-10-01T11:00:00Z' } }], events: [{ at: '2026-10-01T09:00:00Z', kind: 'review', actor: 'ryan', detail: { number: 58, source: 'forge' } }] } as Record<string, unknown>;
  delete manual.url; delete manual.externalRef;
  upstreamApi.cards['101'] = manual;
  const omitted = await parsedCard(upstreamApi, '101');
  assert.deepEqual([omitted.card.target, omitted.card.url, omitted.card.externalRef], [null, '', '']);
  assert.equal(omitted.card.plays[0].state, '', 'a play the forge did not describe has no state');
  assert.deepEqual(omitted.card.plays[0].ci, { state: 'pending', checks: [], headSha: 'def', capturedAt: '2026-10-01T11:00:00Z' });
  assert.deepEqual(omitted.card.events[0].detail, { number: 58, source: 'forge' });
  upstreamApi.cards['101'] = { ...liveCard('101'), plays: [{ number: '57' }] };
  await assert.rejects(parsedCard(upstreamApi, '101'), /unsupported operator response/);
  upstreamApi.cards['101'] = { ...liveCard('101'), totals: { costStatus: 'estimated' } };
  await assert.rejects(parsedCard(upstreamApi, '101'), /unsupported operator response/);
  upstreamApi.cards['101'] = liveCard('102');
  await assert.rejects(parsedCard(upstreamApi, '101'), /not found/, 'a card for another Work Item is refused');
});

test('the card route is scoped to the caller\'s Teams, read-only, and a demo card says so with no spend', async t => {
  const upstreamApi = await upstream(t);
  const server = await application('live', config => { config.ploeg = { ...upstreamApi.config, userTeams: { reader: ['delivery'] } }; });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  server.app.store.addUser({ id: 'reader', name: 'reader', role: 'viewer', passwordHash: await hashPassword(password) });
  const reader = await login(server.url, 'reader', password);
  assert.equal((await request(server.url, '/api/ploeg/work-items/101/card')).status, 401);
  assert.equal((await request(server.url, '/api/ploeg/work-items/101/card', { ...reader, method: 'POST', body: {} })).status, 405);
  const demo = await application(); t.after(() => demo.close());
  const merged = await request(demo.url, '/api/ploeg/work-items/114/card');
  assert.equal(merged.status, 200);
  assert.equal(merged.body.demo, true);
  assert.equal(merged.body.card.demo, true);
  assert.equal(merged.body.card.state, 'merged');
  assert.equal(merged.body.card.totals.costStatus, 'not_reported');
  assert.equal(merged.body.card.totals.costUsd, undefined);
  assert.equal(merged.body.card.totals.inputTokens, undefined);
  assert.equal(merged.body.card.release.source, 'merge', 'the demo counts one card from its merge');
  const shipped = await request(demo.url, '/api/ploeg/work-items/121/card');
  assert.deepEqual([shipped.body.card.demo, shipped.body.card.release.source, shipped.body.card.deployments.map((entry: { environment: string }) => entry.environment)], [true, 'deploy', ['test', 'acceptance', 'production']], 'illustrative deploys sit under the demo label');
  assert.equal(shipped.body.card.totals.costUsd, undefined);
  assert.equal((await request(demo.url, '/api/ploeg/work-items/999/card')).status, 404);
  assert.equal(demo.app.store.listSessions().length, 0);
});

const settle = async (rounds = 12) => { for (let index = 0; index < rounds; index++) await new Promise(resolve => setImmediate(resolve)); };

const routeRefusal = (externalId: string, extra: Record<string, unknown> = {}) => ({ provider: 'vikunja', externalId, externalScope: '10', team: 'delivery', title: `Refused task ${externalId}`, labels: ['do-next'], code: 'label_missing', reason: 'board rule "10" requires a repository label and the item has none; add one of: repo/infra, repo/unfold', allowedLabels: ['repo/infra', 'repo/unfold'], refusedAt: '2026-10-02T09:00:00Z', ...extra });
const unfoldBoard = { id: 'unfold', name: 'Unfold', provider: 'vikunja' as const, baseUrl: 'https://vikunja.example.test/api/v1', project: '10', repositoryId: 'unfold', executionOwner: 'ploeg' as const };

function refusalsUpstream(upstreamApi: Awaited<ReturnType<typeof upstream>>, answer: (res: ServerResponse) => boolean) {
  upstreamApi.intercept((req, res) => new URL(req.url!, 'http://fixture.invalid').pathname.endsWith('/route-refusals') ? answer(res) : false);
}

test('Now lists the tasks Ploeg could not start, with the board name and the task’s own link from the matching task source', async (t) => {
  const upstreamApi = await upstream(t);
  refusalsUpstream(upstreamApi, res => reply(res, 200, { generatedAt: '2026-10-02T10:00:00Z', windowDays: 14, refusals: [
    routeRefusal('1612'),
    routeRefusal('1620', { externalScope: '99', code: 'label_not_allowed', labels: ['repo/infrastructure'] }),
    routeRefusal('1630', { team: 'research' }),
  ] }));
  const ploeg = new PloegClient({ ...configuration('/unused', 'live'), ploeg: { ...upstreamApi.config, trackerUrl: 'https://vikunja.example.test', userTeams: { reader: ['delivery'] } }, taskSources: [unfoldBoard] });
  const now = await ploeg.now({ id: 'reader', name: 'reader', role: 'operator' as const });
  assert.equal(now.errors.refused, undefined);
  assert.deepEqual(now.refused.map(entry => entry.externalId), ['1612', '1620'], 'a refusal of a team the caller cannot see is left out');
  assert.deepEqual({ board: now.refused[0].board, url: now.refused[0].url, link: now.refused[0].link }, { board: 'Unfold', url: 'https://vikunja.example.test/tasks/1612', link: 'task' });
  assert.deepEqual(now.refused[0].allowedLabels, ['repo/infra', 'repo/unfold']);
  assert.equal(now.refused[0].code, 'label_missing');
  assert.deepEqual({ board: now.refused[1].board, url: now.refused[1].url, link: now.refused[1].link }, { board: '', url: 'https://vikunja.example.test', link: 'tracker' }, 'without a matching source the tracker root is the link');
  assert(upstreamApi.seen.some(entry => entry.path === '/api/v1/operator/route-refusals'), 'the list is read without query parameters');
});

test('Now treats an older Ploeg without the refusal list as having none, and a failed read as an error of that group only', async (t) => {
  const upstreamApi = await upstream(t);
  const older = await client(upstreamApi.config).now(admin);
  assert.deepEqual(older.refused, []);
  assert.equal(older.errors.refused, undefined, 'a 404 is an older Ploeg, not a failure');
  refusalsUpstream(upstreamApi, res => reply(res, 503, { error: { code: 'unavailable', message: 'Planned outage.' } }));
  const failed = await client(upstreamApi.config).now(admin);
  assert.deepEqual(failed.refused, []);
  assert.match(failed.errors.refused ?? '', /Ploeg could not provide/);
  assert.equal(failed.errors.waiting, undefined);
  assert(failed.waiting.length > 0, 'the other groups still return their work');
  refusalsUpstream(upstreamApi, res => reply(res, 200, { generatedAt: '2026-10-02T10:00:00Z', windowDays: 14, refusals: [{ ...routeRefusal('1'), allowedLabels: 'repo/unfold' }] }));
  const malformed = await client(upstreamApi.config).now(admin);
  assert.deepEqual(malformed.refused, []);
  assert.match(malformed.errors.refused ?? '', /unsupported/);
  refusalsUpstream(upstreamApi, res => reply(res, 200, { generatedAt: '2026-10-02T10:00:00Z', windowDays: 14, refusals: [routeRefusal('2', { code: 'a_code_from_the_future' })] }));
  assert.equal((await client(upstreamApi.config).now(admin)).refused[0].code, 'unclassified', 'an unknown code is shown with Ploeg’s reason');
});

test('Now keeps the intake gate’s refusal codes ahead of the Ploeg release that publishes them, and shows a refusal without a Team to an administrator only', async (t) => {
  const upstreamApi = await upstream(t);
  refusalsUpstream(upstreamApi, res => reply(res, 200, { generatedAt: '2026-11-01T10:00:00Z', windowDays: 14, refusals: [
    routeRefusal('1', { code: 'team_unknown', reason: 'The Team field reads "gold"; the Teams are bronze, silver.' }),
    routeRefusal('2', { code: 'team_cannot_write', reason: 'Team delivery has no Role that writes code.' }),
    routeRefusal('3', { code: 'budget_exhausted' }),
    routeRefusal('4', { code: 'harness_refuses_repository' }),
    routeRefusal('5', { code: 'team_missing', team: '', reason: 'Which Team should take this card? Set the Team field.' }),
  ] }));
  const ploeg = new PloegClient({ ...configuration('/unused', 'live'), ploeg: { ...upstreamApi.config, userTeams: { reader: ['delivery'] } }, taskSources: [unfoldBoard] });
  const forAdmin = await ploeg.now({ id: 'admin', name: 'admin', role: 'admin' as const });
  assert.deepEqual(forAdmin.refused.map(entry => entry.code), ['team_unknown', 'team_cannot_write', 'budget_exhausted', 'harness_refuses_repository', 'team_missing'], 'each code survives as Ploeg sent it');
  assert.equal(forAdmin.refused[4].team, '', 'a team_missing refusal names no Team');
  const forReader = await ploeg.now({ id: 'reader', name: 'reader', role: 'operator' as const });
  assert.deepEqual(forReader.refused.map(entry => entry.code), ['team_unknown', 'team_cannot_write', 'budget_exhausted', 'harness_refuses_repository'], 'a refusal of no Team is for whoever reads every Team');
});

test('the demo shows exactly one refusal, marked as illustrative, without calling Ploeg or a tracker', async () => {
  const demo = new PloegClient(configuration('/unused', 'demo'));
  const now = await demo.now(admin);
  assert.equal(now.demo, true);
  assert.equal(now.refused.length, 1);
  assert.match(now.refused[0].title, /^Illustrative/);
  assert.equal(now.refused[0].url, '', 'the demo links to no tracker');
  assert.equal(now.errors.refused, undefined);
});


const contextItem = (overrides: Record<string, unknown> = {}) => ({ id: 'ctx_0a1b2c', workItemId: '101', name: 'brief notes.md', mediaType: 'text/markdown; charset=utf-8', sha256: 'a'.repeat(64), bytes: 1536, files: 1, note: 'Use the new API & keep it', addedBy: 'op', addedAt: '2026-10-04T09:00:00Z', phase: 'while_steering', ...overrides });

test('context items parse strictly and inputs are checked before anything reaches Ploeg', () => {
  assert.deepEqual(parseContextItem(contextItem({ workItemId: 101, note: null })), { ...contextItem(), note: '' });
  assert.equal(parseContextItem(contextItem({ note: undefined })).note, '');
  for (const broken of [{ id: 'other_1' }, { sha256: 'abc' }, { phase: 'later' }, { bytes: -1 }, { files: 1.5 }, { name: '../x' }, { name: '' }, { mediaType: 'nonsense' }, { addedAt: 'yesterday' }, { note: 'x'.repeat(501) }, { workItemId: 'abc' }]) {
    assert.throws(() => parseContextItem(contextItem(broken)), { code: 'ploeg_response' }, JSON.stringify(broken));
  }
  assert.deepEqual(contextInput('  notes.md ', '  why  '), { name: 'notes.md', note: 'why' });
  assert.deepEqual(contextInput('notes.md', undefined), { name: 'notes.md', note: '' });
  for (const name of ['', ' ', 'a/b.md', 'a\\b.md', '..', 'x'.repeat(201), 'line\nbreak', null]) assert.throws(() => contextInput(name, ''), { status: 400, code: 'context_name' }, String(name));
  assert.throws(() => contextInput('notes.md', 'x'.repeat(501)), { status: 400, code: 'context_note' });
  assert.equal(contextInput('notes.md', 'first line\nsecond line').note, 'first line\nsecond line');
});

test('the marked-up screenshot a Work Item started from shows to everyone who may read that Work Item, and to nobody else', async t => {
  const upstreamApi = await upstream(t);
  const marked = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
  const leftOut = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2]);
  const digest = (content: Buffer) => createHash('sha256').update(content).digest('hex');
  upstreamApi.intercept((req, res) => {
    if (!/\/context(?:\?|$)/.test(req.url!)) return false;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ context: [contextItem({ id: 'ctx_marked', name: 'marked-up-screenshot.png', sha256: digest(marked), bytes: marked.length }), contextItem({ id: 'ctx_notes' })] }));
    return true;
  });
  const server = await application('live', config => { config.ploeg = { ...upstreamApi.config, userTeams: { watcher: ['delivery'], outsider: ['elsewhere'] } }; });
  t.after(() => server.close());
  const { store } = server.app;
  const password = randomBytes(24).toString('hex');
  const passwordHash = await hashPassword(password);
  for (const id of ['watcher', 'outsider', 'iris']) store.addUser({ id, name: id, role: 'viewer', passwordHash });
  const watcher = await login(server.url, 'watcher', password);
  const outsider = await login(server.url, 'outsider', password);
  const at = '2026-12-25T08:00:00.000Z';
  const report = (id: string, content: Buffer, workItemId: string) => {
    store.saveReport({ id, userId: 'iris', status: 'kept', title: 'Missing on Now', body: { kind: 'idea', happened: 'A button.', context: {} }, createdAt: at, attempts: 0 }, [{ name: 'screenshot.png', type: 'image/png', content: new Uint8Array(content) }]);
    store.saveReportDesk(id, { work: { id: workItemId, state: 'leased', startedAt: at, changedAt: at, startedBy: 'Iris' } });
  };
  const listed = async () => (await request(server.url, '/api/ploeg/work-items/101/context', watcher)).body.context.map((item: { id: string; picture?: boolean }) => [item.id, item.picture]);
  report('11111111-1111-4111-8111-111111111111', leftOut, '101');
  assert.deepEqual(await listed(), [['ctx_marked', undefined], ['ctx_notes', undefined]], 'a screenshot left out of the work stays with its report');
  report('22222222-2222-4222-8222-222222222222', marked, '102');
  assert.deepEqual(await listed(), [['ctx_marked', undefined], ['ctx_notes', undefined]], 'the report of other work shows nothing here');
  report('33333333-3333-4333-8333-333333333333', marked, '101');
  assert.deepEqual(await listed(), [['ctx_marked', true], ['ctx_notes', undefined]]);

  const picture = (id: string, session?: { cookie: string }) => fetch(`${server.url}/api/ploeg/work-items/101/context/${id}/picture`, { headers: session ? { cookie: session.cookie } : {} });
  const shown = await picture('ctx_marked', watcher);
  assert.deepEqual([shown.status, shown.headers.get('content-type'), Buffer.from(await shown.arrayBuffer())], [200, 'image/png', marked]);
  assert.equal((await picture('ctx_notes', watcher)).status, 404);
  assert.equal((await picture('ctx_other', watcher)).status, 404);
  assert.equal((await picture('ctx_marked')).status, 401);
  assert.equal((await picture('ctx_marked', outsider)).status, 404, 'someone outside the Team learns nothing');
});

test('context files go through an authenticated, CSRF-guarded, role- and team-scoped proxy that forwards the raw file', async t => {
  const upstreamApi = await upstream(t);
  const calls: { method: string; path: string; actor?: string; acting?: string; type?: string; body: Buffer }[] = [];
  let answer: { status: number; body: unknown } = { status: 201, body: { context: contextItem() } };
  upstreamApi.intercept((req, res) => {
    if (!/\/context(?:\?|$)/.test(req.url!)) return false;
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      calls.push({ method: req.method!, path: req.url!, actor: req.headers['x-ploeg-actor'] as string, acting: req.headers['x-ploeg-acting-user'] as string, type: req.headers['content-type'], body: Buffer.concat(chunks) });
      if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ context: [contextItem({ phase: 'before_start' }), contextItem({ id: 'ctx_ff', addedBy: 'another-consumer' })] })); return; }
      if (answer.body === null) { res.writeHead(answer.status).end(); return; }
      res.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify(answer.body));
    });
    return true;
  });
  const server = await application('live', config => { config.ploeg = { ...upstreamApi.config, userTeams: { watcher: ['delivery'], op: ['delivery'] } }; });
  t.after(() => server.close());
  const password = randomBytes(24).toString('hex');
  server.app.store.addUser({ id: 'watcher', name: 'watcher', role: 'viewer', passwordHash: await hashPassword(password) });
  server.app.store.addUser({ id: 'op', name: 'Robin', role: 'operator', passwordHash: await hashPassword(password) });
  const watcher = await login(server.url, 'watcher', password);
  const op = await login(server.url, 'Robin', password);
  const file = Buffer.from('# Notes\n\nThe API moved to v2.\n');
  const upload = async (id: string, query: Record<string, string>, session?: { cookie: string }, options: { body?: Uint8Array<ArrayBuffer>; type?: string; csrf?: boolean } = {}) => {
    const response = await fetch(`${server.url}/api/ploeg/work-items/${id}/context?${new URLSearchParams(query)}`, { method: 'POST', body: options.body ?? file, headers: { 'content-type': options.type ?? 'application/octet-stream', ...(options.csrf === false ? {} : { 'x-unfold-request': '1' }), ...(session ? { cookie: session.cookie } : {}) } });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };

  assert.equal((await upload('101', { name: 'notes.md' })).status, 401);
  assert.equal((await upload('101', { name: 'notes.md' }, op, { csrf: false })).body.error.code, 'csrf');
  assert.equal((await upload('101', { name: 'notes.md' }, watcher)).status, 403);
  assert.equal((await upload('101', { name: 'a/notes.md' }, op)).body.error.code, 'context_name');
  assert.equal((await upload('101', {}, op)).body.error.code, 'context_name');
  assert.equal((await upload('101', { name: 'notes.md', note: 'x'.repeat(501) }, op)).body.error.code, 'context_note');
  assert.equal((await upload('101', { name: 'notes.md' }, op, { type: 'application/json' })).status, 415);
  assert.equal((await upload('101', { name: 'notes.md' }, op, { body: new Uint8Array(0) })).body.error.code, 'context_empty');
  const large = await upload('101', { name: 'big.zip' }, op, { body: new Uint8Array(20 * 1024 * 1024 + 1) });
  assert.equal(large.status, 413);
  assert.equal(large.body.error.code, 'context_too_large');
  assert.equal((await upload('107', { name: 'notes.md' }, op)).status, 404, 'another team’s Work Item is not found');
  assert.equal((await request(server.url, '/api/ploeg/work-items/107/context', op)).status, 404);
  assert.equal(calls.length, 0, 'refused uploads never reach Ploeg');

  const added = await upload('101', { name: 'brief notes.md', note: 'Use the new API & keep it' }, op);
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.deepEqual(added.body, { context: contextItem({ addedBy: 'Robin' }), created: true, demo: false }, 'the page names the person instead of the account id');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, '/api/v1/operator/work-items/101/context?name=brief%20notes.md&note=Use%20the%20new%20API%20%26%20keep%20it');
  assert.equal(calls[0].actor, 'op');
  assert.equal(calls[0].acting, 'op');
  assert.equal(calls[0].type, 'application/octet-stream');
  assert.deepEqual(calls[0].body, file, 'the file reaches Ploeg byte for byte');

  answer = { status: 200, body: { context: contextItem() } };
  const again = await upload('101', { name: 'brief notes.md' }, op);
  assert.equal(again.status, 200);
  assert.equal(again.body.created, false, 'the same file again is not a new item');
  assert.equal(calls.at(-1)!.path, '/api/v1/operator/work-items/101/context?name=brief%20notes.md', 'an empty note is left out');

  const listed = await request(server.url, '/api/ploeg/work-items/101/context', op);
  assert.equal(listed.status, 200, listed.text);
  assert.equal(listed.body.demo, false);
  assert.deepEqual(listed.body.context.map((entry: { id: string; phase: string; addedBy: string }) => [entry.id, entry.phase, entry.addedBy]), [['ctx_0a1b2c', 'before_start', 'Robin'], ['ctx_ff', 'while_steering', 'another-consumer']]);
  assert.equal(calls.at(-1)!.method, 'GET');
  assert.equal(calls.at(-1)!.actor, undefined, 'a read carries no acting user');
  assert.equal((await request(server.url, '/api/ploeg/work-items/101/context', watcher)).status, 200, 'a viewer in the Team can read the context');

  const refusals: [number, unknown, number, string, RegExp][] = [
    [400, { error: 'unsafe archive: entry "../etc/passwd" leaves the context directory' }, 400, 'ploeg_context_refused', /leaves the context directory/],
    [409, { error: 'work item 101 is done' }, 409, 'ploeg_context_closed', /is done/],
    [413, { error: { code: 'too_large', message: 'context for this work item would exceed 50 MiB' } }, 413, 'ploeg_context_too_large', /exceed 50 MiB/],
    [413, null, 413, 'ploeg_context_too_large', /larger than Ploeg accepts/],
    [404, { error: 'work item 101 not found' }, 404, 'ploeg_not_found', /not found/],
    [404, null, 501, 'ploeg_unsupported', /does not store context files yet/],
    [403, { error: 'forbidden' }, 403, 'ploeg_decision_forbidden', /credential cannot add context/],
    [500, { error: 'boom' }, 503, 'ploeg_unavailable', /could not provide/],
    [201, { context: contextItem({ sha256: 'nope' }) }, 502, 'ploeg_response', /unsupported/],
    [201, { context: contextItem({ workItemId: '102' }) }, 502, 'ploeg_response', /unsupported/],
  ];
  for (const [status, body, expected, code, message] of refusals) {
    answer = { status, body };
    const refused = await upload('101', { name: 'notes.md' }, op);
    assert.equal(refused.status, expected, `${status} ${JSON.stringify(body)}`);
    assert.equal(refused.body.error.code, code);
    assert.match(refused.body.error.message, message);
  }
  answer = { status: 400, body: { error: `token ${upstreamApi.token} leaked` } };
  const leaked = await upload('101', { name: 'notes.md' }, op);
  assert.equal(leaked.body.error.message, 'Ploeg refused the file.', 'a Ploeg message that carries the credential is replaced');
});

test('the demo stores no context files and says so', async t => {
  const demo = await application(); t.after(() => demo.close());
  const listed = await request(demo.url, '/api/ploeg/work-items/101/context');
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(listed.body, { workItemId: '101', context: [], demo: true });
  const response = await fetch(`${demo.url}/api/ploeg/work-items/101/context?name=notes.md`, { method: 'POST', body: Buffer.from('notes'), headers: { 'content-type': 'application/octet-stream', 'x-unfold-request': '1' } });
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.deepEqual(body.error, { code: 'ploeg_demo', message: demoContextRefusal });
  assert.equal(demoContextRefusal, 'The demo does not store context files.');
});

const connectionRepository = (key: string, extra: Record<string, unknown> = {}) => ({ key, label: key, forge: 'forgejo', owner: 'acme', repo: key, baseBranch: 'development', readiness: 'ready', reason: '', lastForgeEventAt: '2026-10-18T10:00:00Z', boards: ['Unfold', 'Research'], ...extra });
const connectionBoard = (name: string, projectId: string, extra: Record<string, unknown> = {}) => ({ tracker: 'vikunja', name, projectId, team: null, repository: null, default: 'unfold', allow: [], webhook: 'present', teams: [{ team: 'delivery', assignees: [{ username: 'delivery', shared: true }] }, { team: 'research', assignees: [{ username: 'research', shared: false }] }], ...extra });

test('Connections match Ploeg’s boards to Unfold’s task sources and stay inside the person’s Teams', async (t) => {
  const upstreamApi = await upstream(t);
  upstreamApi.intercept((req, res) => new URL(req.url!, 'http://fixture.invalid').pathname.endsWith('/connections') ? reply(res, 200, { generatedAt: '2026-10-19T10:00:00Z', checkedAt: '2026-10-19T09:40:00Z', eventWindowDays: 30, repositories: [connectionRepository('unfold'), connectionRepository('lab', { readiness: 'from-the-future', boards: ['Research'] })], boards: [connectionBoard('Unfold', '10'), connectionBoard('Research', '12', { team: 'research', webhook: 'missing' })] }) : false);
  const target = { forge: 'forgejo', owner: 'acme', repo: 'unfold', baseBranch: 'development' };
  const sources = [
    { ...unfoldBoard, ploeg: { target } },
    { ...unfoldBoard, id: 'elsewhere', name: 'Elsewhere', ploeg: { target: { ...target, repo: 'other' } } },
    { ...unfoldBoard, id: 'dark-factory', name: 'Dark Factory', project: '5' },
    { ...unfoldBoard, id: 'sessions', name: 'Sessions only', project: '6', executionOwner: 'interactive' as const },
  ];
  const ploeg = new PloegClient({ ...configuration('/unused', 'live'), ploeg: { ...upstreamApi.config, userTeams: { reader: ['delivery'] } }, taskSources: sources });
  const connections = await ploeg.connections({ id: 'reader', name: 'reader', role: 'operator' as const });
  assert.equal(connections.supported, true);
  assert.equal(connections.checkedAt, '2026-10-19T09:40:00Z');
  assert.deepEqual(connections.boards.map(board => board.name), ['Unfold'], 'a board pinned to a Team the person cannot read is left out');
  assert.deepEqual(connections.boards[0].teams.map(entry => entry.team), ['delivery']);
  assert.deepEqual(connections.boards[0].sources, [{ id: 'unfold', name: 'Unfold', target: 'acme/unfold@development', routed: true }, { id: 'elsewhere', name: 'Elsewhere', target: 'acme/other@development', routed: false }]);
  assert.deepEqual(connections.unrouted, [{ id: 'dark-factory', name: 'Dark Factory', provider: 'vikunja', project: '5' }], 'only sources that hand work to Ploeg can be unrouted');
  assert.deepEqual(connections.repositories.map(entry => [entry.key, entry.readiness, entry.boards]), [['unfold', 'ready', ['Unfold']], ['lab', 'unknown', []]], 'an unknown readiness is unknown, and hidden boards are not named');
  assert(upstreamApi.seen.some(entry => entry.path === '/api/v1/operator/connections'));
});

test('Connections from an older Ploeg say so, and the demo is illustrative', async (t) => {
  const upstreamApi = await upstream(t);
  const older = await new PloegClient({ ...configuration('/unused', 'live'), ploeg: upstreamApi.config, taskSources: [unfoldBoard] }).connections(admin);
  assert.deepEqual({ supported: older.supported, boards: older.boards, unrouted: older.unrouted }, { supported: false, boards: [], unrouted: [] });
  const demo = await new PloegClient(configuration('/unused', 'demo')).connections(admin);
  assert.equal(demo.demo, true);
  assert(demo.repositories.some(entry => entry.readiness === 'not_ready'), 'the demo shows one problem to fix');
});

test('an operator request that fails without a readable answer logs its route, error and elapsed time, never the token or query', async t => {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  const bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const server = createServer((req) => { req.socket.destroy(); });
  server.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); delete process.env[env]; });
  const address = server.address();
  assert(address && typeof address !== 'string');
  const lines: string[] = [];
  t.mock.method(console, 'error', (line: unknown) => { lines.push(String(line)); });
  const client = new PloegClient({ ...configuration('/tmp/unfold-unreachable', 'live'), ploeg: { url: `http://127.0.0.1:${address.port}`, tokenEnv: env } });
  await assert.rejects(client.operatorCall(admin, 'connection-flows?secret=query', { method: 'POST', body: { token: 'pk_1_SECRET' } }), (error: unknown) => error instanceof PloegError && error.code === 'ploeg_unavailable');
  const logged = lines.map(line => JSON.parse(line) as Record<string, unknown>).find(entry => entry.event === 'ploeg.unreachable');
  assert(logged, 'the cause was logged');
  assert.equal(logged.method, 'POST');
  assert.equal(logged.route, 'connection-flows');
  assert.equal(logged.error, 'TypeError');
  assert.equal(logged.cause, 'UND_ERR_SOCKET');
  assert.equal(typeof logged.elapsedMs, 'number');
  assert(!lines.join('\n').includes(bearer) && !lines.join('\n').includes('pk_1_SECRET') && !lines.join('\n').includes('secret=query'));
});

test('a Ploeg that refuses the operator credential is told apart from one that does not answer, in every kind of request', async t => {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  const bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  const server = createServer((_req, res) => { res.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer realm="ploeg-operator"' }).end(JSON.stringify({ schemaVersion: '1.0', error: { code: 'unauthorized', message: 'A configured operator bearer credential is required.' } })); });
  server.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); delete process.env[env]; });
  const address = server.address();
  assert(address && typeof address !== 'string');
  const lines: string[] = [];
  t.mock.method(console, 'error', (line: unknown) => { lines.push(String(line)); });
  const client = new PloegClient({ ...configuration('/tmp/unfold-refused', 'live'), ploeg: { url: `http://127.0.0.1:${address.port}`, tokenEnv: env } });
  const refused = (error: unknown) => error instanceof PloegError && error.code === 'ploeg_credential_refused' && error.status === 503;
  await assert.rejects(client.teams(admin), refused);
  await assert.rejects(client.now(admin), refused);
  await assert.rejects(client.operatorCall(admin, 'connection-flows?secret=query', { method: 'POST', body: { token: 'pk_1_SECRET' } }), refused);
  const events = lines.map(line => JSON.parse(line) as Record<string, unknown>);
  assert.deepEqual(events.map(entry => [entry.event, entry.method, entry.route]), [['ploeg.credential_refused', 'GET', 'teams'], ['ploeg.credential_refused', 'GET', 'teams'], ['ploeg.credential_refused', 'POST', 'connection-flows']]);
  assert(!lines.join('\n').includes(bearer) && !lines.join('\n').includes('pk_1_SECRET') && !lines.join('\n').includes('secret=query'));
});
