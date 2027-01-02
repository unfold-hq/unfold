import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { TicketList } from '../extensions/orca/src/contract.ts';
import { addToTicket, makeTicket, sourcesOf } from '../extensions/orca/src/tickets.ts';
import { Unfold } from '../extensions/orca/shared/extensions/acp-agent/lib/unfold.mjs';
import { definitionOfReady } from '../public/core/ticket-ready.js';
import type { AppConfig } from '../src/types.ts';
import { application } from './api-support.ts';
import { fakeOrca, forgeAndClone, git, plugin } from './orca-support.ts';
import { atWork } from './orca-work-support.ts';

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

test('a ticket is ready for agents once it says what must change and when it is done, in English or Dutch', () => {
  const task = (description: string, ...labels: string[]) => ({ description, labels: labels.map(name => ({ name })) });
  const ready = definitionOfReady(task('Round half cents.\n\nDone when:\n- The total rounds up.'));
  assert.deepEqual([ready.state, ready.conditions], ['ready', ['The total rounds up.']]);
  assert.equal(definitionOfReady({ ...task('Done when it rounds.', 'ready'), boardReadiness: 'hold' }).state, 'missing');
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

test('what belongs to a ticket that is there already goes on it, and no agent starts', async t => {
  const { ask, ploeg, filed } = await atWork(t);
  assert.deepEqual(await ask('ticket-add', { source: 'board', id: '31', text: 'Two *customers* called.' }), { said: 'Your words stand on the ticket.' });
  const [{ path, comment }] = filed as [Record<string, string>];
  assert.deepEqual([path, comment!.endsWith('<p>Two <em>customers</em> called.</p>'), ploeg.calls], ['/api/v1/tasks/31/comments', true, []]);
});

test('an Unfold that cannot add to a ticket yet says it needs an update, and a List it does not know stays what it is', async () => {
  const answering = (status: number, code: string) => new Unfold({ url: 'http://unfold.invalid', fetch: (async () => Response.json({ error: { code, message: 'No such address.' } }, { status })) as typeof fetch });
  const words = { source: 'board', id: '31', text: 'Fine' };
  await assert.rejects(addToTicket(answering(404, 'not_found'), words), /needs an update first/);
  await assert.rejects(addToTicket(answering(404, 'source_not_found'), words), /No such address/);
});

const picture = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300_000)]);

test('a picture goes along with a new ticket and to the agents that get it, before they start', async t => {
  const { ask, ploeg, project, filed } = await atWork(t), shown = picture.toString('base64');
  const ticket = await ask('ticket-make', { source: 'board', title: 'Show the total on the button', text: '', picture: shown });
  assert.deepEqual([ticket.problem, filed.at(-1)], [undefined, { path: '/api/v1/tasks/31/attachments', name: 'picture.png', type: 'image/png' }]);
  const given = await ask('ticket-give', { source: 'board', id: '31', project, team: 'delivery', revision: '', doneWhen: '', picture: shown });
  assert.equal(given.said, 'Team delivery has it.');
  assert.deepEqual(ploeg.calls.map(({ path }) => path), ['own-work', 'work-items/900/context', 'work-items/900/own-work/hand-over']);
  assert.deepEqual(ploeg.calls[1]!.body, { name: 'what-they-saw.png', bytes: picture.length });
});

test('an Unfold that takes no pictures yet still gets the ticket, and the plugin says the picture stayed behind', async t => {
  for (const refuses of [true, false]) {
    const asked: string[][] = [];
    const older = (async (_input, init) => {
      const sent = Object.keys(JSON.parse(String(init!.body)));
      asked.push(sent);
      return refuses && sent.includes('picture') ? Response.json({ error: { code: 'body_too_large', message: 'Too large.' } }, { status: 413 }) : Response.json({ task: { id: '31', url: '' } }, { status: 201 });
    }) as typeof fetch;
    const made = await makeTicket(new Unfold({ url: 'http://unfold.invalid', fetch: older }), { source: 'board', title: 'Fine', text: '', picture: picture.toString('base64') });
    assert.deepEqual([made.id, made.problem, asked.length], ['31', 'Your Unfold takes no pictures for a ticket yet, so this one has none.', refuses ? 2 : 1]);
  }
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
