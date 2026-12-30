import { onForget } from './state.js';
import { api } from './api.js';
import { followingPreferences } from './push-offer.js';

/** Where the signed-in person's notifications are read and saved. */
export const noticesPath = '/api/me/notifications';

/** The person's notifications as Settings last read or saved them: `data` is null until they open that page. */
export const ownNotices = { data: null, error: null, busy: '' };
onForget(() => Object.assign(ownNotices, { data: null, error: null, busy: '' }));

/** Whether this browser can subscribe to Web Push. */
export function pushSupported(scope = globalThis) {
  return Boolean(scope.navigator?.serviceWorker && scope.PushManager && scope.Notification);
}

function applicationServerKey(publicKey) {
  const base64 = String(publicKey).replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

const sameKey = (held, key) => !held || (held.byteLength === key.byteLength && new Uint8Array(held).every((byte, index) => byte === key[index]));

/**
 * Asks the browser for permission, which it shows only after the tap that called this, subscribes it through the
 * service worker and registers the subscription. A subscription made with an earlier key of this server receives
 * nothing any more, so it is replaced. Returns the Notifications view, or null when the browser refused.
 */
export async function subscribeBrowser(publicKey) {
  if (await Notification.requestPermission() !== 'granted') return null;
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const key = applicationServerKey(publicKey);
  const held = await registration.pushManager.getSubscription();
  const current = held && !sameKey(held.options?.applicationServerKey, key) ? (await held.unsubscribe(), null) : held;
  const subscription = current ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  return api(`${noticesPath}/channels/web-push/subscriptions`, { method: 'POST', body: JSON.stringify(subscription.toJSON()) });
}

/**
 * Turns messages on in this browser for what the person started or reported themselves, with no other moment chosen for
 * them. Takes the Notifications view that offered it and returns the new one, or null when this browser cannot get messages.
 */
export async function followHere({ channels }) {
  const subscribed = await subscribeBrowser(channels.find(channel => channel.id === 'web-push').publicKey).catch(problem => { if (problem instanceof DOMException) return null; throw problem; });
  return subscribed && api(noticesPath, { method: 'PUT', body: JSON.stringify(followingPreferences(subscribed.preferences)) });
}
