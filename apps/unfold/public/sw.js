const sharedCache = 'unfold-shared';
const sharedPictures = ['image/png', 'image/jpeg', 'image/webp'];
const sharedPictureLimit = 30_000_000;
const sharedTextLimit = 4000;
const fallback = { title: 'Unfold', body: 'Something waits for you.', url: null, tag: 'unfold' };

function noticeFrom(data) {
  const value = data && typeof data === 'object' ? data : {};
  const text = (entry, limit, otherwise) => typeof entry === 'string' && entry.trim() ? entry.slice(0, limit) : otherwise;
  let url = null;
  try { url = typeof value.url === 'string' && new URL(value.url, self.location.origin).origin === self.location.origin ? new URL(value.url, self.location.origin).href : null; } catch { url = null; }
  return { title: text(value.title, 120, fallback.title), body: text(value.body, 200, fallback.body), url, tag: text(value.tag, 80, fallback.tag), over: Array.isArray(value.over) ? value.over.filter(tag => typeof tag === 'string') : [] };
}

async function closeOver(tags) {
  if (!tags.length) return;
  for (const notice of await self.registration.getNotifications()) if (tags.includes(notice.tag)) notice.close();
}

async function openIn(client, url) {
  if (!('navigate' in client)) return false;
  try {
    await client.focus();
    return Boolean(await client.navigate(url));
  } catch { return false; }
}

async function keepShared(request) {
  const form = await request.formData();
  const words = ['title', 'text', 'url'].map(name => form.get(name)).filter(value => typeof value === 'string' && value.trim());
  const pictures = form.getAll('picture').filter(entry => typeof entry !== 'string' && sharedPictures.includes(entry.type) && entry.size <= sharedPictureLimit);
  await caches.delete(sharedCache);
  const cache = await caches.open(sharedCache);
  await cache.put('/share/note', Response.json({ at: Date.now(), text: [...new Set(words)].join('\n').slice(0, sharedTextLimit), pictures: pictures.length }));
  if (pictures[0]) await cache.put('/share/picture', new Response(pictures[0], { headers: { 'Content-Type': pictures[0].type } }));
}

const isShare = request => request.method === 'POST' && new URL(request.url).pathname === '/share';

function keepReadsOnTheNetwork(event) {
  if (typeof event?.addRoutes === 'function') event.waitUntil(event.addRoutes({ condition: { requestMethod: 'get' }, source: 'network' }));
}

self.addEventListener('install', event => { self.skipWaiting(); keepReadsOnTheNetwork(event); });
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', event => {
  if (!isShare(event.request)) return;
  event.respondWith(keepShared(event.request).catch(() => undefined).then(() => Response.redirect('/#shared', 303)));
});

self.addEventListener('push', event => {
  let data = null;
  try { data = event.data ? event.data.json() : null; } catch { data = null; }
  const notice = noticeFrom(data);
  event.waitUntil(Promise.all([
    self.registration.showNotification(notice.title, { body: notice.body, tag: notice.tag, icon: '/android-chrome-192x192.png', badge: '/favicon-32x32.png', data: { url: notice.url } }),
    closeOver(notice.over).catch(() => undefined),
  ]));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data?.url || new URL('/', self.location.origin).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = open.find(client => new URL(client.url).origin === self.location.origin);
    if (same && await openIn(same, url)) return;
    await self.clients.openWindow(url);
  })());
});
