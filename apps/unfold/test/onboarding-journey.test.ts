import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashPassword } from '../src/auth.ts';
import type { ConnectedTool } from '../src/connected-tools.ts';
import { application, login, request } from './api-support.ts';
import { testTimeout } from './timeframes.ts';

const manifestCode = `mc${randomBytes(12).toString('hex')}`;
const installationId = `9${randomBytes(8).readBigUInt64BE().toString().slice(0, 17)}`;
const manifestState = `st1${randomBytes(16).toString('hex')}`;
const installState = `st2${randomBytes(16).toString('hex')}`;
const trackerState = `st3${randomBytes(16).toString('hex')}`;
const memberToken = `pk_9001_${randomBytes(16).toString('hex').toUpperCase()}`;
const secrets = { manifestCode, installationId, manifestState, installState, trackerState, memberToken };
const at = '2026-11-18T10:00:00Z';
const cap = { usd: 20, period: 'day', periodEnd: '2026-11-19T00:00:00Z', remainingUsd: 20 };

type Call = { method: string; path: string; body: Record<string, unknown> };
type Target = { key: string; repository: string; ready: boolean };
type WorkItem = { id: string; provider: string; externalId: string; kind: string; title: string; state: string; createdAt: string; pullRequest: { url: string; openedAt: string } | null };
type World = { calls: Call[]; targets: Target[]; workItems: WorkItem[]; bindings: Record<string, unknown>[]; installed: boolean; tracker: boolean; vendorCalls: string[] };

/** One fake for the outside world: Ploeg's operator API, which alone talks to GitHub and ClickUp, and a ClickUp API Unfold must never reach itself. */
async function outsideWorld(t: TestContext): Promise<World & { ploeg: string; clickup: string }> {
  const world: World = { calls: [], targets: [], workItems: [], bindings: [], installed: false, tracker: false, vendorCalls: [] };
  const ploeg = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url!, 'http://ploeg.invalid');
    const path = url.pathname.replace('/api/v1/operator/', '');
    const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    world.calls.push({ method: req.method!, path: `${path}${url.search}`, body });
    const send = (status: number, value: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...value }));
    const dryRun = url.searchParams.get('dryRun') === 'true';
    const forgeConnection = { id: 'github-acme', port: 'forge', kind: 'github', instance: 'github', method: 'github_app_installation', account: { id: '4242', login: 'acme', installationId }, source: 'runtime', state: 'active', invalidReason: null, label: '', revision: 1, app: 'app-1', lastProbe: null, usedBy: [], createdAt: at, updatedAt: at };
    const connectionApp = { id: 'app-1', port: 'forge', kind: 'github', instance: 'github', appId: '77', slug: 'ploeg-acme', clientId: 'Iv1.x', owner: { id: '4242', login: 'acme' }, installations: [], createdAt: at };
    const trackerConnection = { id: 'clickup-unfold', kind: 'clickup', instance: 'clickup', method: 'token', source: 'runtime', state: 'active', account: { id: '42', login: 'unfold', email: 'unfold@agency.example' } };
    if (req.method === 'GET') {
      if (path === 'teams') return send(200, { teams: [{ id: 'delivery', paused: false, queueDepth: 0, roles: [], assignees: [], pinnedScopes: [], spendCap: cap }] });
      if (path === 'connections') return send(200, { checkedAt: null, eventWindowDays: 30, boards: [], repositories: [] });
      if (path === 'forge-connections') return send(200, { connections: world.installed ? [forgeConnection] : [], nextCursor: null });
      if (path === 'connection-apps') return send(200, { connectionApps: world.calls.some(call => call.body.code === manifestCode) ? [connectionApp] : [] });
      if (path === 'forge-connections/github-acme/repositories') return send(200, { repositories: [{ id: '10', fullName: 'acme/shop', private: true, canWrite: true, registered: world.targets.some(target => target.key === 'shop'), key: null }, { id: '11', fullName: 'acme/docs', private: true, canWrite: true, registered: false, key: null }], nextCursor: null });
      if (path === 'targets') return send(200, { targets: world.targets.map(target => ({ key: target.key, source: 'runtime', state: 'active', forge: 'github', repository: target.repository, branch: 'main', label: target.key, readiness: target.ready ? { state: 'ready', reasons: [], prepareAvailable: false } : { state: 'not_ready', reasons: ['instruction_file_missing'], reason: 'AGENTS.md is missing at the root of main', prepareAvailable: true } })) });
      if (path === 'tracker-connections') return send(200, { connections: world.tracker ? [trackerConnection] : [] });
      if (path === 'tracker-bindings') return send(200, { bindings: world.bindings });
      if (path === 'tracker-connections/clickup-unfold/scopes') {
        const node = (kind: string, id: string, name: string) => ({ kind, id, ref: `${kind}:${id}`, bindable: kind === 'list', browsable: kind !== 'list', untrusted: { name } });
        const levels: Record<string, unknown[]> = { '': [node('workspace', '9001', 'Acme agency')], 'workspace:9001': [node('list', '777', 'Sprint 12')] };
        const parent = url.searchParams.get('parent') ?? '';
        return send(200, { connection: 'clickup-unfold', parent: parent ? { kind: parent.split(':')[0], id: parent.split(':')[1] } : null, scopes: levels[parent] ?? [], nextCursor: null, fetchedAt: at });
      }
      const inList = { id: '86c0a1', url: 'https://app.clickup.com/t/86c0a1' };
      if (path === 'tracker-connections/clickup-unfold/scopes/777/items') return send(200, { connection: 'clickup-unfold', scope: '777', items: [{ ...inList, updatedAt: at, untrusted: { title: 'Fix the footer link', status: 'to do' } }], nextCursor: null, fetchedAt: at });
      if (path === 'tracker-connections/clickup-unfold/items/86c0a1') return send(200, { connection: 'clickup-unfold', item: { ...inList, scope: '777', closed: false, createdAt: at, untrusted: { title: 'Fix the footer link', description: 'The footer links to the old page.', labels: ['ready'] } }, fetchedAt: at });
      const workItem = (item: WorkItem) => ({ id: item.id, provider: item.provider, externalId: item.externalId, revision: '', team: 'delivery', state: item.state, kind: item.kind, title: item.title, description: '', url: '', priority: 0, attempts: 0, infraFailures: 0, nextEligibleAt: null, createdAt: item.createdAt, updatedAt: item.createdAt, target: null, latestShift: null, lease: null, pullRequest: item.pullRequest ? { url: item.pullRequest.url, number: 7, headSha: 'abc' } : null });
      const asked = url.searchParams;
      if (path === 'work-items') return send(200, { items: [...world.workItems].reverse().filter(item => !asked.has('externalId') || (item.provider === asked.get('provider') && item.externalId === asked.get('externalId'))).map(workItem), nextCursor: null });
      if (path === 'route-refusals') return send(200, { refusals: [] });
      const item = world.workItems.find(entry => path === `work-items/${entry.id}`);
      if (item) return send(200, { item: workItem(item), shifts: [], runs: [], checkpoints: item.pullRequest ? [{ id: '1', workItemId: item.id, phase: 'pr_opened', branch: 'agent/x', prUrl: item.pullRequest.url, createdAt: item.pullRequest.openedAt, nodeName: '', podUid: '' }] : [], events: [], truncated: { shifts: false, runs: false, checkpoints: false, events: false } });
      return res.writeHead(404).end();
    }
    if (path === 'work-items') {
      const item: WorkItem = { id: String(41 + world.workItems.length), provider: 'manual', externalId: '', kind: String(body.kind), title: 'Add AGENTS.md to acme/docs', state: 'queued', createdAt: new Date().toISOString(), pullRequest: null };
      world.workItems.push(item);
      return send(201, { workItem: { id: item.id, team: 'delivery', state: item.state, shiftId: null, budgetUsd: body.budgetUsd, poolUsd: null }, created: true, replayed: false });
    }
    if (path === 'connection-flows') {
      if (body.port === 'tracker') return send(201, { flow: { id: 'flow-3', method: 'token', expiresAt: '2026-11-18T12:15:00Z', state: trackerState }, next: {} });
      return send(201, { flow: { id: 'flow-1', method: body.method, expiresAt: '2026-11-18T12:15:00Z', state: manifestState }, next: { manifest: JSON.stringify({ name: 'Ploeg acme', url: 'https://ploeg.example', redirect_url: body.redirectUri, setup_url: body.redirectUri, public: false }), postUrl: `https://github.com/settings/apps/new?state=${manifestState}` } });
    }
    if (path === 'connection-flows/complete') {
      if (body.code === manifestCode && body.state === manifestState) return send(200, { connectionApp, flow: { id: 'flow-2', method: 'github_app_installation', port: 'forge', kind: 'github', instance: 'github', status: 'pending', expiresAt: '2026-11-18T12:15:00Z', state: installState }, next: { installUrl: `https://github.com/apps/ploeg-acme/installations/new?state=${installState}` }, replayed: false });
      if (body.installationId === installationId && body.state === installState) { world.installed = true; return send(200, { connection: forgeConnection, replayed: false }); }
      if (body.token === memberToken && body.state === trackerState) { world.tracker = true; return send(201, { connection: trackerConnection }); }
      return send(404, { error: { code: 'unknown_flow', message: 'No such flow.' } });
    }
    if (path === 'targets') {
      const repository = String(body.repository);
      const ready = repository === 'acme/shop';
      const target = { key: body.key, repository, branch: 'main', state: dryRun ? 'not_registered' : 'active', readiness: ready ? { state: 'ready', reasons: [], prepareAvailable: false } : { state: 'not_ready', reasons: ['instruction_file_missing'], reason: 'AGENTS.md is missing at the root of main', prepareAvailable: true } };
      if (!dryRun) world.targets.push({ key: String(body.key), repository, ready });
      return send(dryRun ? 200 : 201, { target, checks: [{ name: 'granted', result: 'pass' }, { name: 'agents_md', result: ready ? 'pass' : 'fail' }] });
    }
    if (path === 'teams/delivery/tracker-bindings') {
      const checks = [{ check: 'scope_readable', ok: true, code: null, message: 'The List is readable.' }, { check: 'targets_ready', ok: true, code: null, message: 'Every target is ready.' }];
      if (dryRun) return send(200, { binding: { team: 'delivery', connection: 'clickup-unfold', scope: { id: '777', name: 'Sprint 12' }, default: body.default, allow: [] }, checks });
      const made = { id: 'b-1', team: 'delivery', connection: 'clickup-unfold', scope: { id: '777', name: 'Sprint 12' }, default: body.default, allow: [], state: 'awaiting_webhook', webhookReason: 'ClickUp has sent nothing for this List yet', source: 'runtime', revision: 1 };
      world.bindings.push(made);
      return send(201, { binding: made, created: true, checks });
    }
    return res.writeHead(404).end();
  });
  const clickup = createServer((req, res) => { world.vendorCalls.push(`${req.method} ${req.url}`); res.writeHead(401, { 'content-type': 'application/json' }).end('{"err":"Token invalid"}'); });
  for (const server of [ploeg, clickup]) { server.listen(0, '127.0.0.1'); await once(server, 'listening'); }
  t.after(() => { for (const server of [ploeg, clickup]) { server.close(); server.closeAllConnections(); } });
  const address = (server: typeof ploeg) => { const value = server.address(); assert(value && typeof value !== 'string'); return `http://127.0.0.1:${value.port}`; };
  return Object.assign(world, { ploeg: address(ploeg), clickup: address(clickup) });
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

type Line = { id: string; status: string; reason?: string; text: string; checks?: Line[]; action?: unknown; actions?: unknown[] };
const flat = (stages: Line[]): Line[] => stages.flatMap(entry => [entry, ...(entry.checks ?? [])]);

for (const { path, unready } of [{ path: 'with a repository that needs a readiness pull request', unready: true }, { path: 'with only a ready repository', unready: false }]) test(`an Admin on a fresh Tenant ${path} goes from sign-in to a first task pull request, and no code or token is left anywhere (ADR-0059 Confirmation)`, { timeout: testTimeout(60_000) }, async t => {
  const output = captureOutput(t);
  const world = await outsideWorld(t);
  const env = `UNFOLD_JOURNEY_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const api = await application('live', config => {
    config.repositories = [];
    config.taskSources = [];
    config.ploeg = { url: world.ploeg, tokenEnv: env };
    config.baseUrl = 'http://127.0.0.1';
    config.links = { clickup: { apiUrl: world.clickup, appUrl: 'https://app.clickup.com' } };
    config.flags = { document: { flags: { 'repositories.stored': { defaultVariant: 'on' } } }, unknown: [] };
  });
  t.after(async () => { await api.close(); delete process.env[env]; });
  const { cookie } = await login(api.url);
  const responses: string[] = [];
  const call = async (path: string, options: { method?: string; body?: unknown } = {}) => { const answer = await request(api.url, path, { cookie, ...options }); responses.push(answer.text); return answer; };
  const browser: string[] = [];
  const navigate = async (path: string) => { const answer = await fetch(`${api.url}${path}`, { headers: { cookie }, redirect: 'manual' }); browser.push(`${answer.headers.get('location') ?? ''} ${await answer.text()}`); return answer; };
  const checklist = async (fresh = false) => flat((await call(`/api/onboarding${fresh ? '?refresh=1' : ''}`)).body.stages as Line[]);
  const wiring = async () => { const { tools, connections } = (await call('/api/onboarding')).body; return { tools: tools.map((tool: ConnectedTool) => [tool.name, tool.state, tool.reaches]), unrouted: connections.unrouted }; };
  const line = (lines: Line[], id: string) => lines.find(entry => entry.id === id)!;
  const writes = () => world.calls.filter(entry => entry.method !== 'GET').map(entry => `${entry.method} ${entry.path}`);

  const bootstrap = await call('/api/bootstrap');
  assert.deepEqual(bootstrap.body.onboarding, { land: true }, 'stage 0: an Admin of a Tenant with no source and no repository lands on Connections');
  const first = await checklist();
  assert.equal(line(first, 'sign-in').status, 'ok');
  assert.equal(line(first, 'connect-github').status, 'pending');
  assert.equal(line(first, 'install-proof').status, 'problem', 'this Unfold has no single sign-on with a token exchange');
  assert.deepEqual((await wiring()).tools, [['GitHub', 'absent', []], ['GitLab', 'absent', []], ['ClickUp', 'absent', []]], 'every tool a person can connect is listed before one is');
  assert.equal(line(first, 'install-spend-cap').status, 'ok', 'stage 1: the Team’s cap comes from Ploeg’s Teams read');

  const started = await call('/api/onboarding/github/flows', { method: 'POST', body: { method: 'manifest', owner: 'acme' } });
  assert.equal(started.status, 201, started.text);
  const page = await navigate(started.body.continue);
  assert.equal(page.status, 200, 'the page that posts the App manifest to GitHub');
  const created = await navigate(`/api/onboarding/github/callback?code=${manifestCode}&state=${manifestState}`);
  assert.equal(created.status, 303);
  assert.equal(created.headers.get('location'), `https://github.com/apps/ploeg-acme/installations/new?state=${installState}`);
  const installed = await navigate(`/api/onboarding/github/callback?installation_id=${installationId}&setup_action=install&state=${installState}`);
  assert.equal(installed.headers.get('location'), '/?github=connected#settings/connections/github', 'stage 2: GitHub sends the person back with the installation');
  const joined = await checklist();
  assert.equal(line(joined, 'connect-github').status, 'ok');
  assert.equal(line(joined, 'install-proof').status, 'ok', 'a connection Ploeg accepted is the proof');

  const granted = await call('/api/onboarding/github/connections/github-acme/repositories');
  assert.deepEqual(granted.body.repositories.map((entry: { repository: string }) => entry.repository), ['acme/shop', 'acme/docs']);
  const register = async (repository: string, key: string) => {
    const registered = await call('/api/onboarding/github/targets', { method: 'POST', body: { connection: 'github-acme', repository, key, dryRun: false } });
    assert.equal(registered.status, 201, registered.text);
    assert.equal(registered.body.repository.ploeg.target, key);
    assert.deepEqual(registered.body.repository.grants.map((grant: { name: string }) => grant.name), ['Own work']);
    return registered.body.repository.ploeg;
  };
  assert.equal((await register('acme/shop', 'shop')).readiness, 'ready', 'stage 3: a ready repository');
  if (unready) assert.equal((await register('acme/docs', 'docs')).prepareAvailable, true, 'stage 3: a repository that misses only AGENTS.md, which Ploeg offers to prepare');
  const afterRegister = await checklist();
  assert.equal(line(afterRegister, 'register-repositories').status, 'ok');
  assert.equal((await call('/api/bootstrap')).body.onboarding.land, false, 'once the Tenant has a repository nobody lands on Connections any more');

  const budget = line(afterRegister, 'budget');
  assert.equal(budget.status, 'pending');
  const confirmed = await call('/api/onboarding/spend-cap', { method: 'POST', body: { team: 'delivery', usd: 20, period: 'day' } });
  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(line(await checklist(), 'budget').status, 'ok', 'stage 6: the Admin confirmed the cap Ploeg reports');

  const elapsed = (seconds: number) => new Date(Date.parse(api.app.store.getSecret<{ startedAt: string }>('onboarding:default')!.startedAt) + seconds * 1000).toISOString();
  const readyRepository = await call('/api/onboarding/prepare', { method: 'POST', body: { target: 'shop', team: 'delivery', usd: 20 } });
  assert.deepEqual([readyRepository.status, readyRepository.body.error.code], [409, 'target_already_ready'], readyRepository.text);
  if (unready) {
    const offered = line(await checklist(), 'prepare:docs');
    assert.deepEqual(offered.actions, [{ label: 'Prepare this repository · USD 20.00 on delivery', kind: 'prepare', data: { target: 'docs', team: 'delivery', usd: '20' } }], 'stage 7: the repository that misses only AGENTS.md is offered a readiness pull request');
    const prepared = await call('/api/onboarding/prepare', { method: 'POST', body: { target: 'docs', team: 'delivery', usd: 20 } });
    assert.deepEqual([prepared.status, prepared.body.prepare?.workItemId], [201, '41'], prepared.text);
    const admission = world.calls.find(entry => entry.path === 'work-items' && entry.method === 'POST')!.body;
    assert.deepEqual([admission.kind, admission.team, admission.target, admission.budgetUsd], ['prepare_repository', 'delivery', 'docs', 20]);
    Object.assign(world.workItems[0], { state: 'awaiting_review', pullRequest: { url: 'https://github.com/acme/docs/pull/7', openedAt: elapsed(420) } });
    assert.deepEqual(line(await checklist(true), 'review:docs').action, { label: 'Open the pull request', href: 'https://github.com/acme/docs/pull/7', kind: 'link', external: true }, 'stage 8: a person reviews and merges it');
  }

  const connected = await call('/api/onboarding/clickup/token', { method: 'POST', body: { token: memberToken } });
  assert.equal(connected.status, 201, connected.text);
  const connection = connected.body.connection.id as string;
  assert.equal(connected.body.connection.ploeg.connection, 'clickup-unfold', 'Unfold keeps Ploeg’s connection id');
  assert.equal(world.calls.filter(entry => entry.body.token === memberToken).length, 1, 'stage 4: the member token reached Ploeg once');
  assert.equal(line(await checklist(), 'connect-clickup').status, 'ok');

  const top = await call(`/api/onboarding/clickup/connections/${connection}/lists`);
  assert.equal(top.status, 200, top.text);
  const lists = await call(`/api/onboarding/clickup/connections/${connection}/lists?parent=${encodeURIComponent(top.body.scopes[0].ref)}`);
  const list = lists.body.scopes.find((scope: { bindable: boolean }) => scope.bindable);
  assert.equal(list.untrusted.name, 'Sprint 12', 'stage 5: the List is picked from Ploeg’s Scope read');
  const options = await call('/api/onboarding/clickup/map');
  assert.deepEqual(options.body.repositories.map((entry: { key: string }) => entry.key), ['shop'], 'stage 9 offers only the ready repository');
  assert.deepEqual(options.body.waiting, unready ? ['acme/docs'] : []);
  assert.deepEqual(options.body.teams, [{ id: 'delivery', bindable: true }]);
  const dry = await call('/api/onboarding/clickup/bindings', { method: 'POST', body: { connection, list: { id: list.id, name: list.untrusted.name }, team: 'delivery', default: 'shop', dryRun: true } });
  assert.equal(dry.body.dryRun, true, dry.text);
  assert.deepEqual(dry.body.checks.map((check: { status: string }) => check.status), ['ok', 'ok']);
  const bound = await call('/api/onboarding/clickup/bindings', { method: 'POST', body: { connection, list: { id: list.id, name: list.untrusted.name }, team: 'delivery', default: 'shop' } });
  assert.equal(bound.status, 200, bound.text);
  assert.equal(bound.body.binding.state, 'awaiting_webhook');
  const unheard = await checklist();
  assert.equal(line(unheard, 'bind-lists').status, 'warning', 'awaiting_webhook is not done');
  assert.match(line(unheard, 'first-task').text, /does not hear about tasks in Sprint 12 yet/, 'stage 10 waits for the List');
  world.bindings[0].state = 'active';
  assert.equal(line(await checklist(true), 'bind-lists').status, 'ok', 'Check again reads the binding from Ploeg');
  const checked = await call(`/api/onboarding/clickup/bindings/${bound.body.source.id}/check`, { method: 'POST' });
  assert.equal(checked.body.source.binding.state, 'active');
  const bindingWrites = writes().filter(entry => entry.includes('tracker-bindings'));
  assert.deepEqual(bindingWrites, ['POST teams/delivery/tracker-bindings?dryRun=true', 'POST teams/delivery/tracker-bindings?dryRun=true', 'POST teams/delivery/tracker-bindings']);
  const done = await checklist();
  assert.equal(line(done, 'bind-lists').status, 'ok', 'stage 9 is done only once Ploeg reports the binding active');

  assert.deepEqual(await wiring(), { tools: [['GitHub', 'works', unready ? ['acme/shop', 'acme/docs'] : ['acme/shop']], ['GitLab', 'absent', []], ['ClickUp', 'works', ['Sprint 12']]], unrouted: [] }, 'the tools say what they reach, and a bound List is not called unrouted');

  const sources = await call('/api/task-sources');
  const saved = sources.body.find((source: { id: string }) => source.id === bound.body.source.id);
  assert.deepEqual(saved?.ploeg, { target: { forge: 'github', owner: 'acme', repo: 'shop', baseBranch: 'main' } }, 'the saved source takes the binding’s target');
  assert.equal(line(done, 'first-task').text, 'In ClickUp, assign a small task in Sprint 12 to unfold. Team delivery then works on it in acme/shop, within its spend cap, and opens a pull request.', 'stage 10 names the List, the member and what happens');
  assert.equal(line(done, 'first-pull-request').status, 'pending');
  assert.deepEqual([saved.needsLink, saved.held], [null, { member: 'unfold', binding: { team: 'delivery', state: 'active' } }], 'the List needs no linked account');
  const listed = await call(`/api/task-sources/${saved.id}/tasks`);
  assert.deepEqual(listed.body.tasks.map((entry: { id: string; title: string; titleOnly?: true }) => [entry.id, entry.title, entry.titleOnly]), [['86c0a1', 'Fix the footer link', true]], 'Tasks lists the bound List through Ploeg');
  const read = await call(`/api/task-sources/${saved.id}/tasks/86c0a1`);
  assert.deepEqual([read.body.description, read.body.labels, read.body.key], ['The footer links to the old page.', [{ name: 'ready' }], listed.body.tasks[0].key]);
  const before = await call(`/api/task-sources/${saved.id}/tasks/86c0a1/ploeg`);
  assert.deepEqual([before.body.available, before.body.handoff, before.body.workItems], [true, { allowed: false, reason: 'In ClickUp, assign this task to “unfold”. Ploeg then starts it for Team delivery, within the Team’s spend cap, and opens a pull request for your review.' }, []]);
  const handed = await call(`/api/task-sources/${saved.id}/tasks/86c0a1/handoff`, { method: 'POST', body: { team: 'delivery', revision: read.body.revision } });
  assert.deepEqual([handed.status, handed.body.error?.code], [422, 'handoff_unsupported'], 'Ploeg serves no hand-over action, so stage 10 is reached by assigning the task to the Unfold member in ClickUp (tasks.md 10.1)');
  const task: WorkItem = { id: '77', provider: 'clickup', externalId: '86c0a1', kind: 'change', title: 'Fix the footer link', state: 'queued', createdAt: elapsed(600), pullRequest: null };
  world.workItems.push(task);
  const taken = await checklist(true);
  assert.deepEqual([line(taken, 'first-task').status, line(taken, 'first-task').action], ['ok', { label: 'Open the Work Item', href: '#work/77', kind: 'link' }], 'stage 10: Ploeg took in the Assignment');
  assert.equal(line(taken, 'first-pull-request').status, 'pending');
  const followed = await call(`/api/task-sources/${saved.id}/tasks/86c0a1/ploeg?refresh=1`);
  assert.deepEqual(followed.body.workItems.map((entry: { id: string; team: string; state: string }) => [entry.id, entry.team, entry.state]), [['77', 'delivery', 'queued']], 'the task shows the Work Item it became');
  assert.deepEqual((await call('/api/tasks/lookup?provider=clickup&id=86c0a1')).body, { sourceId: saved.id });
  api.app.store.addUser({ id: 'dev-1', name: 'dev-1', role: 'operator', passwordHash: await hashPassword('operator-password-314159') });
  const developer = await login(api.url, 'dev-1', 'operator-password-314159');
  const seen = await request(api.url, '/api/bootstrap', { cookie: developer.cookie });
  assert.deepEqual([seen.body.taskSources, seen.body.administratorTaskSources], [[], 1], 'Ploeg reads with the organisation’s member, so a developer hears of the List without its tasks');
  for (const path of ['', '/86c0a1', '/86c0a1/ploeg']) assert.equal((await request(api.url, `/api/task-sources/${saved.id}/tasks${path}`, { cookie: developer.cookie })).body.error?.code, 'source_not_found');
  assert.equal((await request(api.url, '/api/tasks/lookup?provider=clickup&id=86c0a1', { cookie: developer.cookie })).status, 404);
  Object.assign(task, { state: 'awaiting_review', pullRequest: { url: 'https://github.com/acme/shop/pull/3', openedAt: elapsed(840) } });
  const openPullRequest = { label: 'Open the pull request', href: 'https://github.com/acme/shop/pull/3', kind: 'link', external: true };
  const clocks = await call('/api/onboarding/clocks?refresh=1');
  const clock = (seconds: number) => ({ count: 1, p50: seconds, p90: seconds });
  assert.deepEqual(clocks.body, { targetSeconds: 900, started: 1, waitingSince: null, agent: clock(unready ? 420 : 840), task: { ready: unready ? null : clock(840), afterReadiness: unready ? clock(840) : null } }, 'Insights stops the second clock itself, without a visit to the checklist');
  assert.deepEqual(line(await checklist(true), 'first-pull-request').action, openPullRequest, 'stage 11: its Run opened a pull request');

  assert.deepEqual(world.vendorCalls, [], 'Unfold itself never called ClickUp: Ploeg holds the member token and reads the List');

  assert.deepEqual(writes(), [
    'POST connection-flows', 'POST connection-flows/complete', 'POST connection-flows/complete',
    'POST targets?dryRun=true', 'POST targets', ...(unready ? ['POST targets?dryRun=true', 'POST targets', 'POST work-items'] : []),
    'POST connection-flows', 'POST connection-flows/complete',
    'POST teams/delivery/tracker-bindings?dryRun=true', 'POST teams/delivery/tracker-bindings?dryRun=true', 'POST teams/delivery/tracker-bindings',
  ], 'design.md section 4: Ploeg receives the calls in order, every registration and binding after its dry run');

  const events = api.app.store.db.prepare("SELECT name, screen, props FROM product_event WHERE name LIKE 'onboarding.%' ORDER BY id").all() as { name: string; screen: string; props: string }[];
  const completed = events.filter(row => row.name === 'onboarding.step_completed').map(row => JSON.parse(row.props).step as string);
  assert.equal(events[0]?.name, 'onboarding.started');
  assert.equal(events.filter(row => row.name === 'onboarding.started').length, 1);
  for (const [earlier, later] of [['sign-in', 'connect-github'], ['connect-github', 'register-repositories'], ['register-repositories', 'budget'], ['budget', 'connect-clickup'], ['connect-clickup', 'bind-lists']]) assert(completed.indexOf(earlier) >= 0 && completed.indexOf(earlier) < completed.indexOf(later), `${earlier} completes before ${later}: ${completed.join(', ')}`);
  assert.deepEqual(events.filter(row => row.name.startsWith('onboarding.first_')).map(row => [row.name, JSON.parse(row.props)]), [
    ['onboarding.first_agent_pr_opened', unready ? { seconds: 420, kind: 'readiness' } : { seconds: 840, kind: 'task' }],
    ['onboarding.first_task_pr_opened', { seconds: 840, readiness_first: unready }],
  ], 'both clocks stop once, when Ploeg says each pull request opened');
  for (const row of events) {
    assert.equal(row.screen, '');
    for (const value of Object.values(JSON.parse(row.props) as Record<string, unknown>)) assert(typeof value !== 'string' || /^[a-z0-9_.@-]+$/.test(value), `${row.name} carries only codes, got ${String(value)}`);
  }

  api.app.store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const rows = everyRow(api.app.store.db);
  const files = readdirSync(api.config.dataDir).filter(name => name.endsWith('.sqlite')).map(name => readFileSync(join(api.config.dataDir, name)));
  for (const [name, secret] of Object.entries(secrets)) {
    assert(responses.every(text => !text.includes(secret)), `no API response holds the ${name}`);
    assert(browser.every(text => !text.includes(secret) || (name.endsWith('State') && /https:\/\/github\.com\//.test(text))), `the browser sees the ${name} only where it carries a Ploeg-issued state on to GitHub`);
    assert(!output().includes(secret), `no log line holds the ${name}`);
    assert(!rows.includes(secret), `no row holds the ${name}`);
    assert(files.every(bytes => !bytes.includes(secret)), `no database file holds the ${name}`);
  }
});
