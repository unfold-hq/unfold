import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import type { User } from '../src/types.ts';
import { PloegError, type PloegDetail } from '../src/ploeg.ts';
import type { PloegProofFile } from '../src/ploeg-port.ts';
import { FactsError, parseWorkItemFacts, type FactsChangeProof } from '../src/cards/facts.ts';
import { mostFileBytes, readPloegFile } from '../src/ploeg-file.ts';
import { ChangeProofService, type ChangeProofSource } from '../src/review/change-proof-service.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { hashPassword } from '../src/auth.ts';
import { application, login, request } from './api-support.ts';
import { deliveryFacts } from './facts-support.ts';

type Json = Record<string, any>;
const reader: User = { id: 'ada', name: 'Ada', role: 'viewer' };
const commit = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const published = { pullRequest: 10, commit, state: 'made', since: '2026-12-29T10:00:00Z', settledAt: '2026-12-29T10:04:00Z', jobUrl: 'https://git.example/jobs/9', film: 'film', before: 'before', after: 'after', notChanged: 'The export', criteria: [{ doneWhen: 'An order can be saved', proof: '`saves an order`', where: '/orders, click **Save**', result: 'shown', seconds: 4.5, picture: 'criterion-1' }, { doneWhen: 'A locked order stays as it is', result: 'not_shown', note: '"Locked" was not on the page' }] };
const factsWith = (extra: Json) => deliveryFacts(extra);
const gone = (error: unknown) => error instanceof PloegError && error.status === 404 && error.code === 'change_proof_gone';

test('the facts carry the proof as Ploeg published it, and none from a Ploeg that has no proofs', () => {
  assert.deepEqual(parseWorkItemFacts(factsWith({ changeProof: published })).changeProof, published);
  assert.equal(parseWorkItemFacts(factsWith({ changeProof: null })).changeProof, null);
  assert.equal('changeProof' in parseWorkItemFacts(factsWith({})), false);
  const tested = { ...published, criteria: [{ doneWhen: 'An order can be saved', result: 'not_tried', test: 'passed' }] };
  assert.deepEqual(parseWorkItemFacts(factsWith({ changeProof: tested })).changeProof, tested);
  for (const [broken, path] of [[{ criteria: [{ doneWhen: 'x', test: 'fine' }] }, 'facts.changeProof.criteria[0].test'], [{ state: 'ready' }, 'facts.changeProof.state'], [{ since: 'today' }, 'facts.changeProof.since'], [{ criteria: [{ doneWhen: 'x', result: 'fine' }] }, 'facts.changeProof.criteria[0].result'], [{ criteria: [{}] }, 'facts.changeProof.criteria[0].doneWhen']] as const)
    assert.throws(() => parseWorkItemFacts(factsWith({ changeProof: { ...published, ...broken } })), (error: unknown) => error instanceof FactsError && error.path === path, path);
});

function source({ proof = published as FactsChangeProof | null, head = commit, demo = false, supported = true, bytes = 8 } = {}) {
  const asked: string[] = [];
  const reads: ChangeProofSource = {
    async detail(user, id) { if (user.id !== 'ada') throw new PloegError(404, 'ploeg_not_found', 'No such Work Item.'); return { item: { id }, demo } as PloegDetail; },
    async factsSupported() { return supported; },
    async workItemFacts() { const facts = parseWorkItemFacts(factsWith({ changeProof: proof })); facts.pullRequests[0]!.number = 10; facts.pullRequests[0]!.headSha = head; return facts; },
    async changeProofFile(id, at, name): Promise<PloegProofFile> { asked.push(`${id}/${at.slice(0, 4)}/${name}`); return { mediaType: 'video/webm', content: Buffer.alloc(bytes) }; },
  };
  return { reads, asked };
}

test('a proof is current until the pull request gets a newer commit', async () => {
  assert.deepEqual(await new ChangeProofService(source().reads).read(reader, '42'), { workItemId: '42', proof: published, current: true });
  assert.equal((await new ChangeProofService(source({ head: 'f'.repeat(40) }).reads).read(reader, '42')).current, false);
  assert.equal((await new ChangeProofService(source({ proof: null }).reads).read(reader, '42')).proof, null);
});

test('the demo and a Ploeg without delivery facts show no proof', async () => {
  for (const options of [{ demo: true }, { supported: false }]) assert.deepEqual(await new ChangeProofService(source(options).reads).read(reader, '42'), { workItemId: '42', proof: null, current: true });
});

test('a film asked for in pieces is read once, and again after a while', async () => {
  const { reads, asked } = source();
  let now = 0;
  const service = new ChangeProofService(reads, { now: () => now, keepMs: 1000 });
  await Promise.all([service.file(reader, '42', commit, 'film'), service.file(reader, '42', commit, 'film')]);
  await service.file(reader, '42', commit, 'film');
  assert.deepEqual(asked, ['42/a1b2/film']);
  now = 1001;
  await service.file(reader, '42', commit, 'film');
  assert.equal(asked.length, 2);
});

test('the oldest files leave memory when together they are too large', async () => {
  const { reads, asked } = source({ bytes: 60 });
  const service = new ChangeProofService(reads, { mostKeptBytes: 100 });
  for (const name of ['before', 'after', 'after', 'before']) await service.file(reader, '42', commit, name);
  assert.deepEqual(asked.map(path => path.split('/')[2]), ['before', 'after', 'before']);
});

test('only the files a proof can name are asked for, and only for a person who may read the Work Item', async () => {
  const { reads, asked } = source();
  const service = new ChangeProofService(reads);
  for (const [at, name] of [[commit, '../secrets'], [commit, 'criterion-0'], [commit, 'job.log'], ['HEAD', 'film'], [`${commit}/x`, 'film']]) await assert.rejects(service.file(reader, '42', at!, name!), gone, name);
  await service.file(reader, '42', commit, 'film');
  await assert.rejects(service.file({ ...reader, id: 'eve' }, '42', commit, 'film'), { status: 404 }, 'a file in memory is no way round the Team check');
  assert.deepEqual(asked, ['42/a1b2/film']);
});

test('a file that failed is asked for again', async () => {
  const { reads } = source();
  let tries = 0;
  const service = new ChangeProofService({ ...reads, async changeProofFile() { tries += 1; if (tries === 1) throw new PloegError(503, 'ploeg_unavailable', 'Later.'); return { mediaType: 'image/png', content: Buffer.from('x') }; } });
  await assert.rejects(service.file(reader, '42', commit, 'after'), { status: 503 });
  assert.equal((await service.file(reader, '42', commit, 'after')).mediaType, 'image/png');
});

async function forge(t: TestContext, answer: { status?: number; type?: string; body?: Buffer; length?: number }) {
  const server = createServer((_req, res) => { res.writeHead(answer.status ?? 200, { 'content-type': answer.type ?? 'video/webm', ...(answer.length ? { 'content-length': answer.length } : {}) }); answer.length ? res.flushHeaders() : res.end(answer.body ?? Buffer.from('film')); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/film`;
}

test('Unfold hands on films and pictures only, and says why it cannot', async t => {
  assert.deepEqual(await readPloegFile(await forge(t, { type: 'image/png; charset=binary', body: Buffer.from('p') }), 'token'), { mediaType: 'image/png', content: Buffer.from('p') });
  for (const status of [404, 502]) await assert.rejects(readPloegFile(await forge(t, { status, type: 'application/json' }), 'token'), gone);
  for (const type of ['text/html', 'image/svg+xml', 'application/json']) await assert.rejects(readPloegFile(await forge(t, { type }), 'token'), { status: 503 }, type);
  await assert.rejects(readPloegFile(await forge(t, { length: mostFileBytes + 1 }), 'token'), { code: 'change_proof_too_large' });
  await assert.rejects(readPloegFile('http://127.0.0.1:1/film', 'token'), { status: 503 });
});

test('the browser gets the proof and any part of the film through Unfold, inside the reader\'s Teams', async t => {
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const film = Buffer.from('0123456789');
  const ploeg = createServer((req, res) => {
    const send = (data: object) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    const { pathname } = new URL(req.url!, 'http://fixture.invalid');
    if (req.headers.authorization !== `Bearer ${process.env[env]}`) return void res.writeHead(401).end();
    if (pathname.endsWith('/teams')) return void send({ teams: ploegDemo.teams });
    if (pathname.endsWith('/operator/facts')) return void send({ facts: [], nextBefore: null });
    if (pathname.endsWith('/work-items/105/facts')) { const facts = factsWith({ changeProof: published, shifts: [], runs: [] }); facts.workItem.id = '105'; return void send({ facts }); }
    if (pathname.endsWith(`/work-items/105/change-proof/${commit}/film`)) return void res.writeHead(200, { 'content-type': 'video/webm' }).end(film);
    if (pathname.endsWith('/work-items/105')) return void send(ploegDemo.details['105']!);
    res.writeHead(404).end();
  });
  await new Promise<void>(resolve => ploeg.listen(0, '127.0.0.1', resolve));
  const address = ploeg.address();
  const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  const team = ploegDemo.details['105']!.item.team;
  const server = await application('live', config => { config.ploeg = { url, tokenEnv: env, userTeams: { watcher: [team], outsider: ['elsewhere'] } }; });
  t.after(async () => { await server.close(); ploeg.closeAllConnections(); ploeg.close(); delete process.env[env]; });
  const password = randomBytes(24).toString('hex');
  const passwordHash = await hashPassword(password);
  for (const id of ['watcher', 'outsider']) server.app.store.addUser({ id, name: id, role: 'viewer', passwordHash });
  const watcher = await login(server.url, 'watcher', password);
  const outsider = await login(server.url, 'outsider', password);
  const path = '/api/ploeg/work-items/105/change-proof';
  const answer = await request(server.url, path, watcher);
  assert.deepEqual([answer.status, answer.body.proof.state, answer.body.proof.criteria.length], [200, 'made', 2]);
  assert.equal((await request(server.url, path, outsider)).status, 404);

  const read = (name: string, headers: Record<string, string>) => fetch(`${server.url}${path}/${commit}/${name}`, { headers });
  const whole = await read('film', { cookie: watcher.cookie });
  assert.deepEqual([whole.status, whole.headers.get('content-type'), whole.headers.get('content-security-policy'), await whole.text()], [200, 'video/webm', "default-src 'none'; sandbox", '0123456789']);
  const part = await read('film', { cookie: watcher.cookie, range: 'bytes=4-6' });
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 4-6/10', '456']);
  assert.equal((await read('before', { cookie: watcher.cookie })).status, 404);
  assert.equal((await read('film', { cookie: outsider.cookie })).status, 404);
  assert.equal((await read('film', {})).status, 401);
  assert.equal((await request(server.url, path, { ...watcher, method: 'POST', body: {} })).status, 405);
});
