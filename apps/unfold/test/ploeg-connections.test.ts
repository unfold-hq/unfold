import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { hashPassword } from '../src/auth.ts';
import { application, login, request } from './api-support.ts';
import { fleetPloeg, type FakePloeg } from './fleet-support.ts';

const at = '2026-12-30T10:00:00Z';
const tokenOf = (fake: FakePloeg) => process.env[fake.settings.tokenEnv!]!;
const entry = (fake: FakePloeg, fields: Record<string, unknown> = {}) => ({ name: fake.settings.name, url: fake.settings.url, token: tokenOf(fake), ...fields });

async function workbench(t: TestContext, settings: FakePloeg[] = []) {
  const app = await application('live', config => { config.ploeg = undefined; config.ploegs = settings.length ? settings.map(fake => fake.settings) : undefined; });
  t.after(() => app.close());
  const { cookie } = await login(app.url);
  const ask = (path: string, method = 'GET', body?: unknown, by = cookie) => request(app.url, path, { method, cookie: by, ...(body ? { body } : {}) });
  const ids = async (list: 'waiting') => (await ask('/api/ploeg/now')).body[list].map((row: { id: string }) => row.id);
  const check = async () => (await ask('/api/status')).body.checks.find((one: { id: string }) => one.id === 'ploeg').state;
  return { app, cookie, ask, ids, check };
}
const waiting = (id: number, team: string) => ({ id, team, at, state: 'needs_human' });

test('an administrator connects one Ploeg and then a second while Unfold runs, and disconnects the first', async t => {
  const home = await fleetPloeg(t, 'home', { teams: ['delivery'], work: [waiting(7, 'delivery')] });
  const away = await fleetPloeg(t, 'away', { release: '0.2.0-rc.134', teams: ['research'], work: [waiting(7, 'research')] });
  const { app, ask, ids, check } = await workbench(t);
  assert.deepEqual([(await ask('/api/ploegs')).body.ploegs, await check()], [[], 'not_used']);
  assert.equal((await ask('/api/ploeg/now')).status, 503);

  const first = await ask('/api/ploegs', 'POST', entry(home, { name: 'Ploeg thuis!' }));
  assert.equal(first.status, 201, first.text);
  assert.equal(first.response.headers.get('location'), '/api/ploegs/ploeg-thuis');
  const { checkedAt, ...shown } = first.body.ploeg;
  assert(Date.parse(checkedAt));
  assert.deepEqual(shown, { id: 'ploeg-thuis', name: 'Ploeg thuis!', url: home.settings.url, number: 1, managed: 'screen', sharedTeams: [], state: 'working', release: '0.2.0-rc.308', message: null, since: null, missing: [], hiddenTeams: [], teams: ['delivery'] });
  assert.doesNotMatch(first.text, new RegExp(tokenOf(home)));
  assert.deepEqual([await ids('waiting'), await check()], [['7'], 'ok']);

  const second = await ask('/api/ploegs', 'POST', entry(away));
  assert.deepEqual([second.status, second.body.ploeg.number, second.body.ploeg.release], [201, 2, '0.2.0-rc.134']);
  assert(second.body.ploeg.missing.length > 0, 'an older release says what it cannot do yet');
  assert.deepEqual((await ids('waiting')).sort(), ['1000000000007', '7']);

  await app.restart();
  const again = await login(app.url);
  const kept = await request(app.url, '/api/ploegs', { cookie: again.cookie });
  assert.deepEqual(kept.body.ploegs.map((ploeg: { id: string; teams: string[] }) => [ploeg.id, ploeg.teams]), [['ploeg-thuis', ['delivery']], ['ploeg-away', ['research']]], 'both are still connected after a restart, each with its token');

  assert.deepEqual((await request(app.url, '/api/ploegs/ploeg-thuis', { method: 'DELETE', cookie: again.cookie })).body, { removed: 'ploeg-thuis' });
  const left = await request(app.url, '/api/ploeg/now', { cookie: again.cookie });
  assert.deepEqual(left.body.waiting.map((row: { id: string }) => row.id), ['1000000000007'], 'the work of the other one keeps its number');
  assert.equal(app.app.store.getSecret('ploeg-token:ploeg-thuis'), undefined, 'the token is forgotten');

  const back = await request(app.url, '/api/ploegs', { method: 'POST', cookie: again.cookie, body: entry(home, { name: 'Weer thuis' }) });
  assert.deepEqual([back.body.ploeg.id, back.body.ploeg.number], ['ploeg-thuis', 1], 'a Ploeg that comes back is the same one, under any name');
  const other = await request(app.url, '/api/ploegs/ploeg-away', { method: 'DELETE', cookie: again.cookie });
  assert.equal(other.status, 200);
});

test('a Ploeg that gives no answer or refuses the token is connected all the same, and says what is wrong', async t => {
  const home = await fleetPloeg(t, 'home', { teams: ['delivery'], work: [waiting(7, 'delivery')] });
  const { ask, ids, check } = await workbench(t, [home]);
  const silent = await ask('/api/ploegs', 'POST', { name: 'Nowhere', url: 'http://127.0.0.1:9', token: 'a-token-nobody-takes' });
  assert.deepEqual([silent.status, silent.body.ploeg.state, silent.body.ploeg.teams], [201, 'unreachable', null]);
  const wrong = await fleetPloeg(t, 'wrong', { teams: ['research'] });
  const refused = await ask('/api/ploegs', 'POST', entry(wrong, { token: 'a-token-nobody-takes' }));
  assert.deepEqual([refused.status, refused.body.ploeg.state], [201, 'refused']);
  assert.deepEqual([await ids('waiting'), await check()], [['7'], 'degraded'], 'the work of the one that answers goes on');

  const fixed = await ask(`/api/ploegs/${refused.body.ploeg.id}`, 'PATCH', { token: tokenOf(wrong) });
  assert.deepEqual([fixed.status, fixed.body.ploeg.state, fixed.body.ploeg.teams], [200, 'working', ['research']]);
  assert.equal((await ask(`/api/ploegs/${silent.body.ploeg.id}`, 'DELETE')).status, 200);
  assert.equal(await check(), 'ok');
});

test('an administrator chooses the Teams everybody may use, and nobody else manages the Ploegs', async t => {
  const home = await fleetPloeg(t, 'home', { teams: ['delivery', 'research'], work: [waiting(7, 'delivery'), waiting(8, 'research')] });
  const { app, ask, ids } = await workbench(t);
  const { id } = (await ask('/api/ploegs', 'POST', entry(home))).body.ploeg;
  app.app.store.upsertUser({ id: 'maker', name: 'maker', role: 'operator', passwordHash: hashPassword('test-admin-password-314159') });
  const { cookie: maker } = await login(app.url, 'maker');
  assert.equal((await ask('/api/ploegs', 'GET', undefined, maker)).status, 403);
  assert.equal((await ask(`/api/ploegs/${id}`, 'DELETE', undefined, maker)).status, 403);
  assert.equal((await ask('/api/ploeg/now', 'GET', undefined, maker)).status, 403);
  const changed = await ask(`/api/ploegs/${id}`, 'PATCH', { sharedTeams: ['delivery'], name: 'Office' });
  assert.deepEqual([changed.body.ploeg.id, changed.body.ploeg.name, changed.body.ploeg.sharedTeams], [id, 'Office', ['delivery']]);
  assert.deepEqual((await ask('/api/ploeg/now', 'GET', undefined, maker)).body.waiting.map((row: { id: string }) => row.id), ['7']);
  assert.deepEqual((await ids('waiting')).sort(), ['7', '8']);
});

test('what cannot be connected is refused in words, and a token goes to no other address', async t => {
  const home = await fleetPloeg(t, 'home', { teams: ['delivery'] });
  const { ask } = await workbench(t, [home]);
  const refusal = async (path: string, method: string, body?: unknown) => { const { status, body: said } = await ask(path, method, body); return [status, said.error.code]; };
  const fresh = { name: 'Second', url: 'http://127.0.0.1:9', token: 'a-token-nobody-takes' };
  for (const wrong of [{ name: '' }, { name: 'a'.repeat(61) }, { url: 'ftp://ploeg.example' }, { url: 'https://me:secret@ploeg.example' }, { url: 'nonsense' }, { token: '' }, { token: 'two words' }, { sharedTeams: 'delivery' }]) assert.deepEqual([wrong, await refusal('/api/ploegs', 'POST', { ...fresh, ...wrong })], [wrong, [400, 'ploeg_invalid']]);
  assert.deepEqual(await refusal('/api/ploegs', 'POST', { ...fresh, url: `${home.settings.url}/` }), [409, 'ploeg_exists']);
  assert.deepEqual(await refusal('/api/ploegs', 'POST', { ...fresh, name: 'ploeg HOME' }), [409, 'ploeg_exists']);
  assert.deepEqual(await refusal('/api/ploegs/home', 'PATCH', { name: 'Mine' }), [409, 'ploeg_read_only']);
  assert.deepEqual(await refusal('/api/ploegs/home', 'DELETE'), [409, 'ploeg_read_only']);
  assert.deepEqual(await refusal('/api/ploegs/nobody', 'DELETE'), [404, 'ploeg_unknown']);
  const { id } = (await ask('/api/ploegs', 'POST', fresh)).body.ploeg;
  const thief = await fleetPloeg(t, 'thief');
  assert.deepEqual(await refusal(`/api/ploegs/${id}`, 'PATCH', { url: thief.settings.url }), [400, 'ploeg_token_needed']);
  assert.deepEqual(thief.asked, []);
  assert.equal((await ask('/api/ploegs/check', 'POST')).body.ploegs.length, 2);
});

test('the demo connects to no Ploeg', async t => {
  const app = await application('demo');
  t.after(() => app.close());
  assert.deepEqual((await request(app.url, '/api/ploegs')).body, { ploegs: [] });
  const refused = await request(app.url, '/api/ploegs', { method: 'POST', body: { name: 'Real', url: 'https://ploeg.example', token: 'a-token-nobody-takes' } });
  assert.deepEqual([refused.status, refused.body.error.code], [409, 'ploeg_demo']);
});
