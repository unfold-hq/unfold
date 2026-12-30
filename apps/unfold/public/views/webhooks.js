import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, notify } from '../core/dom.js';
import { badge, button, callout, card, choices, chip, cluster, copyLine, emptyState, field, form, note, openRow, row, rows, stack } from '../components/index.js';
import { dateTime, plural } from '../core/format.js';
import { failureOf } from '../core/failure.js';
import { confirmAction } from './dialogs.js';
import { administers, forAdministrators, notReadYet, renderSettings } from './settings-page.js';

const fresh = () => ({ data: null, error: null, secret: null, deliveries: {}, open: null });
const view = fresh();
onForget(() => Object.assign(view, fresh()));

const statusLooks = { pending: ['attention', 'Waiting'], delivered: ['success', 'Delivered'], dead: ['danger', 'Gave up'] };

const eventName = type => type.replace('dev.unfold.', '');

function secretCallout() {
  if (!view.secret) return '';
  const body = stack(['<p>Copy it now: Unfold shows a secret only once. Your receiver verifies each delivery’s <code>webhook-signature</code> with it.</p>', copyLine({ label: 'Signing secret', text: view.secret.secret })]);
  return callout({ tone: 'attention', title: view.secret.rotated ? 'New signing secret' : 'Webhook created', body, actions: button({ label: 'Done, I copied it', size: 'sm', action: 'webhook-secret-done' }) });
}

function deliveryRow(webhook, delivery) {
  const [tone, label] = statusLooks[delivery.status] ?? ['neutral', delivery.status];
  const answer = delivery.lastStatus ? `Answered ${delivery.lastStatus}` : delivery.lastError || 'No answer yet';
  const next = delivery.nextAttemptAt ? `, next try ${dateTime(new Date(delivery.nextAttemptAt))}` : '';
  return row({
    title: eventName(delivery.eventType),
    meta: badge({ tone, label, size: 'sm' }),
    text: `${plural(delivery.attempts, 'attempt')}. ${answer}${next}.`,
    controls: delivery.status === 'dead' ? button({ label: 'Send again', size: 'sm', action: 'webhook-resend', data: { id: webhook, delivery: delivery.id } }) : '',
  });
}

function deliveries(id) {
  const list = view.deliveries[id];
  return list ? rows(list.map(delivery => deliveryRow(id, delivery)), { label: 'Latest deliveries', empty: 'Nothing sent yet.' }) : button({ label: 'Show the latest deliveries', size: 'sm', action: 'webhook-log', data: { id } });
}

function webhookRow(webhook) {
  const { id, url, active, disabledReason, deliveries: sent } = webhook;
  const scope = webhook.client ? `Client ${webhook.client} in ${webhook.tenant}` : `Tenant ${webhook.tenant}`;
  const standing = sent.dead ? badge({ tone: 'danger', label: `${sent.dead} failed`, size: 'sm' }) : '';
  const body = stack([
    disabledReason ? callout({ tone: 'attention', title: 'Unfold paused this one', body: `<p>${escape(disabledReason)}</p>` }) : '',
    webhook.description ? `<p>${escape(webhook.description)}</p>` : '',
    cluster([chip({ label: scope, icon: 'user' }), ...webhook.types.map(type => chip({ label: eventName(type) }))]),
    cluster([
      button({ label: 'Send test event', size: 'sm', action: 'webhook-test', data: { id }, ariaLabel: `Send a test event to ${url}` }),
      button({ label: active ? 'Pause' : 'Resume', size: 'sm', action: 'webhook-toggle', data: { id, active: active ? 'false' : 'true' }, ariaLabel: `${active ? 'Pause' : 'Resume'} ${url}` }),
      button({ label: 'New secret', size: 'sm', action: 'webhook-rotate', data: { id }, ariaLabel: `Make a new signing secret for ${url}` }),
      button({ label: 'Delete', size: 'sm', variant: 'danger-ghost', action: 'webhook-delete', data: { id, url }, ariaLabel: `Delete the webhook ${url}` }),
    ]),
    deliveries(id),
  ]);
  return openRow({ id: `webhook-${id}`, title: url, badge: `${active ? '' : badge({ label: 'Paused', size: 'sm' })}${standing}`, text: `${sent.delivered} delivered, ${sent.pending} waiting`, body, open: view.open === id });
}

function createCard({ tenants, eventTypes }) {
  if (!tenants.length) return '';
  const tenant = tenants.length > 1 ? field({ id: 'webhook-tenant', name: 'tenant', label: 'Tenant', type: 'select', width: 'md', options: tenants.map(entry => ({ value: entry.tenant, label: entry.tenant })) }) : `<input type="hidden" name="tenant" value="${escape(tenants[0].tenant)}">`;
  return card({ id: 'webhook-create', title: 'Add a receiver', body: form({ name: 'webhook-create', fields: [
    field({ id: 'webhook-url', name: 'url', label: 'Receiver URL', type: 'url', required: true, maxlength: 2048, placeholder: 'https://hooks.example.com/unfold', hint: 'An https address on the public internet, such as an n8n, Zapier or Make webhook, or a Slack or Teams relay. Private and local addresses are refused unless the server configuration allows them.' }),
    tenant,
    field({ id: 'webhook-client', name: 'client', label: 'Client', optional: true, maxlength: 63, pattern: '[a-z0-9-]*', width: 'md', hint: 'Leave empty to receive the whole Tenant’s events. A Client id limits this receiver to that Client’s work.' }),
    field({ id: 'webhook-description', name: 'description', label: 'Description', optional: true, maxlength: 200 }),
    choices({ name: 'types', legend: 'Events', multiple: true, value: eventTypes.slice(0, 1).map(entry => entry.type), options: eventTypes.map(entry => ({ value: entry.type, label: eventName(entry.type), hint: entry.summary })) }),
  ], actions: button({ label: 'Create webhook', icon: 'plus', variant: 'primary', type: 'submit' }) }) });
}

function content() {
  if (!administers()) return forAdministrators('Administrators manage webhooks', 'Ask an administrator to send Unfold events to your tools.');
  const { data } = view;
  if (!data) return notReadYet({ error: view.error, title: 'Could not read the webhooks', retry: 'webhook-retry' });
  const empty = emptyState({ icon: 'send', title: 'No receivers yet', body: 'Add a URL to receive signed CloudEvents when work moves.', compact: true });
  return [
    secretCallout(),
    data.demo ? callout({ title: 'The demo sends no events about work', body: '<p>It reads no Ploeg. A test event still goes out, marked as a test.</p>' }) : '',
    card({ id: 'webhooks', title: 'Webhooks', count: data.subscriptions.length || null, subtitle: 'Signed CloudEvents over Standard Webhooks, retried for a day before they fail.', flush: true, body: rows(data.subscriptions.map(webhookRow), { emptyHtml: empty }) }),
    createCard(data),
    note({ icon: 'lock', html: 'Each delivery carries <code>webhook-id</code>, <code>webhook-timestamp</code> and <code>webhook-signature</code>. The operations guide <code>docs/operations/outbound-events.md</code> shows how to verify them.' }),
  ];
}

function render() {
  renderSettings(content(), { title: 'Webhooks', subtitle: 'Send Unfold events to n8n, Zapier, Make, your PSA tool or a chat channel.' });
}

async function load() {
  view.error = null;
  try { view.data = await api('/api/admin/webhooks'); }
  catch (error) { if (error.status !== 401) view.error = failureOf(error); }
  if (state.view === 'webhooks') render();
}

async function enter() {
  disconnect(); state.session = null; state.view = 'webhooks';
  render();
  if (administers()) await load();
}

async function showLog(id) {
  view.open = id;
  view.deliveries[id] = (await api(`/api/admin/webhooks/${encodeURIComponent(id)}/deliveries`)).deliveries;
  render();
}

async function create(data, form) {
  const types = new FormData(form).getAll('types');
  const created = await api('/api/admin/webhooks', { method: 'POST', body: JSON.stringify({ url: data.url, tenant: data.tenant, ...(data.client ? { client: data.client } : {}), ...(data.description ? { description: data.description } : {}), types }) });
  view.secret = { secret: created.secret, rotated: false };
  await load();
}

/** Webhooks (`#settings/webhooks`, administrators): receivers of Unfold's outbound events, their signing secrets and their deliveries. */
export default {
  id: 'webhooks',
  match: hash => hash === 'settings/webhooks' ? {} : null,
  enter,
  render,
  actions: {
    'webhook-secret-done': () => { view.secret = null; render(); },
    'webhook-retry': () => { view.error = null; render(); return load(); },
    'webhook-log': control => showLog(control.dataset.id),
    'webhook-test': async control => { await api(`/api/admin/webhooks/${encodeURIComponent(control.dataset.id)}/test`, { method: 'POST', body: '{}' }); notify('A test event is queued. It goes out within a few seconds.'); await showLog(control.dataset.id); },
    'webhook-toggle': async control => { await api(`/api/admin/webhooks/${encodeURIComponent(control.dataset.id)}`, { method: 'PATCH', body: JSON.stringify({ active: control.dataset.active === 'true' }) }); await load(); },
    'webhook-resend': async control => { await api(`/api/admin/webhooks/${encodeURIComponent(control.dataset.id)}/deliveries/${encodeURIComponent(control.dataset.delivery)}/resend`, { method: 'POST', body: '{}' }); await showLog(control.dataset.id); },
    'webhook-rotate': control => confirmAction('Make a new signing secret?', 'Unfold signs with both the old and the new secret for 24 hours, so you can update your receiver without missing a delivery.', 'Make a new secret', async () => {
      const rotated = await api(`/api/admin/webhooks/${encodeURIComponent(control.dataset.id)}/rotate-secret`, { method: 'POST', body: '{}' });
      view.secret = { secret: rotated.secret, rotated: true };
      await load();
    }),
    'webhook-delete': control => confirmAction('Delete this webhook?', `Unfold stops sending to ${control.dataset.url} at once and forgets its deliveries and its secret.`, 'Delete', async () => {
      await api(`/api/admin/webhooks/${encodeURIComponent(control.dataset.id)}`, { method: 'DELETE' });
      notify('The webhook is deleted.');
      await load();
    }, { tone: 'danger', dismiss: 'Keep it' }),
  },
  forms: { 'webhook-create': create },
};
