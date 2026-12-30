import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, announce, notify } from '../core/dom.js';
import { badge, button, card, cluster, emptyState, field, form, openRow, row, rows } from '../components/index.js';
import { parseAmount, date } from '../core/format.js';
import { failureOf } from '../core/failure.js';
import { confirmAction } from './dialogs.js';
import { notReadYet, renderSettings } from './settings-page.js';

const view = { data: null, error: null, loading: false, busy: '' };
onForget(() => Object.assign(view, { data: null, error: null, loading: false, busy: '' }));

const stateLabels = { pending: ['neutral', 'Waiting to send'], needs_price: ['attention', 'Needs your price'], sending: ['neutral', 'Sending'], sent: ['success', 'Sent'], failed: ['danger', 'Failed'], cancelled: ['neutral', 'Cancelled'] };
const acceptedWords = { merged: 'Merged', approved: 'Approved', silent: 'Silent (10 working days)' };
const ownerName = owner => owner.client ? `${owner.tenant} · Client ${owner.client}` : `${owner.tenant} · no Client`;
const ownerKey = owner => `${owner.tenant}--${owner.client ?? ''}`;

/**
 * An amount in cents as money in the Dutch locale with two decimals, such as `€ 450,00`.
 * @param {number|null} cents
 * @param {string} currency
 */
export function centsText(cents, currency) {
  if (typeof cents !== 'number') return 'No price';
  return new Intl.NumberFormat('nl-NL', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
}

const formAmount = cents => typeof cents === 'number' ? new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(cents / 100) : '';

function priceField(text) {
  if (!String(text ?? '').trim()) return '';
  const value = parseAmount(text);
  if (!Number.isFinite(value) || value < 0) throw new Error(`“${text}” is not an amount such as 450,00.`);
  return value.toFixed(2);
}

const price = options => field({ inputmode: 'decimal', autocomplete: 'off', ...options });

function mappingForm(owner, data) {
  const id = `billing-${ownerKey(owner)}`;
  const { mapping } = owner;
  const fields = [
    ...data.exporter.targetFields.map(target => field({ id: `${id}-${target.key}`, name: `target.${target.key}`, label: target.label, optional: !target.required, required: target.required, maxlength: 200, autocomplete: 'off', spellcheck: false, value: mapping?.target?.[target.key] ?? '', hint: target.hint })),
    price({ id: `${id}-ticket`, name: 'perTicket', label: 'Your price per ticket', value: formAmount(mapping?.price?.perTicketCents), hint: `Your own price to this Client, in ${data.currency}, without VAT. Unfold’s own fees are never on the line.` }),
    ...data.sizes.map(size => price({ id: `${id}-size-${size}`, name: `size.${size}`, label: `Price for ${size}`, optional: true, value: formAmount(mapping?.price?.perSizeCents?.[size]) })),
    field({ id: `${id}-since`, name: 'since', label: 'Bill acceptances from', type: 'date', value: mapping?.since ?? '', hint: 'Empty means today. Earlier acceptances are never billed.' }),
  ];
  const remove = mapping ? button({ label: 'Remove mapping', variant: 'ghost', size: 'sm', action: 'billing-unmap', data: { tenant: owner.tenant, client: owner.client ?? '' } }) : '';
  return form({ name: 'billing-mapping', data: { tenant: owner.tenant, client: owner.client ?? '' }, columns: 2, fields, actions: [button({ type: 'submit', label: mapping ? 'Save mapping' : 'Map this Client', size: 'sm' }), remove] });
}

function ownersCard(data) {
  const owners = data.owners.map(owner => openRow({ id: `billing-owner-${ownerKey(owner)}`, title: ownerName(owner), text: owner.mapping ? 'Mapped' : 'Not mapped, so nothing is billed', body: mappingForm(owner, data) }));
  return card({ id: 'billing-clients', title: 'Clients', subtitle: `Where each Client’s accepted tickets go in ${data.exporter.title}, and your price.`, flush: true, body: rows(owners, { empty: 'No Tenant or Client is registered.' }) });
}

const mayReverse = (record, data) => record.line.kind === 'acceptance' && !record.reversedBy && ['sent', 'pending'].includes(record.state) && Date.now() - Date.parse(record.line.acceptance.at) <= data.reversalDays * 86_400_000;

function lineControls(record) {
  const { id } = record;
  if (record.state !== 'failed') return '';
  if (!record.uncertain) return button({ label: 'Send again', size: 'sm', action: 'billing-send', data: { id } });
  return cluster([button({ label: 'It is in the tool', size: 'sm', action: 'billing-found', data: { id } }), button({ label: 'Checked: send again', size: 'sm', variant: 'ghost', action: 'billing-send', data: { id, checked: '1' } })]);
}

const priceForm = ({ id }) => form({ name: 'billing-price', data: { id }, compact: true, fields: price({ id: `billing-price-${id}`, name: 'price', label: 'Price', required: true, placeholder: '450,00', width: 'sm' }), actions: button({ type: 'submit', label: 'Set price', size: 'sm' }) });

const reverseForm = record => form({ name: 'billing-reverse', data: { id: record.id }, fields: [
  field({ id: `billing-reason-${record.id}`, name: 'reason', label: 'Which defect inside the Acceptance Conditions did the revert fix?', required: true, maxlength: 500, autocomplete: 'off' }),
  field({ id: `billing-revert-${record.id}`, name: 'revertUrl', label: 'Revert link', optional: true, type: 'url', autocomplete: 'off' }),
], actions: button({ type: 'submit', label: record.state === 'sent' ? 'Write a credit line' : 'Cancel the line', size: 'sm' }) });

function lineRow(record, data) {
  const { line } = record;
  const [tone, label] = stateLabels[record.state] ?? ['neutral', record.state];
  const how = line.kind === 'reversal' ? 'Credit' : acceptedWords[line.acceptance.kind] ?? line.acceptance.kind;
  const request = line.acceptance.pullRequestUrl ? ` · <a href="${escape(line.acceptance.pullRequestUrl)}" rel="noreferrer" target="_blank">pull request</a>` : '';
  const trouble = [record.lastError ?? '', record.revertDetected ? `Revert found: ${record.revertDetected.reference}. Reverse the line if it fixed a defect.` : ''].filter(Boolean);
  const shown = {
    title: `${line.externalRef} ${line.title}`,
    textHtml: `${escape(ownerName(line))} · ${escape(how)} ${escape(date(line.acceptance.at))}${request}`,
    badge: badge({ tone, label, size: 'sm' }),
    time: `<span class="num">${escape(centsText(line.unitPriceCents === null ? null : line.unitPriceCents * line.quantity, line.currency))}</span>`,
  };
  const told = trouble.map(text => `<p class="meta">${escape(text)}</p>`).join('');
  if (mayReverse(record, data)) return openRow({ ...shown, id: `billing-line-${record.id}`, body: `${told}${reverseForm(record)}` });
  return row({ ...shown, controls: lineControls(record), extra: `${told}${record.state === 'needs_price' ? priceForm(record) : ''}` });
}

function linesCard(data) {
  const actions = [
    button({ label: 'Sync now', icon: 'refresh', size: 'sm', action: 'billing-sync', busy: view.busy === 'sync' }),
    button({ label: 'Download CSV', size: 'sm', variant: 'ghost', href: '/api/billing/lines?format=csv', download: true }),
    button({ label: 'Download UBL JSON', size: 'sm', variant: 'ghost', href: '/api/billing/lines?format=ubl', download: true }),
  ];
  return card({ id: 'billing-lines', title: 'Lines', subtitle: 'The newest lines Unfold wrote or tried to write. Each accepted ticket is sent once.', actions, flush: true, body: rows(data.lines.map(record => lineRow(record, data)), { label: 'Billing lines', empty: 'No lines yet. A line appears once a mapped Client’s Work Item is accepted.' }) });
}

function content() {
  const { data } = view;
  if (!data) return notReadYet({ error: view.error, title: 'Could not read billing', retry: 'billing-refresh' });
  if (data.demo) return emptyState({ icon: 'coins', title: 'No billing in the demo', body: 'The demo never writes a line into a real billing tool.' });
  if (!data.configured) return emptyState({ icon: 'coins', title: 'Billing is not configured', body: '<p>Add a <code>billing</code> block to the configuration. The operations guide “Bill accepted tickets through Simplicate” has the steps.</p>' });
  return [ownersCard(data), linesCard(data)];
}

function renderBilling() {
  renderSettings(content(), { title: 'Billing', subtitle: 'One line per accepted ticket, written into your own billing tool. Your tool makes and sends the invoice; Unfold never does.' });
}

async function load() {
  view.loading = true; view.error = null;
  if (state.view === 'billing') renderBilling();
  try { view.data = await api('/api/billing'); }
  catch (error) { if (error.status !== 401) view.error = failureOf(error); }
  view.loading = false;
  if (state.view === 'billing') renderBilling();
}

async function act(path, payload, message) {
  const result = await api(path, { method: 'POST', body: JSON.stringify(payload) });
  await load();
  announce(message);
  return result;
}

async function saveMapping(data, form) {
  const target = Object.fromEntries(Object.entries(data).filter(([key]) => key.startsWith('target.')).map(([key, value]) => [key.slice(7), String(value).trim()]));
  const perSize = Object.fromEntries(Object.entries(data).filter(([key]) => key.startsWith('size.')).map(([key, value]) => [key.slice(5), priceField(value)]).filter(([, value]) => value));
  const payload = { tenant: form.dataset.tenant, client: form.dataset.client || null, target, price: { perTicket: priceField(data.perTicket), perSize }, since: data.since || '' };
  await api('/api/billing/mappings', { method: 'PUT', body: JSON.stringify(payload) });
  await load();
  notify('Mapping saved.');
}

function unmap(element) {
  const owner = { tenant: element.dataset.tenant, client: element.dataset.client || null };
  const query = new URLSearchParams({ tenant: owner.tenant, ...(owner.client ? { client: owner.client } : {}) });
  confirmAction(`Remove the mapping of ${ownerName(owner)}?`, 'Unfold forgets where this Client’s lines go and your prices for it. Lines it already made stay as they are; a ticket accepted from now on gets no line until you map the Client again.', 'Remove mapping', async () => {
    await api(`/api/billing/mappings?${query}`, { method: 'DELETE' });
    await load();
    notify('Mapping removed.');
  }, { tone: 'danger', dismiss: 'Keep the mapping' });
}

async function sync() {
  view.busy = 'sync'; renderBilling();
  try {
    const result = await api('/api/billing/sync', { method: 'POST', body: '{}' });
    notify(`Sync done: ${result.added} new, ${result.sent} sent, ${result.failed} failed, ${result.unmapped} accepted Work Items without a mapping.`);
  } finally { view.busy = ''; await load(); }
}

async function enterBilling() {
  disconnect(); state.session = null; state.view = 'billing';
  renderBilling();
  await load();
}

/** Billing (`#settings/billing`, administrators): map each Client to the billing tool and see the lines sent or failed. */
export default {
  id: 'billing',
  match: hash => hash === 'settings/billing' ? {} : null,
  enter: enterBilling,
  render: renderBilling,
  actions: {
    'billing-refresh': () => load(),
    'billing-sync': () => sync(),
    'billing-unmap': unmap,
    'billing-send': element => act(`/api/billing/lines/${element.dataset.id}/send`, { checked: element.dataset.checked === '1' }, 'Sent again.'),
    'billing-found': element => act(`/api/billing/lines/${element.dataset.id}/found`, {}, 'Marked as found in the tool.'),
  },
  forms: {
    'billing-mapping': saveMapping,
    'billing-price': (data, form) => act(`/api/billing/lines/${form.dataset.id}/price`, { price: priceField(data.price) }, 'Price set.'),
    'billing-reverse': (data, form) => act(`/api/billing/lines/${form.dataset.id}/reverse`, { reason: String(data.reason ?? ''), ...(data.revertUrl ? { revertUrl: String(data.revertUrl) } : {}) }, 'Reversed.'),
  },
};
