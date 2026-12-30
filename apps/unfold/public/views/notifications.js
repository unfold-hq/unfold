import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, notify } from '../core/dom.js';
import { badge, button, callout, card, cluster, columns, copyLine, field, fieldset, form, note, openRow, row, rows, stack, timeAt, toggle } from '../components/index.js';
import { failureOf } from '../core/failure.js';
import { followingPreferences, proposedTriggers } from '../core/push-offer.js';
import { confirmAction } from './dialogs.js';
import { administers, notReadYet, renderSettings } from './settings-page.js';
import { administrator } from '../core/administrators.js';
import { ownSilenceMarkup, silenceFrom } from '../core/silent-notices.js';
import { whyNotSent } from '../core/notice-trouble.js';
import { awayCard, dayInWords } from '../core/away.js';
import { plural } from '../core/format.js';

const view = { data: null, error: null, busy: '' };
onForget(() => Object.assign(view, { data: null, error: null, busy: '' }));

const path = '/api/me/notifications';
const testSettlesMs = 6000;
const stateWords = { pending: ['Waiting', 'attention'], delivered: ['Sent', 'success'], dead: ['Gave up', 'danger'], dropped: ['Not sent', 'neutral'] };
const reasonWords = { moved_on: 'Handled before it was sent', not_chosen: 'You turned it off', channel_off: 'This channel was off for you', too_old: 'Waited more than 24 hours', away: 'You were away' };
const triggerHints = { report: 'at once when it stops them, otherwise at most one notice a day. Only administrators are told, never about their own report' };
const channelHelp = {
  ntfy: 'Install the ntfy app on your phone and open this page there. On Android, Open in the ntfy app subscribes you. On iPhone, add the server and the topic in the app. Anyone who knows the topic can read it, so keep it to yourself; get a new one if it leaked.',
  'web-push': 'Notices arrive in this browser even when Unfold is closed. On iPhone and iPad, add Unfold to the Home Screen first.',
  slack: 'Notices arrive as direct messages from the Unfold app. Give the email address of your Slack account; Slack then asks you there to confirm the link.',
};

/** Whether this browser can subscribe to Web Push. */
export function pushSupported(scope = globalThis) {
  return Boolean(scope.navigator?.serviceWorker && scope.PushManager && scope.Notification);
}

/** The application server key of `PushManager.subscribe` from a base64url VAPID public key. */
export function applicationServerKey(publicKey) {
  const base64 = String(publicKey).replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

const sameKey = (held, key) => !held || (held.byteLength === key.byteLength && new Uint8Array(held).every((byte, index) => byte === key[index]));

/** The preferences once this browser is subscribed: Web Push on, with the proposed moments for a person who chose nothing yet. */
export function subscribedPreferences({ preferences, triggers }) {
  return { ...preferences, handedOff: preferences.handedOff !== false, channels: [...new Set([...preferences.channels, 'web-push'])], triggers: proposedTriggers(preferences, triggers) };
}

/** The link that opens the ntfy Android app on a topic and subscribes it there, or null for an address that is no http(s) topic. */
export function ntfyAppLink(subscribeUrl) {
  let topic;
  try { topic = new URL(subscribeUrl); } catch { return null; }
  if (!['http:', 'https:'].includes(topic.protocol)) return null;
  return `ntfy://${topic.host}${topic.pathname}?display=Unfold${topic.protocol === 'http:' ? '&secure=false' : ''}`;
}

/** The preferences body a submitted Notifications form stands for. */
export function preferencesFrom(data, channelIds, triggerIds) {
  const quiet = data.quiet === 'on' && data.quietStart && data.quietEnd;
  return {
    channels: channelIds.filter(id => data[`channel.${id}`] === 'on'),
    triggers: triggerIds.filter(id => data[`trigger.${id}`] === 'on'),
    handedOff: data.handedOff === 'on',
    reports: data.reports === 'on',
    quietHours: quiet ? { start: data.quietStart, end: data.quietEnd, timeZone: data.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone } : null,
  };
}

const check = (name, label, checked, hint = '', disabled = false) => toggle({ id: `notify-${name.replaceAll('.', '-')}`, name, label, hint, checked, disabled, kind: 'checkbox' });
const paragraph = text => `<p>${escape(text)}</p>`;

function ntfySetup(channel) {
  if (!channel.topic) return paragraph('Turn ntfy on above and save to get your topic.');
  const app = ntfyAppLink(channel.subscribeUrl);
  return stack([
    columns([copyLine({ label: 'Server', text: channel.server }), copyLine({ label: 'Topic', text: channel.topic })], { min: 'sm' }),
    cluster([
      app ? button({ label: 'Open in the ntfy app', size: 'sm', href: app, opensApp: true }) : '',
      button({ label: 'Open in the browser', size: 'sm', href: channel.subscribeUrl, external: true }),
      button({ label: 'Get a new topic', size: 'sm', variant: 'ghost', action: 'notify-ntfy-topic' }),
    ]),
  ]);
}

function pushSetup({ subscriptions = [] }) {
  const browsers = rows(subscriptions.map(entry => row({ title: entry.host, meta: `since ${timeAt(entry.createdAt)}`, controls: button({ label: 'Remove', size: 'sm', variant: 'danger-ghost', action: 'notify-push-remove', data: { id: entry.id }, ariaLabel: `Remove the subscription on ${entry.host}` }) })), { empty: 'No browser subscribed yet.', label: 'Subscribed browsers' });
  const add = pushSupported() ? button({ label: 'Subscribe this browser', size: 'sm', icon: 'bell', action: 'notify-push-subscribe', busy: view.busy === 'subscribe' }) : paragraph('This browser cannot receive Web Push.');
  return stack([browsers, cluster([add])]);
}

function slackSetup(channel) {
  const answers = channel.permissionAnswers ? paragraph('You can review and answer tool prompts of your own sessions from Slack.') : '';
  if (channel.linked) return stack([`<p>Linked to Slack member <span class="mono">${escape(channel.linked.slackUserId)}</span> since ${timeAt(channel.linked.linkedAt)}.</p>`, answers, cluster([button({ label: 'Unlink', size: 'sm', variant: 'danger-ghost', action: 'notify-slack-unlink' })])]);
  const pending = channel.pending ? callout({ tone: 'attention', title: 'Confirm the link in Slack', body: `<p>Before ${timeAt(channel.pending.expiresAt)}.</p>` }) : '';
  const ask = form({ name: 'notify-slack-link', fields: field({ id: 'notify-slack-email', name: 'email', label: 'Slack email address', type: 'email', autocomplete: 'email', required: true, width: 'md' }), actions: button({ type: 'submit', label: 'Link Slack', size: 'sm' }) });
  return stack([pending, answers, ask]);
}

const channelSetup = { ntfy: ntfySetup, 'web-push': pushSetup, slack: slackSetup };

function channelStanding(channel) {
  if (channel.id === 'ntfy') return channel.topic ? 'Your topic is ready' : 'No topic yet';
  if (channel.id === 'web-push') return channel.subscriptions?.length ? plural(channel.subscriptions.length, 'browser') : 'No browser subscribed yet';
  if (channel.id === 'slack') return channel.linked ? 'Linked' : channel.pending ? 'Waits for you in Slack' : 'Not linked';
  return '';
}

function channelRow(channel) {
  if (!channel.available) return row({ title: channel.label, text: `Not configured on this server.${channel.missing ? ` ${channel.missing}` : ''}` });
  const setup = channelSetup[channel.id];
  if (!setup) return row({ title: channel.label });
  return openRow({ id: `notify-channel-${channel.id}`, title: channel.label, text: channelStanding(channel), body: stack([paragraph(channelHelp[channel.id]), setup(channel)]) });
}

const privacy = 'A notice names the Work Item’s number, title and Team, the title of a report, the name of a prototype, or the Team or connection that stopped, and links to it. It never carries a price, spend, note, answer or question text.';

function choicesForm(data) {
  const chosen = data.preferences;
  const moments = proposedTriggers(chosen, data.triggers);
  const quiet = chosen.quietHours;
  const zone = quiet?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return form({ name: 'notify-preferences', fields: [
    fieldset({ id: 'notify-to', legend: 'Send to', body: data.channels.map(channel => check(`channel.${channel.id}`, channel.label, chosen.channels.includes(channel.id), channel.available ? '' : 'Not configured', !channel.available)) }),
    fieldset({ id: 'notify-when', legend: 'Tell me about the work of my Teams', hint: 'Everyone in a Team who ticks a moment is told.', body: data.triggers.map(trigger => check(`trigger.${trigger.id}`, trigger.label, moments.includes(trigger.id), triggerHints[trigger.id])) }),
    fieldset({ id: 'notify-own', legend: 'Tell me about my own', body: [
      check('handedOff', 'Work I started or handed off', chosen.handedOff !== false, 'When it starts needing you, its pull request is ready, agents can start in your project, or a model has read a prototype for you or written its stories. This covers work from Unfold, your editor and Claude or ChatGPT, not a task you assign in the tracker itself.'),
      check('reports', 'What I reported', chosen.reports !== false, 'When somebody answers or closes it, and when the work on it is over so you can check whether it is there.'),
    ] }),
    fieldset({ id: 'notify-quiet-hours', legend: 'Quiet hours', body: [
      check('quiet', 'Hold notices during quiet hours, then send what still waits', Boolean(quiet)),
      columns([
        field({ id: 'notify-quiet-start', name: 'quietStart', label: 'From', type: 'time', value: quiet?.start ?? '22:00' }),
        field({ id: 'notify-quiet-end', name: 'quietEnd', label: 'Until', type: 'time', value: quiet?.end ?? '07:00' }),
        field({ id: 'notify-zone', name: 'timeZone', label: 'Time zone', autocomplete: 'off', value: zone }),
      ], { min: 'sm' }),
    ] }),
  ],
  actions: [button({ type: 'submit', label: 'Save', variant: 'primary' }), button({ label: 'Send a test notice', action: 'notify-test' }), button({ label: 'Turn everything off', variant: 'danger-ghost', action: 'notify-forget' })] });
}

const sentence = words => `${words[0].toUpperCase()}${words.slice(1)}`;
const reason = code => reasonWords[code] ? escape(reasonWords[code]) : `${escape(sentence(whyNotSent(code)))} <span class="mono">${escape(code)}</span>`;

function noticeRow(entry) {
  const [label, tone] = stateWords[entry.state] ?? [entry.state, 'neutral'];
  const due = entry.state === 'pending' && entry.nextAt ? `until ${timeAt(entry.nextAt)}` : '';
  return row({ title: entry.body || entry.title, href: entry.route ? `#${entry.route}` : undefined, text: entry.body ? entry.title : '', badge: badge({ label, tone, size: 'sm' }), meta: [escape(entry.channel), timeAt(entry.createdAt), entry.lastError && reason(entry.lastError), due].filter(Boolean) });
}

/** The person's last notices: which Work Item each was about, and whether it arrived, still waits or was not sent. */
export function recentNotices(notices) {
  return rows(notices.map(noticeRow), { label: 'Recent notices', empty: 'Nothing sent yet. Notices you were sent show here, with whether they arrived.' });
}

const silenceMarkup = data => ownSilenceMarkup(data.silence, { partly: true, actions: false, repairs: administers() });

function standing(data) {
  if (data.demo) return callout({ title: 'The demo saves your choices but sends nothing' });
  if (data.readsNoTeam) return callout({ tone: 'attention', title: 'You are in no Team yet, so you get no notices about work', body: `<p>Notices about work go to the people in its Team. Ask ${escape(administrator())} to add you to one. What you choose here is kept and starts working then.</p>` });
  return '';
}

function pageParts(data) {
  return [
    standing(data),
    `<div class="settings-notice" id="notify-silence">${silenceMarkup(data)}</div>`,
    card({ id: 'notify', title: 'What tells you', subtitle: 'Nothing is sent until you choose a channel. Then the moments you tick below tell you, and so does work you handed off and what you reported, unless you turn that off.', body: choicesForm(data) }),
    card({ id: 'notify-channels', title: 'Channels', subtitle: 'How each one reaches you.', flush: true, body: rows(data.channels.map(channelRow)) }),
    data.preferences.channels.length ? awayCard({ away: data.preferences.away, cover: data.cover }) : '',
    card({ id: 'notify-recent', title: 'Recent', flush: true, body: `<div id="notify-recent-list">${recentNotices(data.recent)}</div>` }),
    note({ icon: 'lock', text: privacy }),
  ];
}

function render() {
  const parts = view.data ? pageParts(view.data) : notReadYet({ error: view.error, title: 'Could not read your notifications', retry: 'notify-retry' });
  renderSettings(parts, { title: 'Notifications', subtitle: 'Be told when something waits for you, without Unfold open.' });
}

async function load() {
  view.error = null;
  try { view.data = await api(path); } catch (error) { if (error.status !== 401) view.error = failureOf(error); view.data = null; }
  if (state.view === 'notifications' && state.bootstrap) render();
}

/** Shows how the test notice fared, without touching the choices a person may be changing meanwhile. */
async function showArrival() {
  if (state.view !== 'notifications' || !view.data) return;
  const { silence, recent } = await api(path);
  const [callout, list] = ['notify-silence', 'notify-recent-list'].map(id => document.getElementById(id));
  if (state.view !== 'notifications' || !callout || !list) return;
  view.data = { ...view.data, silence, recent };
  callout.innerHTML = silenceMarkup(view.data);
  list.innerHTML = recentNotices(recent);
}

/** The person's notifications as this page last read or saved them, or null when they never opened it. */
export const savedNotices = () => view.data;

const show = data => { view.data = data; state.silence = { ...state.silence ?? silenceFrom(null), away: data.preferences?.away?.until ?? null }; if (state.view === 'notifications' && state.bootstrap) render(); };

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
  return api(`${path}/channels/web-push/subscriptions`, { method: 'POST', body: JSON.stringify(subscription.toJSON()) });
}

/**
 * Turns messages on in this browser for what the person started or reported themselves, with no other moment chosen for
 * them. Takes the Notifications view that offered it and returns the new one, or null when this browser cannot get messages.
 */
export async function followHere({ channels }) {
  const subscribed = await subscribeBrowser(channels.find(channel => channel.id === 'web-push').publicKey).catch(problem => { if (problem instanceof DOMException) return null; throw problem; });
  return subscribed && api(path, { method: 'PUT', body: JSON.stringify(followingPreferences(subscribed.preferences)) });
}

async function subscribe() {
  const push = view.data?.channels.find(channel => channel.id === 'web-push');
  if (!push?.publicKey) return;
  view.busy = 'subscribe'; render();
  try {
    const data = await subscribeBrowser(push.publicKey);
    if (!data) { notify('The browser did not allow notifications.', true); return; }
    show(data.preferences.channels.includes('web-push') ? data : await api(path, { method: 'PUT', body: JSON.stringify(subscribedPreferences(data)) }));
    notify('This browser is subscribed. Send a test notice to see one.');
  } finally { view.busy = ''; render(); }
}

async function removeSubscription(button) {
  const registration = await navigator.serviceWorker?.getRegistration('/sw.js').catch(() => undefined);
  const current = await registration?.pushManager.getSubscription().catch(() => null);
  const data = await api(`${path}/channels/web-push/subscriptions/${encodeURIComponent(button.dataset.id)}`, { method: 'DELETE' });
  const left = data.channels.find(channel => channel.id === 'web-push')?.subscriptions ?? [];
  if (current && !left.some(entry => current.endpoint.includes(entry.host))) await current.unsubscribe().catch(() => undefined);
  show(data);
  notify('The subscription is removed.');
}

/** The Notifications page (`#settings/notifications`): channels, moments and quiet hours, and Web Push subscribe and unsubscribe. */
export default {
  id: 'notifications',
  match: hash => hash === 'settings/notifications' ? {} : null,
  load,
  render,
  actions: {
    'notify-push-subscribe': subscribe,
    'notify-push-remove': removeSubscription,
    'notify-ntfy-topic': async () => { show(await api(`${path}/channels/ntfy/topic`, { method: 'POST', body: '{}' })); notify('Subscribe to the new topic in the ntfy app.'); },
    'notify-test': async () => { const answer = await api(`${path}/test`, { method: 'POST', body: '{}' }); notify(answer.demo ? 'The demo sends no notifications.' : answer.queued ? 'A test notice is on its way.' : 'No channel to send to: choose one and save first.'); await load(); if (answer.queued) setTimeout(() => { showArrival().catch(() => undefined); }, testSettlesMs); },
    'notify-slack-unlink': async () => { show(await api(`${path}/channels/slack/link`, { method: 'DELETE' })); notify('Slack is unlinked.'); },
    'notify-away-end': async () => { show(await api(`${path}/away`, { method: 'DELETE' })); notify('Welcome back. You get your notices again.'); },
    'notify-retry': () => { view.error = null; render(); return load(); },
    'notify-forget': () => confirmAction('Turn every notification off?', 'Unfold deletes your choices, your ntfy topic, the browsers you subscribed and your Slack link. Nothing is sent until you set them up again.', 'Turn everything off', async () => { show(await api(path, { method: 'DELETE' })); notify('Notifications are off and your choices are forgotten.'); }, { tone: 'danger', dismiss: 'Keep my notifications' }),
  },
  forms: {
    'notify-slack-link': async data => { show(await api(`${path}/channels/slack/link`, { method: 'POST', body: JSON.stringify({ email: data.email }) })); notify('Slack sent you a message: confirm the link there.'); },
    'notify-away': async data => {
      const saved = await api(`${path}/away`, { method: 'PUT', body: JSON.stringify({ until: data.until, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
      show(saved);
      notify(`Your notices wait until ${dayInWords(saved.preferences.away.until)}.`);
    },
    'notify-preferences': async data => {
      const body = preferencesFrom(data, view.data.channels.map(channel => channel.id), view.data.triggers.map(trigger => trigger.id));
      show(await api(path, { method: 'PUT', body: JSON.stringify(body) }));
      notify('Your notification choices are saved.');
    },
  },
};
