import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { TicketList } from '../extensions/orca/src/contract.ts';
import { sourcesOf } from '../extensions/orca/src/tickets.ts';
import { definitionOfReady } from '../public/core/ticket-ready.js';
import type { AppConfig } from '../src/types.ts';
import { application, login, request } from './api-support.ts';
import { fakeOrca, forgeAndClone, git, plugin } from './orca-support.ts';
import { openTasks, ploegWithOwnWork } from './own-work-support.ts';
import { credential } from './ploeg-actions-support.ts';

const list = 'demo-tasks';
const withTasks = (config: AppConfig) => { config.taskSources = [{ id: list, name: 'Demo fixture tasks', provider: 'demo', baseUrl: 'http://127.0.0.1/api/v1', project: '1', repositoryId: 'order-service', executionOwner: 'interactive' }]; };

async function atTheDemo(t: test.TestContext) {
  const code = await forgeAndClone(t), server = await application('demo', withTasks);
  t.after(() => server.close());
  const started = await plugin(t, code.orca, { run: code.run });
  await started.ask('connect', { server: server.url });
  const shop = (await started.ask('state')).projects.find(({ name }) => name === 'Order service (example)')!;
  return { ...code, ...started, server, shop };
}

/** Unfold with a Vikunja List and a Ploeg that keeps own work, in front of a real clone. */
async function atWork(t: test.TestContext) {
  const filed: Record<string, unknown>[] = [];
  const code = await forgeAndClone(t), ploeg = await ploegWithOwnWork(t), tracker = await openTasks(t, filed);
  const server = await application('live', config => {
    config.ploeg = ploeg.config;
    config.taskSources = [{ id: 'board', name: 'Board', provider: 'vikunja', baseUrl: tracker, project: '42', repositoryId: 'order-service', token: 'unused', executionOwner: 'ploeg' }];
  });
  t.after(() => server.close());
  const me = server.app.store.getUserByName('admin')!.id;
  const vault = { value: JSON.stringify({ server: server.url, user: 'admin', demo: false, token: credential(server, me) }) as string | null, async read() { return this.value; }, async write(next: string) { this.value = next; }, async forget() { this.value = null; } };
  const made = await request(server.url, '/api/client-projects', { ...await login(server.url), method: 'POST', body: { name: 'Shop', team: 'delivery', targets: ['order-service'] } });
  const started = await plugin(t, code.orca, { vault, run: code.run }), project = String(made.body.project.id);
  const work = async () => (await started.ask('project', { id: project })).groups.flatMap(({ rows }) => rows).map(({ id, title, holder, where }) => ({ id, title, by: holder.by, where }));
  return { ...code, ...started, ploeg, me, project, work, filed };
}

test('a ticket is ready for agents once it says what must change and when it is done, in English or Dutch', () => {
  const task = (description: string, ...labels: string[]) => ({ description, labels: labels.map(name => ({ name })) });
  const ready = definitionOfReady(task('Round half cents.\n\nDone when:\n- The total rounds up.'));
  assert.deepEqual([ready.state, ready.conditions], ['ready', ['The total rounds up.']]);
  assert.deepEqual([definitionOfReady(task('Rond halve centen af.\n\n## Acceptatiecriteria\n\n- Het totaal klopt.')).state, definitionOfReady(task('Rond af.\n\nKlaar als het totaal klopt.')).conditions], ['ready', ['Het totaal klopt.']]);
  assert.deepEqual(definitionOfReady(task('Round half cents.')).facts.filter(({ ok }) => !ok).map(({ text }) => text), ['Does not say when it is done']);
  assert.deepEqual([definitionOfReady(task('')).state, definitionOfReady(task('Done when it rounds.', 'needs-info')).state, definitionOfReady({ titleOnly: true }).state], ['missing', 'missing', 'unread']);
});

test('a project reads the Lists it names and those set for its repositories, and any on them when there are none', () => {
  const sources = [{ id: 'own', managedBy: 'unfold', repositoryId: 'shop' }, { id: 'other', managedBy: 'unfold', repositoryId: 'shop' }, { id: 'set', managedBy: 'configuration', repositoryId: 'shop' }, { id: 'far', managedBy: 'configuration', repositoryId: 'docs' }];
  const ids = (named: string[], from = sources) => sourcesOf(from, { lists: named.map(id => ({ id })) }, ['shop']).map(({ id }) => id);
  assert.deepEqual([ids(['own']), ids([], sources.slice(0, 2))], [['own', 'set'], ['own', 'other']]);
});

test('a project shows its Lists with their tickets, and a ticket says what it still lacks', async t => {
  const { ask, shop, clone } = await atTheDemo(t);
  assert.deepEqual(await ask('project-here', { path: clone, name: 'Shop', chosen: '' }), { id: shop.id, choices: [{ id: shop.id, name: shop.name }], repository: 'example/order-service' });
  const { lists } = await ask('project-tickets', { id: shop.id });
  const [{ id, name, tickets, problem }] = lists as [TicketList];
  assert.deepEqual([lists.length, id, name, problem, tickets.length], [1, list, 'Demo fixture tasks', '', 8]);
  assert.deepEqual([tickets[0]!.title, tickets[0]!.ready, tickets[0]!.taken], ['[Demo fixture] Fix checkout rounding', 'ready', null]);
  const ticket = await ask('ticket', { source: list, id: '1' });
  assert.equal(ticket.conditions[0], 'Checkout totals use decimal currency rounding.');
  assert.ok(ticket.facts.every(({ ok }) => ok) && ticket.revision);
  const { about } = await ask('project', { id: shop.id });
  assert.deepEqual([about.team, about.repositories, about.files.map(file => file.name)], ['delivery', ['example/order-service'], ['terms.md']]);
});

test('the demo names the Teams and starts no agent, and taking a ticket yourself says nothing is kept', async t => {
  const { ask, shop } = await atTheDemo(t), ref = { source: list, id: '1' };
  const { teams, problem } = await ask('ticket-teams', { ...ref, project: shop.id });
  assert.deepEqual([teams[0]!.id, problem], ['delivery', '']);
  const { revision } = await ask('ticket', ref);
  await assert.rejects(ask('ticket-give', { ...ref, project: shop.id, team: 'delivery', revision, doneWhen: '' }), /This is the demo, so no agent starts/);
  const taken = await ask('ticket-take', { ...ref, project: shop.id });
  assert.deepEqual([taken.workItemId, taken.path], ['', '']);
  assert.match(taken.message, /^\[Demo fixture\] Fix checkout rounding\n\n[\s\S]*Ticket: https:\/\/example\.invalid\/unfold-demo\/tasks\/1$/);
});

test('a ticket somebody takes becomes their own work, with its branch open here', async t => {
  const { ask, ploeg, me, tree, project, work } = await atWork(t);
  const taken = await ask('ticket-take', { source: 'board', id: '7', project });
  assert.deepEqual(ploeg.calls.map(({ path, actor, body }) => [path, actor, body.task, body.target]), [['own-work', me, { connection: 'vikunja', externalId: '7' }, 'order-service']]);
  assert.deepEqual([taken.workItemId, taken.path, git(tree, 'branch', '--show-current')], ['900', tree, 'own/reject-negative-quantities']);
  assert.match(taken.message, /^SHOP-7: Round half up\n\n/);
  assert.deepEqual(await work(), [{ id: '900', title: 'Round half up', by: 'you', where: 'From Board' }]);
});

test('a ticket that agents get without an Assignment is one Work Item that they start on', async t => {
  const { ask, ploeg, project, work } = await atWork(t);
  const given = await ask('ticket-give', { source: 'board', id: '7', project, team: 'delivery', revision: '', doneWhen: 'A total of 0.125 becomes 0.13.' });
  assert.deepEqual(given, { said: 'Team delivery has it, with what you added.', workItemId: '900' });
  assert.deepEqual(ploeg.calls.map(({ path }) => path), ['own-work', 'work-items/900/own-work/hand-over', 'work-items/900/notes']);
  assert.equal(ploeg.calls.at(-1)!.body.text, 'Done when: A total of 0.125 becomes 0.13.');
  assert.deepEqual((await work()).map(({ id }) => id), ['900']);
});

test('agents go on from the branch and pull request of somebody who began, and bringing it back gives it to them again', async t => {
  const { ask, ploeg, project, work } = await atWork(t), ref = { source: 'board', id: '7' }, branch = 'round-half-cents';
  assert.deepEqual((await ask('ticket-teams', { ...ref, id: '', project })).teams, (await ask('ticket-teams', { ...ref, project })).teams);
  const given = await ask('ticket-give', { ...ref, project, team: 'delivery', revision: '', doneWhen: '', note: 'Half cents go up.', work: { branch, pullRequest: 57 } });
  assert.deepEqual(ploeg.calls.map(({ path, body }) => [path, body.branch ?? body.number ?? body.text]), [['own-work', branch], ['work-items/900/own-work/pull-request', 57], ['work-items/900/own-work/hand-over', undefined], ['work-items/900/notes', 'Half cents go up.']]);
  assert.deepEqual((await work()).map(({ id, by }) => [id, by]), [['900', 'agents']]);
  assert.deepEqual(await ask('work-bring-back', { id: given.workItemId }), { said: 'Work Item 900 is yours again, and no agent works on it.' });
  assert.deepEqual(ploeg.calls.slice(4).map(({ path, body }) => [path, body.workItemId]), [['work-items/900/cancel', undefined], ['own-work', '900']]);
  assert.deepEqual((await work()).map(({ id, by }) => [id, by]), [['900', 'you']]);
});

test('something that comes up becomes a ticket in the List, and no agent starts on it', async t => {
  const { ask, ploeg, filed } = await atWork(t);
  const ticket = await ask('ticket-make', { source: 'board', title: 'Show the total on the button', text: 'Seen in **checkout**.' });
  assert.deepEqual([ticket.source, ticket.id, ticket.url.endsWith('/tasks/31')], ['board', '31', true]);
  assert.deepEqual(filed, [{ path: '/api/v1/projects/42/tasks', title: 'Show the total on the button', description: '<p>Seen in <strong>checkout</strong>.</p>' }]);
  assert.deepEqual(ploeg.calls, []);
  await assert.rejects(ask('ticket-make', { source: 'board', title: ' ', text: '' }), /Say in a few words what the ticket is about/);
});

test('a List that cannot be read says why and leaves the panel working', async t => {
  const orca = fakeOrca(), server = await application('demo', withTasks);
  t.after(() => server.close());
  const broken: typeof fetch = (input, init) => String(input).includes('/tasks?page=1') ? Promise.resolve(new Response(JSON.stringify({ error: { code: 'task_source', message: 'The tracker did not answer.' } }), { status: 502, headers: { 'content-type': 'application/json' } })) : fetch(input, init);
  const { ask } = await plugin(t, orca, { fetch: broken });
  await ask('connect', { server: server.url });
  const [shop] = (await ask('state')).projects;
  const { lists } = await ask('project-tickets', { id: shop!.id });
  assert.deepEqual([lists[0]!.tickets, lists[0]!.problem], [[], 'The tracker did not answer.']);
});
