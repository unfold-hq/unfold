import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, renderHtml, notify } from '../core/dom.js';
import { badge, button, callout, emptyState, skeleton, table, timeAt } from '../core/ui.js';
import { failureCallout, failureOf } from '../core/failure.js';
import { proposedTriggers } from '../core/push-offer.js';
import { shell } from '../shell.js';
import { confirmAction } from './dialogs.js';
import { administrator } from '../core/administrators.js';
import { ownSilenceMarkup, silenceFrom } from '../core/silent-notices.js';
import { whyNotSent } from '../core/notice-trouble.js';
import { awayCard, dayInWords } from '../core/away.js';

const view = { data: null, error: null, busy: '' };
onForget(() => Object.assign(view, { data: null, error: null, busy: '' }));

const path = '/api/me/notifications';
const testSettlesMs = 6000;
const stateWords = { pending: ['Waiting', 'attention'], delivered: ['Sent', 'success'], dead: ['Gave up', 'danger'], dropped: ['Not sent', 'neutral'] };
const reasonWords = { moved_on: 'Handled before it was sent', not_chosen: 'You turned it off', channel_off: 'This channel was off for you', too_old: 'Waited more than 24 hours', away: 'You were away' };
const triggerHints = { report: 'at once when it stops them, otherwise at most one notice a day. Only administrators are told, never about their own report' };
const channelHelp = {
  ntfy: 'Install the ntfy app on your phone and open this page there. On Android, Open in the ntfy app subscribes you. On iPhone, add the server and the topic below in the app. Anyone who knows the topic can read it, so keep it to yourself; get a new one if it leaked.',
  'web-push': 'Notices arrive in this browser even when Unfold is closed. On iPhone and iPad, add Unfold to the Home Screen first.',
  slack: 'Notices arrive as direct messages from the Unfold app. Give the email address of your Slack account; Slack then asks you there to confirm the link.',
  teams: 'In Teams, open Workflows, create one from the template "Send webhook alerts to a chat" or "… to a channel", copy its webhook URL and paste it here. Everyone who can read that chat or channel sees your notices.',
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

const check = (name, label, checked, hint = '', disabled = false) => `<label class="flag-check"><input type="checkbox" name="${escape(name)}"${checked ? ' checked' : ''}${disabled ? ' disabled' : ''}><span>${escape(label)}${hint ? ` <span class="meta">${escape(hint)}</span>` : ''}</span></label>`;

const ntfyActions = channel => {
  const app = ntfyAppLink(channel.subscribeUrl);
  return `<div class="flag-actions">${app ? `<a class="button secondary sm" href="${escape(app)}">Open in the ntfy app</a>` : ''}${button({ label: 'Open in the browser', size: 'sm', href: channel.subscribeUrl, external: true })}${button({ label: 'Copy topic', icon: 'copy', size: 'sm', action: 'notify-ntfy-copy', data: { topic: channel.topic } })}${button({ label: 'Get a new topic', size: 'sm', variant: 'ghost', action: 'notify-ntfy-topic' })}</div>`;
};

function channelBlock(channel) {
  if (!channel.available) return `<p class="meta">${escape(channel.label)}: not configured on this server.${channel.missing ? ` ${escape(channel.missing)}` : ''}</p>`;
  if (channel.id === 'ntfy') {
    const rows = channel.topic ? `<p class="meta">Server <span class="mono">${escape(channel.server)}</span> · topic <span class="mono">${escape(channel.topic)}</span></p>${ntfyActions(channel)}` : '<p class="meta">Turn ntfy on and save to get your topic.</p>';
    return `<div class="settings-row"><div class="settings-row-text"><p class="settings-row-label">ntfy</p><p class="settings-row-hint">${escape(channelHelp.ntfy)}</p>${rows}</div></div>`;
  }
  if (channel.id === 'web-push') {
    const subscriptions = channel.subscriptions ?? [];
    const list = subscriptions.length ? `<ul class="sessions-list">${subscriptions.map(entry => `<li><span class="mono">${escape(entry.host)}</span> · since ${timeAt(entry.createdAt)} ${button({ label: 'Remove', size: 'sm', variant: 'danger-ghost', action: 'notify-push-remove', data: { id: entry.id }, ariaLabel: `Remove the subscription on ${entry.host}` })}</li>`).join('')}</ul>` : '<p class="meta">No browser subscribed yet.</p>';
    const add = pushSupported() ? `<div class="flag-actions">${button({ label: 'Subscribe this browser', size: 'sm', icon: 'bell', action: 'notify-push-subscribe', busy: view.busy === 'subscribe' })}</div>` : '<p class="meta">This browser cannot receive Web Push.</p>';
    return `<div class="settings-row"><div class="settings-row-text"><p class="settings-row-label">Web Push</p><p class="settings-row-hint">${escape(channelHelp['web-push'])}</p>${list}${add}</div></div>`;
  }
  if (channel.id === 'slack') {
    const linked = channel.linked ? `<p class="meta">Linked to Slack member <span class="mono">${escape(channel.linked.slackUserId)}</span> since ${timeAt(channel.linked.linkedAt)}</p>${button({ label: 'Unlink', size: 'sm', variant: 'danger-ghost', action: 'notify-slack-unlink' })}` : '';
    const pending = channel.pending ? `<p class="meta">Confirm the link in Slack before ${timeAt(channel.pending.expiresAt)}.</p>` : '';
    const ask = channel.linked ? '' : `<form data-form="notify-slack-link" class="flag-rule-grid"><div class="field"><label class="field-label" for="notify-slack-email">Slack email address</label><input id="notify-slack-email" name="email" type="email" autocomplete="email" required></div>${button({ type: 'submit', label: 'Link Slack', size: 'sm' })}</form>`;
    const answers = channel.permissionAnswers ? '<p class="meta">You can review and answer tool prompts of your own sessions from Slack.</p>' : '';
    return `<div class="settings-row"><div class="settings-row-text"><p class="settings-row-label">Slack</p><p class="settings-row-hint">${escape(channelHelp.slack)}</p>${linked}${pending}${answers}${ask}</div></div>`;
  }
  if (channel.id === 'teams') {
    const hooks = channel.webhooks ?? [];
    const list = hooks.length ? `<ul class="sessions-list">${hooks.map(entry => `<li><span class="mono">${escape(entry.host)}</span>${entry.label ? ` · ${escape(entry.label)}` : ''} · since ${timeAt(entry.createdAt)} ${button({ label: 'Remove', size: 'sm', variant: 'danger-ghost', action: 'notify-teams-remove', data: { id: entry.id, label: entry.label || entry.host }, ariaLabel: `Remove the workflow ${entry.label || entry.host}` })}</li>`).join('')}</ul>` : '<p class="meta">No workflow added yet.</p>';
    const add = `<form data-form="notify-teams-add" class="flag-rule-grid"><div class="field"><label class="field-label" for="notify-teams-url">Workflow webhook URL</label><input id="notify-teams-url" name="url" type="url" autocomplete="off" required></div><div class="field"><label class="field-label" for="notify-teams-label">Name</label><input id="notify-teams-label" name="label" type="text" maxlength="60" autocomplete="off"></div>${button({ type: 'submit', label: 'Add workflow', size: 'sm' })}</form>`;
    return `<div class="settings-row"><div class="settings-row-text"><p class="settings-row-label">Microsoft Teams</p><p class="settings-row-hint">${escape(channelHelp.teams)}</p>${list}${add}</div></div>`;
  }
  return `<p class="meta">${escape(channel.label)}</p>`;
}

function form(data) {
  const chosen = data.preferences;
  const moments = proposedTriggers(chosen, data.triggers);
  const zone = chosen.quietHours?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const channels = data.channels.map(channel => check(`channel.${channel.id}`, channel.label, chosen.channels.includes(channel.id), channel.available ? '' : 'not configured', !channel.available)).join('');
  const triggers = data.triggers.map(trigger => check(`trigger.${trigger.id}`, trigger.label, moments.includes(trigger.id), triggerHints[trigger.id])).join('') + check('handedOff', 'Notify me about work I started or handed off', chosen.handedOff !== false, 'when it starts needing you, its pull request is ready, or agents can start in your project. This covers work from Unfold, your editor and Claude or ChatGPT, also what they start for you, not a task you assign in the tracker itself: the moments above tell you about those') + check('reports', 'Notify me about what I reported', chosen.reports !== false, 'when somebody answers or closes it, and when the work on it is over so you can check whether it is there');
  const quiet = chosen.quietHours;
  return `<form data-form="notify-preferences" class="settings-rows">
<fieldset><legend class="settings-row-label">Send to</legend>${channels}</fieldset>
<fieldset><legend class="settings-row-label">Tell me when</legend><p class="meta">For all work of your Teams. Everyone in a Team who ticks a moment is told.</p>${triggers}</fieldset>
<fieldset><legend class="settings-row-label">Quiet hours</legend>${check('quiet', 'Hold notices during quiet hours, then send what still waits', Boolean(quiet))}
<div class="flag-rule-grid"><div class="field"><label class="field-label" for="notify-quiet-start">From</label><input id="notify-quiet-start" name="quietStart" type="time" value="${escape(quiet?.start ?? '22:00')}"></div><div class="field"><label class="field-label" for="notify-quiet-end">Until</label><input id="notify-quiet-end" name="quietEnd" type="time" value="${escape(quiet?.end ?? '07:00')}"></div><div class="field"><label class="field-label" for="notify-zone">Time zone</label><input id="notify-zone" name="timeZone" type="text" autocomplete="off" value="${escape(zone)}"></div></div></fieldset>
<p class="meta">A notice names the Work Item's number, title and Team, the title of a report, or the Team or connection that stopped, and links to it. It never carries a price, spend, note, answer or question text.</p>
<div class="flag-actions">${button({ type: 'submit', label: 'Save', variant: 'primary', size: 'sm' })}${button({ label: 'Send a test notice', size: 'sm', action: 'notify-test' })}${button({ label: 'Turn everything off', size: 'sm', variant: 'danger-ghost', action: 'notify-forget' })}</div>
</form>`;
}

const sentence = words => `${words[0].toUpperCase()}${words.slice(1)}`;
const reason = code => reasonWords[code] ? `<span class="meta">${escape(reasonWords[code])}</span>` : `<span class="meta">${escape(sentence(whyNotSent(code)))} <span class="mono">${escape(code)}</span></span>`;
const noticeCell = entry => `${escape(entry.title)}${entry.body ? `<br>${entry.route ? `<a class="meta" href="#${escape(entry.route)}">${escape(entry.body)}</a>` : `<span class="meta">${escape(entry.body)}</span>`}` : ''}`;

/** The person's last notices: which Work Item each was about, and whether it arrived, still waits or was not sent. */
export function recentNotices(notices) {
  if (!notices.length) return emptyState({ icon: 'bell', title: 'Nothing sent yet', body: 'Notices you were sent show here, with whether they arrived.', compact: true });
  const columns = [{ key: 'when', label: 'When' }, { key: 'notice', label: 'Notice' }, { key: 'channel', label: 'Channel' }, { key: 'state', label: 'State' }];
  return table({ caption: 'Recent notices', compact: true, columns, rows: notices.map(entry => {
    const [label, tone] = stateWords[entry.state] ?? [entry.state, 'neutral'];
    const due = entry.state === 'pending' && entry.nextAt ? ` <span class="meta">until ${timeAt(entry.nextAt)}</span>` : '';
    return { when: timeAt(entry.createdAt), notice: noticeCell(entry), channel: escape(entry.channel), state: `${badge({ label, tone, size: 'sm' })}${due}${entry.lastError ? ` ${reason(entry.lastError)}` : ''}` };
  }) });
}

const silenceMarkup = data => ownSilenceMarkup(data.silence, { partly: true, actions: false, repairs: state.bootstrap?.user?.role === 'admin' });

function render() {
  const data = view.data;
  let content;
  if (view.error && !data) content = failureCallout({ title: 'Could not read your notifications', failure: view.error, action: 'notify-retry' });
  else if (!data) content = `<section class="card settings-card" aria-busy="true">${skeleton({ rows: 3 })}</section>`;
  else if (!data.enabled) content = `<section class="card settings-card">${emptyState({ icon: 'bell', title: 'Notifications are off for you', body: 'An administrator turned them off with the notifications.push flag. Ask them to turn it on for you.', compact: true })}</section>`;
  else {
    const demo = data.demo ? callout({ tone: 'neutral', title: 'This is the demo', body: '<p>The demo saves your choices but sends no notifications.</p>' }) : '';
    const noTeam = data.readsNoTeam ? callout({ tone: 'attention', title: 'You are in no Team yet, so you get no notices about work', body: `<p>Notices about work go to the people in its Team. Ask ${escape(administrator())} to add you to one. What you choose here is kept and starts working then.</p>` }) : '';
    content = `${demo}${noTeam}<div class="settings-notice" id="notify-silence">${silenceMarkup(data)}</div><section class="card settings-card" aria-labelledby="notify-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="notify-title">What tells you</h2><p class="card-subtitle">Nothing is sent until you choose a channel. Then the moments you tick below tell you, and so does work you handed off and what you reported, unless you turn that off.</p></div></header><div class="card-body">${form(data)}</div></section>
${data.preferences.channels.length ? awayCard({ away: data.preferences.away, cover: data.cover }) : ''}
<section class="card settings-card" aria-labelledby="notify-channels"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="notify-channels">Channels</h2></div></header><div class="card-body settings-rows">${data.channels.map(channelBlock).join('')}</div></section>
<section class="card settings-card" aria-labelledby="notify-recent"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="notify-recent">Recent</h2></div></header><div class="card-body" id="notify-recent-list">${recentNotices(data.recent)}</div></section>`;
  }
  renderHtml(shell(`<div class="settings-page">${content}</div>`, { title: 'Notifications', subtitle: 'Be told when something waits for you, without Unfold open.' }));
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
    'notify-ntfy-copy': async button => { try { await navigator.clipboard.writeText(button.dataset.topic); notify('Topic copied'); } catch { notify('Could not copy the topic. Select it and copy it by hand.', true); } },
    'notify-ntfy-topic': async () => { show(await api(`${path}/channels/ntfy/topic`, { method: 'POST', body: '{}' })); notify('Subscribe to the new topic in the ntfy app.'); },
    'notify-test': async () => { const answer = await api(`${path}/test`, { method: 'POST', body: '{}' }); notify(answer.demo ? 'The demo sends no notifications.' : answer.queued ? 'A test notice is on its way.' : 'No channel to send to: choose one and save first.'); await load(); if (answer.queued) setTimeout(() => { showArrival().catch(() => undefined); }, testSettlesMs); },
    'notify-slack-unlink': async () => { show(await api(`${path}/channels/slack/link`, { method: 'DELETE' })); notify('Slack is unlinked.'); },
    'notify-away-end': async () => { show(await api(`${path}/away`, { method: 'DELETE' })); notify('Welcome back. You get your notices again.'); },
    'notify-retry': () => { view.error = null; render(); return load(); },
    'notify-teams-remove': button => confirmAction(`Remove the workflow ${button.dataset.label}?`, 'Unfold stops posting to it and forgets its webhook URL. To add it back you copy the URL from Teams again.', 'Remove', async () => { show(await api(`${path}/channels/teams/webhooks/${encodeURIComponent(button.dataset.id)}`, { method: 'DELETE' })); notify('The workflow is removed.'); }, { tone: 'danger', dismiss: 'Keep it' }),
    'notify-forget': () => confirmAction('Turn every notification off?', 'Unfold deletes your choices, your ntfy topic, the browsers you subscribed, your Slack link and your Teams workflows. Nothing is sent until you set them up again.', 'Turn everything off', async () => { show(await api(path, { method: 'DELETE' })); notify('Notifications are off and your choices are forgotten.'); }, { tone: 'danger', dismiss: 'Keep my notifications' }),
  },
  forms: {
    'notify-slack-link': async data => { show(await api(`${path}/channels/slack/link`, { method: 'POST', body: JSON.stringify({ email: data.email }) })); notify('Slack sent you a message: confirm the link there.'); },
    'notify-teams-add': async data => { show(await api(`${path}/channels/teams/webhooks`, { method: 'POST', body: JSON.stringify({ url: data.url, label: data.label }) })); notify('The workflow is added. Send a test notice to try it.'); },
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
