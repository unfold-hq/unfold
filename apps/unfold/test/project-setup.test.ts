import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/auth.ts';
import { repositoryKeyFor } from '../src/project-setup.ts';
import { application, login, request } from './api-support.ts';

type Target = { key: string; repository: string; ready: boolean };
type Binding = { id: string; team: string; scope: { id: string; name: string }; default: string; allow: string[]; state: string };
type World = { targets: Target[]; bindings: Binding[]; unready: Set<string>; lost: Map<string, string>; admitted: Record<string, unknown>[]; pullRequest: string; refuseTargets: boolean; writes: string[] };

const cap = { usd: 20, period: 'day', periodEnd: '2026-12-25T00:00:00Z', remainingUsd: 20 };
const at = '2026-12-24T10:00:00Z';
const consumerLimitUsd = 5;

/** Ploeg with one GitLab connection, one ClickUp connection and a Team with a spend cap; a repository in `unready` misses AGENTS.md, one in `lost` is invalid for the reason given. */
async function connectedPloeg(t: TestContext): Promise<{ world: World; url: string }> {
  const world: World = { targets: [], bindings: [], unready: new Set(), lost: new Map(), admitted: [], pullRequest: '', refuseTargets: false, writes: [] };
  const readiness = (ready: boolean) => ready ? { state: 'ready', reasons: [], prepareAvailable: false } : { state: 'not_ready', reasons: ['instruction_file_missing'], reason: 'AGENTS.md is missing', prepareAvailable: true };
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url!, 'http://ploeg.invalid');
    const path = url.pathname.replace('/api/v1/operator/', '');
    const body = raw ? JSON.parse(raw) : {};
    const dryRun = url.searchParams.has('dryRun');
    const send = (status: number, value: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...value }));
    if (req.method !== 'GET' && !dryRun) world.writes.push(`${req.method} ${path}`);
    if (path === 'teams') return send(200, { teams: ['silver', 'gold'].map(id => ({ id, paused: false, queueDepth: 0, roles: [], assignees: [], pinnedScopes: [], spendCap: cap, prepareRepository: { maxBudgetUsd: 2 } })) });
    if (path === 'connections') return send(200, { checkedAt: null, eventWindowDays: 30, boards: [], repositories: [] });
    if (path === 'connection-apps') return send(200, { connectionApps: [] });
    if (path === 'forge-connections') return send(200, { connections: [{ id: 'gitlab-acme', port: 'forge', kind: 'gitlab', instance: 'gitlab', method: 'gitlab_service_account', account: { id: '77', login: 'unfold-acme' }, source: 'runtime', state: 'active', invalidReason: null, canMint: true, label: 'x', revision: 1 }], nextCursor: null });
    if (path === 'tracker-connections') return send(200, { connections: [{ id: 'clickup-unfold', kind: 'clickup', state: 'active', source: 'runtime', account: { id: '42', login: 'unfold' } }] });
    if (path === 'tracker-bindings') return send(200, { bindings: world.bindings.map(binding => ({ ...binding, connection: 'clickup-unfold', source: 'runtime', revision: 1 })) });
    if (path === 'connection-flows') return send(201, { flow: { id: 'f', method: body.method, port: body.port, kind: body.kind, instance: body.instance, status: 'pending', expiresAt: new Date(Date.now() + 9e5).toISOString(), state: `state-${body.kind}-aaaaaaaaaaaaaaaa` }, next: {} });
    if (path === 'connection-flows/complete') return body.state.includes('clickup')
      ? send(201, { connection: { id: 'clickup-unfold', kind: 'clickup', instance: 'clickup', method: 'token', source: 'runtime', state: 'active', account: { id: '42', login: 'unfold', email: 'unfold@agency.example' } } })
      : send(200, { connection: { id: 'gitlab-acme', kind: 'gitlab', instance: 'gitlab', method: 'gitlab_service_account', source: 'runtime', state: 'active', account: { id: '77', login: 'unfold-acme' } }, serviceAccount: { username: 'unfold-acme', group: body.group, topGroup: 'acme', created: true, tokenExpiresAt: null }, replayed: false });
    if (path === 'targets' && req.method === 'GET') return send(200, { targets: world.targets.map(target => ({ key: target.key, source: 'runtime', state: world.lost.has(target.repository) ? 'invalid' : 'active', invalidReason: world.lost.get(target.repository) ?? null, forge: 'gitlab', repository: target.repository, branch: 'main', label: target.key, readiness: readiness(!world.unready.has(target.repository)) })) });
    if (path === 'targets') {
      if (world.refuseTargets) return send(422, { error: { code: 'grant_insufficient', message: 'read only' } });
      if (!dryRun) world.targets.push({ key: body.key, repository: body.repository, ready: true });
      return send(dryRun ? 200 : 201, { target: { key: body.key, repository: body.repository, branch: 'main', state: dryRun ? 'not_registered' : 'active', readiness: readiness(!world.unready.has(body.repository)) }, checks: [{ name: 'granted', result: 'pass' }] });
    }
    const team = /^teams\/(silver|gold)\/tracker-bindings/.exec(path)?.[1];
    if (team && path === `teams/${team}/tracker-bindings`) {
      const existing = world.bindings.find(binding => binding.scope.id === body.scope.id);
      const made: Binding = existing ?? { id: `b-${body.scope.id}-${team}`, team, scope: { id: body.scope.id, name: body.label }, default: body.default, allow: body.allow ?? [], state: 'active' };
      if (!dryRun && !existing) world.bindings.push(made);
      const answer = { ...made, connection: 'clickup-unfold', source: 'runtime', revision: 1 };
      return dryRun ? send(200, { binding: answer, checks: [{ check: 'scope_readable', ok: true, code: null, message: 'ok' }] }) : send(existing ? 200 : 201, { binding: answer, created: !existing });
    }
    const unbound = /^teams\/(?:silver|gold)\/tracker-bindings\/(.+)$/.exec(path);
    if (unbound) { world.bindings = world.bindings.filter(binding => binding.id !== unbound[1]); return res.writeHead(204).end(); }
    const item = { id: '41', provider: 'manual', externalId: '', revision: '', team: 'silver', state: world.pullRequest ? 'awaiting_review' : 'queued', kind: 'prepare_repository', title: 'Add AGENTS.md', description: '', url: '', priority: 0, attempts: 0, infraFailures: 0, nextEligibleAt: null, createdAt: at, updatedAt: at, target: null, latestShift: null, lease: null, pullRequest: world.pullRequest ? { url: world.pullRequest, number: 1, headSha: 'abc' } : null };
    if (path === 'work-items' && req.method === 'POST' && body.budgetUsd > consumerLimitUsd) return send(400, { error: { code: 'budget_above_limit', message: 'budgetUsd exceeds the consumer\'s maxBudgetUsd.' } });
    if (path === 'work-items' && req.method === 'POST') { world.admitted.push(body); return send(201, { workItem: { id: '41', team: 'silver', state: 'queued', shiftId: null, budgetUsd: body.budgetUsd, poolUsd: null }, created: true, replayed: false }); }
    if (path === 'work-items') return send(200, { items: [], nextCursor: null });
    if (path === 'work-items/41') return send(200, { item, shifts: [], runs: [], checkpoints: world.pullRequest ? [{ id: '1', workItemId: '41', phase: 'pr_opened', branch: 'agent/x', prUrl: world.pullRequest, createdAt: at, nodeName: '', podUid: '' }] : [], events: [], truncated: { shifts: false, runs: false, checkpoints: false, events: false } });
    return send(404, { error: { code: 'not_found', message: 'no' } });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { world, url: `http://127.0.0.1:${address.port}` };
}

async function workbench(t: TestContext, { addsRepositories = true, taskBudgetUsd }: { addsRepositories?: boolean; taskBudgetUsd?: number } = {}) {
  const { world, url } = await connectedPloeg(t);
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const app = await application('live', config => {
    config.ploeg = { url, tokenEnv: env, userTeams: { op: ['silver'] } };
    config.repositories = [];
    if (taskBudgetUsd) config.maxBudgetUsd = taskBudgetUsd;
    if (!addsRepositories) config.flags = { document: { flags: { 'repositories.stored': { defaultVariant: 'off' } } }, unknown: [] };
  });
  t.after(async () => { await app.close(); delete process.env[env]; });
  app.app.store.addUser({ id: 'op', name: 'op', role: 'operator', passwordHash: await hashPassword('op-password-271828') });
  const signedIn = (cookie: string) => (method: string, path: string, body?: object) => request(app.url, path, { method, cookie, ...(body ? { body } : {}) });
  const admin = signedIn((await login(app.url)).cookie);
  const op = signedIn((await login(app.url, 'op', 'op-password-271828')).cookie);
  assert.equal((await admin('POST', '/api/onboarding/gitlab/connections', { method: 'service_account', group: 'acme', token: `glpat-${randomBytes(16).toString('hex')}` })).status, 201);
  const clickup = await admin('POST', '/api/onboarding/clickup/token', { token: 'pk_12345678_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345' });
  assert.equal(clickup.status, 201, clickup.text);
  const list = (id = '777', name = 'Website') => ({ tracker: 'clickup', connection: clickup.body.connection.id as string, id, name });
  return { world, app, admin, op, list };
}

const website = { forge: 'gitlab', connection: 'gitlab-acme', repository: 'acme/website' };

test('a repository key is its whole path, with a number when another repository has it', () => {
  assert.equal(repositoryKeyFor('Acme/tools/Web Site', new Set()), 'acme-tools-web-site');
  assert.equal(repositoryKeyFor('acme/site', new Set(['acme-site', 'acme-site-2'])), 'acme-site-3');
  assert.equal(repositoryKeyFor('.acme/site.js', new Set()), 'acme-site.js');
});

test('one request makes a project whose repository and List both work', async t => {
  const { world, admin, list } = await workbench(t);
  const offered = await admin('GET', '/api/client-projects/options');
  assert.equal(offered.status, 200, offered.text);
  assert.equal(offered.body.manage, true);
  assert.deepEqual(offered.body.forges.map((tool: any) => [tool.kind, tool.state, tool.accounts.length]), [['github', 'absent', 0], ['gitlab', 'works', 1]]);
  assert.deepEqual(offered.body.trackers.map((tool: any) => [tool.kind, tool.accounts[0].account]), [['clickup', 'unfold']]);
  assert.deepEqual(offered.body.teams.map((team: any) => [team.id, team.spendCap.usd]), [['silver', 20], ['gold', 20]]);

  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.body.problem, null);
  assert.deepEqual(made.body.project.targets, ['acme-website']);
  assert.deepEqual(made.body.links.repositories.map((entry: any) => [entry.name, entry.state]), [['acme/website', 'ready']]);
  assert.deepEqual(made.body.links.lists.map((entry: any) => [entry.name, entry.state, entry.member, entry.repository]), [['Website', 'works', 'unfold', 'acme/website']]);
  assert.deepEqual(world.bindings.map(binding => [binding.scope.id, binding.default]), [['777', 'acme-website']]);

  const repositories = await admin('GET', '/api/repositories');
  assert.deepEqual(repositories.body.repositories[0].grants.map((grant: any) => grant.name).sort(), ['Own work', 'Website']);
  const taken = await admin('POST', '/api/client-projects/setup', { name: 'Shop', team: 'silver', repository: { key: 'acme-website' }, list: list() });
  assert.equal(taken.body.error.code, 'list_in_project');
  assert.equal((await admin('GET', '/api/client-projects')).body.tenants[0].projects.length, 2);
});

test('a guide asked for without its cost gets what Ploeg lets the Team spend on it', async t => {
  const { world, admin } = await workbench(t);
  world.unready.add('acme/website');
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
  const written = await admin('POST', `/api/client-projects/${made.body.project.id}/guide`, { repository: 'acme-website', usd: 20, period: 'day' });
  assert.equal(written.body.links.repositories[0].state, 'preparing', written.text);
  assert.deepEqual(world.admitted.map(entry => entry.budgetUsd), [2]);
});

test('a guide never costs more than this installation lets one task cost', async t => {
  const { world, admin } = await workbench(t, { taskBudgetUsd: 1 });
  world.unready.add('acme/website');
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
  assert.equal(made.body.links.team.guideUsd, 1);
  await admin('POST', `/api/client-projects/${made.body.project.id}/guide`, { repository: 'acme-website', usd: 20, period: 'day', guideUsd: 1 });
  assert.deepEqual(world.admitted.map(entry => entry.budgetUsd), [1]);
});

test('a List waits on the project until its repository is ready, and one press links it', async t => {
  const { world, admin, list } = await workbench(t);
  world.unready.add('acme/website');
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.body.problem, null);
  assert.deepEqual([made.body.links.repositories[0].state, made.body.links.lists[0].state], ['needs_guide', 'waiting']);
  assert.deepEqual([world.admitted.length, world.bindings.length], [0, 0], 'making a project spends nothing');

  const { id } = made.body.project;
  const changed = await admin('POST', `/api/client-projects/${id}/guide`, { repository: 'acme-website', usd: 5, period: 'day', guideUsd: 2 });
  assert.equal(changed.body.problem?.code ?? changed.body.error?.code, 'spend_cap_changed');
  assert.equal(world.admitted.length, 0);
  assert.equal(made.body.links.team.guideUsd, 2, 'the Team may spend 20 a day and 2 on a guide');
  const dearer = await admin('POST', `/api/client-projects/${id}/guide`, { repository: 'acme-website', usd: 20, period: 'day', guideUsd: 20 });
  assert.equal(dearer.body.error?.code, 'spend_cap_changed');
  const written = await admin('POST', `/api/client-projects/${id}/guide`, { repository: 'acme-website', usd: 20, period: 'day', guideUsd: 2 });
  assert.equal(written.body.links.repositories[0].state, 'preparing');
  assert.deepEqual(world.admitted.map(entry => entry.budgetUsd), [2]);

  world.pullRequest = 'https://gitlab.com/acme/website/-/merge_requests/1';
  const reviewing = await admin('GET', `/api/client-projects/${id}/links`);
  assert.deepEqual([reviewing.body.repositories[0].state, reviewing.body.repositories[0].pullRequestUrl], ['review', world.pullRequest]);

  world.unready.clear();
  const ready = await admin('GET', `/api/client-projects/${id}/links`);
  assert.deepEqual([ready.body.repositories[0].state, ready.body.lists[0].state], ['ready', 'waiting']);
  const linked = await admin('POST', `/api/client-projects/${id}/lists`, {});
  assert.equal(linked.status, 200, linked.text);
  assert.deepEqual(linked.body.links.lists.map((entry: any) => entry.state), ['works']);
  assert.equal(world.bindings.length, 1);
});

test('a project says why agents lost its repository, and when its account must be connected again', async t => {
  const { world, admin, list } = await workbench(t);
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() });
  assert.equal(made.status, 201, made.text);
  const standing = async (reason: string) => {
    world.lost.set('acme/website', reason);
    const { name, state, reason: said } = (await admin('GET', `/api/client-projects/${made.body.project.id}/links`)).body.repositories[0];
    return [name, state, said];
  };
  assert.deepEqual(await standing('connection_unusable'), ['acme/website', 'disconnected', '']);
  assert.deepEqual(await standing('repository_gone'), ['acme/website', 'not_ready', 'The forge no longer has this repository. Take it off this project and choose another.']);
  assert.deepEqual(await standing('something_new'), ['acme/website', 'not_ready', '']);
});

test('a refused repository leaves no project behind', async t => {
  const { world, admin } = await workbench(t);
  world.refuseTargets = true;
  const refused = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
  assert.equal(refused.status, 422);
  assert.match(refused.body.error.message, /needs the Maintainer role/);
  assert.deepEqual((await admin('GET', '/api/client-projects')).body.tenants[0].projects, []);
});

test('a second repository reaches the Lists of the project, and Lists come off before the repository or the project does', async t => {
  const { world, admin, list } = await workbench(t);
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() });
  const { id } = made.body.project;
  const more = await admin('POST', `/api/client-projects/${id}/repositories`, { ...website, repository: 'acme/api' });
  assert.equal(more.status, 200, more.text);
  assert.equal(more.body.problem, null);
  assert.deepEqual(world.bindings.map(binding => [binding.default, binding.allow]), [['acme-website', ['acme-api']]]);
  assert.equal((await admin('DELETE', `/api/client-projects/${id}/repositories/acme-website`)).body.error.code, 'repository_in_use');
  assert.equal((await admin('DELETE', `/api/client-projects/${id}`)).body.error.code, 'project_in_use');

  const [linked] = more.body.links.lists;
  const off = await admin('DELETE', `/api/client-projects/${id}/lists/${linked.id}`);
  assert.deepEqual(off.body.links.lists, []);
  assert.equal(world.bindings.length, 0);
  assert.equal((await admin('DELETE', `/api/client-projects/${id}/repositories/acme-api`)).status, 200);
  assert.equal((await admin('DELETE', `/api/client-projects/${id}`)).status, 200);
  assert.deepEqual((await admin('GET', '/api/repositories')).body.repositories.map((entry: any) => entry.grants.length), [1, 1]);
});

test('an operator makes a project from what is there and adds no repository or List', async t => {
  const { world, admin, op, list } = await workbench(t);
  await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
  const offered = await op('GET', '/api/client-projects/options');
  assert.equal(offered.body.manage, false);
  assert.deepEqual(offered.body.forges.flatMap((tool: any) => [tool.accounts, tool.href]).flat(), [null, null]);
  assert.deepEqual(offered.body.repositories.map((entry: any) => [entry.name, entry.ready, entry.projects]), [['acme/website', true, ['Website']]]);

  const writes = world.writes.length;
  assert.equal((await op('POST', '/api/client-projects/setup', { name: 'Two', team: 'silver', repository: { ...website, repository: 'acme/api' } })).status, 403);
  assert.equal((await op('POST', '/api/client-projects/setup', { name: 'Two', team: 'silver', repository: { key: 'acme-website' }, list: list() })).status, 403);
  assert.equal(world.writes.length, writes);
  const own = await op('POST', '/api/client-projects/setup', { name: 'Two', team: 'silver', repository: { key: 'acme-website' } });
  assert.equal(own.status, 201, own.text);
  assert.equal((await op('POST', `/api/client-projects/${own.body.project.id}/guide`, { repository: 'acme-website', usd: 20, period: 'day', guideUsd: 2 })).status, 403);
});

test('an installation that turned adding repositories off offers only those it has', async t => {
  const { admin } = await workbench(t, { addsRepositories: false });
  const offered = await admin('GET', '/api/client-projects/options');
  assert.deepEqual(offered.body.forges, []);
  assert.deepEqual(offered.body.trackers.map((tool: any) => tool.kind), ['clickup']);
  const refused = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
  assert.equal(refused.body.error.code, 'repositories_off');
});

test('a List that is linked outside any project joins the project that asks for it', async t => {
  const { world, admin, list } = await workbench(t);
  await admin('POST', '/api/onboarding/gitlab/targets', { connection: 'gitlab-acme', repository: 'acme/website', key: 'acme-website', dryRun: false });
  const { tracker: _, connection, ...scope } = list();
  const bound = await admin('POST', '/api/onboarding/clickup/bindings', { connection, list: scope, team: 'silver', default: 'acme-website', allow: [], dryRun: false });
  assert.equal(bound.status, 200, bound.text);
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: { key: 'acme-website' }, list: list() });
  assert.equal(made.body.problem, null);
  assert.deepEqual(made.body.links.lists.map((entry: any) => entry.state), ['works']);
  assert.equal(world.bindings.length, 1);
});

test('a new Team reaches the Lists of the project, and only an administrator may move them', async t => {
  const { world, admin, op, list } = await workbench(t);
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() });
  const { id } = made.body.project;
  assert.equal((await op('PATCH', `/api/client-projects/${id}`, { goal: 'Sell more', team: 'silver' })).status, 200);
  assert.equal((await op('PATCH', `/api/client-projects/${id}`, { team: 'gold' })).status, 403);
  assert.equal((await admin('PATCH', `/api/client-projects/${id}`, { team: '' })).body.error.code, 'project_without_team');
  assert.equal((await admin('PATCH', `/api/client-projects/${id}`, { targets: [] })).body.error.code, 'project_without_repository');
  assert.deepEqual(world.bindings.map(binding => binding.team), ['silver']);

  const moved = await admin('PATCH', `/api/client-projects/${id}`, { team: 'gold' });
  assert.deepEqual([moved.status, moved.body.problem, moved.body.project.team], [200, null, 'gold']);
  assert.deepEqual(world.bindings.map(binding => binding.team), ['gold']);
  assert.deepEqual((await admin('GET', `/api/client-projects/${id}/links`)).body.lists.map((entry: any) => entry.state), ['works']);
});
