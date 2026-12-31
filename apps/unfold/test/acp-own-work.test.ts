import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { editor, start } from './acp-support.ts';
import { application } from './api-support.ts';
import { openTasks, ownPullRequest, ploegWithOwnWork } from './own-work-support.ts';
import { credential } from './ploeg-actions-support.ts';

const git = (...args: string[]) => promisify(execFile)('git', args);
const id = '109', branch = 'own/reject-negative-quantities';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/** A chat with Unfold in an editor, in front of a Ploeg that keeps own work. It says yes to what it is asked until `yes` is false. */
async function chat(t: test.TestContext, { forms = false, folder = '', tasks = false } = {}) {
  const ploeg = await ploegWithOwnWork(t), tracker = tasks ? await openTasks(t) : '';
  const server = await application('live', config => {
    config.ploeg = ploeg.config;
    if (tracker) config.taskSources = [{ id: 'board', name: 'Board', provider: 'vikunja', baseUrl: tracker, project: '42', repositoryId: 'order-service', token: 'unused', executionOwner: 'ploeg' }];
  });
  t.after(() => server.close());
  const me = server.app.store.getUserByName('admin')!.id;
  const client = await editor(server.url, { UNFOLD_TOKEN: credential(server, me) }); t.after(() => client.close());
  await start(client, forms ? { elicitation: { form: {} } } : {});
  const asked = { yes: true, content: {} as Record<string, unknown> };
  client.answerWith(() => ({ outcome: { outcome: 'selected', optionId: asked.yes ? 'allow' : 'deny' } }));
  client.elicitWith(({ requestedSchema: { properties } }) => ({ action: 'accept', content: properties.choice ? { choice: properties.choice.enum[asked.yes ? 0 : 1] } : asked.content }));
  if (folder) {
    await git('init', '--quiet', join(client.home, 'clone'));
    await git('-C', join(client.home, 'clone'), 'remote', 'add', 'origin', folder);
  }
  const { result: { sessionId } } = await client.call('session/new', { cwd: folder ? join(client.home, 'clone') : client.home, mcpServers: [] });
  return { client, ploeg, me, asked, sessionId, say: async (text: string) => (await client.prompt(sessionId, text)).said };
}

test('a person takes on the Work Item the chat follows, and reads how to go on with it', async t => {
  const { say, client, ploeg, me, asked } = await chat(t);
  await say(`/work ${id}`);
  asked.yes = false;
  assert.match(await say('/myself'), /You did not confirm\. Nothing was changed/);
  assert.equal(ploeg.calls.length, 0);
  asked.yes = true;
  const said = await say('/myself');
  assert.match(said, new RegExp(`Work Item #109\\*\\* "Reject negative quantities in the cart API": You’re on it\\.[\\s\\S]*Work on branch \`${branch}\`, push it and open a pull request against \`main\``));
  assert.match(said, /git fetch origin && \{ git switch 'own\/reject-negative-quantities' 2>\/dev\/null \|\| git switch --no-track -c /);
  const message: string = client.permissions.at(-1).toolCall.content[0].content.text;
  assert.match(message, /^Do Work Item 109 "Reject negative quantities in the cart API" yourself\? .*Nothing is spent\.$/);
  assert.deepEqual(ploeg.calls.map(({ path, actor, body }) => [path, actor, body.workItemId]), [['own-work', me, id]]);
  assert.match(String(ploeg.calls[0]!.confirmation), new RegExp(`${sha(message)}$`), 'Ploeg records the text the person saw');

  assert.match(await say('/myself'), /You do Work Item 109 yourself already, on branch own\/reject-negative-quantities\. Nothing was changed/);
  assert.match(await say('/steer Use the old name'), /You do it, so your note would reach nobody/);
  assert.match(await say('/watch'), /You’re on it/);
  assert.equal(ploeg.calls.length, 1);
});

test('the person names their pull request, has it read, and gives it to the agents or ends it', async t => {
  const { say, ploeg, me } = await chat(t);
  ploeg.keep(id, me);
  assert.match(await say(`/work ${id}`), /You’re on it · Team delivery[\s\S]*Send `\/done` when it needed no pull request/);
  assert.match(await say('/review'), /no open pull request[\s\S]*Nothing was changed/);
  assert.match(await say('/pr'), /Write its number after `\/pr`/);
  assert.match(await say('/pr the last one'), /Give the number of the pull request, such as 57\. Nothing was changed/);
  assert.match(await say(`/pr ${ownPullRequest.url}`), new RegExp(`Unfold follows pull request #57 for Work Item 109 now\\.[\\s\\S]*Your pull request is open\\. ${ownPullRequest.url}[\\s\\S]*Send \`/review\``));
  assert.match(await say('/done'), /Pull request #57 is open, so the work is done once somebody merges it/);

  const reading = say('/review');
  while (ploeg.calls.at(-1)?.path !== `work-items/${id}/own-work/review`) await new Promise(done => setTimeout(done, 20));
  await new Promise(done => setTimeout(done, 300));
  ploeg.details[id]!.item.state = 'needs_human';
  const read = await reading;
  assert.match(read, /An agent reads pull request #57 now\./);
  assert.match(read, /Your turn\.[\s\S]*Read the findings on your pull request and push to the same branch\. Then send `\/review` to have it read again/, 'the chat follows the review until it is the person\'s turn');

  assert.match(await say('/handback Mind the cents'), /Write it on the pull request and send `\/handback` without one\. Nothing was changed/);
  const handing = say('/handback');
  while (!ploeg.details[id]!.item.ownWork.handedOverAt) await new Promise(done => setTimeout(done, 20));
  ploeg.details[id]!.item.state = 'stale';
  assert.match(await handing, /Handed Work Item 109 to the agents of Team delivery/);
  ploeg.details[id]!.item.state = 'needs_human';
  ploeg.keep(id, me);
  assert.match(await say('/done'), /Work Item 109 is done\./);
  assert.deepEqual(ploeg.calls.map(({ path }) => path.split('/').at(-1)), ['pull-request', 'review', 'hand-over', 'finish']);
});

test('a person starts work of their own in the repository the chat has open, or one they name', async t => {
  const { say, client, ploeg } = await chat(t, { folder: 'git@forge.test:Example/Order-Service.git' });
  assert.match(await say('/myself Round half cents\nPer line, not per total.'), /Work Item #900\*\* "Round half cents": You’re on it/);
  assert.match(client.permissions[0].toolCall.content[0].content.text, /^Do "Round half cents" in example\/order-service at main yourself\?/);
  const { requestId, ...body } = ploeg.calls[0]!.body;
  assert.deepEqual(body, { title: 'Round half cents', team: 'delivery', target: 'order-service', description: 'Per line, not per total.' });
  assert.match(requestId, /^round-half-cents-/);
  assert.match(await say('/myself in example/elsewhere: Round half cents'), /You cannot work in "example\/elsewhere" here\. Name one of: .*example\/order-service.*Nothing was changed/);
  assert.equal(ploeg.calls.length, 1);
  const { result: { sessions } } = await client.call('session/list', {});
  assert.deepEqual(sessions.filter((entry: any) => entry._meta.unfold.workItem === '900').map((entry: any) => [entry.title, entry._meta.unfold.waitsForYou]), [['#900 You’re on it · Round half cents', false]]);
  assert.match(await say('/now'), /You do this yourself:\n- \*\*#900\*\* You’re on it · delivery · "Round half cents"/);
});

test('a client that shows forms is asked what and where, and a tracker task is named by its title', async t => {
  const { say, client, ploeg, asked } = await chat(t, { forms: true, tasks: true });
  asked.content = { title: 'Round half cents', place: 'example/order-service', team: 'research' };
  await say('/myself');
  const { properties, required } = client.elicitations[0].requestedSchema;
  assert.deepEqual([Object.keys(properties), required], [['title', 'brief', 'place', 'team'], ['title', 'place']]);
  assert.deepEqual([ploeg.calls[0]!.body.title, ploeg.calls[0]!.body.team, ploeg.calls[0]!.body.target], ['Round half cents', 'research', 'order-service']);

  await say('/myself board/184');
  assert.match(client.elicitations.at(-1).message, /^Do task board\/184 "Round half up" yourself\?/);
  assert.deepEqual(ploeg.calls.at(-1)!.body.task, { connection: 'vikunja', externalId: '184' });
  assert.equal(client.permissions.length, 0);
});

test('what stands in the way is said before the person is asked anything', async t => {
  const { say, client, ploeg } = await chat(t);
  const { item } = ploeg.details[id]!;
  await say(`/work ${id}`);
  for (const [state, why] of [['active', /Agents work on this Work Item or are about to\. Take control with `\/takeover` first/], ['awaiting_review', /Review that one, or send it back/]] as const) {
    item.state = state;
    assert.match(await say('/myself'), why);
  }
  item.state = 'needs_human';
  ploeg.keep(id, 'ada');
  assert.match(await say('/myself'), /Somebody else does this themselves/);
  assert.match(await say('/done'), /Somebody else does this themselves/);
  assert.equal(client.permissions.length, 0);
  const demo = await application('demo'); t.after(() => demo.close());
  const visitor = await editor(demo.url); t.after(() => visitor.close());
  await start(visitor);
  const { result: { sessionId } } = await visitor.call('session/new', { cwd: visitor.home, mcpServers: [] });
  assert.match((await visitor.prompt(sessionId, '/myself Round half cents')).said, /The demo keeps no work you do yourself\. Nothing was changed/);
});
