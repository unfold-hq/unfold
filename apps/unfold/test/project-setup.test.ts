import test from 'node:test';
import assert from 'node:assert/strict';
import type { PloegConnectionRepository } from '../src/ploeg.ts';
import { connectedRepositories, type PloegWorkTarget } from '../src/ploeg-connection-api.ts';
import { repositoryKeyFor } from '../src/project-setup.ts';
import type { User } from '../src/types.ts';
import { website, workbench } from './project-setup-support.ts';
import { testTimeout } from './timeframes.ts';

test('a repository key is its whole path, with a number when another repository has it', () => {
  assert.equal(repositoryKeyFor('Acme/tools/Web Site', new Set()), 'acme-tools-web-site');
  assert.equal(repositoryKeyFor('acme/site', new Set(['acme-site', 'acme-site-2'])), 'acme-site-3');
  assert.equal(repositoryKeyFor('.acme/site.js', new Set()), 'acme-site.js');
});

test('Ploeg is asked for its repositories and the registered ones at the same time, so a slow forge is waited for once', { timeout: testTimeout(5000) }, async () => {
  const registered = { key: 'site', source: 'runtime', state: 'active', forge: 'gitlab', repository: 'acme/site', branch: 'main', readiness: 'not_ready', reason: 'AGENTS.md is missing', prepareAvailable: true } as PloegWorkTarget;
  let answer!: (read: { repositories: PloegConnectionRepository[] }) => void;
  const reported = new Promise<{ repositories: PloegConnectionRepository[] }>(resolve => { answer = resolve; });
  const read = await connectedRepositories({ id: 'ada' } as User, reported, async () => { answer({ repositories: [] }); return [registered]; });
  assert.deepEqual(read.registered.map(repository => repository.key), ['site']);
  const both = await connectedRepositories({ id: 'ada' } as User, Promise.resolve({ repositories: read.registered }), async () => [registered]);
  assert.deepEqual(both.registered, [], 'a repository Ploeg already reports is not listed twice');
  const older = await connectedRepositories({ id: 'ada' } as User, Promise.resolve({ repositories: [] }), async () => { throw new Error('404'); });
  assert.deepEqual(older.registered, [], 'a Ploeg without registration has none');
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

  const next = await admin('GET', '/api/client-projects/options');
  assert.deepEqual(next.body.teams.map((team: any) => [team.id, team.lists, team.projects]), [['silver', 1, ['Website']], ['gold', 0, []]]);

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

test('a forge that says nothing about a repository does not make it unfit for agents', async t => {
  const { world, admin } = await workbench(t);
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
  world.silent.add('acme/website');
  const { name, forge, state, reason } = (await admin('GET', `/api/client-projects/${made.body.project.id}/links`)).body.repositories[0];
  assert.deepEqual([name, forge, state, reason], ['acme/website', 'gitlab', 'unread', '']);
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

test('commits on a repository added on screen link to Unfold only after someone who may change it chose that', async t => {
  const { admin, op } = await workbench(t);
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
  const path = `/api/client-projects/${made.body.project.id}/repositories/acme-website`;
  const told = async () => {
    const answer = await admin('POST', '/api/linked-sessions/events', { harness: 'claude-code', sessionId: 'session-0001', event: 'start', repository: 'https://gitlab.com/acme/website' });
    assert.match(answer.text, /Assisted-by/);
    return answer.text;
  };
  assert.equal(made.body.links.repositories[0].sessionLinks, false);
  assert.doesNotMatch(await told(), /Unfold-Session/);
  assert.equal((await op('PATCH', path, { sessionLinks: true })).status, 403);
  assert.equal((await admin('PATCH', path, { sessionLinks: 'yes' })).status, 400);
  assert.equal((await admin('PATCH', path.replace('acme-website', 'acme-api'), { sessionLinks: true })).status, 404);
  const on = await admin('PATCH', path, { sessionLinks: true });
  assert.deepEqual([on.status, on.body.links.repositories[0].sessionLinks], [200, true], on.text);
  assert.match(await told(), /Unfold-Session/);
  assert.equal((await admin('PATCH', path, { sessionLinks: false })).body.links.repositories[0].sessionLinks, false);
  assert.doesNotMatch(await told(), /Unfold-Session/);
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

test('the agent of a project does the tasks of its Lists, once Ploeg lets a List name one', async t => {
  const { world, admin, op, list } = await workbench(t);
  world.listAgents = ['acp/opencode'];
  const { id } = (await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() })).body.project;
  assert.deepEqual(world.bindings.map(binding => binding.harness), [null]);
  assert.equal((await op('PATCH', `/api/client-projects/${id}`, { agent: 'acp/opencode' })).status, 403);

  const chosen = await admin('PATCH', `/api/client-projects/${id}`, { agent: 'acp/opencode' });
  assert.deepEqual([chosen.status, chosen.body.problem, chosen.body.project.agent], [200, null, 'acp/opencode']);
  assert.deepEqual(world.bindings.map(binding => binding.harness), ['acp/opencode']);
  const linked = async () => (await admin('GET', `/api/client-projects/${id}/links`)).body.lists.map(({ state, agent }: any) => [state, agent]);
  assert.deepEqual(await linked(), [['works', 'acp/opencode']]);

  const writes = world.writes.length;
  assert.equal((await admin('PATCH', `/api/client-projects/${id}`, { goal: 'Sell more', agent: 'acp/opencode' })).status, 200);
  assert.equal(world.writes.length, writes);

  const refused = await admin('PATCH', `/api/client-projects/${id}`, { agent: 'acp/goose' });
  assert.deepEqual([refused.status, refused.body.problem], [200, null]);
  assert.deepEqual(await linked(), [['works', '']]);
});

test('several agents of a project build every task of its Lists, once Ploeg takes versions', async t => {
  const { world, admin, op, list } = await workbench(t);
  world.listAgents = ['acp/opencode', 'claude-code'];
  const { id } = (await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() })).body.project;
  const linked = async () => (await admin('GET', `/api/client-projects/${id}/links`)).body.lists.map(({ agent, versions }: any) => [agent, versions]);
  await admin('PATCH', `/api/client-projects/${id}`, { agent: 'acp/opencode', versions: ['claude-code'] });
  assert.deepEqual(await linked(), [['acp/opencode', []]], 'an older Ploeg takes one agent');

  world.listVersions = true;
  assert.equal((await op('PATCH', `/api/client-projects/${id}`, { agent: '', versions: ['claude-code'] })).status, 403);
  const chosen = await admin('PATCH', `/api/client-projects/${id}`, { agent: '', versions: ['claude-code', 'acp/opencode'] });
  assert.deepEqual([chosen.status, chosen.body.problem, chosen.body.project.versions], [200, null, ['claude-code', 'acp/opencode']]);
  assert.deepEqual(world.bindings.map(({ harness, versions }) => [harness, versions]), [[null, ['claude-code', 'acp/opencode']]]);
  assert.deepEqual(await linked(), [['', ['claude-code', 'acp/opencode']]]);

  const writes = world.writes.length;
  await admin('PATCH', `/api/client-projects/${id}`, { goal: 'Sell more', versions: ['claude-code', 'acp/opencode'] });
  assert.equal(world.writes.length, writes);
  await admin('PATCH', `/api/client-projects/${id}`, { versions: ['acp/goose'] });
  assert.deepEqual(await linked(), [['', []]], 'a Team that refuses an agent keeps its own on the Lists');
});

test('the agents that stand on the steps do the tasks of the Lists too, and a change to them reaches those tasks', async t => {
  const { world, admin, op, list } = await workbench(t);
  world.listRoles = true;
  const made = (await admin('POST', '/api/agents', { name: 'House builder', harness: 'claude-code', model: 'kimi' })).body.agent;
  await admin('PUT', '/api/agent-placements', { project: '', team: 'silver', role: 'builder', agent: made.id });
  const { id } = (await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() })).body.project;
  const refs = () => world.bindings.map(({ roles }) => roles?.map((role: any) => `${role.role} ${role.agent.ref}`));
  assert.deepEqual(refs(), [[`builder ${made.id}@1`]], 'a List that is linked later has them at once');

  const changed = await op('PATCH', `/api/agents/${made.id}`, { instructions: 'Watch the cents.' });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.body.lists.map(({ project, follows }: any) => [project, follows]), [[id, false]], 'somebody who may not change the List leaves its agents as they were');
  assert.match(changed.body.lists[0].text, /^Only an administrator, or a Maintainer .* Its tasks still get the agents they had\.$/);
  assert.deepEqual(refs(), [[`builder ${made.id}@1`]]);
  assert.deepEqual((await admin('POST', '/api/agent-placements/lists')).body.lists.map(({ follows }: any) => follows), [true]);
  assert.deepEqual(refs(), [[`builder ${made.id}@2`]]);

  const own = await admin('PUT', '/api/agent-placements', { project: id, team: 'silver', role: 'builder', agent: '' });
  assert.deepEqual([own.status, own.body.lists[0].follows, refs()], [200, true, [[]]], 'the project leaves the step to its Team');
  await admin('PUT', '/api/agent-placements', { project: id, team: 'silver', role: 'builder', agent: null });
  assert.deepEqual(refs(), [[`builder ${made.id}@2`]]);
  assert.deepEqual((await admin('DELETE', `/api/agents/${made.id}`)).body, { removed: made.id, lists: [{ id: own.body.lists[0].id, name: own.body.lists[0].name, project: id, follows: true, text: '' }] });
  assert.deepEqual([refs(), (await admin('GET', '/api/agent-placements')).body.tenants[0].placements], [[[]], []]);
});

test('a Ploeg whose Lists name no agent keeps them linked when a project chooses one', async t => {
  const { world, admin, op, list } = await workbench(t);
  const { id } = (await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() })).body.project;
  const writes = world.writes.length;
  assert.equal((await op('PATCH', `/api/client-projects/${id}`, { agent: 'acp/opencode' })).status, 200);
  assert.equal(world.writes.length, writes);
  const moved = await admin('PATCH', `/api/client-projects/${id}`, { team: 'gold' });
  assert.deepEqual([moved.status, moved.body.problem], [200, null]);
  assert.deepEqual((await admin('GET', `/api/client-projects/${id}/links`)).body.lists.map(({ state, agent }: any) => [state, agent]), [['works', '']]);
});
