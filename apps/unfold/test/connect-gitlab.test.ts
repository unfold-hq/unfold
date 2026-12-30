import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword } from '../src/auth.ts';
import { GitlabConnections, connectable, gitlabRefusalTable, tokenPage } from '../src/gitlab-connections.ts';
import { errorCatalogue } from '../src/error-catalogue.ts';
import { Onboarding, ploegSteps } from '../src/onboarding.ts';
import { PloegOperatorRefusal } from '../src/ploeg.ts';
import { object } from '../src/forge-connections.ts';
import { Store } from '../src/store.ts';
import { connectionApplication } from '../src/link-providers/gitlab.ts';
import type { AppConfig } from '../src/types.ts';
import { ensureIntegrationSchema } from '../src/integration-store.ts';
import { application, login, request } from './api-support.ts';
import { projectsOfCi } from '../src/gitlab-ci-files.ts';
import { approvingGitlab, nextLook } from './approving-gitlab.ts';

const serviceToken = `glpat-${randomBytes(16).toString('hex')}`;
const ownerToken = `glpat-${randomBytes(16).toString('hex')}`;
const otherToken = `glpat-${randomBytes(16).toString('hex')}`;
const flowState = `st${randomBytes(16).toString('hex')}`;
const secrets = [serviceToken, ownerToken, otherToken, flowState];

type Call = { method: string; url: string; body: Record<string, unknown> };
type FakeOptions = { served?: boolean; refuseMethod?: string; refuseComplete?: string; mints?: boolean; refuseTarget?: string; inUse?: boolean; alreadyHeld?: boolean; mintsOnceProbed?: boolean; states?: Record<string, string> };

async function fakePloeg(t: TestContext, options: FakeOptions = {}) {
  const calls: Call[] = [];
  const mints = () => options.mints === true || Boolean(options.mintsOnceProbed && calls.some(call => call.url.endsWith('/probe')));
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    calls.push({ method: req.method!, url: req.url!, body });
    const url = new URL(req.url!, 'http://ploeg.invalid');
    const path = url.pathname.replace('/api/v1/operator/', '');
    const send = (status: number, value: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...(value as object) }));
    const refuse = (status: number, code: string, message = `refused: ${code}`, extra: object = {}) => send(status, { error: { code, message, ...extra } });
    if (req.method === 'GET' && path === 'teams') return send(200, { teams: [{ id: 'bronze', paused: false, queueDepth: 0, roles: [], assignees: [], pinnedScopes: [] }] });
    if (req.method === 'GET' && path === 'connections') return send(200, { checkedAt: null, eventWindowDays: 30, boards: [], repositories: [] });
    if (req.method === 'GET' && path === 'work-items/5') return send(200, { item: { id: '5', provider: 'manual', externalId: '5', revision: 'r1', team: 'bronze', state: 'leased', title: 'Add opening hours', description: '', url: '', priority: 0, attempts: 1, infraFailures: 0, nextEligibleAt: null, createdAt: '2026-11-19T10:00:00Z', updatedAt: '2026-11-19T10:00:00Z', target: { forge: 'gitlab', owner: 'acme/web', repo: 'shop', baseBranch: 'main' }, latestShift: null, lease: null }, shifts: [], runs: [], checkpoints: [], events: [], truncated: { shifts: false, runs: false, checkpoints: false, events: false } });
    if (options.served === false && (path === 'forge-connections' || path === 'targets')) return res.writeHead(404).end();
    const connection = { id: 'gitlab-acme', port: 'forge', kind: 'gitlab', instance: 'gitlab', method: 'token', account: { id: '77', login: 'unfold-bot' }, source: 'runtime', state: 'active', invalidReason: null, canMint: mints(), label: 'Unfold service account', revision: 1, secrets: { token: { store: 'kv', path: 'forge/gitlab-acme', version: 1 } }, lastProbe: null, usedBy: [], createdBy: 'oidc-admin', createdAt: '2026-11-19T10:00:00Z', updatedBy: 'oidc-admin', updatedAt: '2026-11-19T10:00:00Z' };
    const otherGroup = { ...connection, id: 'gitlab-other', account: { id: '78', login: 'unfold-other' } };
    if (req.method === 'GET' && path === 'forge-connections') return send(200, { connections: [connection, otherGroup].filter((_, index) => calls.some(call => call.url.endsWith('/complete') && call.body.token === [serviceToken, otherToken][index])).map(entry => ({ ...entry, state: options.states?.[entry.id] ?? entry.state })), nextCursor: null });
    if (req.method === 'GET' && path === 'targets') return send(200, { targets: [] });
    if (req.method === 'POST' && path === 'connection-flows') {
      if (options.refuseMethod === body.method) return refuse(422, 'method_not_allowed');
      return send(201, { flow: { id: 'flow-1', method: body.method, port: 'forge', kind: 'gitlab', instance: body.instance, status: 'pending', expiresAt: '2026-11-19T10:15:00Z', state: flowState }, next: {} });
    }
    if (req.method === 'POST' && path === 'connection-flows/complete') {
      if (options.refuseComplete) return refuse(422, options.refuseComplete, `GitLab refused ${String(body.token)}`);
      if (options.alreadyHeld && !calls.findLast(call => call.url.endsWith('/connection-flows'))?.body.connection) return refuse(409, 'already_connected', 'That account is already a live connection.', { connection: { id: 'gitlab-acme' } });
      if (body.state === flowState && body.token === serviceToken) return send(200, { connection, replayed: false });
      if (body.state === flowState && body.token === otherToken) return send(200, { connection: otherGroup, replayed: false });
      return refuse(404, 'unknown_flow');
    }
    if (req.method === 'GET' && path === 'forge-connections/gitlab-acme/repositories') return send(200, { repositories: [{ id: '5', fullName: 'acme/web/shop', private: true, canWrite: true, registered: false, key: null }, { id: '6', fullName: 'acme/docs', private: false, canWrite: false, registered: false, key: null }], nextCursor: null });
    if (req.method === 'POST' && path === 'forge-connections/gitlab-acme/probe') return send(200, { connection, probe: {} });
    if (req.method === 'DELETE' && path === 'forge-connections/gitlab-acme') {
      if (options.inUse) return refuse(409, 'connection_in_use', 'used', { usedBy: [{ kind: 'target', id: 'acme-shop' }] });
      return send(200, { leftAtVendor: [{ kind: 'service_account', id: 'unfold-bot', url: 'https://gitlab.com/groups/acme/-/settings/service_accounts' }] });
    }
    if (req.method === 'POST' && path === 'targets') {
      if (options.refuseTarget) return refuse(422, options.refuseTarget);
      if (!mints()) {
        const refusal = { status: 422, code: 'capability_missing', message: 'GitLab connections mint no per-Run credential yet.' };
        return url.searchParams.get('dryRun') ? send(200, { dryRun: true, wouldRegister: false, refusal, target: { key: body.key }, checks: [{ name: 'capability', result: 'fail', detail: 'this gitlab connection mints no per-Run credential' }] }) : refuse(refusal.status, refusal.code, refusal.message);
      }
      const target = { key: body.key, repository: body.repository, branch: 'main', state: url.searchParams.get('dryRun') ? 'not_registered' : 'active', readiness: { state: 'ready', reasons: [] } };
      return send(url.searchParams.get('dryRun') ? 200 : 201, { target, checks: [{ name: 'granted', result: 'pass' }] });
    }
    return res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { calls, url: `http://127.0.0.1:${address.port}`, writes: () => calls.filter(call => call.method !== 'GET') };
}

async function live(t: TestContext, options: FakeOptions = {}, links?: AppConfig['links']) {
  const ploeg = await fakePloeg(t, options);
  const env = `UNFOLD_CONNECT_GITLAB_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const api = await application('live', config => {
    config.ploeg = { url: ploeg.url, tokenEnv: env, userTeams: { 'u-reader': ['bronze'] } };
    config.baseUrl = 'http://127.0.0.1';
    if (links) config.links = links;
  });
  t.after(async () => { await api.close(); delete process.env[env]; });
  const { cookie } = await login(api.url);
  return { api, ploeg, cookie };
}

function captureOutput(t: TestContext): () => string {
  const lines: string[] = [];
  const out = process.stdout.write.bind(process.stdout);
  const err = process.stderr.write.bind(process.stderr);
  process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => { lines.push(String(chunk)); return (out as (...args: unknown[]) => boolean)(chunk, ...rest); }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => { lines.push(String(chunk)); return (err as (...args: unknown[]) => boolean)(chunk, ...rest); }) as typeof process.stderr.write;
  t.after(() => { process.stdout.write = out; process.stderr.write = err; });
  return () => lines.join('');
}

function everyRow(db: { prepare(sql: string): { all(...args: unknown[]): unknown[] } }): string {
  const tables = (db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all() as { name: string }[]).map(row => row.name);
  return JSON.stringify(Object.fromEntries(tables.map(table => [table, db.prepare(`SELECT * FROM "${table.replace(/"/g, '""')}"`).all()])));
}

function assertNowhere(rows: string, output: string, responses: string[]) {
  for (const secret of secrets) {
    assert(!rows.includes(secret), `no table holds ${secret.slice(0, 6)}…`);
    assert(!output.includes(secret), `no log line holds ${secret.slice(0, 6)}…`);
    assert(responses.every(text => !text.includes(secret)), `no response holds ${secret.slice(0, 6)}…`);
  }
}

test('Connect GitLab says that Ploeg wants proof of the person before anyone makes a token for nothing', async t => {
  const { api, cookie } = await live(t);
  const { refused } = (await request(api.url, '/api/onboarding/gitlab', { cookie })).body;
  assert.equal(refused.code, 'person_token_required');
  assert.match(refused.install, /auth\.oidc[\s\S]*ploeg\.personTokens/);
});

test('an Admin pastes a service account’s token; Ploeg gets it once and Unfold keeps none of it', async t => {
  const output = captureOutput(t);
  const { api, ploeg, cookie } = await live(t);
  const responses: string[] = [];

  const overview = await request(api.url, '/api/onboarding/gitlab', { cookie });
  assert.equal(overview.status, 200, overview.text);
  assert.deepEqual(overview.body.served, { connect: true, register: true });
  assert.equal(overview.body.tokenPage, 'https://gitlab.com/-/user_settings/personal_access_tokens?name=Unfold%20setup&description=Temporary%3A%20Ploeg%20creates%20its%20service%20account%20with%20it%2C%20then%20revokes%20it.&scopes=api');
  const serviceAccount = overview.body.methods.find((entry: { method: string }) => entry.method === 'gitlab_service_account');
  assert.equal(serviceAccount.served, true, 'the pinned Ploeg serves the service-account method');
  assert.equal(serviceAccount.text, null);

  const connected = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } });
  assert.equal(connected.status, 201, connected.text);
  responses.push(connected.text);
  assert.deepEqual(connected.body.connection, { id: 'gitlab-acme', account: 'unfold-bot', state: 'active', method: 'token', canMint: false });
  assert.deepEqual(connected.body.warnings, []);
  assert.equal(connected.body.serviceAccount, null);
  assert.equal(connected.body.connection.canMint, false);
  const [start, complete] = ploeg.writes();
  assert.deepEqual(start.body, { port: 'forge', kind: 'gitlab', instance: 'gitlab', method: 'token', label: 'Unfold service account' });
  assert.deepEqual(complete.body, { state: flowState, token: serviceToken }, 'the token is relayed once, in a request body');
  assert(ploeg.calls.every(call => secrets.every(secret => !call.url.includes(secret))), 'no token or state travels in a path or query');

  const after = await request(api.url, '/api/onboarding/gitlab', { cookie });
  responses.push(after.text);
  assert.deepEqual(after.body.accounts.map((entry: { connection: string; account: string; state: string }) => [entry.connection, entry.account, entry.state]), [['gitlab-acme', 'unfold-bot', 'active']]);

  const granted = await request(api.url, '/api/onboarding/gitlab/connections/gitlab-acme/repositories', { cookie });
  responses.push(granted.text);
  assert.deepEqual(granted.body.repositories.map((entry: { repository: string; canWrite: boolean }) => [entry.repository, entry.canWrite]), [['acme/web/shop', true], ['acme/docs', false]], 'subgroup paths are kept');

  const dry = await request(api.url, '/api/onboarding/gitlab/targets', { method: 'POST', cookie, body: { connection: 'gitlab-acme', repository: 'acme/web/shop', key: 'acme-shop', dryRun: false } });
  assert.equal(dry.status, 200, dry.text);
  responses.push(dry.text);
  assert.equal(dry.body.outcome, 'refused');
  assert.equal(dry.body.reason, 'capability_missing');
  assert.deepEqual(dry.body.checks.map((check: { name: string; result: string }) => [check.name, check.result]), [['capability', 'fail']], 'a dry run Ploeg answers without an error still tells what stands in the way');
  assert.match(dry.body.message, /cannot give each agent its own GitLab access through this connection/);
  assert.match(dry.body.message, /Ploeg says: GitLab connections mint no per-Run credential yet\./, 'Ploeg’s own reason is shown');
  assert.deepEqual(dry.body.waitsFor, ploegSteps.gitlab.mint, 'the refusal names what it waits for');
  assert.equal((api.app.store.db.prepare('SELECT count(*) AS n FROM repositories').get() as { n: number }).n, 0, 'nothing is stored');

  const checklist = await request(api.url, '/api/onboarding', { cookie });
  const stage = checklist.body.stages.find((entry: { id: string }) => entry.id === 'connect-github');
  assert.equal(stage.title, 'Connect GitLab');
  assert.equal(stage.status, 'ok');

  const account = api.app.store.db.prepare("SELECT account_id, base_url, provider FROM integration_accounts WHERE role='forge'").get() as { account_id: string; base_url: string; provider: string };
  assert.deepEqual({ ...account }, { account_id: 'gitlab-acme', base_url: 'https://gitlab.com', provider: 'gitlab' });
  const audit = JSON.stringify(api.app.store.db.prepare('SELECT * FROM audit_records').all());
  assert(audit.includes('GitLab connection gitlab-acme'), 'the Integration Account is audited');
  const rows = everyRow(api.app.store.db);
  assert(!rows.includes('forge/gitlab-acme'), 'not even the reference to the token is kept');
  assertNowhere(rows, output(), responses);
});

test('a method the installation does not allow is refused with method_not_allowed, and the page says so next time', async t => {
  const output = captureOutput(t);
  const { api, ploeg, cookie } = await live(t, { refuseMethod: 'token' });
  const refused = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } });
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.body.error.code, 'method_not_allowed');
  assert.match(refused.body.error.message, /connections\.allow does not list token/);
  assert(!ploeg.calls.some(call => call.url.endsWith('/complete')), 'the token never left Unfold');
  const overview = await request(api.url, '/api/onboarding/gitlab', { cookie });
  const token = overview.body.methods.find((entry: { method: string }) => entry.method === 'token');
  assert.equal(token.refused.code, 'method_not_allowed');
  assert.equal(token.refused.instance, 'gitlab');
  assertNowhere(everyRow(api.app.store.db), output(), [refused.text, overview.text]);
});

test('a refusal Ploeg words with the pasted token is answered without it', async t => {
  const output = captureOutput(t);
  const { api, cookie } = await live(t, { refuseComplete: 'weird_failure' });
  const refused = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } });
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.body.error.code, 'gitlab_flow_refused');
  assert.match(refused.body.error.message, /\[redacted\]/);
  assertNowhere(everyRow(api.app.store.db), output(), [refused.text]);
});

test('a token of the wrong shape and someone who is not an Admin are refused before anything is sent', async t => {
  const { api, ploeg, cookie } = await live(t);
  const short = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: 'short' } });
  assert.equal(short.status, 400);
  assert.equal(short.body.error.code, 'connection_token_invalid');
  const badGroup = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'service_account', token: ownerToken, group: '../etc' } });
  assert.equal(badGroup.body.error.code, 'invalid_input');
  api.app.store.addUser({ id: 'dev', name: 'dev', role: 'operator', passwordHash: hashPassword('dev-password-271828') });
  const { cookie: developer } = await login(api.url, 'dev', 'dev-password-271828');
  const forbidden = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie: developer, body: { method: 'token', token: serviceToken } });
  assert.equal(forbidden.status, 403);
  const target = await request(api.url, '/api/onboarding/gitlab/targets', { method: 'POST', cookie: developer, body: { connection: 'gitlab-acme', repository: 'acme/web/shop', key: 'acme-shop' } });
  assert.equal(target.status, 403);
  assert.deepEqual(ploeg.writes(), []);
});

test('until Ploeg serves the connection routes, Connect GitLab is refused with ploeg_step_unavailable', async t => {
  const { api, ploeg, cookie } = await live(t, { served: false });
  const overview = await request(api.url, '/api/onboarding/gitlab', { cookie });
  assert.deepEqual(overview.body.served, { connect: false, register: false });
  const refused = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } });
  assert.equal(refused.status, 503);
  assert.equal(refused.body.error.code, 'ploeg_step_unavailable');
  assert.deepEqual(ploeg.writes(), []);
});

test('a Ploeg that mints GitLab credentials registers the project under its GitLab address', async t => {
  const { api, cookie } = await live(t, { mints: true });
  assert.equal((await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } })).status, 201);
  const registered = await request(api.url, '/api/onboarding/gitlab/targets', { method: 'POST', cookie, body: { connection: 'gitlab-acme', repository: 'acme/web/shop', key: 'acme-shop', dryRun: false } });
  assert.equal(registered.status, 201, registered.text);
  assert.equal(registered.body.repository.key, 'gitlab.com/acme/web/shop');
  assert.equal(registered.body.repository.ploeg.target, 'acme-shop');
});

test('the first repository of a group that was empty when it was connected is added: Ploeg looks again before it refuses', async t => {
  const body = { connection: 'gitlab-acme', repository: 'acme/web/shop', key: 'acme-shop', dryRun: false };
  const connected = { method: 'POST', body: { method: 'token', token: serviceToken } };
  const { api, ploeg, cookie } = await live(t, { mintsOnceProbed: true });
  await request(api.url, '/api/onboarding/gitlab/connections', { ...connected, cookie });
  const added = await request(api.url, '/api/onboarding/gitlab/targets', { method: 'POST', cookie, body });
  assert.equal(added.status, 201, added.text);
  assert.equal(ploeg.calls.filter(call => call.url.endsWith('/probe')).length, 1);
  const never = await live(t);
  await request(never.api.url, '/api/onboarding/gitlab/connections', { ...connected, cookie: never.cookie });
  const refused = await request(never.api.url, '/api/onboarding/gitlab/targets', { method: 'POST', cookie: never.cookie, body: { ...body, dryRun: true } });
  assert.deepEqual([refused.body.outcome, refused.body.reason], ['refused', 'capability_missing']);
});

test('with a Ploeg that serves gitlab_service_account, the Owner token and group go to Ploeg once and its warning is shown', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-gitlab-'));
  const store = new Store(join(directory, 'gitlab.sqlite'));
  ensureIntegrationSchema(store.db, '2026-11-19T10:00:00.000Z');
  t.after(async () => { try { store.close(); } catch {} await rm(directory, { recursive: true, force: true }); });
  const sent: { path: string; body: unknown }[] = [];
  const facts: unknown[] = [];
  const gitlab = new GitlabConnections({
    db: store.db, store,
    ploeg: {
      isDemo: false,
      connections: async () => ({ demo: false, supported: true, checkedAt: null, eventWindowDays: 30, repositories: [], boards: [], unrouted: [], fetchedAt: '' }),
      operatorCall: async (_user, path, options) => {
        sent.push({ path, body: options?.body });
        if (path === 'connection-flows') return { flow: { id: 'flow-1', method: 'gitlab_service_account', expiresAt: '2026-11-19T10:15:00Z', state: flowState }, next: {} };
        if (path === 'connection-flows/complete') return { connection: { id: 'gitlab-acme', kind: 'gitlab', instance: 'gitlab', method: 'gitlab_service_account', account: { login: 'service_account_group_42' }, source: 'runtime', state: 'active', canMint: true }, serviceAccount: { username: 'service_account_group_42', group: 'acme', topGroup: 'acme', created: true, tokenExpiresAt: '2027-11-19T00:00:00Z' }, warnings: [{ code: 'owner_token_not_revoked', message: `Ploeg could not revoke ${ownerToken}; revoke it in GitLab.` }], replayed: false };
        throw new PloegOperatorRefusal(404, 'not_found', 'not found', {});
      },
    },
    steps: { manages: () => true, offers: () => true, connects: () => true, admit: async () => undefined, available: async () => ({ served: true }), notOptedIn: () => undefined, optedIn: () => undefined },
    repositories: { admitRegistration: () => undefined, register: () => { throw new Error('unused'); }, remove: () => undefined, reachThrough: () => undefined, repositories: () => [] },
    usedBy: () => [], audit: (_user, fact) => { facts.push(fact); }, release: () => '0.2.0-rc.130', plan: ploegSteps, gitlabUrl: 'https://gitlab.example.com/',
  });
  const admin = { id: 'admin-1', name: 'Admin', role: 'admin' as const };
  const done = await gitlab.connect(admin, { method: 'service_account', token: ownerToken, group: '/acme/' });
  assert.deepEqual(sent.map(entry => entry.path), ['connection-flows', 'connection-flows/complete']);
  assert.deepEqual(sent[0].body, { port: 'forge', kind: 'gitlab', instance: 'gitlab', method: 'gitlab_service_account', label: 'Unfold service account for acme' });
  assert.deepEqual(sent[1].body, { state: flowState, token: ownerToken, group: 'acme' });
  assert.equal(done.connection.method, 'gitlab_service_account');
  assert.deepEqual(done.warnings, [{ code: 'owner_token_not_revoked', message: 'Ploeg could not revoke [redacted]; revoke it in GitLab.' }]);
  assert.deepEqual(done.serviceAccount, { username: 'service_account_group_42', group: 'acme', topGroup: 'acme', created: true, tokenExpiresAt: '2027-11-19T00:00:00Z' });
  assert.equal(done.connection.canMint, true);
  assert.match(JSON.stringify(facts), /"serviceAccount":"service_account_group_42"/);
  assert(!JSON.stringify(facts).includes(ownerToken), 'the audit fact carries no token');
  assert.match(JSON.stringify(facts), /"group":"acme"/);
  assert(!everyRow(store.db).includes(ownerToken));
  assert.equal(tokenPage('https://gitlab.example.com/').split('?')[0], 'https://gitlab.example.com/-/user_settings/personal_access_tokens');
});

async function pinnedTo(t: TestContext, pinned: string, otherForge = false, gitlabUrl = 'https://gitlab.example.com/') {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-gitlab-'));
  const sent: string[] = [];
  const waitedLongFor: string[] = [];
  const store = new Store(join(directory, 'gitlab.sqlite'));
  ensureIntegrationSchema(store.db, '2026-11-26T10:00:00.000Z');
  t.after(async () => { try { store.close(); } catch {} await rm(directory, { recursive: true, force: true }); });
  const connections = async () => ({ demo: false, supported: true, checkedAt: null, eventWindowDays: 30, repositories: otherForge ? [{ key: 'site', label: 'site', forge: 'github', owner: 'acme', repo: 'site', baseBranch: 'main', readiness: 'ready' as const, reason: '', lastForgeEventAt: null, boards: [] }] : [], boards: [], unrouted: [], fetchedAt: '' });
  const steps = new Onboarding({ store, release: () => pinned, ploeg: { connections, routing: async () => ({ all: [] }), serves: async () => true }, config: { repositories: [], taskSources: [] } });
  const gitlab = new GitlabConnections({
    db: store.db, store,
    ploeg: {
      isDemo: false,
      connections,
      operatorCall: async (_user, path, options) => {
        sent.push(path);
        if (options?.slow) waitedLongFor.push(path);
        const method = (options?.body as { method?: string } | undefined)?.method ?? 'token';
        if (path === 'connection-flows') return { flow: { id: 'flow-1', method, expiresAt: '2026-11-26T10:15:00Z', state: flowState }, next: {} };
        if (path === 'connection-flows/complete') return { connection: { id: 'gitlab-acme', kind: 'gitlab', instance: 'gitlab', method: 'token', account: { login: 'unfold-bot' }, source: 'runtime', state: 'active', canMint: true }, replayed: false };
        throw new PloegOperatorRefusal(404, 'not_found', 'not found', {});
      },
    },
    steps,
    repositories: { admitRegistration: () => undefined, register: () => { throw new Error('unused'); }, remove: () => undefined, reachThrough: () => undefined, repositories: () => [] },
    usedBy: () => [], audit: () => undefined, release: () => pinned, plan: ploegSteps, gitlabUrl,
  });
  return { gitlab, sent, waitedLongFor, store };
}

const gitlabAdmin = { id: 'admin-1', name: 'Admin', role: 'admin' as const };

test('Ploeg 0.2.0-rc.131 is the first release that mints a Run’s GitLab credential through a connection', () => {
  assert.deepEqual(ploegSteps.gitlab.mint, { record: 'Ploeg ADR-0203', release: '0.2.0-rc.131' });
});

test('only a read that has Ploeg ask GitLab may take long, so a page is not held up by a Ploeg that is away', async t => {
  const { gitlab, sent, waitedLongFor } = await pinnedTo(t, '0.2.0-rc.131');
  await gitlab.connect(gitlabAdmin, { method: 'token', token: serviceToken });
  waitedLongFor.length = 0;
  await gitlab.tool(gitlabAdmin);
  assert.equal(sent.at(-1), 'forge-connections?limit=100');
  assert.deepEqual(waitedLongFor, []);
  await gitlab.granted(gitlabAdmin, 'gitlab-acme').catch(() => undefined);
  assert.deepEqual(waitedLongFor, ['forge-connections/gitlab-acme/repositories?limit=100']);
});

test('below Ploeg 0.2.0-rc.131, the Owner token is refused with ploeg_step_unavailable naming that release and sent nowhere', async t => {
  const output = captureOutput(t);
  const { gitlab, sent, store } = await pinnedTo(t, '0.2.0-rc.130');
  const refused = await gitlab.connect(gitlabAdmin, { method: 'service_account', token: ownerToken, group: 'acme' }).then(() => null, (error: unknown) => error as Error & { status?: number; code?: string });
  assert(refused, 'the Owner token is refused');
  assert.equal(refused.status, 503);
  assert.equal(refused.code, 'ploeg_step_unavailable');
  assert.match(refused.message, /Ploeg 0\.2\.0-rc\.131 adds it\./);
  assert.deepEqual(sent, []);
  assertNowhere(everyRow(store.db), output(), [refused.message]);
});

test('below Ploeg 0.2.0-rc.131, an installation on another forge is refused GitLab with second_forge_unsupported naming that release', async t => {
  const { gitlab, sent } = await pinnedTo(t, '0.2.0-rc.130', true);
  await assert.rejects(gitlab.connect(gitlabAdmin, { method: 'token', token: serviceToken }), (error: unknown) => error instanceof Error && (error as { code?: string }).code === 'second_forge_unsupported' && /needs Ploeg 0\.2\.0-rc\.131/.test(error.message));
  assert.deepEqual(sent, []);
});

test('from Ploeg 0.2.0-rc.131, an installation on another forge connects GitLab beside it', async t => {
  const { gitlab, sent } = await pinnedTo(t, '0.2.0-rc.131', true);
  const done = await gitlab.connect(gitlabAdmin, { method: 'token', token: serviceToken });
  assert.equal(done.connection.id, 'gitlab-acme');
  assert.deepEqual(sent, ['connection-flows', 'connection-flows/complete']);
});

test('a GitLab whose repositories Unfold could not add is refused before a token is sent, and only a repair still goes through', async t => {
  const addresses = { 'http://gitlab.example.com': /at an HTTPS address\. gitlab\.example\.com is reached without HTTPS/, 'https://gitlab.example.com:8443': /standard HTTPS port\. gitlab\.example\.com uses port 8443/, 'https://gitlab.acme.internal': /public host name\. gitlab\.acme\.internal is an IP address or a name only your own network knows/, 'https://10.0.0.7': /public host name\. 10\.0\.0\.7/ };
  for (const [address, says] of Object.entries(addresses)) {
    const { gitlab, sent } = await pinnedTo(t, '0.2.0-rc.131', false, address);
    const refused = (error: unknown) => error instanceof Error && (error as { status?: number }).status === 409 && (error as { code?: string }).code === 'forge_address_refused' && says.test(error.message);
    await assert.rejects(gitlab.connect(gitlabAdmin, { method: 'token', token: serviceToken }), refused, address);
    await assert.rejects(gitlab.granted(gitlabAdmin, 'gitlab-acme'), refused, address);
    await assert.rejects(gitlab.register(gitlabAdmin, { connection: 'gitlab-acme', repository: 'acme/shop', key: 'acme-shop' }), refused, address);
    assert.deepEqual(sent, [], address);
    assert.match((await gitlab.overview(gitlabAdmin)).addressRefused ?? '', says);
    assert.equal((await gitlab.connect(gitlabAdmin, { method: 'token', token: serviceToken, connection: 'gitlab-acme' })).connection.id, 'gitlab-acme');
  }
  assert.equal((await (await pinnedTo(t, '0.2.0-rc.131')).gitlab.overview(gitlabAdmin)).addressRefused, null);
});

test('a token pasted for a GitLab account Ploeg already holds replaces that connection’s token', async t => {
  const { api, cookie, ploeg } = await live(t, { alreadyHeld: true });
  const done = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } });
  assert.equal(done.status, 201);
  assert.equal(done.body.connection.id, 'gitlab-acme');
  const flows = ploeg.writes();
  assert.deepEqual(flows.map(call => call.body.connection ?? null), [null, null, 'gitlab-acme', null]);
  assert.equal(flows[3].body.token, serviceToken);
});

test('a token pasted to repair a connection names that connection from the first call', async t => {
  const { api, cookie, ploeg } = await live(t, { alreadyHeld: true });
  const done = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken, connection: 'gitlab-acme' } });
  assert.equal(done.status, 201, done.text);
  assert.deepEqual(ploeg.writes().map(call => call.body.connection ?? null), ['gitlab-acme', null]);
  assert.equal((await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken, connection: '../x' } })).status, 400);
});

test('a connection made before GitLab got its present address is repaired like any other', async t => {
  const { api, cookie } = await live(t, { alreadyHeld: true });
  const paste = () => request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken, connection: 'gitlab-acme' } });
  assert.equal((await paste()).status, 201);
  api.app.store.db.prepare("UPDATE integration_accounts SET base_url='https://gitlab.old.example.com' WHERE role='forge'").run();
  const repaired = await paste();
  assert.equal(repaired.status, 201, repaired.text);
  const accounts = api.app.store.db.prepare("SELECT account_id, base_url FROM integration_accounts WHERE role='forge'").all().map(row => ({ ...row }));
  assert.deepEqual(accounts, [{ account_id: 'gitlab-acme', base_url: 'https://gitlab.com' }]);
});

test('a repository added before GitLab got its present address stays with its connection, and its work still says what it waits for', async t => {
  const states: Record<string, string> = {};
  const { api, cookie } = await live(t, { states, mints: true });
  const call = async (path: string, body?: unknown, method = body ? 'POST' : 'GET') => { const done = await request(api.url, path, { method, cookie, ...(body ? { body } : {}) }); assert.ok(done.status < 300, done.text); return done.body; };
  await call('/api/onboarding/gitlab/connections', { method: 'token', token: serviceToken });
  await call('/api/onboarding/gitlab/targets', { connection: 'gitlab-acme', repository: 'acme/web/shop', key: 'acme-shop', dryRun: false });
  api.app.store.db.prepare("UPDATE repositories SET key=replace(key, 'gitlab.com', 'gitlab.old.example.com'), body=replace(body, 'gitlab.com', 'gitlab.old.example.com')").run();
  const [repository] = (await call('/api/onboarding/gitlab')).repositories;
  assert.deepEqual([repository.repository, repository.connection], ['acme/web/shop', 'gitlab-acme']);
  states['gitlab-acme'] = 'invalid';
  assert.equal((await call('/api/ploeg/work-items/5')).brokenConnection.name, 'GitLab');
});

test('one broken GitLab account of two is named on Connections and in New project, where the other one still offers repositories', async t => {
  const { api, cookie } = await live(t, { states: { 'gitlab-acme': 'invalid' } });
  for (const token of [serviceToken, otherToken]) assert.equal((await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token } })).status, 201);
  const gitlab = (tools: { kind: string }[]) => tools.find(tool => tool.kind === 'gitlab') as unknown as { state: string; lost: string[]; accounts?: { account: string }[] };
  const connections = gitlab((await request(api.url, '/api/onboarding', { cookie })).body.tools);
  assert.deepEqual([connections.state, connections.lost], ['broken', ['unfold-bot']]);
  const setup = gitlab((await request(api.url, '/api/client-projects/options', { cookie })).body.forges);
  assert.deepEqual([setup.lost, setup.accounts?.map(entry => entry.account)], [['unfold-bot'], ['unfold-other']]);
});

test('a GitLab connection that broke is on Status with its repair for an administrator, and without it for others', async t => {
  const states: Record<string, string> = {};
  const { api, cookie } = await live(t, { states });
  assert.equal((await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } })).status, 201);
  states['gitlab-acme'] = 'invalid';
  api.app.store.addUser({ id: 'u-dev', name: 'dev', role: 'operator', passwordHash: hashPassword('test-dev-password-314159') });
  const other = await login(api.url, 'dev', 'test-dev-password-314159');
  const status = async (session: string) => (await request(api.url, '/api/status', { cookie: session })).body.brokenConnections;
  assert.deepEqual(await status(cookie), [{ kind: 'gitlab', name: 'GitLab', role: 'code', accounts: [], href: '#settings/connections/gitlab' }]);
  assert.equal((await status(other.cookie))[0].href, null);
});

test('the Work Item a broken GitLab connection holds back says so, with the repair for an administrator only', async t => {
  const states: Record<string, string> = {};
  const { api, cookie } = await live(t, { states, mints: true });
  assert.equal((await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } })).status, 201);
  api.app.store.addUser({ id: 'u-reader', name: 'dev', role: 'operator', passwordHash: hashPassword('test-dev-password-314159') });
  const other = await login(api.url, 'dev', 'test-dev-password-314159');
  const held = async (session: string) => { const read = await request(api.url, '/api/ploeg/work-items/5', { cookie: session }); assert.equal(read.status, 200, read.text); return read.body.brokenConnection; };
  const added = await request(api.url, '/api/onboarding/gitlab/targets', { method: 'POST', cookie, body: { connection: 'gitlab-acme', repository: 'acme/web/shop', key: 'acme-shop', dryRun: false } });
  assert.equal(added.status, 201, added.text);
  states['gitlab-acme'] = 'invalid';
  const broken = { kind: 'gitlab', name: 'GitLab', role: 'code', accounts: [], href: '#settings/connections/gitlab' };
  assert.deepEqual(await held(cookie), broken);
  assert.deepEqual(await held(other.cookie), { ...broken, href: null });
});

test('a GitLab project refused for its webhook or the account’s role is shown with the fix', async t => {
  for (const [code, words] of [['webhook_base_missing', /PLOEG_PUBLIC_WEBHOOK_BASE/], ['webhook_failed', /refused the project webhook/], ['grant_insufficient', /needs the Maintainer role/]] as const) {
    const { api, cookie } = await live(t, { refuseTarget: code });
    assert.equal((await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } })).status, 201);
    const dry = await request(api.url, '/api/onboarding/gitlab/targets', { method: 'POST', cookie, body: { connection: 'gitlab-acme', repository: 'acme/web/shop', key: 'acme-shop' } });
    assert.equal(dry.body.outcome, 'refused');
    assert.equal(dry.body.reason, code);
    assert.match(dry.body.message, words);
    assert.equal(dry.body.waitsFor, undefined);
  }
});

test('removing a GitLab connection shows what Ploeg left at GitLab and forgets the Integration Account', async t => {
  const { api, ploeg, cookie } = await live(t);
  assert.equal((await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } })).status, 201);
  const removed = await request(api.url, '/api/onboarding/gitlab/connections/gitlab-acme', { method: 'DELETE', cookie });
  assert.equal(removed.status, 200, removed.text);
  assert.deepEqual(removed.body, { removed: 'gitlab-acme', leftAtVendor: [{ kind: 'service_account', id: 'unfold-bot', url: 'https://gitlab.com/groups/acme/-/settings/service_accounts' }] });
  assert.equal(ploeg.calls.filter(call => call.method === 'DELETE').length, 1);
  assert.equal((api.app.store.db.prepare("SELECT count(*) AS n FROM integration_accounts WHERE role='forge'").get() as { n: number }).n, 0);
  assert.match(JSON.stringify(api.app.store.db.prepare('SELECT * FROM audit_records').all()), /delete/i);
});

test('a GitLab connection a registered repository still uses is not removed', async t => {
  const { api, cookie } = await live(t, { inUse: true });
  assert.equal((await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'token', token: serviceToken } })).status, 201);
  const refused = await request(api.url, '/api/onboarding/gitlab/connections/gitlab-acme', { method: 'DELETE', cookie });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'connection_in_use');
  assert.equal((api.app.store.db.prepare("SELECT count(*) AS n FROM integration_accounts WHERE role='forge'").get() as { n: number }).n, 1);
});

test('every code Connect GitLab answers with is in the error catalogue', () => {
  for (const { code, status } of gitlabRefusalTable) {
    assert(Object.hasOwn(errorCatalogue, code), `${code} is in the catalogue`);
    assert(errorCatalogue[code].status.includes(status), `${code} lists ${status}`);
  }
});

test('listing a connection’s repositories asks Ploeg with the slow timeout, because a group-wide grant pages through many projects', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-gitlab-'));
  const store = new Store(join(directory, 'gitlab.sqlite'));
  ensureIntegrationSchema(store.db, '2026-11-20T10:00:00.000Z');
  t.after(async () => { try { store.close(); } catch {} await rm(directory, { recursive: true, force: true }); });
  const calls: { path: string; slow: boolean | undefined; method: string | undefined }[] = [];
  const gitlab = new GitlabConnections({
    db: store.db, store,
    ploeg: {
      isDemo: false,
      connections: async () => ({ demo: false, supported: true, checkedAt: null, eventWindowDays: 30, repositories: [], boards: [], unrouted: [], fetchedAt: '' }),
      operatorCall: async (_user, path, options) => {
        calls.push({ path, slow: options?.slow, method: options?.method });
        if (path.startsWith('forge-connections/gitlab-acme/repositories')) return { repositories: [{ id: '5', fullName: 'acme/web/shop', private: true, canWrite: true, registered: false, key: null }], nextCursor: null };
        throw new PloegOperatorRefusal(404, 'not_found', 'not found', {});
      },
    },
    steps: { manages: () => true, offers: () => true, connects: () => true, admit: async () => undefined, available: async () => ({ served: true }), notOptedIn: () => undefined, optedIn: () => undefined },
    repositories: { admitRegistration: () => undefined, register: () => { throw new Error('unused'); }, remove: () => undefined, reachThrough: () => undefined, repositories: () => [] },
    usedBy: () => [], audit: () => undefined, release: () => '0.2.0-rc.130', plan: ploegSteps, gitlabUrl: 'https://gitlab.example.com/',
  });
  const listed = await gitlab.granted({ id: 'admin-1', name: 'Admin', role: 'admin' as const }, 'gitlab-acme');
  assert.deepEqual(listed.repositories.map(entry => entry.repository), ['acme/web/shop']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].slow, true, 'the listing gets the 45 second timeout, not the default 5');
  assert.equal(calls[0].method, undefined, 'the listing stays a GET');
});

test('an approval connects only groups GitLab makes a service account in: owned, under an owned top-level group, and still there', () => {
  const owned = [
    { full_path: 'acme/web', name: 'Web' }, { full_path: 'acme', name: 'Acme' }, { full_path: 'someone-else/ours', name: 'Ours' },
    { full_path: 'old', name: 'Old', archived: true }, { full_path: 'gone', name: 'Gone', marked_for_deletion_on: '2026-12-31' }, { full_path: 'old/shop', name: 'Shop' }, { full_path: 7 }, {},
  ];
  assert.deepEqual(connectable(owned), [{ path: 'acme', name: 'Acme' }, { path: 'acme/web', name: 'Web' }]);
});

type Held = { id: string; group?: string; repository?: string; state: string };
type Target = { key: string; repository: string; connection: string; revision: number; source: string };

async function approving(t: TestContext, options: { refuse?: (reach: string) => string; held?: Held[]; targets?: Target[]; refuseMove?: string; looksUntilReached?: number } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-gitlab-'));
  const store = new Store(join(directory, 'gitlab.sqlite'));
  ensureIntegrationSchema(store.db, '2026-11-19T10:00:00.000Z');
  t.after(async () => { try { store.close(); } catch {} await rm(directory, { recursive: true, force: true }); });
  const fake = await approvingGitlab(t);
  const sent: Record<string, unknown>[] = [];
  const repaired: unknown[] = [];
  const moved: unknown[] = [];
  const looks: string[] = [];
  const pauses: number[] = [];
  const made: Held[] = [];
  const through = new Map((options.targets ?? []).map(({ key, connection }) => [key, connection]));
  const connectionOf = (id: string, state = 'active') => ({ id, kind: 'gitlab', instance: 'gitlab', method: 'gitlab_service_account', account: { login: id.replace('gitlab', 'unfold') }, source: 'runtime', state, canMint: true });
  for (const { id, group, repository } of options.held ?? []) store.db.prepare("INSERT INTO integration_accounts(id,tenant,role,provider,base_url,account_id,created_at,body) VALUES(?,'default','forge','gitlab','https://gitlab.example.com',?,'2026-12-01T10:00:00.000Z',?)").run(`ia-${id}`, id, JSON.stringify({ id: `ia-${id}`, tenant: 'default', role: 'forge', provider: 'gitlab', baseUrl: 'https://gitlab.example.com', ploegConnection: id, account: id, group, repository, state: 'active', createdAt: '2026-12-01T10:00:00.000Z', createdBy: 'Admin' }));
  const gitlab = new GitlabConnections({
    db: store.db, store,
    ploeg: {
      isDemo: false,
      connections: async () => ({ demo: false, supported: true, checkedAt: null, eventWindowDays: 30, repositories: [], boards: [], unrouted: [], fetchedAt: '' }),
      operatorCall: async (_user, path, call) => {
        if (path.startsWith('forge-connections?') && options.held) return { connections: [...options.held, ...made].map(entry => connectionOf(entry.id, entry.state)), nextCursor: null };
        if (path === 'connection-flows') { repaired.push(object(call?.body).connection); return { flow: { id: 'flow-1', method: 'gitlab_service_account', state: flowState }, next: {} }; }
        if (path === 'targets' && options.targets) return { targets: options.targets };
        if (path.startsWith('targets/') && call?.method === 'PUT') {
          if (looks.length < (options.looksUntilReached ?? 0)) throw new PloegOperatorRefusal(422, 'capability_missing', 'refused', {});
          if (options.refuseMove) throw new PloegOperatorRefusal(412, options.refuseMove, 'refused', {});
          moved.push([path, call.body, call.ifMatch]);
          return { target: {} };
        }
        if (path.endsWith('/probe')) {
          looks.push(path);
          return { connection: { ...connectionOf(path.split('/')[1]), canMint: looks.length >= (options.looksUntilReached ?? 0) } };
        }
        if (path !== 'connection-flows/complete') throw new PloegOperatorRefusal(404, 'not_found', 'not found', {});
        sent.push(call?.body as Record<string, unknown>);
        const { project } = object(call?.body);
        const group = String(project ?? object(call?.body).group).replaceAll('/', '-');
        const refusal = options.refuse?.(String(project ?? group));
        if (refusal) throw new PloegOperatorRefusal(422, refusal, 'refused', {});
        const id = String(repaired.at(-1) ?? `gitlab-${group}`);
        const stood = [...options.held ?? [], ...made].find(entry => entry.id === id);
        if (stood) stood.state = 'active'; else made.push({ id, state: 'active' });
        return { connection: connectionOf(id), serviceAccount: { username: `unfold-${group}`, ...(project ? { project } : { group, topGroup: group }), created: true }, warnings: [{ code: 'owner_token_not_revoked', message: 'Revoke it in GitLab.' }], replayed: false };
      },
    },
    steps: { manages: user => user.role === 'admin', offers: () => true, connects: () => true, admit: async () => undefined, available: async () => ({ served: true }), notOptedIn: () => undefined, optedIn: () => undefined },
    repositories: { admitRegistration: () => undefined, register: () => { throw new Error('unused'); }, remove: () => undefined, reachThrough: (_user, id, connection) => { through.set(id, connection); }, repositories: () => (options.targets ?? []).map(({ key, repository }) => ({ id: key, key: `gitlab.example.com/${repository}`, tenant: 'default', name: repository, provider: 'gitlab', url: `https://gitlab.example.com/${repository}`, baseBranch: 'main', source: 'stored', ploeg: { target: key, connection: through.get(key)! } })) as never },
    usedBy: () => [], audit: () => undefined, release: () => '0.2.0-rc.240', plan: ploegSteps,
    pause: async ms => { pauses.push(ms); },
    gitlabUrl: 'https://gitlab.example.com', application: { name: 'GitLab', origin: fake.base, clientId: 'application-id-1234', scope: 'api' },
    fetch: ((input: string, init?: RequestInit) => fetch(input.replace('https://gitlab.example.com', fake.base), init)) as typeof fetch,
  });
  return { gitlab, fake, sent, repaired, moved, looks, pauses, through, store, admin: { id: 'admin-1', name: 'Admin', role: 'admin' as const } };
}

test('a group on gitlab.com is connected through the application of Unfold itself, and at another GitLab through the configured one', () => {
  const at = (gitlab?: { baseUrl: string; clientId?: string }) => connectionApplication({ ...(gitlab ? { links: { gitlab: { ...gitlab, scopes: ['read_api'] } } } : {}) } as AppConfig);
  const own = at();
  assert.deepEqual([own?.origin, own?.scope], ['https://gitlab.com', 'api']);
  assert.match(own!.clientId, /^[0-9a-f]{64}$/);
  assert.deepEqual(at({ baseUrl: 'https://gitlab.com/', clientId: 'only-links-accounts' }), own);
  assert.deepEqual(at({ baseUrl: 'https://gitlab.example.com', clientId: 'application-id-1234' }), { name: 'GitLab', origin: 'https://gitlab.example.com', clientId: 'application-id-1234', scope: 'api' });
  assert.equal(at({ baseUrl: 'https://gitlab.example.com' }), undefined);
});

test('an Owner approves Unfold in GitLab and chooses a group; nobody makes a token and Unfold keeps none', async t => {
  const { gitlab, fake, sent, store, admin } = await approving(t);
  assert.equal((await gitlab.overview(admin)).approval, true);
  const started = await gitlab.approve(admin, {});
  assert.deepEqual(fake.asked, [{ client_id: 'application-id-1234', scope: 'api' }]);
  await nextLook();
  assert.deepEqual(await gitlab.approval(admin, started.id), { state: 'waiting' });
  await assert.rejects(gitlab.connect(admin, { method: 'service_account', approval: started.id, group: 'acme' }), (error: { code?: string }) => error.code === 'approval_over');
  fake.groups = [...Array.from({ length: 100 }, (_, index) => ({ full_path: `acme/t${index}`, name: `T${index}` })), { full_path: 'acme', name: 'Acme' }];
  fake.approve(ownerToken);
  await nextLook();
  const given = await gitlab.approval(admin, started.id);
  assert(given.state === 'approved');
  assert.equal(given.login, 'ada');
  assert.equal(given.groups.length, 101, 'every page of groups is read');
  assert(fake.pages.filter(search => search.includes('min_access_level=50')).length === 2);
  assert(!JSON.stringify(given).includes(ownerToken));
  const done = await gitlab.connect(admin, { method: 'service_account', approval: started.id, group: 'acme' });
  assert.deepEqual(sent, [{ state: flowState, token: ownerToken, group: 'acme' }]);
  assert.deepEqual(fake.revoked.sort(), [ownerToken, `${ownerToken}-refresh`]);
  assert.deepEqual(done.warnings, [], 'Unfold withdrew the approval itself, so nothing is left to do by hand');
  assert.deepEqual(await gitlab.approval(admin, started.id), { state: 'over', reason: 'expired' });
  assert(!everyRow(store.db).includes(ownerToken));
});

async function approvedFor(gitlab: GitlabConnections, fake: Awaited<ReturnType<typeof approvingGitlab>>, admin: { id: string; name: string; role: 'admin' }, paths: string[]) {
  fake.groups = paths.map(path => ({ full_path: path, name: path }));
  fake.approve(ownerToken);
  const { id } = await gitlab.approve(admin, {});
  await nextLook();
  return id;
}

test('one approval connects every top-level group its Owner has, repairs the broken one and leaves the working one alone', async t => {
  const { gitlab, fake, sent, repaired, store, admin } = await approving(t, {
    refuse: group => group === 'beta' ? 'probe_failed' : '',
    held: [{ id: 'gitlab-old', group: 'delta', state: 'invalid' }, { id: 'gitlab-fine', group: 'epsilon', state: 'active' }, { id: 'gitlab-part', group: 'acme/web', state: 'active' }],
  });
  const id = await approvedFor(gitlab, fake, admin, ['acme', 'acme/web', 'beta', 'delta', 'epsilon', 'someone-else/ours']);
  const done = await gitlab.connectEverything(admin, id);
  assert.deepEqual(done.connected, ['acme', 'delta', 'epsilon']);
  assert.deepEqual(done.refused.map(({ group, code }) => [group, code]), [['beta', 'gitlab_flow_refused']]);
  assert.match(done.refused[0].message, /did not let Unfold make an account there/);
  assert.deepEqual([done.login, done.warnings], ['ada', []]);
  assert.deepEqual(sent.map(({ group }) => group), ['acme', 'beta', 'delta'], 'a group above another reaches it too, and one that works needs nothing');
  assert.deepEqual(repaired, [undefined, undefined, 'gitlab-old']);
  assert.deepEqual(fake.revoked.sort(), [ownerToken, `${ownerToken}-refresh`]);
  assert(!everyRow(store.db).includes(ownerToken));
  assert(!JSON.stringify(done).includes(ownerToken));
});

test('one approval gives each chosen repository an account of its own, and is withdrawn only when the person is done', async t => {
  const { gitlab, fake, sent, store, admin } = await approving(t, { held: [], refuse: reach => reach === 'acme/closed' ? 'probe_failed' : '' });
  fake.projects = [{ path_with_namespace: 'acme/closed' }, { path_with_namespace: 'acme/shop' }, { path_with_namespace: 'acme/web/site' }, { path_with_namespace: 'acme/old', archived: true }, { path_with_namespace: 'acme/gone', marked_for_deletion_on: '2026-12-31' }];
  const id = await approvedFor(gitlab, fake, admin, ['acme']);
  const given = async () => { const answer = await gitlab.approval(admin, id); assert(answer.state === 'approved'); return answer.repositories; };
  assert.deepEqual(await given(), ['acme/closed', 'acme/shop', 'acme/web/site'].map(path => ({ path, own: false, shared: false })));
  assert(fake.pages.some(search => search.includes('min_access_level=40')), 'a Maintainer of a repository is enough');
  assert.deepEqual(await gitlab.connectRepository(admin, id, { repository: 'acme/shop' }), { repository: 'acme/shop', connection: 'gitlab-acme-shop', account: 'unfold-acme-shop', moved: false, reads: [], unread: [] });
  await assert.rejects(gitlab.connectRepository(admin, id, { repository: 'acme/closed' }), (error: Error) => /need to be Maintainer of it, and your GitLab needs version 18\.11/.test(error.message));
  await gitlab.connectRepository(admin, id, { repository: 'acme/web/site' });
  assert.deepEqual(sent, ['acme/shop', 'acme/closed', 'acme/web/site'].map(project => ({ state: flowState, token: ownerToken, project })));
  assert.deepEqual((await given()).map(({ path, own }) => [path, own]), [['acme/closed', false], ['acme/shop', true], ['acme/web/site', true]]);
  assert.deepEqual((await gitlab.usableConnections(admin)).map(({ id, repository }) => [id, repository]), [['gitlab-acme-shop', 'acme/shop'], ['gitlab-acme-web-site', 'acme/web/site']]);
  await gitlab.connectRepository(admin, id, { repository: 'acme/shop' });
  assert.equal(sent.length, 3, 'a repository with an account that works gets no second one');
  assert.deepEqual(fake.revoked, []);
  assert.deepEqual(await gitlab.cancelApproval(admin, id), { withdrawn: true });
  assert.deepEqual(fake.revoked.sort(), [ownerToken, `${ownerToken}-refresh`]);
  await assert.rejects(gitlab.connectRepository(admin, id, { repository: 'acme/shop' }), (error: { code?: string }) => error.code === 'approval_over');
  assert(!everyRow(store.db).includes(ownerToken));
});

const ciOfShop = {
  merged_yaml: 'check:\n  script:\n  - git clone "https://gitlab-ci-token:${CI_JOB_TOKEN}@${CI_SERVER_HOST}/acme/tools.git"\n  - npm config set "@acme:registry" "${CI_API_V4_URL}/projects/77/packages/npm/"\n  - git clone https://gitlab.example.com/acme/shop.git\n',
  includes: [
    { type: 'component', location: 'gitlab.example.com/acme/ci/parts/check@1.0.0', extra: {}, context_project: 'acme/shop' },
    { type: 'local', location: 'templates/base.yml', extra: {}, context_project: 'acme/ci/parts' },
    { type: 'file', location: 'open.yml', extra: { project: 'acme/open', ref: 'HEAD' }, context_project: 'acme/shop' },
  ],
};
const asOwner = { group_access: { access_level: 50 }, project_access: null };
const shopWithCi = [
  { path_with_namespace: 'acme/shop', visibility: 'private', permissions: asOwner, lint: ciOfShop },
  { path_with_namespace: 'acme/ci/parts', visibility: 'private', permissions: asOwner },
  { path_with_namespace: 'acme/tools', visibility: 'private', permissions: asOwner },
  { path_with_namespace: 'acme/packages', id: 77, visibility: 'private', permissions: asOwner },
  { path_with_namespace: 'acme/open', visibility: 'public', permissions: asOwner },
];

test('the account of a repository may also read the private repositories its CI uses, when an Owner approves', async t => {
  const { gitlab, fake, sent, admin } = await approving(t, { held: [] });
  fake.projects = shopWithCi;
  const id = await approvedFor(gitlab, fake, admin, ['acme']);
  const reads = ['acme/ci/parts', 'acme/packages', 'acme/tools'];
  const done = await gitlab.connectRepository(admin, id, { repository: 'acme/shop' });
  assert.deepEqual([done.reads, done.unread], [reads, []]);
  assert.deepEqual(sent, [{ state: flowState, token: ownerToken, project: 'acme/shop', reads }]);
  assert.deepEqual((await gitlab.overview(admin)).accounts.map(entry => [entry.repository, entry.reads, entry.unread]), [['acme/shop', reads, undefined]]);
});

test('without an Owner the account reaches its repository alone, and Unfold says which CI files it may not read', async t => {
  const { gitlab, fake, sent, admin } = await approving(t, { held: [] });
  fake.projects = shopWithCi.filter(({ path_with_namespace: path }) => path !== 'acme/tools');
  const id = await approvedFor(gitlab, fake, admin, []);
  const done = await gitlab.connectRepository(admin, id, { repository: 'acme/shop' });
  assert.deepEqual([done.reads, done.unread], [[], ['acme/ci/parts', 'acme/packages', 'acme/tools']]);
  assert.deepEqual(sent, [{ state: flowState, token: ownerToken, project: 'acme/shop' }]);
});

test('a CI configuration names other projects by include, component, clone and package registry, and nothing else', () => {
  assert.deepEqual(projectsOfCi(ciOfShop, 'acme/shop', 'gitlab.example.com').sort(), ['77', 'acme/ci/parts', 'acme/open', 'acme/tools']);
  assert.deepEqual(projectsOfCi({ merged_yaml: 'a: https://github.com/acme/other.git https://gitlab.example.com/../x.git', includes: null }, 'acme/shop', 'gitlab.example.com'), []);
  for (const nothing of [undefined, null, 'text', { includes: 7 }]) assert.deepEqual(projectsOfCi(nothing, 'acme/shop', 'gitlab.example.com'), []);
});

const shopTarget = { key: 'acme-shop', repository: 'acme/shop', connection: 'gitlab-acme', revision: 4, source: 'runtime' };

test('a repository agents reach through a group moves to its own account and keeps its place in Ploeg', async t => {
  const { gitlab, fake, moved, through, admin } = await approving(t, { held: [{ id: 'gitlab-acme', group: 'acme', state: 'active' }], targets: [shopTarget] });
  fake.projects = [{ path_with_namespace: 'acme/shop' }];
  const id = await approvedFor(gitlab, fake, admin, []);
  const given = await gitlab.approval(admin, id);
  assert.deepEqual(given.state === 'approved' && given.repositories, [{ path: 'acme/shop', own: false, shared: true }]);
  assert.equal((await gitlab.connectRepository(admin, id, { repository: 'acme/shop' })).moved, true);
  assert.deepEqual(moved, [['targets/acme-shop', { connection: 'gitlab-acme-shop' }, '"4"']]);
  assert.equal(through.get('acme-shop'), 'gitlab-acme-shop');
  assert.equal((await gitlab.connectRepository(admin, id, { repository: 'acme/shop' })).moved, false);
});

test('a repository moves to its new account although GitLab lets that account in a moment later', async t => {
  const { gitlab, fake, looks, pauses, moved, through, admin } = await approving(t, { held: [{ id: 'gitlab-acme', group: 'acme', state: 'active' }], targets: [shopTarget], looksUntilReached: 3 });
  const id = await approvedFor(gitlab, fake, admin, []);
  assert.equal((await gitlab.connectRepository(admin, id, { repository: 'acme/shop' })).moved, true);
  assert.deepEqual(looks, Array(3).fill('forge-connections/gitlab-acme-shop/probe'));
  assert.deepEqual(pauses, [1_000, 2_000]);
  assert.equal(moved.length, 1);
  assert.equal(through.get('acme-shop'), 'gitlab-acme-shop');
});

test('an account GitLab never lets in is refused after a while, and the repository stays where it is', async t => {
  const { gitlab, fake, pauses, moved, through, admin } = await approving(t, { held: [{ id: 'gitlab-acme', group: 'acme', state: 'active' }], targets: [shopTarget], looksUntilReached: 100 });
  fake.projects = [{ path_with_namespace: 'acme/shop' }];
  const id = await approvedFor(gitlab, fake, admin, []);
  await assert.rejects(gitlab.connectRepository(admin, id, { repository: 'acme/shop' }), /cannot give each agent its own GitLab access/);
  assert.equal(pauses.length, 4);
  const given = await gitlab.approval(admin, id);
  assert.deepEqual(given.state === 'approved' && given.repositories, [{ path: 'acme/shop', own: false, shared: true }], 'the repository can be chosen again');
  assert.deepEqual(moved, []);
  assert.equal(through.get('acme-shop'), 'gitlab-acme');
});

test('a move Ploeg refuses leaves the repository where it is, and another try only moves it', async t => {
  const options = { held: [{ id: 'gitlab-acme', group: 'acme', state: 'active' }], targets: [shopTarget], refuseMove: 'revision_stale' };
  const { gitlab, fake, sent, through, admin } = await approving(t, options);
  const id = await approvedFor(gitlab, fake, admin, []);
  await assert.rejects(gitlab.connectRepository(admin, id, { repository: 'acme/shop' }), /Somebody changed this repository just now/);
  assert.equal(through.get('acme-shop'), 'gitlab-acme');
  options.refuseMove = '';
  assert.equal((await gitlab.connectRepository(admin, id, { repository: 'acme/shop' })).moved, true);
  assert.equal(sent.length, 1);
});

test('a broken account of one repository is repaired as the same account, and only a repository path is taken', async t => {
  const { gitlab, fake, repaired, admin } = await approving(t, { held: [{ id: 'gitlab-acme-shop', repository: 'acme/shop', state: 'invalid' }] });
  const id = await approvedFor(gitlab, fake, admin, []);
  assert.equal((await gitlab.connectRepository(admin, id, { repository: 'acme/shop' })).connection, 'gitlab-acme-shop');
  assert.deepEqual(repaired, ['gitlab-acme-shop']);
  for (const repository of ['acme', '../shop', 'acme/../shop', '', 7, undefined]) await assert.rejects(gitlab.connectRepository(admin, id, { repository }), (error: { code?: string }) => error.code === 'invalid_input');
});

test('when GitLab refuses every group nothing is connected, the reason is the answer, and the approval can be used again', async t => {
  let refusal = 'probe_failed';
  const { gitlab, fake, admin } = await approving(t, { refuse: () => refusal });
  const id = await approvedFor(gitlab, fake, admin, ['acme', 'beta']);
  await assert.rejects(gitlab.connectEverything(admin, id), (error: { code?: string }) => error.code === 'gitlab_flow_refused');
  assert.deepEqual(fake.revoked, []);
  refusal = '';
  assert.deepEqual((await gitlab.connectEverything(admin, id)).connected, ['acme', 'beta']);
  await assert.rejects(gitlab.connectEverything(admin, id), (error: { code?: string }) => error.code === 'approval_over', 'an approval connects once');
});

test('a group GitLab refuses can be swapped for another without approving again', async t => {
  let refusal = 'probe_failed';
  const { gitlab, fake, admin } = await approving(t, { refuse: () => refusal });
  fake.approve(ownerToken);
  const { id } = await gitlab.approve(admin, {});
  await nextLook();
  await assert.rejects(gitlab.connect(admin, { method: 'service_account', approval: id, group: 'acme' }), (error: Error) => /did not let Unfold make an account there/.test(error.message) && !/token/i.test(error.message));
  assert.deepEqual(fake.revoked, []);
  refusal = '';
  assert.equal((await gitlab.connect(admin, { method: 'service_account', approval: id, group: 'acme' })).connection.id, 'gitlab-acme');
});

test('an approval GitLab did not confirm as withdrawn is left to the person, and cancelling withdraws it', async t => {
  const { gitlab, fake, admin } = await approving(t);
  fake.refuseRevoke = true;
  fake.approve(ownerToken);
  const { id } = await gitlab.approve(admin, {});
  await nextLook();
  const done = await gitlab.connect(admin, { method: 'service_account', approval: id, group: 'acme' });
  assert.deepEqual(done.warnings.map(entry => entry.code), ['approval_not_withdrawn']);
  fake.refuseRevoke = false;
  const again = await gitlab.approve(admin, {});
  await nextLook();
  await gitlab.approval(admin, again.id).catch(() => undefined);
  fake.revoked.length = 0;
  await gitlab.cancelApproval(admin, again.id);
  assert.deepEqual(fake.revoked.sort(), [ownerToken, `${ownerToken}-refresh`]);
});

test('only an administrator starts, reads or cancels an approval, and without an application there is none', async t => {
  const { gitlab, fake } = await approving(t);
  const colleague = { id: 'user-2', name: 'Grace', role: 'operator' as const };
  for (const refused of [gitlab.approve(colleague, {}), gitlab.approval(colleague, 'some-approval-id-1'), gitlab.cancelApproval(colleague, 'some-approval-id-1'), gitlab.connectEverything(colleague, 'some-approval-id-1'), gitlab.connectRepository(colleague, 'some-approval-id-1', { repository: 'acme/shop' })]) await assert.rejects(refused, (error: { code?: string }) => error.code === 'forbidden');
  assert.deepEqual(fake.asked, []);
  const { api, cookie } = await live(t, {}, { gitlab: { baseUrl: 'https://gitlab.example.com', scopes: ['read_api'] } });
  assert.equal((await request(api.url, '/api/onboarding/gitlab', { cookie })).body.approval, false);
  const none = await request(api.url, '/api/onboarding/gitlab/approvals', { method: 'POST', cookie, body: {} });
  assert.deepEqual([none.status, none.body.error.code], [409, 'approval_unavailable']);
});

test('a broken connection is repaired by approving, over the API and without the token in an answer or a log', async t => {
  const output = captureOutput(t);
  const fake = await approvingGitlab(t);
  const { api, ploeg, cookie } = await live(t, {}, { gitlab: { baseUrl: fake.base, clientId: 'application-id-1234', scopes: ['read_api'] } });
  const first = await request(api.url, '/api/onboarding/gitlab/approvals', { method: 'POST', cookie, body: {} });
  assert.equal(first.body.error.code, 'forge_address_refused', 'nobody approves for a GitLab whose repositories cannot be added');
  assert.deepEqual(fake.asked, []);
  const started = await request(api.url, '/api/onboarding/gitlab/approvals', { method: 'POST', cookie, body: { connection: 'gitlab-acme' } });
  assert.equal(started.status, 201, started.text);
  fake.groups = [{ full_path: 'acme', name: 'Acme' }];
  fake.approve(serviceToken);
  await nextLook();
  const at = `/api/onboarding/gitlab/approvals/${started.body.id}`;
  const given = await request(api.url, at, { cookie });
  assert.deepEqual(given.body, { state: 'approved', login: 'ada', groups: [{ path: 'acme', name: 'Acme' }], repositories: [] });
  const repaired = await request(api.url, '/api/onboarding/gitlab/connections', { method: 'POST', cookie, body: { method: 'service_account', approval: started.body.id, group: 'acme', connection: 'gitlab-acme' } });
  assert.equal(repaired.status, 201, repaired.text);
  assert.equal(ploeg.calls.find(call => call.url.endsWith('/connection-flows'))?.body.connection, 'gitlab-acme');
  assert.equal((await request(api.url, at, { method: 'DELETE', cookie })).status, 200);
  assertNowhere(everyRow(api.app.store.db), output(), [started.text, given.text, repaired.text]);
});
