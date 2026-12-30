import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, notify } from '../core/dom.js';
import { button, callout, card, chip, cluster, controlRow, copyLine, emptyState, field, form, note, openRow, row, rows, stack } from '../components/index.js';
import { dateTime } from '../core/format.js';
import { failureOf } from '../core/failure.js';
import { confirmAction } from './dialogs.js';
import { administers, forAdministrators, notReadYet, renderSettings } from './settings-page.js';

const fresh = () => ({ data: null, error: null, issued: null });
const view = fresh();
onForget(() => Object.assign(view, fresh()));

const roleLabels = { viewer: 'Viewer', developer: 'Developer', admin: 'Admin' };

function issuedCallout() {
  if (!view.issued) return '';
  const { tenant, replaced, token } = view.issued;
  const body = stack([
    `<p>Copy it now: Unfold shows a SCIM token only once and keeps just its hash. Paste it into the identity provider of Tenant <strong>${escape(tenant)}</strong>${replaced ? '; the previous token stopped working' : ''}.</p>`,
    copyLine({ label: 'SCIM base URL', text: view.data?.scimUrl ?? '' }),
    copyLine({ label: 'Bearer token', text: token }),
  ]);
  return callout({ tone: 'attention', title: replaced ? 'New SCIM token' : 'SCIM token issued', body, actions: button({ label: 'Done, I copied it', size: 'sm', action: 'scim-token-done' }) });
}

function tokenRow({ tenant, token }) {
  if (!token) return controlRow({ label: 'Token', hint: 'None yet. Your identity provider cannot push to this Tenant.', control: button({ label: 'Issue token', size: 'sm', action: 'scim-token-issue', data: { tenant, replace: 'false' } }) });
  return controlRow({ label: 'Token', hint: `Issued ${dateTime(new Date(token.issuedAt))} by ${token.issuedBy}.`, control: cluster([
    button({ label: 'New token', size: 'sm', action: 'scim-token-issue', data: { tenant, replace: 'true' }, ariaLabel: `Make a new SCIM token for ${tenant}` }),
    button({ label: 'Withdraw', size: 'sm', variant: 'danger-ghost', action: 'scim-token-withdraw', data: { tenant }, ariaLabel: `Withdraw the SCIM token of ${tenant}` }),
  ]) });
}

function mappingRow(tenant, mapping, index) {
  const grants = [mapping.role ? chip({ label: `${roleLabels[mapping.role]} in ${tenant}`, icon: 'user' }) : '', ...mapping.clients.map(client => chip({ label: `Client ${client}` }))].join('');
  return row({ title: mapping.value, text: `Group, matched by ${mapping.match === 'externalId' ? 'externalId' : 'display name'}`, meta: grants, controls: button({ label: 'Remove', size: 'sm', variant: 'danger-ghost', action: 'scim-mapping-remove', data: { tenant, index: String(index) }, ariaLabel: `Remove the mapping of ${mapping.value}` }) });
}

function addMappingRow({ tenant, mappings }) {
  const id = name => `scim-${name}-${tenant}`;
  const body = form({ name: 'scim-mapping-add', columns: 2, fields: [
    `<input type="hidden" name="tenant" value="${escape(tenant)}">`,
    field({ id: id('group'), name: 'value', label: 'Group', required: true, maxlength: 256, hint: 'The group’s name, or its externalId, as your identity provider pushes it.' }),
    field({ id: id('match'), name: 'match', label: 'Match by', type: 'select', options: [{ value: 'displayName', label: 'Display name' }, { value: 'externalId', label: 'externalId' }] }),
    field({ id: id('role'), name: 'role', label: 'Access Role', type: 'select', options: [{ value: '', label: 'None' }, ...Object.entries(roleLabels).map(([value, label]) => ({ value, label }))] }),
    field({ id: id('clients'), name: 'clients', label: 'Clients', optional: true, maxlength: 2000, hint: 'Client ids separated by commas. Members act for these Clients.' }),
  ], actions: button({ label: 'Add mapping', icon: 'plus', type: 'submit' }) });
  const without = mappings.length ? '' : `Groups named unfold/${tenant}/viewer, member or admin work without a mapping.`;
  return openRow({ id: id('mapping'), title: 'Map a group', text: without, body });
}

function tenantCard(entry) {
  const mapped = entry.mappings.map((mapping, index) => mappingRow(entry.tenant, mapping, index));
  return card({ id: `scim-${entry.tenant}`, title: `Tenant ${entry.tenant}`, subtitle: 'Users and Groups this Tenant’s token pushes stay inside this Tenant.', flush: true, body: rows([tokenRow(entry), ...mapped, addMappingRow(entry)]) });
}

function content() {
  if (!administers()) return forAdministrators('Administrators manage provisioning', 'Ask an administrator of your Tenant to connect your identity provider.');
  const { data } = view;
  if (!data) return notReadYet({ error: view.error, title: 'Could not read SCIM provisioning', retry: 'scim-retry' });
  if (!data.configured) return emptyState({ icon: 'user', title: 'SCIM is not configured', body: '<p>The operator adds an <code>identity.scim</code> block to the configuration.</p>' });
  if (!data.tenants.length) return emptyState({ icon: 'user', title: 'No Tenant to manage', body: 'You are not an Admin of any Tenant.' });
  const claim = data.userIdClaim ? `<code>${escape(data.userIdClaim)}</code>` : 'no claim configured, so by email';
  return [issuedCallout(), ...data.tenants.map(tenantCard), note({ icon: 'link', html: `Point your identity provider at <code>${escape(data.scimUrl)}</code>. A SCIM User links to a person by the identity provider user id their sign-in carries (${claim}), else by email.` })];
}

function render() {
  renderSettings(content(), { title: 'SCIM provisioning', subtitle: 'Let each Tenant’s own identity provider create, change and remove its people.' });
}

async function load() {
  view.error = null;
  try { view.data = await api('/api/admin/scim'); }
  catch (error) { if (error.status !== 401) view.error = failureOf(error); }
  if (state.view === 'scim') render();
}

async function enter() {
  disconnect(); state.session = null; state.view = 'scim';
  render();
  if (administers()) await load();
}

const mappingsOf = tenant => view.data?.tenants.find(entry => entry.tenant === tenant)?.mappings ?? [];

async function saveMappings(tenant, mappings) {
  await api(`/api/admin/scim/tenants/${encodeURIComponent(tenant)}/group-mappings`, { method: 'PUT', body: JSON.stringify({ mappings }) });
  await load();
}

async function issue(tenant) {
  const issued = await api(`/api/admin/scim/tenants/${encodeURIComponent(tenant)}/token`, { method: 'POST', body: '{}' });
  view.issued = { tenant, token: issued.token, replaced: issued.replaced };
  await load();
}

async function addMapping(data) {
  const clients = String(data.clients ?? '').split(',').map(part => part.trim()).filter(Boolean);
  await saveMappings(data.tenant, [...mappingsOf(data.tenant), { match: data.match, value: data.value, role: data.role || null, clients }]);
  notify('The mapping applies to the Tenant\'s people now.');
}

/** SCIM provisioning (`#settings/scim`, administrators): each Tenant's own SCIM token, shown once, and its group mappings. */
export default {
  id: 'scim',
  match: hash => hash === 'settings/scim' ? {} : null,
  enter,
  render,
  actions: {
    'scim-token-done': () => { view.issued = null; render(); },
    'scim-retry': () => { view.error = null; render(); return load(); },
    'scim-token-issue': control => control.dataset.replace === 'true'
      ? confirmAction('Make a new SCIM token?', `The current token of ${control.dataset.tenant} stops working at once. Paste the new one into the identity provider before its next push.`, 'Make a new token', () => issue(control.dataset.tenant))
      : issue(control.dataset.tenant),
    'scim-token-withdraw': control => confirmAction('Withdraw this SCIM token?', `The identity provider of ${control.dataset.tenant} can no longer create, change or remove people. People it provisioned keep their access.`, 'Withdraw', async () => {
      await api(`/api/admin/scim/tenants/${encodeURIComponent(control.dataset.tenant)}/token`, { method: 'DELETE' });
      notify('The SCIM token is withdrawn.');
      await load();
    }, { tone: 'danger', dismiss: 'Keep it' }),
    'scim-mapping-remove': control => saveMappings(control.dataset.tenant, mappingsOf(control.dataset.tenant).filter((_, index) => String(index) !== control.dataset.index)),
  },
  forms: { 'scim-mapping-add': addMapping },
};
