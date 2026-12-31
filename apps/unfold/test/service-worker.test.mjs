import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { receiveShares, takeShared } from '../public/core/shared-picture.js';

const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const origin = 'https://unfold.example.org';

function cacheStorage() {
  const stores = new Map();
  const open = async name => {
    const entries = stores.get(name) ?? stores.set(name, new Map()).get(name);
    return { put: async (path, answer) => { entries.set(path, answer); }, match: async path => entries.get(path)?.clone() };
  };
  return { open, has: async name => stores.has(name), delete: async name => stores.delete(name) };
}

function worker({ clients = [], caches = cacheStorage() } = {}) {
  const listeners = {};
  const shown = [];
  const opened = [];
  const self = {
    location: { origin },
    addEventListener: (type, listener) => { listeners[type] = listener; },
    skipWaiting: () => {},
    registration: {
      showNotification: async (title, options) => { shown.push({ title, ...options }); },
      getNotifications: async () => shown.map(notice => ({ tag: notice.tag, close: () => { shown.splice(shown.indexOf(notice), 1); } })),
    },
    clients: { claim: async () => {}, matchAll: async () => clients, openWindow: async url => { opened.push(url); return {}; } },
  };
  vm.runInNewContext(source, { self, URL, Request, caches, Response: class extends Response { static redirect(path, status) { return Response.redirect(new URL(path, origin), status); } } });
  const fire = async (type, event) => { let work; listeners[type]({ ...event, waitUntil: promise => { work = promise; } }); await work; };
  const visit = async request => { let answer; listeners.fetch({ request, respondWith: given => { answer = given; } }); return answer; };
  return {
    shown, opened, caches, visit,
    install: async event => fire('install', event),
    push: data => fire('push', { data: { json: () => data } }),
    click: url => fire('notificationclick', { notification: { data: { url }, close: () => {} } }),
  };
}

function windowClient(url, navigate) {
  const client = { url, focused: false, navigated: [], focus: async () => { client.focused = true; return client; } };
  if (navigate) client.navigate = async target => { client.navigated.push(target); return navigate(target, client); };
  return client;
}

test('a pushed route opens on the worker origin, and a link to another origin falls back to no link', async () => {
  const sw = worker();
  await sw.push({ title: 'A question waits for you', body: '#7 Fix it', url: '/#work/7', tag: 'question-7' });
  await sw.push({ title: 'x', body: 'y', url: 'https://elsewhere.example/#work/7', tag: 't' });
  assert.equal(sw.shown[0].data.url, `${origin}/#work/7`);
  assert.equal(sw.shown[1].data.url, null);
});

test('a push closes the notices it says are over, and nothing else', async () => {
  const sw = worker();
  for (const id of ['7', '8']) await sw.push({ title: 'A question waits for you', body: `#${id}`, url: `/#work/${id}`, tag: `question-${id}` });
  await sw.push({ title: 'A pull request is ready for review', body: '#9', url: '/#work/9', tag: 'review-9', over: ['question-7', 'question-1', 5] });
  assert.deepEqual(sw.shown.map(notice => notice.tag), ['question-8', 'review-9']);
  await sw.push({ title: 'x', body: 'y', url: '/#now', tag: 'z', over: 'question-8' });
  assert.deepEqual(sw.shown.map(notice => notice.tag), ['question-8', 'review-9', 'z'], 'anything but a list closes nothing');
});

test('a click moves an open Unfold window to the decision', async () => {
  const open = windowClient(`${origin}/#now`, (target, client) => client);
  const sw = worker({ clients: [open] });
  await sw.click(`${origin}/#work/7`);
  assert.equal(open.focused, true);
  assert.deepEqual(open.navigated, [`${origin}/#work/7`]);
  assert.deepEqual(sw.opened, []);
});

test('a click opens a new window on the decision when the open window cannot be moved', async () => {
  const refuses = windowClient(`${origin}/#now`, () => { throw new TypeError('not controlled'); });
  const sw = worker({ clients: [refuses] });
  await sw.click(`${origin}/#linked-session/session-abcdefgh`);
  assert.deepEqual(sw.opened, [`${origin}/#linked-session/session-abcdefgh`]);
  const unmovable = worker({ clients: [windowClient(`${origin}/#now`)] });
  await unmovable.click(`${origin}/#work/9`);
  assert.deepEqual(unmovable.opened, [`${origin}/#work/9`]);
  const nowhere = worker();
  await nowhere.click(`${origin}/#work/9`);
  assert.deepEqual(nowhere.opened, [`${origin}/#work/9`]);
});

const picture = (name, type = 'image/png', content = name) => new File([content], name, { type });

function shared(parts, path = '/share') {
  const body = new FormData();
  for (const [name, value] of parts) body.append(name, value);
  return new Request(`${origin}${path}`, { method: 'POST', body });
}

test('what the share sheet sends is kept for the page and opens it', async () => {
  const sw = worker();
  const answer = await sw.visit(shared([['title', 'Order 1042'], ['text', 'Order 1042'], ['url', 'https://shop.example.org/1042'], ['picture', picture('first.png')], ['picture', picture('second.jpg', 'image/jpeg')]]));
  assert.equal(answer.status, 303);
  assert.equal(answer.headers.get('location'), `${origin}/#shared`);
  const taken = await takeShared({ caches: sw.caches });
  assert.equal(taken.text, 'Order 1042\nhttps://shop.example.org/1042', 'words that came twice are kept once');
  assert.equal(taken.pictures, 2);
  assert.deepEqual([taken.picture.type, await taken.picture.text()], ['image/png', 'first.png']);
  assert.equal(await sw.caches.has('unfold-shared'), false, 'it leaves the browser once the page took it');
  assert.equal(await takeShared({ caches: sw.caches }), null);
});

test('only pictures are kept, and a later share replaces an earlier one', async () => {
  const sw = worker();
  await sw.visit(shared([['picture', picture('first.png')], ['title', 'First']]));
  await sw.visit(shared([['picture', picture('page.html', 'text/html')], ['picture', picture('drawing.svg', 'image/svg+xml')]]));
  assert.deepEqual(await takeShared({ caches: sw.caches }), { text: '', picture: null, pictures: 0 });
});

test('a share that cannot be kept still opens the page', async () => {
  const sw = worker({ caches: { delete: async () => { throw new Error('storage is full'); } } });
  assert.equal((await sw.visit(shared([['picture', picture('first.png')]]))).headers.get('location'), `${origin}/#shared`);
});

test('the worker leaves every other request to the network', async () => {
  const sw = worker();
  assert.equal(await sw.visit(shared([], '/api/reports')), undefined);
  assert.equal(await sw.visit(new Request(`${origin}/share`)), undefined);
  const routes = [];
  await sw.install({ addRoutes: async route => { routes.push(route); } });
  assert.equal(JSON.stringify(routes), JSON.stringify([{ condition: { requestMethod: 'get' }, source: 'network' }]), 'reads do not wake the worker');
  await sw.install({});
});

test('a picture that waited longer than an hour is thrown away', async () => {
  const sw = worker();
  await sw.visit(shared([['picture', picture('first.png')]]));
  assert.equal(await takeShared({ caches: sw.caches }, Date.now() + 3_700_000), null);
  assert.equal(await sw.caches.has('unfold-shared'), false);
  assert.equal(await takeShared({}), null, 'a page without a secure origin has no cache');
});

test('only an installed Unfold registers the worker for the share sheet', () => {
  const browser = installed => {
    const registered = [];
    const waits = {};
    receiveShares({ matchMedia: query => ({ matches: installed && query === '(display-mode: standalone)' }), addEventListener: (type, listener) => { waits[type] = listener; }, navigator: { serviceWorker: { register: async path => { registered.push(path); } } } });
    return { registered, waits };
  };
  assert.deepEqual(browser(true).registered, ['/sw.js']);
  const tab = browser(false);
  assert.deepEqual(tab.registered, []);
  tab.waits.appinstalled();
  assert.deepEqual(tab.registered, ['/sw.js'], 'the first share after installing keeps its picture');
  receiveShares({ matchMedia: () => ({ matches: true }), addEventListener: () => {}, navigator: {} });
});

test('the manifest sends the parts the worker reads', async () => {
  const { share_target: target } = JSON.parse(await readFile(new URL('../public/site.webmanifest', import.meta.url), 'utf8'));
  const sw = worker();
  const { title, text, url, files } = target.params;
  await sw.visit(shared([[title, 'a'], [text, 'b'], [url, 'c'], ...files[0].accept.map(type => [files[0].name, picture('p', type)])], new URL(target.action, `${origin}/site.webmanifest`).pathname));
  assert.deepEqual([target.method, target.enctype], ['POST', 'multipart/form-data']);
  const taken = await takeShared({ caches: sw.caches });
  assert.deepEqual([taken.text, taken.pictures], ['a\nb\nc', files[0].accept.length]);
});
