import { button, callout } from './ui.js';

/** The media query of the phone layout, the width below which the sidebar becomes the bottom bar. */
export const phoneQuery = '(max-width: 719.98px)';

/** The moments the offer turns on: a Work Item needs you, a question or tool permission waits for you, a running agent goes off course, a pull request is ready for review, and work that nobody picked up waits longer than a day. */
export const offeredTriggers = Object.freeze(['needs_you', 'question', 'off_course', 'review', 'late_work']);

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
 * When Now offers notifications: on a `phone` at once, on a computer while an agent is `working`, because then there is
 * something to wait for, or while something is `waiting` for the person, because then nobody told them. Null otherwise.
 * @param {{ phone: boolean, working: boolean, waiting: boolean }} input
 * @returns {'phone'|'working'|'waiting'|null}
 */
export function offerMoment({ phone, working, waiting }) {
  if (phone) return 'phone';
  return working ? 'working' : waiting ? 'waiting' : null;
}

/**
 * How Unfold offers notifications, or null when it offers nothing: `push` turns Web Push on in place, `settings` opens
 * the Notifications page because this browser cannot subscribe here. Nothing is offered while it is not `due`, once the
 * person answered the offer, in the demo, once they chose any
 * channel, or when this browser already refused notifications.
 * @param {{ due: boolean, answered: boolean, data: object|null, pushReady: boolean, permission?: string }} input
 * @returns {'push'|'settings'|null}
 */
export function pushOffer({ due, answered, data, pushReady, permission }) {
  if (!due || answered || !data || data.demo) return null;
  if ((data.preferences?.channels ?? []).length) return null;
  const channels = data.channels ?? [];
  if (!channels.some(channel => channel.available)) return null;
  const push = channels.find(channel => channel.id === 'web-push');
  if (push?.available && push.publicKey && pushReady) return permission === 'denied' ? null : 'push';
  return 'settings';
}

/**
 * How somebody who waits for what they started hears that it is done: `told` when a channel they chose works and they
 * follow such work, `silent` when nothing sent to them arrives, `push` or `settings` for how they can turn it on, or
 * null when Unfold cannot offer it or they turned it off.
 * @param {{ data: object|null, pushReady: boolean, permission?: string }} input
 * @returns {'told'|'silent'|'push'|'settings'|null}
 */
export function doneOffer({ data, pushReady, permission }) {
  const { channels = [], handedOff } = data?.preferences ?? {};
  if (channels.length) return data.demo || handedOff === false ? null : data.silence?.all ? 'silent' : 'told';
  return pushOffer({ due: true, answered: false, data, pushReady, permission });
}

const union = (list, extra) => [...new Set([...(list ?? []), ...extra])];

/** The preferences of a person who follows only what is their own, such as a report or a prototype a model reads: Web Push added to the chosen channels, and no other moment chosen for them. */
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

const onComputer = {
  label: 'Notifications in this browser', title: 'Get told when it is your turn',
  when: 'A notice tells you when an agent needs you, asks something, goes off course or has a pull request for you to review, also with this tab closed.', open: '',
  push: 'Your browser asks you to allow it first.', settings: 'This browser cannot get notices; Choose how shows the other ways.',
  accepted: 'Turned on. The first notice is on its way. If you see none, your computer holds back notices from this browser.',
  refused: 'Your browser did not allow notifications. You can turn them on later under Settings › Notifications.',
};

/** What the offer says at each moment, and what Now says once the person or the browser answered it. */
export const offerWords = Object.freeze({
  phone: {
    label: 'Notifications on this phone', title: 'Get told on this phone when something waits for you',
    when: 'When work needs you or asks you a question, when an agent goes off course, and when a pull request is ready for your review.', open: ' Tap a notice to open it.',
    push: 'Your phone asks you to allow it after you tap Turn on.', settings: 'This browser cannot get notices yet; Choose how shows what this phone needs.',
    accepted: 'Turned on. The first notice is on its way to this phone.',
    refused: 'Your phone did not allow notifications. You can turn them on later under Settings › Notifications.',
  },
  working: { ...onComputer, title: 'You need not wait here: get told when it is your turn' },
  waiting: onComputer,
});

/** The offer as Now shows it: what it sends, in plain words, a button that does it, and **Not now**. */
export function pushOfferMarkup(kind, { moment = 'phone', busy = false, administrator = false } = {}) {
  if (!kind) return '';
  const words = offerWords[moment];
  const accept = kind === 'push'
    ? button({ label: 'Turn on', icon: 'bell', variant: 'primary', size: 'sm', action: 'now-push-accept', busy })
    : button({ label: 'Choose how', icon: 'bell', variant: 'primary', size: 'sm', action: 'now-push-settings' });
  return `<section class="now-push-offer" aria-label="${words.label}">${callout({
    tone: 'accent', icon: 'bell', title: words.title,
    body: `<p>${words.when}${administrator ? ' As an administrator you also hear when agents stop starting, a connection breaks or somebody is stuck and reported it.' : ''}${words.open} ${words[kind]}</p>`,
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
