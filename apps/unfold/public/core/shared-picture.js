const cacheName = 'unfold-shared';
const openWithinMs = 3_600_000;

/**
 * What a person sent to Unfold with the share sheet of their phone.
 * @typedef {object} Shared
 * @property {string} text The words, title and link that came with it.
 * @property {Blob | null} picture The first picture.
 * @property {number} pictures How many pictures came.
 */

/**
 * Takes what `sw.js` kept from the share sheet and removes it from this browser. Null when nothing came, or when it
 * waited longer than an hour.
 * @returns {Promise<Shared | null>}
 */
export async function takeShared(scope = globalThis, now = Date.now()) {
  if (!scope.caches || !await scope.caches.has(cacheName)) return null;
  const cache = await scope.caches.open(cacheName);
  const [note, picture] = await Promise.all([cache.match('/share/note'), cache.match('/share/picture')]);
  const { at, text, pictures } = note ? await note.json() : { at: 0, text: '', pictures: 0 };
  const shared = now - at <= openWithinMs ? { text, picture: picture ? await picture.blob() : null, pictures } : null;
  await scope.caches.delete(cacheName);
  return shared;
}

/**
 * Registers `sw.js` where Unfold is installed, so that the share sheet can hand it a picture. A browser tab stays
 * without a service worker until the person turns on Web Push.
 */
export function receiveShares(scope = globalThis) {
  const register = () => scope.navigator.serviceWorker?.register('/sw.js').catch(() => undefined);
  if (scope.matchMedia('(display-mode: standalone)').matches) void register();
  scope.addEventListener('appinstalled', () => void register());
}
