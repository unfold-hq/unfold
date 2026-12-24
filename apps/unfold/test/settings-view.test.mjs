import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failureCallout, failureOf } from '../public/core/failure.js';
import { settingsNavMarkup } from '../public/shell.js';
import { auditVerdict, jobKindName, sizeText } from '../public/views/admin.js';

test('a failed read keeps its message and its catalogued code, and its notice offers Try again', () => {
  assert.deepEqual(failureOf(Object.assign(new Error('Notifications are not switched on for you.'), { status: 404, code: 'notifications_off' })), { message: 'Notifications are not switched on for you.', code: 'notifications_off' });
  assert.deepEqual(failureOf(new Error('')), { message: 'Unfold did not answer.', code: '' });
  assert.equal(failureOf({ message: 'x', code: 'Not A Code' }).code, '', 'only a code in the catalogue shape is shown');
  const notice = failureCallout({ title: 'Could not read your notifications', failure: { message: 'Unfold did not answer: the browser could not reach it.', code: 'network_unreachable' }, action: 'notify-retry' });
  assert.match(notice, /data-tone="danger"/);
  assert.match(notice, /Error code <code>network_unreachable<\/code>/);
  assert.match(notice, /data-action="notify-retry">.*<span class="button-label">Try again<\/span>/s);
  const plain = failureCallout({ title: 'Could not check the audit trail', failure: 'No reason <given>' });
  assert.doesNotMatch(plain, /Error code|Try again/, 'a notice without a code or a retry shows neither');
  assert.match(plain, /No reason &lt;given&gt;/);
});

test('Settings shows three sections, and the pages of the section a person is in', () => {
  const nav = (view, viewer) => {
    const markup = settingsNavMarkup(view, viewer);
    const links = part => [...(markup.match(new RegExp(`<ul class="app-subnav-${part}".*?</ul>`))?.[0] ?? '').matchAll(/<a href="#([^"]+)"[^>]*>([^<]+)</g)].map(([, href, label]) => [label, href]);
    return { markup, sections: links('sections'), pages: links('pages').map(([label]) => label) };
  };
  const colleague = { admin: false, intake: false };
  const administrator = { admin: true, intake: false };
  const own = nav('preferences', colleague);
  assert.match(own.markup, /<nav class="app-subnav" aria-label="Settings">/);
  assert.deepEqual(own.sections, [['You', 'settings/preferences'], ['Connections', 'settings/connections'], ['Environment', 'settings/environment']], 'a section with one page carries that page’s name');
  assert.deepEqual(own.pages, ['Preferences', 'Notifications', 'Linked accounts', 'Signed-in editors', 'Agent sessions', 'Your usage', 'Labs']);
  assert.match(own.markup, /href="#settings\/preferences" aria-current="true">You</);
  assert.match(own.markup, /href="#settings\/preferences" aria-current="page">Preferences</);
  assert.deepEqual(nav('system', colleague).pages, [], 'one page needs no second row');
  assert.match(nav('system', colleague).markup, /href="#settings\/environment" aria-current="page">Environment</);
  const workbench = nav('admin', administrator);
  assert.deepEqual(workbench.sections.map(([label]) => label), ['You', 'Connections', 'Workbench']);
  assert.deepEqual(workbench.pages, ['Environment', 'Administration', 'Billing', 'Webhooks', 'SCIM provisioning'], 'Request intake needs its flag');
  assert.match(workbench.markup, /href="#settings\/admin" aria-current="page">Administration</);
  assert.ok(nav('system', { admin: true, intake: true }).pages.includes('Request intake'));
});

test('a page that opens from another page keeps that section marked', () => {
  const current = view => settingsNavMarkup(view, { admin: true, intake: false }).match(/aria-current="true">([^<]+)</)?.[1];
  assert.deepEqual(['connect-clickup', 'connect-github', 'connect-gitlab', 'task-setup'].map(current), Array(4).fill('Connections'));
  assert.deepEqual(['card-identity', 'designer'].map(current), Array(2).fill('You'));
});

test('the audit trail check reads in words, with the break and the checkpoint problems named', () => {
  const intact = auditVerdict({ tenant: 'default', ok: true, checked: 42, anchor: null, head: { sequence: 42 }, break: null, checkpoints: null });
  assert.equal(intact.tone, 'success');
  assert.equal(intact.title, 'The audit trail is intact');
  assert.deepEqual(intact.lines, ['42 records checked in Tenant default, up to record 42.', 'No signed checkpoints are configured, so only the chain itself was checked.']);
  const pruned = auditVerdict({ tenant: 'agency', ok: true, checked: 1, anchor: { sequence: 900 }, head: { sequence: 901 }, break: null, checkpoints: { ok: true, checked: 1, problems: [] } });
  assert.deepEqual(pruned.lines, ['1 record checked in Tenant agency, from record 900 where older records were removed by retention, up to record 901.', '1 signed checkpoint matches the chain.']);
  const broken = auditVerdict({ tenant: 'default', ok: false, checked: 12, anchor: null, head: { sequence: 12 }, break: { sequence: 7, reason: 'hash' }, checkpoints: { ok: false, checked: 1, problems: [{ reason: 'bad_signature', sequence: 10 }, { reason: 'storage_unavailable' }] } });
  assert.equal(broken.tone, 'danger');
  assert.ok(broken.lines.includes('Record 7: this record changed after it was written.'));
  assert.ok(broken.lines.includes('Checkpoint at record 10: the signature does not match.'));
  assert.ok(broken.lines.includes('Checkpoint: the checkpoint storage did not answer.'));
  assert.match(broken.lines.at(-1), /Keep the database file as it is/);
  assert.deepEqual(auditVerdict({ tenant: 'new', ok: true, checked: 0, anchor: null, head: null, break: null, checkpoints: null }).lines[0], 'Tenant new has no audit records yet.');
});

test('background job kinds and export sizes read in plain words', () => {
  assert.equal(jobKindName('outbound.delivery'), 'Webhook deliveries');
  assert.equal(jobKindName('billing.line'), 'Billing lines');
  assert.equal(jobKindName('something.new'), 'something.new');
  assert.equal(sizeText(512), '512 bytes');
  assert.equal(sizeText(1_534_000), '1,5 MB');
  assert.equal(sizeText(null), 'Not known');
});
