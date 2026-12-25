import test from 'node:test';
import assert from 'node:assert/strict';
import { LinkError } from '../src/links.ts';
import { RepositoryMaintainers } from '../src/repository-maintainers.ts';
import { connects } from '../src/tenant-scope.ts';
import type { User } from '../src/types.ts';
import { website, workbench } from './project-setup-support.ts';
import { testTimeout } from './timeframes.ts';

const gitlabOf = (options: any) => options.forges.find((tool: any) => tool.kind === 'gitlab');
const granted = '/api/onboarding/gitlab/connections/gitlab-acme/repositories';
const api = { ...website, repository: 'acme/api' };

test('only an administrator, or someone who maintains every repository named, connects', () => {
  const home = { tenant: 'default' };
  const person = (role: User['role'], maintains?: string[], memberships?: User['memberships']): User => ({ id: 'p', name: 'p', role, ...(maintains ? { maintains: new Set(maintains) } : {}), ...(memberships ? { memberships } : {}) });
  assert.equal(connects(person('admin'), [], home, false), true);
  assert.equal(connects(person('operator'), [], home, false), false);
  assert.equal(connects(person('operator'), ['gitlab.com/acme/api'], home, false), false);
  assert.equal(connects(person('operator', ['gitlab.com/acme/api']), ['gitlab.com/acme/api'], home, false), true);
  assert.equal(connects(person('operator', ['gitlab.com/acme/api']), ['gitlab.com/acme/api', 'gitlab.com/acme/website'], home, false), false);
  assert.equal(connects(person('operator', ['gitlab.com/acme/api']), [], home, false), false);
  assert.equal(connects(person('viewer', ['gitlab.com/acme/api']), ['gitlab.com/acme/api'], home, false), false);
  assert.equal(connects(person('operator', ['gitlab.com/acme/api']), ['gitlab.com/acme/api'], home, true), false);
  assert.equal(connects(person('operator', ['gitlab.com/acme/api'], [{ kind: 'tenant', tenant: 'default', role: 'developer' }]), ['gitlab.com/acme/api'], home, true), true);
  assert.equal(connects(person('operator', ['gitlab.com/acme/api'], [{ kind: 'tenant', tenant: 'other', role: 'admin' }]), ['gitlab.com/acme/api'], home, true), false);
});

test('a Maintainer makes a project of their own repository and List without an administrator', async t => {
  const { world, op, list, opOnGitlab } = await workbench(t);
  const before = await op('GET', '/api/client-projects/options');
  assert.deepEqual(gitlabOf(before.body).you, { provider: 'gitlab', oauth: false, approval: true, state: 'unlinked', text: '' });
  assert.deepEqual([gitlabOf(before.body).accounts, before.body.trackers[0].accounts], [[], []]);
  assert.equal((await op('GET', granted)).status, 403);

  await opOnGitlab({ 'acme/website': 40, 'acme/api': 30, 'op/toys': 50 });
  const offered = await op('GET', '/api/client-projects/options');
  assert.equal(offered.body.manage, false);
  assert.equal(gitlabOf(offered.body).you.state, 'linked');
  assert.deepEqual([gitlabOf(offered.body).href, gitlabOf(offered.body).accounts.length, offered.body.trackers[0].accounts.length], [null, 1, 1]);
  assert.deepEqual((await op('GET', granted)).body.repositories.map((entry: any) => entry.repository), ['acme/website']);
  const lists = await op('GET', `/api/onboarding/clickup/connections/${list().connection}/lists`);
  assert.deepEqual(lists.body.scopes?.map((entry: any) => entry.id), ['777'], lists.text);

  const made = await op('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.body.problem, null);
  assert.deepEqual(made.body.links.lists.map((entry: any) => [entry.name, entry.state]), [['Website', 'works']]);
  assert.deepEqual([made.body.links.manage, made.body.links.own], [true, null]);
  assert.deepEqual(world.bindings.map(binding => [binding.team, binding.default]), [['silver', 'acme-website']]);
  assert.deepEqual((await op('GET', '/api/client-projects/options')).body.repositories.map((entry: any) => [entry.name, entry.yours]), [['acme/website', true]]);

  const { id } = made.body.project;
  const off = await op('DELETE', `/api/client-projects/${id}/lists/${made.body.links.lists[0].id}`);
  assert.equal(off.status, 200, off.text);
  assert.equal(world.bindings.length, 0);
});

test('a Maintainer lets an agent write the guide of their repository, within the cap they saw', async t => {
  const { world, op, opOnGitlab } = await workbench(t);
  world.unready.add('acme/website');
  await opOnGitlab({ 'acme/website': 50 });
  const made = await op('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
  assert.deepEqual([made.body.links.repositories[0].state, made.body.links.manage], ['needs_guide', true]);
  const { id } = made.body.project;
  assert.equal((await op('POST', `/api/client-projects/${id}/guide`, { repository: 'acme-website', usd: 5, period: 'day', guideUsd: 2 })).body.error.code, 'spend_cap_changed');
  const written = await op('POST', `/api/client-projects/${id}/guide`, { repository: 'acme-website', usd: 20, period: 'day', guideUsd: 2 });
  assert.equal(written.body.links?.repositories[0].state, 'preparing', written.text);
  assert.deepEqual(world.admitted.map(entry => [entry.target, entry.team, entry.budgetUsd]), [['acme-website', 'silver', 2]]);
});

test('a Developer of a repository, or a Maintainer of only one of two, connects nothing', async t => {
  const { world, admin, op, list, opOnGitlab } = await workbench(t);
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() });
  const { id } = made.body.project;
  assert.equal((await admin('POST', `/api/client-projects/${id}/repositories`, api)).body.problem, null);
  await opOnGitlab({ 'acme/website': 40, 'acme/api': 30 });
  const bindings = structuredClone(world.bindings);
  const refused = async (method: string, path: string, body?: object) => { const answer = await op(method, path, body); assert.deepEqual([answer.status, answer.body.error?.code], [403, 'forbidden'], `${method} ${path}`); return answer; };

  await refused('POST', '/api/client-projects/setup', { name: 'Pay', team: 'silver', repository: { ...website, repository: 'acme/payroll' } });
  await refused('POST', '/api/client-projects/setup', { name: 'Api', team: 'silver', repository: { key: 'acme-api' }, list: list('888', 'Api') });
  await refused('POST', `/api/client-projects/${id}/lists`, list('888', 'Api'));
  await refused('DELETE', `/api/client-projects/${id}/lists/${made.body.links.lists[0].id}`);
  await refused('DELETE', `/api/client-projects/${id}/repositories/acme-api`);
  await refused('PATCH', `/api/client-projects/${id}`, { targets: ['acme-website'] });
  const standing = await op('GET', `/api/client-projects/${id}/links`);
  assert.deepEqual([standing.body.manage, standing.body.own.state], [false, 'linked']);
  assert.deepEqual(world.bindings, bindings);
  assert.deepEqual(world.targets.map(target => target.repository), ['acme/website', 'acme/api']);
});

test('the pages that connect accounts stay with administrators, whatever someone maintains', async t => {
  const { op, list, opOnGitlab } = await workbench(t);
  await opOnGitlab({ 'acme/website': 50 });
  const { connection, ...scope } = list();
  for (const [method, path, body] of [
    ['POST', '/api/onboarding/gitlab/targets', { connection: 'gitlab-acme', repository: 'acme/website', key: 'acme-website', dryRun: false }],
    ['POST', '/api/onboarding/clickup/bindings', { connection, list: scope, team: 'silver', default: 'acme-website', allow: [], dryRun: false }],
    ['POST', '/api/onboarding/prepare', { target: 'acme-website', team: 'silver', usd: 2 }],
    ['POST', '/api/onboarding/spend-cap', { team: 'silver', usd: 20, period: 'day' }],
    ['DELETE', '/api/onboarding/gitlab/connections/gitlab-acme', undefined],
    ['POST', '/api/repositories', { url: 'https://gitlab.com/acme/website' }],
  ] as const) assert.equal((await op(method, path, body)).status, 403, `${method} ${path}`);
});

test('the work of a List and a guide goes only to a Team the Maintainer has', async t => {
  const { world, op, list, opOnGitlab } = await workbench(t);
  world.unready.add('acme/api');
  await opOnGitlab({ 'acme/website': 40, 'acme/api': 40 });
  const other = await op('POST', '/api/client-projects/setup', { name: 'Website', team: 'gold', repository: website, list: list() });
  assert.deepEqual([other.status, other.body.error?.code], [403, 'team_forbidden']);
  assert.deepEqual([world.targets.length, world.bindings.length], [0, 0]);
  const made = await op('POST', '/api/client-projects/setup', { name: 'Api', team: 'gold', repository: api });
  assert.equal(made.status, 201, made.text);
  const guide = await op('POST', `/api/client-projects/${made.body.project.id}/guide`, { repository: 'acme-api', usd: 20, period: 'day', guideUsd: 2 });
  assert.equal(guide.body.error?.code, 'team_forbidden', guide.text);
  assert.equal(world.admitted.length, 0);
});

test('an installation whose Ploeg registers repositories for administrators only keeps connecting with them', async t => {
  const { world, op, list, gitlab, opOnGitlab } = await workbench(t);
  world.registrars = ['admin'];
  await opOnGitlab({ 'acme/website': 50 });
  gitlab.asked.length = 0;
  const offered = await op('GET', '/api/client-projects/options');
  assert.equal(gitlabOf(offered.body).you, undefined);
  assert.equal((await op('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() })).status, 403);
  assert.deepEqual(gitlab.asked, [], 'nobody asks GitLab about someone whose answer changes nothing');
  assert.deepEqual(world.writes.filter(write => write.includes('targets')), []);
});

test('a link GitLab no longer accepts, or that may not read projects, asks to link again, and a GitLab that is away says so', async t => {
  const { op, gitlab, opOnGitlab } = await workbench(t);
  const you = async () => gitlabOf((await op('GET', '/api/client-projects/options')).body).you;
  await opOnGitlab({ 'acme/website': 40 });
  gitlab.answers = 'no scope';
  assert.equal((await you()).state, 'relink');
  assert.match((await you()).text, /read_api/);
  gitlab.answers = 'normally';
  const { token } = gitlab.people.op;
  gitlab.people.op.token = 'revoked';
  assert.equal((await you()).state, 'relink');
  Object.assign(gitlab.people.op, { token });
  gitlab.answers = 'nothing';
  assert.equal((await you()).state, 'unread');
  const refused = await op('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
  assert.deepEqual([refused.status, refused.body.error.code], [503, 'link_unreachable']);
  assert.equal((await op('GET', '/api/client-projects/options')).status, 200);
});

for (const [page, pathOf] of [['New project', () => '/api/client-projects/options'], ['a project', (id: string) => `/api/client-projects/${id}/links`]] as const) {
  test(`${page} asks GitLab and Ploeg at the same time, so a person waits for the slowest and not for both`, { timeout: testTimeout(20_000) }, async t => {
    const { world, gitlab, admin, op, opOnGitlab } = await workbench(t);
    const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website });
    await opOnGitlab({ 'acme/website': 40 });
    let ploegAsked!: () => void;
    let gitlabAsked!: () => void;
    const both = Promise.all([new Promise<void>(resolve => { ploegAsked = resolve; }), new Promise<void>(resolve => { gitlabAsked = resolve; })]).then(() => {});
    world.beforeConnections = () => { ploegAsked(); return both; };
    gitlab.beforeAnswer = () => { gitlabAsked(); return both; };
    const { status, body } = await op('GET', pathOf(made.body.project.id));
    assert.deepEqual([status, body.unread ?? false, body.repositories.map((repository: { name: string }) => repository.name)], [200, false, ['acme/website']]);
  });
}

test('a forge that does not answer is waited for once per page, and asked again a few seconds later', async () => {
  let now = 0;
  let asked = 0;
  let away = true;
  const read = async () => { asked += 1; if (away) throw new LinkError(503, 'link_unreachable', 'GitLab did not answer.'); return ['https://gitlab.com/acme/website']; };
  const forge = { origin: 'https://gitlab.com', usable: () => 1, usableConnections: async () => [], registersFor: async () => true, granted: async () => ({ repositories: [] }) };
  const maintainers = new RepositoryMaintainers({ links: { maintainerLink: () => ({ provider: 'gitlab', oauth: false, linked: true, linkedAt: 'x' }) as never, maintained: read, maintains: async () => true }, forges: [forge], now: () => now });
  const dana = { id: 'dana', name: 'dana', role: 'operator' } as User;
  const state = async () => (await maintainers.standing(dana, forge))?.state;
  assert.deepEqual([await state(), await state(), asked], ['unread', 'unread', 1]);
  away = false;
  now = 6_000;
  assert.deepEqual([await state(), asked], ['linked', 2]);
});

test('a linked person who maintains nothing is offered no connection to read', async t => {
  const { op, opOnGitlab } = await workbench(t);
  await opOnGitlab({ 'acme/website': 30 });
  const gitlabTool = gitlabOf((await op('GET', '/api/client-projects/options')).body);
  assert.deepEqual([gitlabTool.you.state, gitlabTool.accounts], ['nothing', []]);
});

test('someone who maintains only repositories this installation never sees reads no List names', async t => {
  const { op, list, opOnGitlab } = await workbench(t);
  await opOnGitlab({ 'op/toys': 50 });
  const offered = await op('GET', '/api/client-projects/options');
  assert.deepEqual([gitlabOf(offered.body).you.state, offered.body.trackers[0].accounts], ['linked', []]);
  assert.equal((await op('GET', `/api/onboarding/clickup/connections/${list().connection}/lists`)).status, 403);
});

test('a project of a Maintainer’s repository says how to become able to change it before they linked GitLab', async t => {
  const { admin, op, list, opOnGitlab } = await workbench(t);
  const made = await admin('POST', '/api/client-projects/setup', { name: 'Website', team: 'silver', repository: website, list: list() });
  const links = `/api/client-projects/${made.body.project.id}/links`;
  const before = (await op('GET', links)).body;
  assert.deepEqual([before.manage, before.own.state], [false, 'unlinked']);
  await opOnGitlab({ 'acme/website': 40 });
  const after = (await op('GET', links)).body;
  assert.deepEqual([after.manage, after.own], [true, null]);
  assert.equal((await admin('GET', links)).body.own, null);
});
