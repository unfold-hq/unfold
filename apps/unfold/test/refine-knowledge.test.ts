import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/auth.ts';
import { knowledgeSettings } from '../src/config.ts';
import { clientNamed } from '../src/refinement/knowledge.ts';
import type { Refinement } from '../src/refinement/types.ts';
import type { AppConfig, User } from '../src/types.ts';
import { fileSheet, materialPage } from '../public/core/refine.js';
import { noKnowledge } from '../public/core/refine-knowledge.js';
import { application, login, request } from './api-support.ts';
import { clients, knowledgeStandIn } from './knowledge-stand-in.ts';
import { modelStandIn } from './refiner-stand-in.ts';

process.env.UNFOLD_REFINER_TEST_KEY ??= 'stand-in-key';
const reader = (name: string, baseUrl: string) => ({ name, baseUrl, keyEnv: 'UNFOLD_REFINER_TEST_KEY', model: name, readChars: 100_000, outputTokens: 4000, timeoutSeconds: 30, parallel: 2 });

async function agency(t: TestContext) {
  const [model, source] = [await modelStandIn(), await knowledgeStandIn()];
  const app = await application('live', config => {
    config.refiner = { ...reader('own-server', model.url), others: [reader('elsewhere', model.url)] };
    config.knowledge = { name: 'Client notes', url: source.url, issuer: source.issuer, clientId: 'unfold', scopes: ['openid', 'offline_access'], readers: ['own-server'] };
  });
  t.after(async () => { await app.close(); await model.close(); await source.close(); });
  const as = async (name: string, role: User['role'] = 'operator') => {
    const password = randomBytes(24).toString('hex');
    app.app.store.addUser({ id: name, name, role, passwordHash: await hashPassword(password) });
    const { cookie } = await login(app.url, name, password);
    const call = (method: string, path: string, body?: object) => request(app.url, path.startsWith('/api') ? path : `/api/refinements${path}`, { method, cookie, ...(body ? { body } : {}) });
    const link = async () => {
      source.person = name;
      const begun = await call('POST', '/api/links/knowledge', {});
      assert.equal(begun.status, 200, begun.text);
      const at = await fetch(begun.body.url, { redirect: 'manual' });
      const back = await fetch(at.headers.get('location')!.replace(/^http:\/\/[^/]+/, app.url), { redirect: 'manual', headers: { cookie: begun.response.headers.get('set-cookie')!.split(';')[0] } });
      return back.headers.get('location');
    };
    const rested = async (id: string): Promise<Refinement> => { for (;;) { const { refinement } = (await call('GET', `/${id}`)).body; if (!refinement.work) return refinement; await new Promise(resolve => setTimeout(resolve, 10)); } };
    const start = async (client = 'Bakery North'): Promise<string> => (await call('POST', '', { name: 'Hours', client })).body.refinement.id;
    return { call, link, rested, start };
  };
  return { app, model, source, as };
}

test('a person links their own account, sees what was decided with the client, and what they choose is read with its source', async t => {
  const { app, model, source, as } = await agency(t);
  const { call, link, start, rested } = await as('sam');
  const id = await start();
  assert.deepEqual((await call('GET', `/${id}/knowledge`)).body.source, { name: 'Client notes', provider: 'knowledge', linked: false, login: '', readers: ['own-server'] });
  assert.equal((await call('POST', `/${id}/knowledge/look`, {})).body.error.code, 'knowledge_unlinked');
  assert.equal(source.calls.length, 0);
  assert.equal(await link(), '/?linked=knowledge');
  assert.deepEqual([source.signIns[0].get('resource'), source.signIns[0].get('code_challenge_method'), source.tokenRequests[0].client_secret], [source.url, 'S256', undefined]);
  assert.equal((await call('GET', `/${id}/knowledge`)).body.source.login, 'sam');

  const found = (await call('POST', `/${id}/knowledge/look`, {})).body;
  assert.deepEqual([found.client, found.items.map((item: { id: string }) => item.id)], ['bakery-north', ['k-2', 'k-1']]);
  assert.deepEqual((await call('POST', `/${id}/knowledge/look`, { client: 'bakery-north', query: 'invoices' })).body.items.map((item: { id: string }) => item.id), ['k-3']);

  const { status, body } = await call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: ['k-1'] });
  assert.equal(status, 201);
  const [material] = body.refinement.materials;
  assert.equal(material.path, 'Client notes/2026-03-02 Hours go to the ledger.md');
  assert.deepEqual(material.source, { name: 'Client notes', id: 'k-1', client: 'bakery-north', clientName: 'Bakery North', title: 'Hours go to the ledger', kind: 'decision', url: 'https://notes.example/k-1', at: '2026-03-02T09:00:00.000Z' });
  assert.equal((await call('POST', `/${id}/knowledge/look`, {})).body.items.find((item: { id: string }) => item.id === 'k-1').taken, true);

  await call('POST', `/${id}/read`, { reader: 'own-server' });
  const { facts } = await rested(id);
  assert.deepEqual(facts.map(({ says, evidence }) => [says, evidence[0].path]), [['Hours go to the ledger every night', material.path]]);
  assert.ok(model.asked.every(({ text }) => !/tablet|tyres/i.test(text)), 'what nobody chose never reaches the model');
  assert.ok(!JSON.stringify((await call('GET', `/${id}`)).body).includes('at-'), 'no token in an answer');
  await app.restart();
  assert.equal((await call('GET', `/${id}`)).body.refinement.materials[0].source.id, 'k-1');
});

test('everyone sees only their own clients, also when they name an item of another one', async t => {
  const { source, as } = await agency(t);
  const [sam, alex, kim] = [await as('sam'), await as('alex'), await as('kim')];
  for (const person of [sam, alex, kim]) await person.link();
  const id = await sam.start();
  const seen = (await alex.call('POST', `/${id}/knowledge/look`, {})).body;
  assert.deepEqual([seen.clients.map((client: { id: string }) => client.id), seen.client, seen.items], [['garage-south'], '', []], 'the client of this prototype is not one alex may see');
  assert.equal((await alex.call('POST', `/${id}/knowledge/look`, { client: 'bakery-north' })).body.error.code, 'knowledge_invalid');
  assert.equal((await alex.call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: ['k-1'] })).body.error.code, 'knowledge_invalid');
  assert.equal((await alex.call('POST', `/${id}/knowledge`, { client: 'garage-south', items: ['k-1'] })).body.error.code, 'knowledge_refused');
  assert.match((await kim.call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: ['k-9'] })).body.error.message, /not about Bakery North/);
  assert.deepEqual((await sam.call('GET', `/${id}`)).body.refinement.materials, []);
  await sam.call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: ['k-1'] });
  assert.equal((await kim.call('POST', `/${id}/knowledge`, { client: 'garage-south', items: ['k-9'] })).body.error.code, 'knowledge_other_client');
  assert.ok(source.calls.every(({ person, tool }) => ['sam', 'alex', 'kim'].includes(person) && ['clients', 'recent', 'search', 'item'].includes(tool)));

  const viewer = await as('guest', 'viewer');
  assert.equal((await viewer.call('GET', `/${id}/knowledge`)).body.source, null);
  assert.equal((await viewer.call('POST', `/${id}/knowledge/look`, {})).status, 403);
});

test('a model that may not read the source refuses the material, also for a second reading', async t => {
  const { model, as } = await agency(t);
  const { call, link, start, rested } = await as('sam');
  await link();
  const id = await start();
  await call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: ['k-1'] });
  assert.equal((await call('POST', `/${id}/read`, { reader: 'elsewhere' })).body.error.code, 'refiner_not_cleared');
  assert.equal(model.asked.length, 0);
  await call('POST', `/${id}/read`, { reader: 'own-server' });
  await rested(id);
  assert.equal((await call('POST', `/${id}/again`, { reader: 'elsewhere' })).body.error.code, 'refiner_not_cleared');
  assert.equal((await call('GET', '')).body.refinements.length, 1, 'no copy is left behind');
  await call('DELETE', `/${id}/files?${new URLSearchParams({ name: 'Client notes/2026-03-02 Hours go to the ledger.md' })}`);
  await call('POST', `/${id}/notes`, { text: 'Hours go to the ledger every night.' });
  assert.equal((await call('POST', `/${id}/again`, { reader: 'elsewhere' })).status, 202);
});

test('a short sign-in is renewed once for questions at the same time, and an ended one asks to link again', async t => {
  const { source, as } = await agency(t);
  source.tokenSeconds = 20;
  const { call, link, start } = await as('sam');
  await link();
  const id = await start();
  const looks = await Promise.all([1, 2, 3].map(() => call('POST', `/${id}/knowledge/look`, {})));
  assert.deepEqual(looks.map(({ status }) => status), [200, 200, 200]);
  assert.equal((await call('POST', `/${id}/knowledge/look`, {})).status, 200, 'the renewed sign-in was kept');
  source.endSignIns();
  assert.equal((await call('POST', `/${id}/knowledge/look`, {})).body.error.code, 'link_rejected');
  await link();
  assert.equal((await call('POST', `/${id}/knowledge/look`, {})).status, 200);
  await call('DELETE', '/api/links/knowledge');
  assert.equal(source.revoked.length, 1);
  assert.equal((await call('PUT', '/api/links/knowledge', { token: 'pasted' })).status, 400);
});

test('a busy or silent source says so and adds nothing, and an answer as events is read too', async t => {
  const { source, as } = await agency(t);
  const { call, link, start } = await as('sam');
  await link();
  const id = await start();
  for (const [status, code] of [[429, 'knowledge_busy'], [503, 'knowledge_unreachable'], [403, 'knowledge_refused']] as const) {
    source.status = status;
    assert.equal((await call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: ['k-1'] })).body.error.code, code);
  }
  source.status = 200;
  assert.deepEqual((await call('GET', `/${id}`)).body.refinement.materials, []);
  source.events = true;
  assert.equal((await call('POST', `/${id}/knowledge/look`, {})).body.items.length, 2);
  assert.equal((await call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: [] })).status, 400);
  assert.equal((await call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: Array.from({ length: 21 }, (_, index) => `x-${index}`) })).status, 400);
});

test('a long text is put together from its parts, a too long one says it is cut, and taking it again replaces it', async t => {
  const { source, as } = await agency(t);
  const { call, link, start } = await as('sam');
  await link();
  const id = await start();
  const text = async (path: string) => (await call('GET', `/${id}/files?${new URLSearchParams({ name: path })}`)).body.file.content;
  source.partChars = 10;
  source.items[0].body = 'abcdefghi klmnopqrs uvwxyz';
  let [material] = (await call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: ['k-1'] })).body.refinement.materials;
  assert.match(await text(material.path), /\n\nabcdefghi klmnopqrs uvwxyz$/);
  assert.equal(material.source.partial, undefined);
  Object.assign(source.items[0], { body: 'z'.repeat(100), title: 'A/B: renamed' });
  const { materials } = (await call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: ['k-1'] })).body.refinement;
  [material] = materials;
  assert.deepEqual([materials.length, material.path, material.source.partial], [1, 'Client notes/2026-03-02 A B renamed.md', true]);
  Object.assign(source.items[1], { title: 'A/B: renamed', occurred_at: source.items[0].occurred_at, source_link: 'javascript:alert(1)' });
  const both = (await call('POST', `/${id}/knowledge`, { client: 'bakery-north', items: ['k-2'] })).body.refinement.materials;
  assert.deepEqual(both.map(({ path }: { path: string }) => path), ['Client notes/2026-03-02 A B renamed.md', 'Client notes/2026-03-02 A B renamed 2.md']);
  assert.equal(both[1].source.url, '');
});

test('an identity provider that names another issuer links nobody', async t => {
  const { source, as } = await agency(t);
  source.issuerSaid = 'https://elsewhere.example';
  const { call } = await as('sam');
  assert.equal((await call('POST', '/api/links/knowledge', {})).body.error.code, 'link_discovery');
});

test('without a source nothing is offered, and the settings are checked', async t => {
  const app = await application('live');
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const { id } = (await request(app.url, '/api/refinements', { method: 'POST', cookie, body: { name: 'Hours' } })).body.refinement;
  assert.equal((await request(app.url, `/api/refinements/${id}/knowledge`, { cookie })).body.source, null);
  assert.equal((await request(app.url, `/api/refinements/${id}/knowledge/look`, { method: 'POST', cookie, body: {} })).body.error.code, 'knowledge_off');
  assert.deepEqual((await request(app.url, '/api/links', { cookie })).body.links, []);

  const refiner = reader('own-server', 'http://model.example') as AppConfig['refiner'];
  const good = { name: 'Client notes', url: 'https://knowledge.example/mcp', issuer: 'https://id.example/o/knowledge/', clientId: 'https://knowledge.example/mcp', readers: ['own-server'] };
  assert.deepEqual(knowledgeSettings(good, 'live', refiner), { ...good, issuer: 'https://id.example/o/knowledge', scopes: ['openid', 'profile', 'offline_access'] });
  assert.equal(knowledgeSettings(good, 'demo', refiner), undefined);
  for (const [change, message] of [[{ readers: undefined }, /which models of refiner/], [{ readers: ['other'] }, /own-server/], [{ key: 'x' }, /takes no key/], [{ name: 'a/b' }, /without slashes/], [{ url: 'file:///x' }, /HTTP/], [{ clientId: '' }, /public OAuth client/]] as const) assert.throws(() => knowledgeSettings({ ...good, ...change }, 'live', refiner), message);
});

test('a client is chosen by itself only when exactly one fits', () => {
  assert.equal(clientNamed(clients, 'bakery north'), 'bakery-north');
  assert.equal(clientNamed(clients, 'Bakery North Ltd.'), 'bakery-north');
  assert.equal(clientNamed([...clients, { id: 'bakery-north-2', name: 'Bakery North Two' }], 'Bakery'), '');
  assert.equal(clientNamed(clients, ''), '');
  assert.equal(clientNamed(clients, 'Ba'), '');
});

test('the page shows what was found with its source, and escapes it', () => {
  const refinement = { id: 'rf-0123456789ab', name: 'Hours', client: '', language: 'en', brief: '', materials: [], skipped: [], unread: [], stories: [], questions: [], work: null, readAt: '', use: { calls: 0 } } as unknown as Refinement;
  const source = { name: 'Client notes', provider: 'knowledge', linked: false, login: '', readers: ['own-server'] };
  const page = (knowledge: object) => materialPage({ refinement, readers: [{ name: 'own-server' }, { name: 'elsewhere' }], runs: [], reader: '', mayEdit: true, reads: true, projects: [], sending: '', open: new Set(['refine-knowledge']), knowledge: { ...noKnowledge(), ...knowledge } });
  assert.doesNotMatch(page({}), /Client notes/);
  assert.match(page({ source }), /Link Client notes/);
  assert.match(page({ source }), /Only own-server may read/);
  const item = { id: 'k-1', title: '<b>Ledger</b>', text: 'Every night', kind: 'open_point', at: '2026-03-02T09:00:00Z', url: 'https://notes.example/k-1', taken: false };
  const shown = page({ source: { ...source, linked: true }, clients, client: 'bakery-north', items: [item, { ...item, id: 'k-2', url: 'javascript:alert(1)' }], picked: new Set(['k-1']) });
  assert.match(shown, /&lt;b&gt;Ledger[^]*Open point · [^]*https:\/\/notes\.example\/k-1[^]*Add 1 item/);
  assert.doesNotMatch(shown, /javascript:|<b>Ledger/);
  const { taken: _, text: __, ...known } = item;
  assert.match(fileSheet({ path: 'Client notes/x.md', file: undefined, quote: '', error: '', source: { ...known, name: 'Client notes', client: 'bakery-north', clientName: 'Bakery North' } }), /href="https:\/\/notes\.example\/k-1"[^]*Open it where it came from[^]*Bakery North/);
});
