import { button, callout } from './ui.js';

/** The media query of the phone layout, the width below which the sidebar becomes the bottom bar. */
export const phoneQuery = '(max-width: 719.98px)';

/** The moments the offer turns on: a Work Item needs you, a question or tool permission waits for you, a running agent goes off course, and a pull request is ready for review. */
export const offeredTriggers = Object.freeze(['needs_you', 'question', 'off_course', 'review']);

/** The moments only administrators are offered: agents stop starting or a connection breaks, and somebody is stuck and reported it. */
const administratorTriggers = Object.freeze(['platform', 'report']);

/** The moments offered to this person: the ones for everyone, and those for administrators that the server lists. */
export function momentsFor(triggers = []) {
  return [...offeredTriggers, ...administratorTriggers.filter(id => triggers.some(trigger => trigger.id === id))];
}

/** Whether this screen has the phone layout. */
export function phoneSized(scope = globalThis) {
  try { return Boolean(scope.matchMedia?.(phoneQuery).matches); } catch { return false; }
}

/**
 * How Now offers notifications on a phone, or null when it offers nothing: `push` turns Web Push on in place,
 * `settings` opens the Notifications page because this browser cannot subscribe here. Nothing is offered once the
 * person answered the offer, in the demo, while the `notifications.push` flag is off for them, once they chose any
 * channel, or when this browser already refused notifications.
 * @param {{ phone: boolean, answered: boolean, data: object|null, pushReady: boolean, permission?: string }} input
 * @returns {'push'|'settings'|null}
 */
export function pushOffer({ phone, answered, data, pushReady, permission }) {
  if (!phone || answered || !data?.enabled || data.demo) return null;
  if ((data.preferences?.channels ?? []).length) return null;
  const channels = data.channels ?? [];
  if (!channels.some(channel => channel.available)) return null;
  const push = channels.find(channel => channel.id === 'web-push');
  if (push?.available && push.publicKey && pushReady) return permission === 'denied' ? null : 'push';
  return 'settings';
}

const union = (list, extra) => [...new Set([...(list ?? []), ...extra])];

/** The preferences of a person who follows only their own reports: Web Push added to the chosen channels, and no other moment chosen for them. */
export function followingPreferences(preferences = {}) {
  return { channels: union(preferences.channels, ['web-push']), triggers: preferences.triggers ?? [], handedOff: preferences.handedOff !== false, reports: preferences.reports !== false, quietHours: preferences.quietHours ?? null };
}

/** The preferences after accepting the offer: Web Push added to the chosen channels and the offered moments to the chosen triggers. */
export function acceptedPreferences(preferences = {}, triggers = []) {
  return { ...followingPreferences(preferences), triggers: union(preferences.triggers, momentsFor(triggers)) };
}

/**
 * The moments the Notifications page shows ticked: the ones a person chose, or the offered ones while they chose
 * neither a channel nor a moment. Nothing is sent before they save a channel.
 */
export function proposedTriggers(preferences = {}, triggers = []) {
  const chosen = preferences.triggers ?? [];
  return chosen.length || (preferences.channels ?? []).length ? chosen : momentsFor(triggers);
}

/** The offer as Now shows it: what it sends, in plain words, a button that does it, and **Not now**. */
export function pushOfferMarkup(kind, { busy = false, administrator = false } = {}) {
  if (!kind) return '';
  const accept = kind === 'push'
    ? button({ label: 'Turn on', icon: 'bell', variant: 'primary', size: 'sm', action: 'now-push-accept', busy })
    : button({ label: 'Choose how', icon: 'bell', variant: 'primary', size: 'sm', action: 'now-push-settings' });
  const how = kind === 'push' ? 'Your phone asks you to allow it after you tap Turn on.' : 'This browser cannot get notices here; the Notifications page says how to get them on this phone.';
  return `<section class="now-push-offer" aria-label="Notifications on this phone">${callout({
    tone: 'accent', icon: 'bell', title: 'Get told on this phone when something waits for you',
    body: `<p>A notice when work needs you or asks you a question, when an agent goes off course, and when a pull request is ready for your review.${administrator ? ' As an administrator you also hear when agents stop starting, a connection breaks or somebody is stuck and reported it.' : ''} Tapping a notice opens the Work Item or session it is about. ${how} Change it any time under Settings › Notifications.</p>`,
    actions: [accept, button({ label: 'Not now', variant: 'ghost', size: 'sm', action: 'now-push-dismiss', disabled: busy })],
  })}</section>`;
}

/**
 * The offer to somebody who follows their own reports to be told about them, so they need not come back to look: `push`
 * turns it on in this browser, `settings` opens the Notifications page. Empty when there is nothing to offer. `refused`
 * says that this browser tried and could not.
 * @param {'push' | 'settings' | null} kind
 * @param {{ refused?: boolean }} [options]
 */
export function reportOfferMarkup(kind, { refused = false } = {}) {
  if (!kind) return '';
  const accept = kind === 'push'
    ? button({ label: 'Tell me here', icon: 'bell', size: 'sm', action: 'report-tell' })
    : button({ label: 'Choose how', icon: 'bell', size: 'sm', action: 'report-tell-settings' });
  const offer = refused ? 'This browser cannot get messages now. Another browser, your phone or a chat app may.' : 'Get a message when your report is answered or done, also when Unfold is closed.';
  return `<p class="report-tell"><span>${offer}</span>${accept}</p>`;
}
