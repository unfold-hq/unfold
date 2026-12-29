import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/auth.ts';
import { application, login, request } from './api-support.ts';

type Target = { key: string; repository: string; ready: boolean };
type Binding = { id: string; team: string; scope: { id: string; name: string }; default: string; allow: string[]; state: string; harness?: string | null; versions?: string[]; roles?: Record<string, unknown>[]; revision?: string };
type World = { targets: Target[]; bindings: Binding[]; unready: Set<string>; silent: Set<string>; lost: Map<string, string>; admitted: Record<string, unknown>[]; pullRequest: string; refuseTargets: boolean; writes: string[]; registrars: string[] | null; listAgents: string[] | null; listVersions: boolean; listRoles: boolean; beforeConnections: () => Promise<void> | void };
/** What gitlab.com knows of the people here: each one's token and the level they have on a project, 40 for a Maintainer. */
type Gitlab = { people: Record<string, { token: string; levels: Record<string, number> }>; asked: string[]; answers: 'normally' | 'nothing' | 'no scope'; beforeAnswer: () => Promise<void> | void };

const cap = { usd: 20, period: 'day', periodEnd: '2026-12-25T00:00:00Z', remainingUsd: 20 };
const at = '2026-12-24T10:00:00Z';
const consumerLimitUsd = 5;

/** Ploeg with one GitLab connection, one ClickUp connection and a Team with a spend cap; a repository in `unready` misses AGENTS.md, its forge says nothing about one in `silent`, one in `lost` is invalid for the reason given. */
export async function connectedPloeg(t: TestContext): Promise<{ world: World; url: string }> {
  const world: World = { targets: [], bindings: [], unready: new Set(), silent: new Set(), lost: new Map(), admitted: [], pullRequest: '', refuseTargets: false, writes: [], registrars: null, listAgents: null, listVersions: false, listRoles: false, beforeConnections: () => {} };
  const readiness = (repository: string) => world.silent.has(repository) ? { state: 'unknown', reasons: [], reason: `could not read ${repository} from forge "gitlab": vendor unreachable`, prepareAvailable: false } : !world.unready.has(repository) ? { state: 'ready', reasons: [], prepareAvailable: false } : { state: 'not_ready', reasons: ['instruction_file_missing'], reason: 'AGENTS.md is missing', prepareAvailable: true };
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url!, 'http://ploeg.invalid');
    const path = url.pathname.replace('/api/v1/operator/', '');
    const body = raw ? JSON.parse(raw) : {};
    const dryRun = url.searchParams.has('dryRun');
    const send = (status: number, value: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...value }));
    if (req.method !== 'GET' && !dryRun) world.writes.push(`${req.method} ${path}`);
    const steps = world.listRoles ? [{ id: 'builder', queueDepth: 0, round: 1, writes: true, maxBudgetUsd: 3, defaultModel: 'glm', models: ['glm', 'kimi'], harnesses: ['openhands', 'claude-code'].map((key, place) => ({ key, name: key, profile: null, qualification: 'qualified', default: place === 0, observedVersion: null })), skills: null, tools: null }] : [];
    if (path === 'teams') return send(200, { teams: ['silver', 'gold'].map(id => ({ id, paused: false, queueDepth: 0, roleChoices: world.listRoles, roles: steps, assignees: [], pinnedScopes: [], spendCap: cap, prepareRepository: { maxBudgetUsd: 2 } })) });
    if (path === 'connections') await world.beforeConnections();
    if (path === 'connections') return send(200, { checkedAt: null, eventWindowDays: 30, boards: [], repositories: [] });
    if (path === 'connection-apps') return send(200, { connectionApps: [] });
    if (path === 'forge-connections') return send(200, { connections: [{ id: 'gitlab-acme', port: 'forge', kind: 'gitlab', instance: 'gitlab', method: 'gitlab_service_account', account: { id: '77', login: 'unfold-acme' }, source: 'runtime', state: 'active', invalidReason: null, canMint: true, label: 'x', revision: 1 }], nextCursor: null });
    if (path === 'tracker-connections') return send(200, { connections: [{ id: 'clickup-unfold', kind: 'clickup', state: 'active', source: 'runtime', account: { id: '42', login: 'unfold' } }] });
    if (path === 'tracker-bindings') return send(200, { bindings: world.bindings.map(binding => ({ revision: '1', ...binding, connection: 'clickup-unfold', source: 'runtime' })) });
    if (path === 'connection-flows') return send(201, { flow: { id: 'f', method: body.method, port: body.port, kind: body.kind, instance: body.instance, status: 'pending', expiresAt: new Date(Date.now() + 9e5).toISOString(), state: `state-${body.kind}-aaaaaaaaaaaaaaaa` }, next: {} });
    if (path === 'connection-flows/complete') return body.state.includes('clickup')
      ? send(201, { connection: { id: 'clickup-unfold', kind: 'clickup', instance: 'clickup', method: 'token', source: 'runtime', state: 'active', account: { id: '42', login: 'unfold', email: 'unfold@agency.example' } } })
      : send(200, { connection: { id: 'gitlab-acme', kind: 'gitlab', instance: 'gitlab', method: 'gitlab_service_account', source: 'runtime', state: 'active', account: { id: '77', login: 'unfold-acme' } }, serviceAccount: { username: 'unfold-acme', group: body.group, topGroup: 'acme', created: true, tokenExpiresAt: null }, replayed: false });
    if (path === 'targets' && req.method === 'GET') return send(200, { targets: world.targets.map(target => ({ key: target.key, source: 'runtime', state: world.lost.has(target.repository) ? 'invalid' : 'active', invalidReason: world.lost.get(target.repository) ?? null, forge: 'gitlab', repository: target.repository, branch: 'main', label: target.key, readiness: readiness(target.repository) })) });
    if (path === 'forge-connections/gitlab-acme/repositories') return send(200, { repositories: ['acme/website', 'acme/api', 'acme/payroll'].map(fullName => ({ fullName, private: true, canWrite: true, registered: world.targets.some(target => target.repository === fullName) })), nextCursor: null });
    if (path === 'tracker-connections/clickup-unfold/scopes') return send(200, { connection: 'clickup-unfold', parent: null, scopes: [{ ref: 'list:777', id: '777', kind: 'list', bindable: true, browsable: false, untrusted: { name: 'Website' } }], nextCursor: null, fetchedAt: at });
    if (path === 'targets') {
      if (world.registrars && !world.registrars.includes(String(req.headers['x-ploeg-actor']))) return send(403, { error: { code: 'person_claim_required', message: 'The person token carries none of the values targetRegistration.requireClaims names in its "groups" claim; nothing changed.' } });
      if (!body.repository) return send(400, { error: { code: 'invalid_request', message: 'connection is a forge connection id.' } });
      if (world.refuseTargets) return send(422, { error: { code: 'grant_insufficient', message: 'read only' } });
      if (!dryRun) world.targets.push({ key: body.key, repository: body.repository, ready: true });
      return send(dryRun ? 200 : 201, { target: { key: body.key, repository: body.repository, branch: 'main', state: dryRun ? 'not_registered' : 'active', readiness: readiness(body.repository) }, checks: [{ name: 'granted', result: 'pass' }] });
    }
    const team = /^teams\/(silver|gold)\/tracker-bindings/.exec(path)?.[1];
    if (team && path === `teams/${team}/tracker-bindings` && req.method === 'GET') return send(200, { bindings: world.bindings.filter(binding => binding.team === team).map(binding => ({ revision: '1', ...binding })) });
    if (team && path === `teams/${team}/tracker-bindings`) {
      if (body.roles && !world.listRoles) return send(400, { error: { code: 'invalid_request', message: 'The binding request is invalid.' } });
      if (body.harness && !world.listAgents) return send(400, { error: { code: 'invalid_request', message: 'The binding request is invalid.' } });
      if (body.harness && !world.listAgents!.includes(body.harness)) return send(422, { error: { code: 'harness_not_allowed', message: 'Not in the allowlist.' } });
      if (body.versions && !world.listVersions) return send(400, { error: { code: 'invalid_request', message: 'The binding request is invalid.' } });
      if (body.versions?.some((key: string) => !world.listAgents!.includes(key))) return send(422, { error: { code: 'harness_not_allowed', message: 'Not in the allowlist.' } });
      const existing = world.bindings.find(binding => binding.scope.id === body.scope.id);
      const made: Binding = existing ?? { id: `b-${body.scope.id}-${team}`, team, scope: { id: body.scope.id, name: body.label }, default: body.default, allow: body.allow ?? [], state: 'active', ...(world.listAgents ? { harness: body.harness ?? null } : {}), ...(world.listVersions ? { versions: body.versions ?? [] } : {}), ...(world.listRoles ? { roles: body.roles ?? [] } : {}) };
      if (!dryRun && !existing) world.bindings.push(made);
      const answer = { ...made, connection: 'clickup-unfold', source: 'runtime', revision: 1 };
      return dryRun ? send(200, { binding: answer, checks: [{ check: 'scope_readable', ok: true, code: null, message: 'ok' }] }) : send(existing ? 200 : 201, { binding: answer, created: !existing });
    }
    const unbound = /^teams\/(?:silver|gold)\/tracker-bindings\/(.+)$/.exec(path);
    if (unbound && req.method === 'PUT') {
      const bound = world.bindings.find(binding => binding.id === unbound[1]);
      if (!bound || req.headers['if-match'] !== `"${bound.revision ?? '1'}"`) return send(412, { error: { code: 'stale_revision', message: 'Read the binding again.' } });
      Object.assign(bound, { default: body.default, allow: body.allow ?? [], harness: body.harness ?? null, roles: body.roles ?? [], revision: String(Number(bound.revision ?? 1) + 1) });
      return send(200, { binding: { ...bound, connection: 'clickup-unfold', source: 'runtime' }, created: false, checks: [] });
    }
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

/** Answers what Unfold asks gitlab.com about the people of `gitlab`, and passes every other request on. */
function gitlabDotCom(t: TestContext): Gitlab {
  const gitlab: Gitlab = { people: {}, asked: [], answers: 'normally', beforeAnswer: () => {} };
  const passOn = globalThis.fetch;
  const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== 'https://gitlab.com') return passOn(input, init);
    const path = url.pathname.replace('/api/v4/', '');
    gitlab.asked.push(path);
    await gitlab.beforeAnswer();
    if (gitlab.answers === 'nothing') throw new TypeError('fetch failed');
    const names = Object.keys(gitlab.people);
    const name = names.find(entry => gitlab.people[entry].token === new Headers(init?.headers).get('private-token'));
    if (!name) return json(401, { message: '401 Unauthorized' });
    const { levels } = gitlab.people[name];
    const id = names.indexOf(name) + 1;
    if (path === 'user') return json(200, { id, username: name, web_url: `https://gitlab.com/${name}` });
    if (gitlab.answers === 'no scope') return json(403, { error: 'insufficient_scope' });
    if (path === 'projects') return json(200, Object.entries(levels).filter(([, level]) => level >= Number(url.searchParams.get('min_access_level'))).map(([path_with_namespace]) => ({ path_with_namespace })));
    const member = /^projects\/([^/]+)\/members\/all\/(\d+)$/.exec(path);
    const level = member && Number(member[2]) === id ? levels[decodeURIComponent(member[1])] : undefined;
    return level ? json(200, { id, username: name, state: 'active', access_level: level }) : json(404, { message: '404 Not found' });
  });
  return gitlab;
}

export async function workbench(t: TestContext, { taskBudgetUsd }: { taskBudgetUsd?: number } = {}) {
  const { world, url } = await connectedPloeg(t);
  const gitlab = gitlabDotCom(t);
  const env = `UNFOLD_PLOEG_TEST_${randomBytes(8).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  const app = await application('live', config => {
    config.ploeg = { url, tokenEnv: env, userTeams: { op: ['silver'] } };
    config.repositories = [];
    config.links = { gitlab: { baseUrl: 'https://gitlab.com', scopes: ['read_api'] } };
    if (taskBudgetUsd) config.maxBudgetUsd = taskBudgetUsd;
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
  /** Gives `op` an account on gitlab.com with these levels, linked to Unfold. */
  const opOnGitlab = async (levels: Record<string, number>) => {
    gitlab.people.op = { token: `glpat-${randomBytes(16).toString('hex')}`, levels };
    assert.equal((await op('PUT', '/api/links/gitlab', { token: gitlab.people.op.token })).status, 200);
  };
  return { world, app, admin, op, list, gitlab, opOnGitlab };
}

export const website = { forge: 'gitlab', connection: 'gitlab-acme', repository: 'acme/website' };
