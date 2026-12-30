import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { createMcpServer, serveStdio } from '../src/mcp.ts';
import { application } from './api-support.ts';
import { openTasks, ownPullRequest, ploegWithOwnWork } from './own-work-support.ts';

type Json = Record<string, any>;
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const accept = { action: 'accept', content: { confirm: 'Approve' } };

async function call(url: string, token: string, name: string, args: Json, decision: Json = accept) {
  const input = new PassThrough(), output = new PassThrough();
  const replies: Json[] = [], asked: string[] = [];
  output.on('data', chunk => {
    for (const message of String(chunk).split('\n').filter(Boolean).map(line => JSON.parse(line))) {
      if (message.method !== 'elicitation/create') { replies.push(message); continue; }
      asked.push(message.params.message);
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: decision })}\n`);
    }
  });
  const served = serveStdio(createMcpServer({ url, token, version: 'test' }), input, output);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: { elicitation: {} }, clientInfo: { name: 'claude-code', version: '2.1.296' } } })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } })}\n`);
  while (!replies.some(reply => reply.id === 2)) await new Promise(resolve => setTimeout(resolve, 10));
  input.end();
  await served;
  const { result } = replies.find(reply => reply.id === 2)!;
  return { asked, text: String(result.content[0].text), answer: result.structuredContent as Json, failed: result.isError === true };
}

async function setup(t: TestContext) {
  const ploeg = await ploegWithOwnWork(t), tracker = await openTasks(t);
  const server = await application('live', config => {
    config.ploeg = { ...ploeg.config, teams: ['delivery'] };
    config.taskSources = [{ id: 'board', name: 'Board', provider: 'vikunja', baseUrl: tracker, project: '42', repositoryId: 'order-service', token: 'unused', executionOwner: 'ploeg' }];
  });
  t.after(() => server.close());
  const admin = server.app.store.getUserByName('admin')!;
  const token = `vle_${randomBytes(32).toString('base64url')}`;
  server.app.store.createEditorCredential({ id: randomBytes(12).toString('hex'), tokenHash: sha(token), userId: admin.id, label: 'unfold-mcp on test-host', scope: 'editor', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
  return { ploeg, admin, tool: (name: string, args: Json, decision?: Json) => call(server.url, token, name, args, decision) };
}

test('unfold_do_myself records the work only after the person confirms, and answers with the branch', async t => {
  const { ploeg, admin, tool } = await setup(t);
  const declined = await tool('unfold_do_myself', { id: '109' }, { action: 'decline' });
  assert.equal(declined.answer.done, false);
  assert.equal(ploeg.calls.length, 0, 'nothing is recorded without a yes');

  const taken = await tool('unfold_do_myself', { id: '109' });
  assert.match(taken.asked[0], /^Do Work Item 109 ".*" yourself\? .*no agent starts on it.*Nothing is spent\.$/);
  assert.match(taken.text, /Work Item 109 is yours\. Work on branch own\/reject-negative-quantities from main in example\/order-service/);
  assert.deepEqual([taken.answer.done, taken.answer.result.branch], [true, 'own/reject-negative-quantities']);
  const [sent] = ploeg.calls;
  assert.deepEqual([sent.path, sent.actor, sent.body.workItemId], ['own-work', admin.id, '109']);
  assert.match(sent.body.requestId, /^mcp-[0-9a-f]{40}$/);
  assert.match(String(sent.confirmation), new RegExp(`:${sha(taken.asked[0])}$`), 'Ploeg receives the confirmation the person agreed to');
});

test('unfold_do_myself takes a tracker task or new work, says what a review costs, and refuses a mix', async t => {
  const { ploeg, tool } = await setup(t);
  const task = await tool('unfold_do_myself', { source: 'board', task: '1505', reviewWhenOpened: true, branch: 'anna/half-up' });
  assert.match(task.asked[0], /^Do task board\/1505 "Round half up" yourself\? .*an agent reads it, which spends from the Team's budget/);
  const fresh = await tool('unfold_do_myself', { title: 'Round half up', brief: 'Totals.', repository: 'example/order-service' });
  assert.equal(fresh.failed, false, fresh.text);
  const sent = ploeg.calls.map(({ body: { requestId: _, ...body } }) => body);
  assert.deepEqual(sent, [
    { team: 'delivery', target: 'order-service', task: { connection: 'vikunja', externalId: '1505' }, branch: 'anna/half-up', reviewWhenOpened: true },
    { team: 'delivery', target: 'order-service', title: 'Round half up', description: 'Totals.' },
  ]);
  for (const args of [{}, { id: '109', title: 'Both' }, { source: 'board' }, { title: 'X', repository: 'acme/unknown' }]) assert.equal((await tool('unfold_do_myself', args)).failed, true, JSON.stringify(args));
  assert.equal(ploeg.calls.length, 2, 'a refused request never reaches Ploeg');
});

test('unfold_own_work has the pull request read, hands the work over or finishes it, and refuses what cannot be', async t => {
  const { ploeg, admin, tool } = await setup(t);
  const unclaimed = await tool('unfold_own_work', { id: '113', action: 'finish' });
  assert.match(unclaimed.text, /Nobody does this Work Item themselves/);
  ploeg.keep('101', 'somebody-else');
  assert.match((await tool('unfold_own_work', { id: '101', action: 'finish' })).text, /Somebody else does this themselves/);

  ploeg.keep('109', admin.id);
  const early = await tool('unfold_own_work', { id: '109', action: 'review' });
  assert.match(early.text, /sees no open pull request/);
  assert.deepEqual([early.asked, ploeg.calls], [[], []], 'refused before the person is asked');

  const read = await tool('unfold_own_work', { id: '109', action: 'review', pullRequest: 57 });
  assert.match(read.asked[0], /^Have pull request #57 of .* read\? .*spends from the Team's budget/);
  assert.deepEqual(read.answer.result, { state: 'queued', branch: 'own/reject-negative-quantities', pullRequest: ownPullRequest });
  assert.deepEqual(ploeg.calls.map(entry => entry.path), ['work-items/109/own-work/pull-request', 'work-items/109/own-work/review']);
  assert.match((await tool('unfold_own_work', { id: '109', action: 'review' })).text, /reading the pull request now/);

  ploeg.keep('108', admin.id, { pullRequest: ownPullRequest });
  assert.match((await tool('unfold_own_work', { id: '108', action: 'finish' })).text, /once somebody merges it/);
  assert.match((await tool('unfold_own_work', { id: '108', action: 'hand_over' })).asked[0], /They go on from pull request #57/);
  ploeg.keep('112', admin.id);
  const finished = await tool('unfold_own_work', { id: '112', action: 'finish' });
  assert.deepEqual([finished.answer.result.state, ploeg.calls.at(-1)!.path], ['done', 'work-items/112/own-work/finish']);
});

test('unfold_now lists what the person does themselves apart from what waits', async t => {
  const { ploeg, admin, tool } = await setup(t);
  ploeg.keep('109', admin.id);
  ploeg.keep('108', 'somebody-else');
  const { answer, text } = await tool('unfold_now', {});
  assert.deepEqual(answer.yourOwnWork.map((row: Json) => row.id), ['109']);
  assert.deepEqual(answer.waiting.map((row: Json) => row.id).filter((id: string) => ['108', '109'].includes(id)), []);
  assert.match(text, /yourself/);
});
