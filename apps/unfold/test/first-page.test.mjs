import './storage-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { api, forgetEarlyAnswers, onUnauthorized } from '../public/core/api.js';
import { openPage, readSessions, useNavigation } from '../public/core/navigation.js';
import { createArrivingRegistry, findRoute } from '../public/core/registry.js';
import { state } from '../public/core/state.js';
import { startViews } from '../public/views/start.js';
import { views } from '../public/views/index.js';

const answer = (body, status = 200) => new Response(JSON.stringify(body), { status });
const settled = () => new Promise(resolve => { setImmediate(resolve); });
const realFetch = globalThis.fetch;
let asked;

beforeEach(() => { asked = []; globalThis.fetch = async path => { asked.push(path); return answer(`fresh ${path}`); }; });
afterEach(() => { globalThis.fetch = realFetch; globalThis.askedEarly = undefined; onUnauthorized(() => {}); useNavigation({ render: () => {}, boot: async () => {} }); });

test('the page asks for its first answers before the app has loaded, exactly as the app would', async () => {
  const requests = [];
  const page = { fetch: async (path, options) => { requests.push([path, JSON.parse(JSON.stringify(options))]); return answer({}); } };
  runInNewContext(await readFile(new URL('../public/core/ask-early.js', import.meta.url), 'utf8'), page);
  const early = requests.map(([path]) => path);
  assert.deepEqual(early, ['/api/bootstrap', '/api/sessions', '/api/ploeg/now', '/api/now/snoozes']);
  assert.deepEqual([...page.askedEarly.keys()], early);
  let own;
  globalThis.fetch = async (path, options) => { own = options; return answer({}); };
  await api('/api/bootstrap');
  assert.deepEqual(requests[0][1], own);
});

test('an early answer is used once, only for a read, and the next read asks again', async () => {
  globalThis.askedEarly = new Map([['/api/sessions', Promise.resolve(answer('early'))]]);
  assert.equal(await api('/api/sessions', { method: 'POST' }), 'fresh /api/sessions');
  assert.equal(await api('/api/sessions'), 'early');
  assert.equal(await api('/api/sessions'), 'fresh /api/sessions');
});

test('early answers for somebody signed out are not kept for after signing in', async () => {
  globalThis.askedEarly = new Map([['/api/bootstrap', Promise.resolve(answer({}, 401))], ['/api/sessions', Promise.resolve(answer({}, 401))]]);
  let signedOut = 0;
  onUnauthorized(() => { signedOut += 1; });
  await assert.rejects(api('/api/bootstrap'), { status: 401 });
  assert.equal(await api('/api/sessions'), 'fresh /api/sessions');
  assert.equal(signedOut, 1);
});

test('an early answer nobody took is dropped, so a later page does not show it', async () => {
  globalThis.askedEarly = new Map([['/api/ploeg/now', Promise.resolve(answer('early'))]]);
  forgetEarlyAnswers();
  assert.equal(await api('/api/ploeg/now'), 'fresh /api/ploeg/now');
});

test('a page opens with the sessions already known and is drawn again only when the list changed', async () => {
  const drawn = [];
  useNavigation({ render: () => drawn.push([state.view, state.sessions.map(({ id }) => id)]), boot: async () => {} });
  let sessions = [{ id: 'a' }];
  globalThis.fetch = async path => { asked.push(path); return answer(sessions); };
  await readSessions();
  openPage('now', { sessionsJustRead: true });
  await settled();
  assert.deepEqual([drawn, asked.length], [[['now', ['a']]], 1], 'the list read while signing in is not read again');

  openPage('sessions');
  assert.deepEqual(drawn.at(-1), ['sessions', ['a']], 'the page does not wait for the list');
  await settled(); await settled();
  assert.deepEqual([drawn.length, asked.length], [2, 2], 'the same list draws nothing');

  sessions = [{ id: 'a' }, { id: 'b' }];
  openPage('tasks');
  await settled(); await settled();
  assert.deepEqual(drawn.slice(2), [['tasks', ['a']], ['tasks', ['a', 'b']]]);
});

test('the first page has its own views, and every other view arrives once behind them', async () => {
  let fetched = 0;
  const registry = createArrivingRegistry(startViews, async () => { fetched += 1; return views; });
  assert.equal(findRoute(registry.now, 'now').view.id, 'now');
  assert.equal(findRoute(registry.now, 'work/7'), null);
  const [first, second] = await Promise.all([registry.complete(), registry.complete()]);
  assert.equal(first, second);
  assert.equal(fetched, 1);
  assert.equal(findRoute(registry.now, 'work/7').view.id, 'work');
  assert.deepEqual([...registry.now.views.keys()], views.map(view => view.id));
});

test('the views of the first page are views of the whole app too', () => {
  assert.deepEqual(startViews.filter(view => !views.includes(view)), []);
});

test('when the other views cannot be fetched the person is told to reload, and the next try fetches again', async () => {
  let tries = 0;
  const registry = createArrivingRegistry(startViews, async () => { tries += 1; if (tries === 1) throw new TypeError('Failed to fetch dynamically imported module'); return views; });
  await assert.rejects(registry.complete(), /reload the page/);
  await registry.complete();
  assert.equal(findRoute(registry.now, 'insights').view.id, 'insights');
});
