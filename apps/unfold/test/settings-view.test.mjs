import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failureCallout, failureOf } from '../public/core/failure.js';
import { staticDemoError } from '../public/replay/routes.js';
import { settingsNavMarkup } from '../public/shell.js';
import { auditVerdict, backupVerdict, jobKindName, restoredText, sizeText } from '../public/views/admin.js';
import { backupsCheck, ploegVersion } from '../public/views/system.js';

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

test('the hosted recording says quietly that a part is not recorded, and offers no second try', () => {
  const notice = failureCallout({ title: 'Could not read your notifications', failure: failureOf(staticDemoError), action: 'notify-retry' });
  assert.match(notice, /data-tone="neutral"[\s\S]*Not in this recording[\s\S]*Run mise run demo to try this\./);
  assert.doesNotMatch(notice, /Could not read|Error code|Try again/);
});

test('Settings lists every page under the section it belongs to', () => {
  const nav = (view, viewer) => {
    const markup = settingsNavMarkup(view, viewer);
    const groups = markup.split('<div class="side-nav-group">').slice(1).map(group => [group.match(/<p class="side-nav-heading"[^>]*>([^<]+)</)?.[1] ?? '', [...group.matchAll(/<a href="#([^"]+)"[^>]*>([^<]+)</g)].map(([, , label]) => label)]);
    return { markup, groups };
  };
  const own = nav('preferences', { admin: false });
  assert.match(own.markup, /<nav class="side-nav" aria-label="Settings">/);
  assert.deepEqual(own.groups, [['You', ['Preferences', 'Notifications', 'Agent sessions', 'Your usage', 'Labs']], ['', ['Connections']], ['', ['Environment']]], 'a section with one page needs no heading');
  assert.match(own.markup, /href="#settings\/preferences" aria-current="page">Preferences</);
  assert.equal(own.markup.match(/aria-current/g).length, 1, 'only the open page is marked');
  assert.match(own.markup, /aria-expanded="false" aria-controls="settings-nav-pages"><span class="side-nav-where">Settings<\/span><span class="side-nav-here">Preferences</, 'a phone shows one button that names the open page');
  const workbench = nav('admin', { admin: true });
  assert.deepEqual(workbench.groups.at(-1), ['Workbench', ['Environment', 'Administration', 'Billing', 'Webhooks', 'People', 'SCIM provisioning']]);
  assert.match(workbench.markup, /href="#settings\/admin" aria-current="page">Administration</);
});

test('a page that opens from another page keeps that page marked', () => {
  const current = view => settingsNavMarkup(view, { admin: true }).match(/aria-current="true">([^<]+)</)?.[1];
  assert.deepEqual(['connect-clickup', 'connect-forge', 'task-setup', 'account', 'editors', 'editor-sign-in', 'claude-code'].map(current), Array(7).fill('Connections'));
  assert.deepEqual(['card-identity', 'designer'].map(current), Array(2).fill('Preferences'));
});

test('Environment names the Ploeg that runs, and the tested one only when that is another', () => {
  const words = ploeg => ploegVersion(ploeg)?.replace(/<[^>]+>/g, '');
  assert.equal(words({ version: '0.4.1', testedWith: '0.4.1' }), '0.4.1');
  assert.equal(words({ version: '0.4.0', testedWith: '0.4.1' }), '0.4.0 (this Unfold was tested with 0.4.1)');
  assert.deepEqual([ploegVersion({ version: null, testedWith: '0.4.1' }), ploegVersion(undefined)], [null, null]);
});

test('Environment does not say everything is in place while nothing keeps a copy of Unfold', () => {
  assert.equal(backupsCheck(undefined), null, 'whoever is no administrator is told nothing');
  const last = new Date(Date.now() - 3 * 3_600_000).toISOString();
  assert.deepEqual(['off', 'none', 'made', 'failed', 'late'].map(state => backupsCheck({ state, last }).status), ['setup', 'info', 'ok', 'setup', 'failing']);
  assert.match(backupsCheck({ state: 'off', last: null }).next, /<code>backup\.url<\/code>/);
  assert.equal(backupsCheck({ state: 'made', last }).detail, 'The newest one was made 3 hours ago.');
});

test('the backups read in words, from none at all to one that is late', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const report = { configured: true, where: 's3.example.org/acme/unfold', everyHours: 6, keepDays: 30, late: false, last: { at: '2026-12-25T09:00:00Z', bytes: 5_100_000 }, failed: null, deletesRefused: false };
  const none = backupVerdict({ configured: false });
  assert.deepEqual([none.tone, none.title], ['attention', 'Unfold makes no backups']);
  assert.match(none.lines[0], /If its data volume is lost, so is everything people did/);
  assert.deepEqual(backupVerdict(report, now), { tone: 'success', title: 'Backed up', lines: ['Unfold made the newest one 3 hours ago: 5,1 MB, checked before it left.', 'Unfold makes one every 6 hours, encrypts it with its own key and sends it to s3.example.org/acme/unfold. All of the last two days stay, then one a day for 30 days.'] });
  const failed = { at: '2026-12-25T11:40:00Z', reason: 'the bucket answered PUT with HTTP 403 AccessDenied' };
  assert.deepEqual([backupVerdict({ ...report, failed }, now).tone, backupVerdict({ ...report, failed }, now).lines[2]], ['attention', 'The last try, 20 minutes ago, failed: the bucket answered PUT with HTTP 403 AccessDenied. Unfold tries again every half hour.']);
  assert.deepEqual([backupVerdict({ ...report, failed, late: true }, now).tone, backupVerdict({ ...report, failed, late: true }, now).title], ['danger', 'No recent backup']);
  assert.equal(backupVerdict({ ...report, last: null }, now).title, 'Not made yet');
  const inTheBucket = [{ at: '2026-12-25T11:59:00Z', bytes: 6_200_000 }, { at: '2026-12-25T09:00:00Z', bytes: 5_100_000 }];
  assert.match(backupVerdict({ ...report, points: inTheBucket }, now).lines[0], /^Unfold made the newest one 1 minute ago: 6,2 MB/, 'a database that came back from a backup does not know that one, the bucket does');
  assert.equal(backupVerdict({ ...report, last: null, points: inTheBucket }, now).title, 'Backed up');
  assert.match(backupVerdict({ ...report, deletesRefused: true }, now).lines.at(-1), /lifecycle rule/);
  assert.equal(restoredText({ restored: null, restore: null }), '');
  const restored = { name: 'a', at: '2026-12-25T06:00:00Z', restoredAt: '2026-12-25T11:00:00Z', because: 'asked' };
  assert.match(restoredText({ restored, restore: null }), /went back to the backup of .*, because the settings asked for it\.$/);
  assert.match(restoredText({ restored, restore: 'a' }), /Take backup\.restore out/);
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
