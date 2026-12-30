import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import { StatusBoard, ploegProbeFailure, type PloegProbe } from '../src/status.ts';
import { PloegError } from '../src/ploeg.ts';
import type { AppConfig, User } from '../src/types.ts';
import { application, login, request } from './api-support.ts';

const now = new Date();
const admin: User = { id: 'u-admin', name: 'admin', role: 'admin' };
const alice: User = { id: 'u-alice', name: 'alice', role: 'operator' };
const live = { mode: 'live', litellm: { baseUrl: 'https://gateway.example/v1', adminUrl: 'https://gateway.example' } } as unknown as AppConfig;

function board(probes: { gateway?: boolean; ploeg?: PloegProbe } = {}, config: AppConfig = live) {
  const store = new Store(':memory:');
  return { store, board: new StatusBoard(config, store, { gateway: async () => probes.gateway ?? true, ploeg: async () => probes.ploeg ?? 'ok' }) };
}

test('what stopped comes with what to check, for administrators only', async () => {
  const { board: status } = board({ gateway: false, ploeg: 'down' });
  const next = async (user: User) => Object.fromEntries((await status.report(user, now)).checks.map(check => [check.id, check.next]));
  assert.match((await next(admin)).ploeg!, /Check that Ploeg runs and reaches its database/);
  assert.match((await next(admin)).gateway!, /Check that the gateway runs/);
  assert.deepEqual(await next(alice), { ploeg: undefined, gateway: undefined });
  const { board: works } = board();
  assert.equal((await works.report(admin, now)).checks.some(check => check.next), false);
});

test('an unreachable gateway is down, an unconnected Ploeg is not in use, and probes answer from a cache', async () => {
  const { board: status } = board({ gateway: false, ploeg: 'unconfigured' });
  const first = await status.report(alice, now);
  assert.equal((await status.report(alice, now)).checks[1].checkedAt, first.checks[1].checkedAt, 'probes answer from a 15-second cache');
  const report = await status.report(alice, now);
  assert.deepEqual(report.checks.map(check => [check.id, check.state]), [['ploeg', 'not_used'], ['gateway', 'down']]);
  assert.equal(report.overall, 'down');
});

test('an open outage note sets the overall state and a resolved note stays visible for a week', async () => {
  const { store, board: status } = board();
  const note = status.addNote(admin, { severity: 'outage', text: '  Capacity is low; adding a worker.  ' });
  assert.equal(note.text, 'Capacity is low; adding a worker.');
  assert.equal((await status.report(alice)).overall, 'down');
  const resolved = status.resolveNote(admin, note.id);
  assert.equal(resolved.resolvedBy, 'admin');
  const report = await status.report(alice);
  assert.notEqual(report.overall, 'down');
  assert.deepEqual(report.notes.map(item => [item.id, Boolean(item.resolvedAt)]), [[note.id, true]]);
  assert.deepEqual(store.statusNotes(new Date(Date.now() + 8 * 24 * 3_600_000).toISOString()), []);
  assert.throws(() => status.addNote(alice, { severity: 'info', text: 'Hi' }), { status: 403 });
  assert.throws(() => status.addNote(admin, { severity: 'panic', text: 'Hi' }), { status: 400 });
  assert.throws(() => status.addNote(admin, { severity: 'info', text: ' ' }), { status: 400 });
  assert.throws(() => status.resolveNote(admin, '00000000-0000-0000-0000-000000000000'), { status: 404 });
});

test('the status API needs a signed-in person and lets only administrators post and resolve notes', async t => {
  const server = await application('live');
  t.after(() => server.close());
  const auth = await login(server.url);
  const report = await request(server.url, '/api/status', { cookie: auth.cookie });
  assert.equal(report.status, 200, report.text);
  assert.deepEqual(report.body.checks.map((check: { id: string; state: string }) => [check.id, check.state]), [['ploeg', 'not_used'], ['gateway', 'down']]);
  assert.equal((await request(server.url, '/api/status')).status, 401);
  const posted = await request(server.url, '/api/status/notes', { method: 'POST', cookie: auth.cookie, body: { severity: 'degraded', text: 'Slow starts this morning.' } });
  assert.equal(posted.status, 201, posted.text);
  assert.equal((await request(server.url, '/api/status/notes', { method: 'POST', cookie: auth.cookie, csrf: false, body: { severity: 'info', text: 'No header' } })).status, 403);
  const { hashPassword } = await import('../src/auth.ts');
  server.app.store.addUser({ id: 'u-viewer', name: 'viewer', role: 'viewer', passwordHash: await hashPassword('viewer-password-314159') });
  const viewer = await login(server.url, 'viewer', 'viewer-password-314159');
  assert.equal((await request(server.url, '/api/status', { cookie: viewer.cookie })).body.notes[0].text, 'Slow starts this morning.');
  assert.equal((await request(server.url, `/api/status/notes/${posted.body.id}/resolve`, { method: 'POST', cookie: viewer.cookie })).status, 403);
  const resolved = await request(server.url, `/api/status/notes/${posted.body.id}/resolve`, { method: 'POST', cookie: auth.cookie });
  assert.equal(resolved.status, 200, resolved.text);
  assert.equal(typeof resolved.body.resolvedAt, 'string');
});

test('the demo says its checks are not in use rather than reporting illustrative Ploeg data as live', async () => {
  const { board: status } = board({}, { mode: 'demo' } as AppConfig);
  const report = await status.report(alice);
  assert.deepEqual(report.checks.map(check => [check.id, check.state]), [['ploeg', 'not_used'], ['gateway', 'not_used']]);
  assert.match(report.checks[0].summary, /illustrative demo data/);
});

test('a refused Ploeg credential is named as such, and is not reported as a Ploeg that does not answer', async () => {
  const { board: status } = board({ ploeg: 'credential' });
  const check = (await status.report(alice)).checks.find(entry => entry.id === 'ploeg');
  assert.equal(check?.state, 'down');
  assert.match(check?.summary ?? '', /no credential that Ploeg accepts/);
  assert.doesNotMatch(check?.summary ?? '', /did not answer/);
  assert.equal(ploegProbeFailure(new PloegError(503, 'ploeg_credential_refused', 'refused')), 'credential');
  assert.equal(ploegProbeFailure(new PloegError(503, 'ploeg_credential', 'missing')), 'credential');
  assert.equal(ploegProbeFailure(new PloegError(403, 'ploeg_scope', 'no Team')), 'ok');
  assert.equal(ploegProbeFailure(new PloegError(503, 'ploeg_unconfigured', 'none')), 'unconfigured');
  assert.equal(ploegProbeFailure(new PloegError(503, 'ploeg_unavailable', 'gone')), 'down');
  assert.equal(ploegProbeFailure(new Error('other')), 'down');
});

test('a broken connection makes the workbench degraded and is named, and a connection read that fails says nothing', async () => {
  const gitlab = { kind: 'gitlab', name: 'GitLab', role: 'code' as const, accounts: [], href: '#settings/connections/gitlab' };
  const withConnections = (read: () => Promise<typeof gitlab[]>, ploeg: PloegProbe = 'ok') => new StatusBoard(live, new Store(':memory:'), { gateway: async () => true, ploeg: async () => ploeg, brokenConnections: read }).report(admin, now);
  const broken = await withConnections(async () => [gitlab]);
  assert.equal(broken.overall, 'degraded');
  assert.deepEqual(broken.brokenConnections, [gitlab]);
  const working = await withConnections(async () => []);
  assert.equal(working.overall, 'operational');
  assert.equal('brokenConnections' in working, false);
  assert.equal('brokenConnections' in await withConnections(async () => { throw new Error('unread'); }), false);
  assert.equal('brokenConnections' in await withConnections(async () => [gitlab], 'down'), false);
});
