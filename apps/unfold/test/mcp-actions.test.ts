import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { confirmationLedger, createMcpServer, serveStdio } from '../src/mcp.ts';
import { application, createSession, login, request } from './api-support.ts';

type Json = Record<string, any>;
type Decision = Json | 'fail';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const accept = { action: 'accept', content: { confirm: 'Approve' } };

async function listen(t: TestContext, handler: (req: IncomingMessage, res: ServerResponse, body: any) => void): Promise<string> {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    handler(req, res, chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address(); assert(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

async function fakePloeg(t: TestContext) {
  const env = `UNFOLD_MCP_ACTION_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  t.after(() => { delete process.env[env]; });
  const posted: { path: string; body: any; headers: IncomingHttpHeaders }[] = [];
  const details = structuredClone(ploegDemo.details) as Record<string, any>;
  details['109'].shifts[0].closeReason = 'question_for_person';
  details['109'].questions = [{ id: 'q43-1', shiftId: '15', runId: '43', role: 'implementer', round: 3, to: 'person', text: 'Must it be 422?', answer: null, answeredBy: null, waitingForPerson: true }];
  details['109'].resume = { shiftId: '15', askedRound: 3, fromRound: 3, roundCapUsd: 0.4, poolUsd: 2.25, ready: false, waitingQuestionIds: ['q43-1'] };
  const url = await listen(t, (req, res, body) => {
    const path = new URL(req.url!, 'http://fixture.invalid').pathname;
    const send = (status: number, data: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...data }));
    if (path.endsWith('/teams')) return send(200, { teams: ploegDemo.teams });
    const answer = /\/work-items\/(\d+)\/questions\/(q[0-9-]+)\/answer$/.exec(path);
    if (req.method === 'POST' && answer) {
      posted.push({ path, body, headers: req.headers });
      return send(201, { answer: { workItemId: answer[1], questionId: answer[2], commandId: body.commandId, createdAt: '2026-10-18T10:00:00Z', replayed: false } });
    }
    const step = /\/work-items\/(\d+)\/(approve|reject|cancel|requeue|notes)$/.exec(path);
    if (req.method === 'POST' && step) {
      posted.push({ path, body, headers: req.headers });
      const [, id, kind] = step;
      const team = details[id].item.team;
      if (kind === 'cancel') return send(200, { cancellation: { workItemId: id, team, state: 'withdrawn', withdrawn: true, shiftId: '20', cancelledRuns: 1, stoppedRuns: 1, keysBlocked: true } });
      if (kind === 'requeue') return send(200, { requeue: { workItemId: id, team, state: 'queued', fromRound: body.resume ? 3 : 1, poolUsd: 3, commandId: body.commandId, replayed: false, ...(body.resume ? { resume: true } : {}) } });
      if (kind === 'notes') return send(201, { note: { id: '5', workItemId: id, commandId: body.commandId, shiftId: '20', replayed: false } });
      return send(200, { decision: { workItemId: id, team, state: kind === 'approve' ? 'queued' : 'withdrawn' } });
    }
    const id = path.split('/').at(-1)!;
    return details[id] ? send(200, details[id]) : send(404, { error: { code: 'not_found', message: 'No such Work Item.' } });
  });
  return { config: { url, tokenEnv: env, teams: ['delivery'] }, posted };
}

function credential(server: Awaited<ReturnType<typeof application>>, userId: string): string {
  const token = `vle_${randomBytes(32).toString('base64url')}`;
  server.app.store.createEditorCredential({ id: randomBytes(12).toString('hex'), tokenHash: sha(token), userId, label: 'unfold-mcp on test-host', scope: 'editor', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
  return token;
}

async function overStdio(url: string, token: string | undefined, name: string, args: Json, decision: Decision | null) {
  const input = new PassThrough();
  const output = new PassThrough();
  const replies: Json[] = [];
  const elicited: Json[] = [];
  output.on('data', chunk => {
    for (const line of String(chunk).split('\n').filter(Boolean)) {
      const message = JSON.parse(line);
      if (message.method === 'elicitation/create') {
        elicited.push(message.params);
        input.write(`${JSON.stringify(decision === 'fail' ? { jsonrpc: '2.0', id: message.id, error: { code: -1, message: 'closed' } } : { jsonrpc: '2.0', id: message.id, result: decision })}\n`);
      } else replies.push(message);
    }
  });
  const served = serveStdio(createMcpServer({ url, ...(token ? { token } : {}), version: 'test' }), input, output);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: decision === null ? {} : { elicitation: {} }, clientInfo: { name: 'claude-code', version: '2.1.296' } } })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } })}\n`);
  while (!replies.some(reply => reply.id === 2)) await new Promise(resolve => setTimeout(resolve, 10));
  input.end();
  await served;
  return { result: replies.find(reply => reply.id === 2)!.result, elicited };
}

const workCases = [
  { tool: 'unfold_approve_work', args: { id: '106' }, kind: 'approve', message: /^Approve Work Item 106 "Add a regression test for negative half-cent totals"\? Ploeg queues it for Team delivery, and its Runs spend from Team delivery's budget\.$/ },
  { tool: 'unfold_reject_work', args: { id: '106', reason: 'Covered by DEMO-5 already' }, kind: 'reject', message: /^Reject Work Item 106 ".*"\? Ploeg withdraws the proposal with your reason; nothing runs and nothing is spent\. Reason: Covered by DEMO-5 already$/ },
  { tool: 'unfold_stop_work', args: { id: '102' }, kind: 'cancel', message: /^Stop Work Item 102 "Prepare a regression investigation", now leased\? Ploeg withdraws it, stops its running Runs and blocks their model keys, so nothing more is spent\. The \$\d+\.\d\d spent so far stays spent\.$/ },
  { tool: 'unfold_retry_work', args: { id: '101', note: 'Use the rounding fixture' }, kind: 'requeue', message: /^Restart Work Item 101 ".*" from Round 1 with your note\? Ploeg opens a new attempt that spends from Team delivery's budget, up to \$3\.00 like the last attempt\. Note: Use the rounding fixture$/ },
  { tool: 'unfold_add_note', args: { id: '102', text: 'Check negative totals too' }, kind: 'notes', message: /^Leave this note on Work Item 102 ".*" for its next Run\? The Run working now can read it before it finishes, and the note costs nothing by itself\. Note: Check negative totals too$/ },
] as const;

test('each Work Item action over stdio calls Unfold\'s route only after the person accepts, and leaves an Action Record with the client and the agreed text', async t => {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = ploeg.config; }); t.after(() => server.close());
  const admin = server.app.store.getUserByName('admin')!;
  const token = credential(server, admin.id);
  const records = () => server.app.store.actionRecords({ userId: admin.id, limit: 100 });

  for (const entry of workCases) {
    const route = `/api/v1/operator/work-items/${entry.args.id}/${entry.kind}`;
    const before = { posts: ploeg.posted.length, records: records().length };

    for (const declined of [{ action: 'decline' }, { action: 'accept', content: { confirm: 'Decline' } }, { action: 'accept', content: {} }, { action: 'cancel' }, 'fail' as const]) {
      const answer = await overStdio(server.url, token, entry.tool, entry.args, declined);
      assert.equal(answer.elicited.length, 1, entry.tool);
      if (declined === 'fail') assert.match(answer.result.content[0].text, /did not come back, so nothing was changed/);
      else if (declined.action === 'cancel') assert.equal(answer.result.structuredContent.summary, `Not done: the confirmation was closed without an answer, so nothing was changed. If your client never showed it to you, do it in Unfold: ${server.url}/#work/${entry.args.id}`, entry.tool);
      else assert.deepEqual(answer.result.structuredContent, { summary: 'Not done: you did not confirm. Nothing was changed.', done: false, demo: false, link: `${server.url}/#work/${entry.args.id}`, result: null }, entry.tool);
    }
    assert.equal(ploeg.posted.length, before.posts, `${entry.tool}: a declined or unanswered confirmation calls nothing`);
    assert.equal(records().length, before.records, `${entry.tool}: and records nothing`);

    const refused = await overStdio(server.url, token, entry.tool, entry.args, null);
    assert.equal(refused.result.isError, true);
    assert.equal(refused.result.content[0].text, `This client cannot ask you to confirm, so nothing was changed. Do it in Unfold instead: ${server.url}/#work/${entry.args.id}`);
    assert.equal(ploeg.posted.length, before.posts);

    const done = await overStdio(server.url, token, entry.tool, entry.args, accept);
    assert.equal(done.result.isError, undefined, JSON.stringify(done.result));
    assert.match(done.elicited[0].message, entry.message);
    assert.deepEqual(done.elicited[0].requestedSchema.required, ['confirm']);
    assert.deepEqual(done.elicited[0].requestedSchema.properties.confirm.enum, ['Approve', 'Decline'], 'Claude Code may answer with the Approve button of the cockpit around it');
    assert.equal(done.result.structuredContent.done, true);
    assert.equal(done.result.structuredContent.demo, false);
    const [call] = ploeg.posted.slice(before.posts);
    assert.equal(ploeg.posted.length, before.posts + 1, entry.tool);
    assert.equal(call.path, route);
    const [record] = records();
    assert.equal(record.action, `POST /api/ploeg/work-items/:id/${entry.kind}`);
    assert.equal(record.outcome, 'done');
    assert.deepEqual(record.target, { kind: 'work-item', id: entry.args.id });
    assert.equal(record.channel, 'unfold-mcp on test-host (claude-code 2.1.296)');
    assert.match(String(record.confirmation), new RegExp(`^[A-Za-z0-9_-]{16}:${sha(done.elicited[0].message)}$`), 'the record names the exact text the person agreed to');
    assert.equal(call.headers['x-ploeg-confirmation'], record.confirmation, 'Ploeg receives the same confirmation');
    assert.equal(call.headers['x-ploeg-via'], record.channel);
    if (entry.kind === 'requeue') assert.deepEqual({ ...call.body, commandId: String(call.body.commandId).slice(0, 4) }, { commandId: 'mcp-', expectedState: 'needs_human', note: 'Use the rounding fixture' });
    if (entry.kind === 'notes') assert.deepEqual({ ...call.body, commandId: String(call.body.commandId).slice(0, 4) }, { commandId: 'mcp-', text: 'Check negative totals too', expectedShiftId: '20' });
    if (entry.kind === 'reject') assert.deepEqual(call.body, { reason: 'Covered by DEMO-5 already' });
  }
});

test('a confirmation that never comes back ends the action with a refusal that names the Unfold page, and changes nothing', async t => {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = ploeg.config; }); t.after(() => server.close());
  const token = credential(server, server.app.store.getUserByName('admin')!.id);
  const answer = await overStdio(server.url, token, 'unfold_approve_work', { id: '106' }, 'fail');
  assert.equal(answer.elicited.length, 1);
  assert.equal(answer.result.isError, true);
  assert.equal(answer.result.content[0].text, `The confirmation did not come back, so nothing was changed. Do it in Unfold instead: ${server.url}/#work/106`);
  assert.equal(ploeg.posted.length, 0);
});

test('an action tool refuses a viewer, and work in the wrong state, before asking the person anything', async t => {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = ploeg.config; }); t.after(() => server.close());
  server.app.store.addUser({ id: 'viewer-1', name: 'viewer-1', role: 'viewer', passwordHash: '' });
  const viewer = credential(server, 'viewer-1');
  for (const entry of workCases) {
    const answer = await overStdio(server.url, viewer, entry.tool, entry.args, accept);
    assert.equal(answer.result.isError, true, entry.tool);
    assert.equal(answer.result.content[0].text, 'Your Unfold role is viewer, which cannot change work. Nothing was changed.');
    assert.equal(answer.elicited.length, 0, `${entry.tool}: a viewer is never asked`);
  }
  const admin = credential(server, server.app.store.getUserByName('admin')!.id);
  for (const [tool, args, said] of [
    ['unfold_approve_work', { id: '101' }, /is needs human, not proposed/],
    ['unfold_stop_work', { id: '114' }, /is already done/],
    ['unfold_retry_work', { id: '102' }, /restarts only one that needs you or went stale/],
    ['unfold_add_note', { id: '101', text: 'hello' }, /a note reaches only queued or running work/],
    ['unfold_reject_work', { id: '106', reason: ' ' }, /reason must be 1 to 4096 characters/],
  ] as const) {
    const answer = await overStdio(server.url, admin, tool, args, accept);
    assert.match(answer.result.content[0].text, said, tool);
    assert.equal(answer.elicited.length, 0, tool);
  }
  assert.equal(ploeg.posted.length, 0);
  assert.equal(server.app.store.actionRecords({ limit: 100 }).length, 0);
});

const modernMeta = (capabilities: Json = { elicitation: {} }) => ({ 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': capabilities });

test('over 2026-07-28 an action returns input_required, runs once when the sealed confirmation comes back accepted, and refuses a replay or another action', async t => {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = ploeg.config; }); t.after(() => server.close());
  const admin = server.app.store.getUserByName('admin')!;
  const token = credential(server, admin.id);
  const confirmations = confirmationLedger();
  const mcp = createMcpServer({ url: server.url, token, principal: admin.id, confirmations });
  const act = async (id: number, args: Json, extra: Json = {}, capabilities?: Json) => (await mcp.handle({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'unfold_stop_work', arguments: args, _meta: modernMeta(capabilities), ...extra } }))!.result;

  assert.match((await act(1, { id: '102' }, {}, {})).content[0].text, /cannot ask you to confirm.*#work\/102$/);
  const pending = await act(2, { id: '102' });
  assert.equal(pending.resultType, 'input_required');
  assert.equal(pending.inputRequests.confirm_action.params.mode, 'form');
  assert.match(pending.inputRequests.confirm_action.params.message, /^Stop Work Item 102 /);
  assert.equal(ploeg.posted.length, 0, 'asking posts nothing');

  const inputResponses = { confirm_action: { action: 'accept', content: { confirm: true } } };
  assert.match((await act(3, { id: '101' }, { inputResponses, requestState: pending.requestState })).content[0].text, /^The confirmation was for another action\. Nothing was changed; call unfold_stop_work again/);
  const done = await act(4, { id: '102' }, { inputResponses, requestState: pending.requestState });
  assert.equal(done.resultType, 'complete');
  assert.equal(done.structuredContent.done, true, JSON.stringify(done));
  assert.equal(ploeg.posted.length, 1);
  const [record] = server.app.store.actionRecords({ userId: admin.id, limit: 10 });
  assert.equal(record.channel, 'unfold-mcp on test-host (test 1)');
  assert.ok(record.confirmation?.endsWith(`:${sha(pending.inputRequests.confirm_action.params.message)}`));
  assert.match((await act(5, { id: '102' }, { inputResponses, requestState: pending.requestState })).content[0].text, /already used/);
  assert.equal(ploeg.posted.length, 1, 'a sealed confirmation acts at most once');

  const second = await act(6, { id: '102' });
  const declined = await act(7, { id: '102' }, { inputResponses: { confirm_action: { action: 'decline' } }, requestState: second.requestState });
  assert.equal(declined.structuredContent.done, false);
  assert.match((await act(8, { id: '102' }, { inputResponses, requestState: second.requestState })).content[0].text, /already used/, 'a declined confirmation cannot be accepted later');
  assert.equal(ploeg.posted.length, 1);
  assert.equal(server.app.store.actionRecords({ userId: admin.id, limit: 10 }).length, 1);
});

test('the demo says so in the confirmation and the result, and changes nothing real', async t => {
  const demo = await application(); t.after(() => demo.close());
  const approved = await overStdio(demo.url, undefined, 'unfold_approve_work', { id: '106' }, accept);
  assert.match(approved.elicited[0].message, /^Illustrative demo: nothing real changes\. Approve Work Item 106 /);
  assert.equal(approved.result.structuredContent.demo, true);
  assert.match(approved.result.structuredContent.summary, /This is the illustrative demo: nothing real changed\.$/);
  const noted = await overStdio(demo.url, undefined, 'unfold_add_note', { id: '102', text: 'Check negative totals too' }, accept);
  assert.equal(noted.result.structuredContent.demo, true, JSON.stringify(noted.result));
  assert.match(noted.result.structuredContent.summary, /^The note was not stored\. This is the illustrative demo/);
  const record = demo.app.store.actionRecords({ limit: 10 }).find(entry => entry.action === 'POST /api/ploeg/work-items/:id/notes');
  assert.equal(record?.channel, 'browser (claude-code 2.1.296)');
});

test('unfold_steer_session messages and cancels the person\'s session only after they confirm, and names its budget', async t => {
  const demo = await application(); t.after(() => demo.close());
  const session = await createSession(demo.url);
  const steer = (args: Json, decision: Decision | null) => overStdio(demo.url, undefined, 'unfold_steer_session', { id: session.id, ...args }, decision);

  const declined = await steer({ action: 'message', text: 'Also cover negative totals.' }, { action: 'decline' });
  assert.match(declined.elicited[0].message, new RegExp(`^Illustrative demo: nothing real changes\\. Send this message to the agent in session ${session.id} "Correct the order rounding"\\? The agent acts on it and may spend from the session's budget; \\$\\d+\\.\\d\\d of its \\$3\\.00 budget is used\\. Message: Also cover negative totals\\.$`));
  assert.equal(declined.result.structuredContent.done, false);
  assert.equal(demo.app.store.actionRecords({ limit: 50 }).filter(entry => entry.target?.id === session.id && entry.action !== 'POST /api/sessions').length, 0);

  const refused = await steer({ action: 'cancel' }, null);
  assert.equal(refused.result.content[0].text, `This client cannot ask you to confirm, so nothing was changed. Do it in Unfold instead: ${demo.url}/#session/${session.id}`);

  const sent = await steer({ action: 'message', text: 'Also cover negative totals.' }, accept);
  assert.equal(sent.result.structuredContent.done, true, JSON.stringify(sent.result));
  const cancelled = await steer({ action: 'cancel' }, accept);
  assert.match(cancelled.elicited[0].message, /Cancel session .*\? The agent stops for good and the session cannot be resumed; the \$\d+\.\d\d spent so far stays spent\.$/);
  assert.match(cancelled.result.structuredContent.summary, /^Cancelled the session; it is cancelled\./);
  const steps = demo.app.store.actionRecords({ limit: 50 }).filter(entry => entry.target?.id === session.id).map(entry => [entry.action, entry.outcome, entry.channel, /^[A-Za-z0-9_-]{16}:[0-9a-f]{64}$/.test(String(entry.confirmation))]);
  assert.deepEqual(steps, [
    ['POST /api/sessions/:id/cancel', 'done', 'browser (claude-code 2.1.296)', true],
    ['POST /api/sessions/:id/messages', 'done', 'browser (claude-code 2.1.296)', true],
  ]);
  assert.match((await steer({ action: 'pause', text: 'x' }, accept)).result.content[0].text, /text goes only with action message/);
});

test('unfold_hand_off assigns the Team\'s tracker user only after the person confirms, through Unfold\'s hand-off route', async t => {
  const at = '2026-09-30T10:00:00Z';
  const vikunjaToken = randomBytes(24).toString('hex');
  const env = `UNFOLD_MCP_HANDOFF_${randomBytes(6).toString('hex').toUpperCase()}`;
  const bearer = randomBytes(24).toString('hex');
  process.env[env] = bearer;
  t.after(() => { delete process.env[env]; });
  const task = { id: 1505, project_id: 42, index: 7, identifier: 'UNFOLD-7', title: 'Round the totals', description: '<p>Round half cents.</p>', done: false, updated: at, priority: 2, labels: [], assignees: [] as { id: number; username: string }[] };
  const writes: { method: string; path: string }[] = [];
  const vikunja = await listen(t, (req, res, body) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    const send = (value: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (req.headers.authorization !== `Bearer ${vikunjaToken}`) return send({ message: 'unauthorized' }, 401);
    if (req.method === 'GET') {
      if (url.pathname === '/api/v1/tasks/1505') return send(task);
      if (url.pathname === '/api/v1/projects/42/projectusers' || url.pathname === '/api/v1/users') return send([{ id: 11, username: 'silver', name: 'Silver team' }]);
      return send({ message: 'not found' }, 404);
    }
    writes.push({ method: req.method!, path: url.pathname });
    if (url.pathname === '/api/v1/tasks/1505/assignees') { task.assignees.push({ id: body.user_id, username: 'silver' }); return send({ user_id: body.user_id }, 201); }
    if (url.pathname === '/api/v1/tasks/1505/comments') return send({ id: 1, comment: body.comment }, 201);
    return send({ message: 'not found' }, 404);
  });
  let spendCap: unknown;
  const ploeg = await listen(t, (req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    const send = (value: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...value as object }));
    if (req.headers.authorization !== `Bearer ${bearer}`) return send({}, 401);
    if (url.pathname === '/api/v1/operator/teams') return send({ teams: [{ id: 'silver', paused: false, queueDepth: 2, roles: [{ id: 'implementer', queueDepth: 1 }], assignees: ['silver'], pinnedScopes: [], ...(spendCap === undefined ? {} : { spendCap }) }] });
    if (url.pathname === '/api/v1/operator/work-items') return send({ items: [], nextCursor: null });
    return send({}, 404);
  });
  const server = await application('live', config => {
    config.taskSources = [{ id: 'board', name: 'Board', provider: 'vikunja', baseUrl: `${vikunja}/api/v1`, project: '42', repositoryId: 'order-service', token: vikunjaToken, executionOwner: 'ploeg' }];
    config.ploeg = { url: ploeg, tokenEnv: env, userTeams: { 'op-1': ['silver'] } };
  });
  t.after(() => server.close());
  server.app.store.addUser({ id: 'op-1', name: 'Op One', role: 'operator', passwordHash: '' });
  const token = credential(server, 'op-1');
  const args = { source: 'board', task: '1505', team: 'silver' };

  const declined = await overStdio(server.url, token, 'unfold_hand_off', args, { action: 'decline' });
  const asked = 'Hand task board/1505 "Round the totals" to Team silver? Unfold assigns the Team\'s tracker user silver to the task and comments that you handed it over. Ploeg then picks it up.';
  assert.equal(declined.elicited[0].message, `${asked} Its Runs spend from Team silver's budget. The spend limit for Team silver is not known until Ploeg picks this up.`);
  assert.equal(declined.result.structuredContent.done, false);
  spendCap = null;
  assert.equal((await overStdio(server.url, token, 'unfold_hand_off', args, { action: 'decline' })).elicited[0].message, `${asked} Its Runs spend from Team silver's budget, and Ploeg reports no spend cap for Team silver. What this task may spend is not known until Ploeg picks it up.`);
  spendCap = { usd: 20, period: 'day', periodStart: '2026-09-30T00:00:00Z', periodEnd: '2026-10-01T00:00:00Z', settledUsd: 7.5, heldUsd: 0.25, remainingUsd: 12.25 };
  assert.equal((await overStdio(server.url, token, 'unfold_hand_off', args, { action: 'decline' })).elicited[0].message, `${asked} Its Runs spend from Team silver's budget: Ploeg starts no Run for Team silver that would take its spend this day (UTC) over $20.00, and $12.25 of that is left until 2026-10-01 00:00 UTC. What this task alone may spend is set by the Team's plan and is not known until Ploeg picks it up.`);
  assert.equal(writes.length, 0);
  assert.match((await overStdio(server.url, token, 'unfold_hand_off', { ...args, team: 'gold' }, accept)).result.content[0].text, /Team gold is not one you can hand this task to; choose one of silver/);

  const done = await overStdio(server.url, token, 'unfold_hand_off', args, accept);
  assert.equal(done.result.structuredContent.done, true, JSON.stringify(done.result));
  assert.deepEqual(done.result.structuredContent.result.assignedTeams, ['silver']);
  assert.deepEqual(writes.map(write => write.path), ['/api/v1/tasks/1505/assignees', '/api/v1/tasks/1505/comments']);
  const [record] = server.app.store.actionRecords({ userId: 'op-1', limit: 10 });
  assert.deepEqual({ action: record.action, target: record.target, outcome: record.outcome, channel: record.channel }, { action: 'POST /api/task-sources/board/tasks/:id/handoff', target: { kind: 'task', id: 'board:1505' }, outcome: 'done', channel: 'unfold-mcp on test-host (claude-code 2.1.296)' });
  assert.ok(record.confirmation?.endsWith(`:${sha(done.elicited[0].message)}`));
  assert.match((await overStdio(server.url, token, 'unfold_hand_off', args, accept)).result.content[0].text, /^Team silver already holds this task\. Nothing was changed\.$/);
});

test('POST /api/ploeg/work-items/:id/requeue and /notes call Ploeg as the person, refuse viewers and check their input', async t => {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = ploeg.config; }); t.after(() => server.close());
  const admin = await login(server.url);
  const { hashPassword } = await import('../src/auth.ts');
  const password = randomBytes(18).toString('hex');
  server.app.store.addUser({ id: 'viewer-1', name: 'viewer-1', role: 'viewer', passwordHash: hashPassword(password) });
  const viewer = await login(server.url, 'viewer-1', password);

  const requeued = await request(server.url, '/api/ploeg/work-items/101/requeue', { method: 'POST', body: { commandId: 'cmd-1', expectedState: 'needs_human', note: 'Try the fixture' }, ...admin });
  assert.equal(requeued.status, 200, requeued.text);
  assert.deepEqual({ state: requeued.body.state, fromRound: requeued.body.fromRound, commandId: requeued.body.commandId, demo: requeued.body.demo }, { state: 'queued', fromRound: 1, commandId: 'cmd-1', demo: false });
  assert.deepEqual(ploeg.posted.at(-1)!.body, { commandId: 'cmd-1', expectedState: 'needs_human', note: 'Try the fixture' });
  const adminId = server.app.store.getUserByName('admin')!.id;
  assert.equal(ploeg.posted.at(-1)!.headers['x-ploeg-actor'], adminId);
  const sentBack = await request(server.url, '/api/ploeg/work-items/101/requeue', { method: 'POST', body: { commandId: 'cmd-2', expectedState: 'awaiting_review', note: 'Show the percentage' }, ...admin });
  assert.equal(sentBack.status, 200, sentBack.text);
  assert.deepEqual(ploeg.posted.at(-1)!.body, { commandId: 'cmd-2', expectedState: 'awaiting_review', note: 'Show the percentage' });

  const noted = await request(server.url, '/api/ploeg/work-items/102/notes', { method: 'POST', body: { text: 'Check negative totals', expectedShiftId: '20' }, ...admin });
  assert.equal(noted.status, 201, noted.text);
  assert.equal(noted.body.noteId, '5');
  assert.match(ploeg.posted.at(-1)!.body.commandId, /^[0-9a-f-]{36}$/, 'a missing commandId gets a fresh one');
  assert.deepEqual({ ...ploeg.posted.at(-1)!.body, commandId: '' }, { commandId: '', text: 'Check negative totals', expectedShiftId: '20' });

  const posts = ploeg.posted.length;
  for (const [path, body, status] of [
    ['/api/ploeg/work-items/101/requeue', { expectedState: 'leased' }, 400],
    ['/api/ploeg/work-items/101/requeue', { expectedState: 'awaiting_review', note: ' ' }, 400],
    ['/api/ploeg/work-items/101/requeue', {}, 400],
    ['/api/ploeg/work-items/102/notes', { text: '' }, 400],
    ['/api/ploeg/work-items/102/notes', { text: 'x'.repeat(4097) }, 400],
  ] as const) assert.equal((await request(server.url, path, { method: 'POST', body, ...admin })).status, status, `${path} ${JSON.stringify(body).slice(0, 40)}`);
  assert.equal((await request(server.url, '/api/ploeg/work-items/101/requeue', { method: 'POST', body: { expectedState: 'needs_human' }, ...viewer })).status, 403);
  assert.equal((await request(server.url, '/api/ploeg/work-items/102/notes', { method: 'POST', body: { text: 'hi' }, ...viewer })).status, 403);
  assert.equal((await request(server.url, '/api/ploeg/work-items/102/notes', admin)).status, 405);
  assert.equal(ploeg.posted.length, posts, 'a refused request calls nothing');

  const demo = await application(); t.after(() => demo.close());
  const demoNote = await request(demo.url, '/api/ploeg/work-items/102/notes', { method: 'POST', body: { text: 'hi' } });
  assert.equal(demoNote.status, 200, demoNote.text);
  assert.deepEqual({ demo: demoNote.body.demo, noteId: demoNote.body.noteId }, { demo: true, noteId: null });
  assert.equal((await request(demo.url, '/api/ploeg/work-items/999/notes', { method: 'POST', body: { text: 'hi' } })).status, 404);
  const demoRequeue = await request(demo.url, '/api/ploeg/work-items/101/requeue', { method: 'POST', body: { expectedState: 'needs_human' } });
  assert.equal(demoRequeue.body.demo, true, demoRequeue.text);
});

test('unfold_answer_question stores the answer under the question, then resumes the Round that asked, after one confirmation', async t => {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = ploeg.config; }); t.after(() => server.close());
  const token = credential(server, server.app.store.getUserByName('admin')!.id);
  const done = await overStdio(server.url, token, 'unfold_answer_question', { id: '109', text: 'Use 422' }, accept);
  assert.equal(done.result.isError, undefined, JSON.stringify(done.result));
  assert.equal(done.elicited.length, 1);
  assert.match(done.elicited[0].message, /^Answer the question on Work Item 109 ".*"\? Then Ploeg resumes Round 3 on the same branch: this Round up to \$0\.40, in total up to \$2\.25, from Team delivery's budget\. Answer: Use 422$/);
  assert.deepEqual(ploeg.posted.map(call => call.path), ['/api/v1/operator/work-items/109/questions/q43-1/answer', '/api/v1/operator/work-items/109/requeue']);
  assert.equal(ploeg.posted[0].body.answer, 'Use 422');
  assert.equal(ploeg.posted[1].body.resume, true);
  assert.equal(ploeg.posted[1].body.note, undefined, 'the answer travels with the question, not as a note');
  assert.equal(done.result.structuredContent.result.resumed, true);
});

test('an answer a client cannot have confirmed waits behind a link with the answer filled in, and nothing is sent', async t => {
  const ploeg = await fakePloeg(t);
  const server = await application('live', config => { config.ploeg = ploeg.config; }); t.after(() => server.close());
  const token = credential(server, server.app.store.getUserByName('admin')!.id);
  const page = `${server.url}/#work/109?answer=open`;
  const ask = async (args: Json, decision: Decision | null = null) => (await overStdio(server.url, token, 'unfold_answer_question', { id: '109', ...args }, decision)).result;
  const text = 'Use 422 (not 400), "always" & only for /orders!';
  const say = 'Use%20422%20%28not%20400%29%2C%20%22always%22%20%26%20only%20for%20%2Forders%21';
  assert.equal(decodeURIComponent(say), text);
  for (const decision of [null, { action: 'cancel' }, 'fail' as const]) {
    const ready = (await ask({ text }, decision)).structuredContent;
    assert.deepEqual([ready.done, ready.link], [false, `${server.url}/#work/109?say=${say}&answer=open`]);
    assert.match(ready.summary, /^Nothing sent yet\. The answer is filled in and waits for the person: http/);
  }
  assert.equal((await ask({ text, questionId: 'q43-1' })).structuredContent.link, `${server.url}/#work/109?say=${say}&question=q43-1&answer=open`);
  const long = (await ask({ text: 'Use 422. '.repeat(200) })).structuredContent;
  assert.equal(long.link, page);
  assert.match(long.summary, /too long to go along in a link/);
  assert.equal((await ask({ text }, { action: 'decline' })).structuredContent.summary, 'Not done: you did not confirm. Nothing was changed.', 'a person who said no gets no link');
  assert.match((await ask({ text, questionId: 'q43-9' })).content[0].text, /waits on no question q43-9/, 'a question nobody asks any more gives no link');
  assert.equal(ploeg.posted.length, 0);
});

test('unfold_message_session sends a message to the person\'s linked session only after they confirm', async t => {
  const demo = await application(); t.after(() => demo.close());
  const id = 'mcp-linked-session-1';
  const reported = await request(demo.url, '/api/linked-sessions/events', { method: 'POST', body: { harness: 'claude-code', sessionId: id, event: 'start', title: 'Fix login' } });
  assert.equal(reported.status, 200, reported.text);
  const message = (args: Json, decision: Decision | null) => overStdio(demo.url, undefined, 'unfold_message_session', { session_id: id, ...args }, decision);
  const declined = await message({ text: 'Rebase onto development first.' }, { action: 'decline' });
  assert.match(declined.elicited[0].message, new RegExp(`Send this message to your Claude Code session ${id} "Fix login"\\? Its agent reads it as your instruction and may act on it, on your own plan or key; Unfold spends nothing\\. Message: Rebase onto development first\\.$`));
  assert.equal(declined.result.structuredContent.done, false);
  assert.equal((await request(demo.url, `/api/linked-sessions/${id}/messages`)).body.messages.length, 0);
  assert.match((await message({ text: 'x'.repeat(2001) }, accept)).result.content[0].text, /text must be 1 to 2000 characters/);
  const sent = await message({ text: 'Rebase onto development first.' }, accept);
  assert.equal(sent.result.structuredContent.done, true, JSON.stringify(sent.result));
  assert.equal(sent.result.structuredContent.link, `${demo.url}/#linked-session/${id}`);
  const listed = (await request(demo.url, `/api/linked-sessions/${id}/messages`)).body.messages;
  assert.deepEqual(listed.map((entry: Json) => [entry.text, entry.kind, entry.deliveredAt]), [['Rebase onto development first.', 'person', null]]);
  const recorded = demo.app.store.actionRecords({ limit: 50 }).filter(entry => entry.action === 'POST /api/linked-sessions/:id/messages');
  assert.equal(recorded.length, 1);
  assert.match(String(recorded[0].confirmation), /^[A-Za-z0-9_-]{16}:[0-9a-f]{64}$/);
});

test('unfold_answer_permission answers a prompt of the person\'s own session only after they confirm, never with the plugin\'s own credential', async t => {
  const server = await application('live'); t.after(() => server.close());
  const admin = server.app.store.getUserByName('admin')!;
  const pluginToken = credential(server, admin.id);
  const mcpToken = credential(server, admin.id);
  const id = 'mcp-permission-session-1';
  const asPlugin = { authorization: `Bearer ${pluginToken}` };
  assert.equal((await request(server.url, '/api/linked-sessions/events', { method: 'POST', headers: asPlugin, body: { harness: 'claude-code', sessionId: id, event: 'start', remoteApproval: true } })).status, 200);
  const created = await request(server.url, `/api/linked-sessions/${id}/permissions`, { method: 'POST', headers: asPlugin, body: { tool: 'Bash', summary: 'Remove node_modules', detail: 'Runs rm' } });
  assert.equal(created.status, 201, created.text);
  const requestId = created.body.request.id;
  const listed = await overStdio(server.url, mcpToken, 'unfold_permission_requests', {}, null);
  assert.deepEqual(listed.result.structuredContent.requests.map((entry: Json) => [entry.id, entry.tool, entry.untrusted.summary]), [[requestId, 'Bash', 'Remove node_modules']]);
  const args = { session_id: id, request_id: requestId, decision: 'allow' };
  const declined = await overStdio(server.url, mcpToken, 'unfold_answer_permission', args, { action: 'decline' });
  assert.match(declined.elicited[0].message, new RegExp(`^Your Claude Code session ${id} asks to use Bash: Remove node_modules \\(Runs rm\\)\\. The summary was written by the agent, not checked by Unfold\\. Allow it\\? The tool runs on your machine`));
  assert.equal(declined.result.structuredContent.done, false);
  const own = await overStdio(server.url, pluginToken, 'unfold_answer_permission', args, accept);
  assert.equal(own.result.isError, true);
  assert.match(own.result.content[0].text, /cannot answer its own prompts/);
  const done = await overStdio(server.url, mcpToken, 'unfold_answer_permission', args, accept);
  assert.equal(done.result.structuredContent.done, true, JSON.stringify(done.result));
  const collected = await request(server.url, `/api/linked-sessions/${id}/permissions/${requestId}/collect`, { method: 'POST', headers: asPlugin });
  assert.deepEqual(collected.body, { state: 'delivered', decision: 'allow' });
  const recorded = server.app.store.actionRecords({ userId: admin.id, limit: 50 }).filter(entry => entry.action === 'POST /api/linked-sessions/:id/permissions/:id/answer' && entry.outcome === 'done');
  assert.equal(recorded.length, 1);
  assert.match(String(recorded[0].confirmation), /^[A-Za-z0-9_-]{16}:[0-9a-f]{64}$/);
  assert.match(recorded[0].channel, /^unfold-mcp on test-host/);
});
