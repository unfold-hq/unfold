import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { application, request } from './api-support.ts';
import { Store } from '../src/store.ts';
import { action, connect, defaultChatOf, vscodeAgentsWindow, type AgentHostClient, type Json } from './ahp-support.ts';
import { testTimeout } from './timeframes.ts';
import { annotationsChannel, changesInstruction, feedbackComments, openComments, parseAnnotationsChannel, reduceAnnotations, reviewOperations } from '../src/ahp/review.ts';
import type { Event, Session } from '../src/types.ts';

const objective = 'Reproduce the rounding regression and fix it with the tests intact.';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/session-059675b9.json', import.meta.url), 'utf8'));
const orderFile = 'file:///workspace/repository/src/order.js';

async function reviewable(t: { after: (fn: () => unknown) => void }) {
  const server = await application();
  t.after(() => server.close());
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'review' } });
  const address = `${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`;
  const client = connect(address);
  t.after(() => client.close());
  await client.open;
  await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'review', clientInfo: vscodeAgentsWindow, _meta: { 'vscode.ahpSessionUris': true }, initialSubscriptions: ['ahp-root://'] });
  const id = randomUUID();
  const session = `ahp-session:/${id}`;
  const chat = defaultChatOf(session);
  await client.rpc('createSession', { channel: session, provider: 'unfold', config: { repository: 'order-service', team: 'delivery', budgetUsd: 1, title: 'Review' } });
  for (const channel of [session, chat]) await client.rpc('subscribe', { channel });
  client.notify('dispatchAction', { channel: chat, clientSeq: 1, action: { type: 'chat/turnStarted', turnId: 'review-turn', startedAt: new Date().toISOString(), message: { text: objective, origin: { kind: 'user' } } } });
  await client.until(message => action(message, chat, 'chat/turnComplete') && message.params.action.turnId === 'review-turn');
  const stored = () => server.app.store.listSessions().find(item => item.id === id || server.app.store.getSecret(`ahp-alias:${id}`) === item.id)!;
  await client.until(() => stored().status === 'completed' && stored().candidate?.status === 'ready');
  return { server, client, address, id, session, chat, changeset: `ahp-changeset:/${id}`, annotations: annotationsChannel(session), stored };
}

const comment = (id: string, text: string, line = 11) => ({ id, origin: { session: 'x' }, resource: orderFile, range: { start: { line, character: 0 }, end: { line, character: 4 } }, resolved: false, entries: [{ id: `${id}:0`, text, _meta: { 'vscode.agentFeedback': { author: 'user' } } }], _meta: { 'vscode.agentFeedback': { kind: 'user', state: 'accepted', sessionResource: 'x' } } });
const textAnswer = (value: string) => ({ '0': { state: 'submitted', value: { kind: 'text', value } } });
const completions = (client: AgentHostClient, chat: string) => client.inbox.filter(message => action(message, chat, 'chat/turnComplete') && !message.params.rejectionReason).length;
/** Resolves when the chat completes one more turn than it had when `seen` was counted. */
const turnCompleted = (client: AgentHostClient, chat: string, seen: number) => client.until(() => completions(client, chat) > seen);
const rejection = (client: { inbox: Json[] }, channel: string, type: string) => client.inbox.find(message => message.method === 'action' && message.params.channel === channel && message.params.action.type === type && message.params.rejectionReason);

test('a candidate waiting for review offers Accept, Request changes and Reject, and its chat takes input until it is reviewed', { timeout: testTimeout(60_000) }, async t => {
  const { client, session, chat, changeset } = await reviewable(t);
  const state = (await client.rpc('subscribe', { channel: changeset })).snapshot.state;
  assert.deepEqual(state.operations.map((operation: Json) => [operation.id, operation.label, operation.scopes, operation.status]), [['accept', 'Accept', ['changeset'], 'idle'], ['request-changes', 'Request changes…', ['changeset'], 'idle'], ['reject', 'Reject…', ['changeset'], 'idle']]);
  const chatState = (await client.rpc('subscribe', { channel: chat })).snapshot.state;
  assert.equal(chatState.interactivity, 'full', 'the person can answer a review question and submit comments');
  const sessionState = (await client.rpc('subscribe', { channel: session })).snapshot.state;
  assert.match(sessionState._meta.git.branchName, /\S/, 'VS Code learns the candidate branch from _meta.git');
  assert.equal(sessionState._meta.git.baseBranchName, 'main');
  client.notify('dispatchAction', { channel: chat, clientSeq: 2, action: { type: 'chat/turnStarted', turnId: 'typed', startedAt: new Date().toISOString(), message: { text: 'looks fine', origin: { kind: 'user' } } } });
  const refused = await client.until(message => action(message, chat, 'chat/turnStarted') && message.params.action.turnId === 'typed');
  assert.match(refused.params.rejectionReason, /waits for your review/);
});

test('Reject asks why in the chat and records the rejection with that reason through the review path, once', { timeout: testTimeout(60_000) }, async t => {
  const { server, client, chat, changeset, stored } = await reviewable(t);
  await client.rpc('subscribe', { channel: changeset });
  const result = await client.rpc('invokeChangesetOperation', { channel: changeset, operationId: 'reject' });
  assert.match(result.message, /Nothing is recorded until you do/);
  assert.equal(stored().review, undefined, 'invoking Reject records nothing by itself');
  const asked = (await client.until(message => action(message, chat, 'chat/inputRequested'))).params.action.request;
  assert.equal(asked.questions[0].kind, 'text');
  assert.equal(asked.questions[0].required, true);
  assert.equal(asked.questions[0].title, 'Why do you reject this outcome?');
  const again = await client.rpc('invokeChangesetOperation', { channel: changeset, operationId: 'reject' });
  assert.match(again.message, /Answer the question/, 'a second click points at the open question instead of asking twice');
  assert.equal(server.app.store.events(stored().id).filter(event => event.type === 'choice.offered').length, 1);

  client.notify('dispatchAction', { channel: chat, clientSeq: 2, action: { type: 'chat/inputCompleted', requestId: asked.id, response: 'accept', answers: textAnswer('  ') } });
  await client.until(() => Boolean(rejection(client, chat, 'chat/inputCompleted')));
  assert.match(rejection(client, chat, 'chat/inputCompleted')!.params.rejectionReason, /Say why/);
  assert.equal(stored().review, undefined);

  const seen = completions(client, chat);
  client.notify('dispatchAction', { channel: chat, clientSeq: 3, action: { type: 'chat/inputCompleted', requestId: asked.id, response: 'accept', answers: textAnswer('The fix rounds negative amounts the wrong way.') } });
  await turnCompleted(client, chat, seen);
  assert.equal(stored().review?.decision, 'rejected');
  assert.equal(stored().review?.note, 'The fix rounds negative amounts the wrong way.');
  assert.equal(server.app.store.events(stored().id).filter(event => event.type === 'review.recorded').length, 1);
  const changed = await client.until(message => action(message, changeset, 'changeset/contentChanged') && Array.isArray(message.params.action.operations) && message.params.action.operations.length === 0);
  assert.deepEqual(changed.params.action.operations, []);
  const turns = (await client.rpc('subscribe', { channel: chat })).snapshot.state.turns;
  assert.match(turns.at(-1).responseParts.filter((part: Json) => part.kind === 'markdown').map((part: Json) => part.content).join('\n'), /Rejected by/);
  assert.equal((await client.rpc('subscribe', { channel: chat })).snapshot.state.interactivity, 'read-only', 'a reviewed candidate takes no more input');
  await assert.rejects(client.rpc('invokeChangesetOperation', { channel: changeset, operationId: 'reject' }), (error: any) => error.code === -32602);
});

test('skipping the review question records nothing and leaves the candidate waiting for review', { timeout: testTimeout(60_000) }, async t => {
  const { client, session, chat, changeset, stored } = await reviewable(t);
  const status = async () => ((await client.rpc('listSessions', { channel: 'ahp-root://' })).items as Json[]).find(item => item.resource === session)!.status & 31;
  assert.equal(await status(), 1, 'a candidate waiting in the Changes view is a finished session with changes, not an open question');
  const mark = client.inbox.length;
  await client.rpc('invokeChangesetOperation', { channel: changeset, operationId: 'request-changes' });
  const asked = (await client.until(message => action(message, chat, 'chat/inputRequested'))).params.action.request;
  await client.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === session && (message.params.changes.status & 24) === 24 && client.inbox.indexOf(message) >= mark);
  assert.equal(await status(), 24, 'the review question needs input, which VS Code 1.142 shows as "Needs attention"');
  const seen = completions(client, chat);
  client.notify('dispatchAction', { channel: chat, clientSeq: 2, action: { type: 'chat/inputCompleted', requestId: asked.id, response: 'cancel' } });
  await turnCompleted(client, chat, seen);
  await client.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === session && (message.params.changes.status & 31) === 1);
  assert.equal(stored().review, undefined);
  assert.equal((await client.rpc('subscribe', { channel: changeset })).snapshot.state.operations.length, 3);
});

test('Request changes records the reason as a rejection and creates the next session, waiting, with the reason and the candidate\'s comments as its instruction', { timeout: testTimeout(60_000) }, async t => {
  const { server, client, session, chat, changeset, annotations, stored } = await reviewable(t);
  const snapshot = (await client.rpc('subscribe', { channel: annotations })).snapshot;
  assert.deepEqual(snapshot.state, { annotations: [] });
  client.notify('dispatchAction', { channel: annotations, clientSeq: 2, action: { type: 'annotations/set', annotation: comment('c1', 'Use Math.round on cents, not on the float.') } });
  await client.until(message => action(message, annotations, 'annotations/set') && !message.params.rejectionReason);
  client.notify('dispatchAction', { channel: annotations, clientSeq: 3, action: { type: 'annotations/entrySet', annotationId: 'c1', entry: { id: 'c1:r0', text: 'And add a test for -0.005.' } } });
  await client.until(message => action(message, annotations, 'annotations/entrySet') && !message.params.rejectionReason);
  assert.equal((await client.rpc('subscribe', { channel: session })).snapshot.state.annotations.annotationCount, 1);

  await client.rpc('invokeChangesetOperation', { channel: changeset, operationId: 'request-changes' });
  const asked = (await client.until(message => action(message, chat, 'chat/inputRequested'))).params.action.request;
  assert.equal(asked.questions[0].title, 'What should change?');
  assert.equal(asked.questions[0].required, false, 'with comments on the candidate, a reason is optional');
  assert.match(asked.questions[0].message, /src\/order\.js` line 12: Use Math\.round on cents/);
  const seen = completions(client, chat);
  client.notify('dispatchAction', { channel: chat, clientSeq: 4, action: { type: 'chat/inputCompleted', requestId: asked.id, response: 'accept', answers: textAnswer('Handle negative amounts too.') } });
  const added = await client.until(message => message.method === 'root/sessionAdded' && message.params.summary.resource !== session);
  const previous = stored();
  assert.equal(previous.review?.decision, 'rejected');
  assert.equal(previous.review?.note, 'Handle negative amounts too.');
  const next = server.app.store.listSessions().find(item => item.previousSessionId === previous.id)!;
  assert.ok(next, 'the next session links back to this one');
  assert.equal(next.status, 'queued', 'the next session waits for an explicit start');
  assert.equal(next.objective, previous.objective);
  assert.ok(added.params.summary.resource.endsWith(next.id));
  const instructions = server.app.store.events(next.id).filter(event => event.type === 'message').map(event => (event.data as Json).text);
  assert.equal(instructions.length, 1);
  assert.match(instructions[0], /Handle negative amounts too\./);
  assert.match(instructions[0], /`src\/order\.js` line 12: Use Math\.round on cents, not on the float\.\n {2}- Reply: And add a test for -0\.005\./);
  assert.ok(server.app.store.events(previous.id).some(event => event.type === 'session.run_again' && (event.data as Json).sessionId === next.id));
  await turnCompleted(client, chat, seen);
  const turns = (await client.rpc('subscribe', { channel: chat })).snapshot.state.turns;
  assert.match(turns.at(-1).responseParts.filter((part: Json) => part.kind === 'markdown').map((part: Json) => part.content).join('\n'), /Created a new session/);
});

const candidateFeedback = (annotations: string) => ({ text: '/act-on-feedback', origin: { kind: 'user' }, attachments: [{ type: 'annotations', label: '1 comment', displayKind: 'agentFeedback', resource: annotations, annotationIds: ['c2'], _meta: { agentFeedback: { sessionResource: 'x', feedbackItems: [{ id: 'c2', text: 'Name the constant.', resourceUri: 'vscode-agent-host://host/file/-/workspace/repository/src/order.js', range: { start: { line: 3, character: 0 }, end: { line: 4, character: 0 } } }] } } }] });
const changeFeedback = { text: '/act-on-feedback', origin: { kind: 'user' }, attachments: [{ type: 'simple', label: '1 comment', modelRepresentation: 'The following comments were made on the code changes:', _meta: { agentFeedback: { sessionResource: 'x', feedbackItems: [{ id: 'c3', text: 'Keep the old name.', resourceUri: orderFile, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, replies: ['Agreed'] }] } } }] };
const changeFeedbackInstruction = 'Comments on the change:\n- `src/order.js` line 1: Keep the old name.\n  - Reply: Agreed';
const pendingKinds = ['queued', 'steering'] as const;
const echoOf = (clientSeq: number) => (message: Json) => message.method === 'action' && message.params.origin?.clientSeq === clientSeq;
const instructionsOf = (store: Store, sessionId: string) => store.events(sessionId).filter(event => event.type === 'message' && (event.data as Json).role === 'operator').map(event => (event.data as Json).text);

async function sessionWith(t: { after: (fn: () => unknown) => void }, state: Partial<Session>) {
  const server = await application();
  t.after(() => server.close());
  const operator = { id: 'demo-operator', name: 'Demo operator', role: 'operator' as const };
  const created = server.app.engine.create({ title: 'Feedback', objective, repositoryId: 'order-service', teamId: 'delivery', runtime: 'demo', budgetUsd: 1 }, operator);
  server.app.store.saveSession({ ...created, ...state });
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'feedback' } });
  const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`);
  t.after(() => client.close());
  await client.open;
  await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'feedback', clientInfo: vscodeAgentsWindow, _meta: { 'vscode.ahpSessionUris': true } });
  const chat = defaultChatOf(`ahp-session:/${created.id}`);
  await client.rpc('subscribe', { channel: chat });
  return { server, client, chat, created };
}

test('comments submitted from VS Code\'s feedback on a candidate open Request changes in the person\'s own turn, and need no further words', { timeout: testTimeout(60_000) }, async t => {
  const { server, client, session, chat, annotations, stored } = await reviewable(t);
  await client.rpc('subscribe', { channel: annotations });
  client.notify('dispatchAction', { channel: annotations, clientSeq: 2, action: { type: 'annotations/set', annotation: comment('c2', 'Name the constant.', 3) } });
  await client.until(message => action(message, annotations, 'annotations/set') && !message.params.rejectionReason);
  client.notify('dispatchAction', { channel: chat, clientSeq: 3, action: { type: 'chat/turnStarted', turnId: 'feedback-turn', startedAt: new Date().toISOString(), message: candidateFeedback(annotations) } });
  const started = await client.until(m => action(m, chat, 'chat/turnStarted') && m.params.action.turnId === 'feedback-turn');
  assert.equal(started.params.rejectionReason, undefined, 'the feedback turn is accepted');
  const asked = (await client.until(m => action(m, chat, 'chat/inputRequested'))).params.action.request;
  assert.equal(asked.questions[0].required, false);
  client.notify('dispatchAction', { channel: chat, clientSeq: 4, action: { type: 'chat/inputCompleted', requestId: asked.id, response: 'accept', answers: textAnswer('') } });
  await client.until(m => m.method === 'root/sessionAdded' && m.params.summary.resource !== session);
  assert.equal(stored().review?.note, 'Requested changes in one comment on the candidate.');
  const next = server.app.store.listSessions().find(item => item.previousSessionId === stored().id)!;
  const [instruction] = server.app.store.events(next.id).filter(event => event.type === 'message').map(event => (event.data as Json).text);
  assert.match(instruction, /`src\/order\.js` line 4-5: Name the constant\./);
});

test('feedback sent while the team can still read it becomes an instruction naming each file and line', { timeout: testTimeout(60_000) }, async t => {
  const server = await application();
  t.after(() => server.close());
  const operator = { id: 'demo-operator', name: 'Demo operator', role: 'operator' as const };
  const created = server.app.engine.create({ title: 'Paused', objective, repositoryId: 'order-service', teamId: 'delivery', runtime: 'demo', budgetUsd: 1 }, operator);
  server.app.store.saveSession({ ...created, status: 'paused' });
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'paused' } });
  const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`);
  t.after(() => client.close());
  await client.open;
  await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'paused', clientInfo: vscodeAgentsWindow, _meta: { 'vscode.ahpSessionUris': true } });
  const chat = defaultChatOf(`ahp-session:/${created.id}`);
  await client.rpc('subscribe', { channel: chat });
  client.notify('dispatchAction', { channel: chat, clientSeq: 1, action: { type: 'chat/turnStarted', turnId: 'paused-feedback', startedAt: new Date().toISOString(), message: changeFeedback } });
  await client.until(() => server.app.store.events(created.id).some(event => event.type === 'message'));
  const recorded = server.app.store.events(created.id).find(event => event.type === 'message')!.data as Json;
  assert.equal(recorded.text, changeFeedbackInstruction);
  assert.equal(recorded.role, 'operator');
});

for (const kind of pendingKinds) test(`feedback VS Code sends as a ${kind} message while the Team is running reaches the Team as each comment with its file and line, never as the bare command`, { timeout: testTimeout(60_000) }, async t => {
  const { server, client, chat, created } = await sessionWith(t, { status: 'running' });
  const pending = { type: 'chat/pendingMessageSet', kind, id: 'feedback-while-running', message: changeFeedback };
  client.notify('dispatchAction', { channel: chat, clientSeq: 1, action: pending });
  const echoed = await client.until(echoOf(1));
  assert.equal(echoed.params.rejectionReason, undefined);
  assert.deepEqual(echoed.params.action, pending, 'the pending message is echoed as VS Code sent it');
  const removed = await client.until(message => action(message, chat, 'chat/pendingMessageRemoved'));
  assert.deepEqual(removed.params.action, { type: 'chat/pendingMessageRemoved', kind, id: 'feedback-while-running' });
  assert.ok(removed.params.serverSeq > echoed.params.serverSeq, 'the host removes the pending message after echoing it');
  assert.deepEqual(instructionsOf(server.app.store, created.id), [changeFeedbackInstruction], 'the instruction a typed turn with the same feedback becomes');
});

for (const kind of pendingKinds) test(`feedback VS Code sends as a ${kind} message on a candidate that waits for review opens Request changes with the comments, and starts no instruction`, { timeout: testTimeout(60_000) }, async t => {
  const { server, client, session, chat, annotations, stored } = await reviewable(t);
  await client.rpc('subscribe', { channel: annotations });
  client.notify('dispatchAction', { channel: annotations, clientSeq: 2, action: { type: 'annotations/set', annotation: comment('c2', 'Name the constant.', 3) } });
  await client.until(message => action(message, annotations, 'annotations/set') && !message.params.rejectionReason);
  const asVsCodeLeftThem = server.app.store.getSecret(`ahp-annotations:${stored().id}`);
  const pending = { type: 'chat/pendingMessageSet', kind, id: 'feedback-on-candidate', message: candidateFeedback(annotations) };
  client.notify('dispatchAction', { channel: chat, clientSeq: 3, action: pending });
  const echoed = await client.until(echoOf(3));
  assert.equal(echoed.params.rejectionReason, undefined, 'the feedback is accepted');
  assert.deepEqual(echoed.params.action, pending, 'the pending message is echoed as VS Code sent it');
  const removed = await client.until(message => action(message, chat, 'chat/pendingMessageRemoved'));
  assert.deepEqual(removed.params.action, { type: 'chat/pendingMessageRemoved', kind, id: 'feedback-on-candidate' });
  const asked = (await client.until(message => action(message, chat, 'chat/inputRequested'))).params.action.request;
  assert.equal(asked.questions[0].title, 'What should change?');
  assert.equal(asked.questions[0].required, false, 'the comments are reason enough');
  assert.match(asked.questions[0].message, /`src\/order\.js` line 4-5: Name the constant\./);
  assert.deepEqual(instructionsOf(server.app.store, stored().id), [], 'no instruction starts on the candidate');
  assert.deepEqual(server.app.store.getSecret(`ahp-annotations:${stored().id}`), asVsCodeLeftThem, 'a comment\'s state stays VS Code\'s to set, as on a typed turn');
  client.notify('dispatchAction', { channel: chat, clientSeq: 4, action: { type: 'chat/inputCompleted', requestId: asked.id, response: 'accept', answers: textAnswer('') } });
  await client.until(message => message.method === 'root/sessionAdded' && message.params.summary.resource !== session);
  const next = server.app.store.listSessions().find(item => item.previousSessionId === stored().id)!;
  assert.equal(instructionsOf(server.app.store, next.id).length, 1, 'the comments are sent once');
  assert.match(instructionsOf(server.app.store, next.id)[0], /`src\/order\.js` line 4-5: Name the constant\./);
});

test('queued feedback on a candidate that takes no change request is refused with the sentence a typed turn with the same feedback gets', { timeout: testTimeout(60_000) }, async t => {
  const { server, client, chat, created } = await sessionWith(t, { status: 'completed', sourceTask: { key: 'imported' } as never });
  const message = candidateFeedback(annotationsChannel(`ahp-session:/${created.id}`));
  client.notify('dispatchAction', { channel: chat, clientSeq: 1, action: { type: 'chat/turnStarted', turnId: 'typed-feedback', startedAt: new Date().toISOString(), message } });
  const typed = (await client.until(echoOf(1))).params.rejectionReason;
  assert.match(typed, /^This candidate waits for your review\./);
  client.notify('dispatchAction', { channel: chat, clientSeq: 2, action: { type: 'chat/pendingMessageSet', kind: 'queued', id: 'refused-feedback', message } });
  assert.equal((await client.until(echoOf(2))).params.rejectionReason, typed);
  assert.deepEqual(instructionsOf(server.app.store, created.id), [], 'no instruction starts');
  assert.deepEqual(server.app.store.events(created.id).filter(event => event.type === 'choice.offered'), [], 'and no question opens');
});

test('VS Code\'s Agent Merge never accepts a candidate: it is refused with where to accept, and the candidate keeps waiting for review', { timeout: testTimeout(60_000) }, async t => {
  const { client, session, changeset, stored } = await reviewable(t);
  client.notify('dispatchAction', { channel: session, clientSeq: 2, action: { type: 'session/configChanged', config: { agentMerge: { enabled: true, overrides: { mergePullRequest: 'never' } } } } });
  await client.until(() => Boolean(rejection(client, session, 'session/configChanged')));
  assert.match(rejection(client, session, 'session/configChanged')!.params.rejectionReason, /Agent Merge does not accept for Unfold\. Review the change and choose Accept in the Changes view/);
  assert.equal(stored().review, undefined);
  assert.equal((await client.rpc('subscribe', { channel: session })).snapshot.state.config.values?.agentMerge, undefined);
  const operations = (await client.rpc('subscribe', { channel: changeset })).snapshot.state.operations as Json[];
  assert.ok(operations.some(operation => operation.id === 'accept'), 'Accept stays the way to accept');
});

test('the 059675b9 session offers no review and refuses Agent Merge: nothing waits for review', { timeout: testTimeout(60_000) }, async t => {
  const server = await application();
  t.after(() => server.close());
  const operator = { id: 'demo-operator', name: 'Demo operator', role: 'operator' as const };
  const created = server.app.engine.create({ title: fixture.session.title, objective: fixture.session.objective, repositoryId: 'order-service', teamId: 'delivery', runtime: 'demo', budgetUsd: 1 }, operator);
  const stopped: Session = { ...created, ...fixture.session, placement: undefined, approval: undefined, id: created.id, repositoryId: 'order-service', teamId: 'delivery', runtime: 'demo', ownerId: created.ownerId, ownerName: created.ownerName, runs: fixture.session.runs.map((run: Json) => ({ ...run, sessionId: created.id })) };
  server.app.store.saveSession(stopped);
  for (const event of fixture.events as Event[]) server.app.store.appendEvent(created.id, event.type, event.actor, event.data, event.runId);
  assert.deepEqual(reviewOperations(stopped, false), []);
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'fixture' } });
  const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`);
  t.after(() => client.close());
  await client.open;
  await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'fixture', clientInfo: vscodeAgentsWindow, _meta: { 'vscode.ahpSessionUris': true } });
  const session = `ahp-session:/${created.id}`;
  await client.rpc('subscribe', { channel: session });
  client.notify('dispatchAction', { channel: session, clientSeq: 1, action: { type: 'session/configChanged', config: { agentMerge: { enabled: true } } } });
  await client.until(() => Boolean(rejection(client, session, 'session/configChanged')));
  assert.match(rejection(client, session, 'session/configChanged')!.params.rejectionReason, /Agent Merge does not accept for Unfold/);
  assert.equal(server.app.store.getSession(created.id)!.review, undefined);
});

test('annotations are kept with the session for the people who may see it, and another person can neither read nor add any', { timeout: testTimeout(60_000) }, async t => {
  const { server, client, address, id, annotations } = await reviewable(t);
  await client.rpc('subscribe', { channel: annotations });
  client.notify('dispatchAction', { channel: annotations, clientSeq: 2, action: { type: 'annotations/set', annotation: { id: 'bad', resource: orderFile, entries: [] } } });
  await client.until(() => Boolean(rejection(client, annotations, 'annotations/set')));
  client.notify('dispatchAction', { channel: annotations, clientSeq: 3, action: { type: 'annotations/set', annotation: comment('kept', 'Keep me.') } });
  await client.until(message => action(message, annotations, 'annotations/set') && !message.params.rejectionReason);

  const again = connect(address);
  t.after(() => again.close());
  await again.open;
  await again.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'review-two' });
  const spelledByProvider = `unfold:/${id}/annotations`;
  assert.deepEqual((await again.rpc('subscribe', { channel: spelledByProvider })).snapshot.state.annotations.map((annotation: Json) => annotation.id), ['kept'], 'the same channel in either spelling');
  client.notify('dispatchAction', { channel: annotations, clientSeq: 4, action: { type: 'annotations/removed', annotationId: 'kept' } });
  const removed = await again.until(message => action(message, spelledByProvider, 'annotations/removed'));
  assert.equal(removed.params.action.annotationId, 'kept', 'another client of the same person sees the change in its own spelling');

  server.app.store.addUser({ id: 'bob-review', name: 'bob-review', role: 'operator', passwordHash: 'unused' });
  const bob = connect(`${address.split('?')[0]}?tkn=${server.app.agentHost.issueToken({ id: 'bob-review', name: 'bob-review', role: 'operator' })}`);
  t.after(() => bob.close());
  await bob.open;
  await bob.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'bob-review' });
  await assert.rejects(bob.rpc('subscribe', { channel: annotations }), (error: any) => error.code === -32001);
  bob.notify('dispatchAction', { channel: annotations, clientSeq: 1, action: { type: 'annotations/set', annotation: comment('bob', 'Mine now.') } });
  await bob.until(message => action(message, annotations, 'annotations/set'));
  assert.equal(bob.inbox.find(message => action(message, annotations, 'annotations/set'))!.params.rejectionReason, 'Session not found');
  await assert.rejects(bob.rpc('invokeChangesetOperation', { channel: `ahp-changeset:/${id}`, operationId: 'reject' }), (error: any) => error.code === -32001);
});

test('a candidate without comments advertises its annotations channel, so a client that never derives it stores the first comment', { timeout: testTimeout(60_000) }, async t => {
  const { server, client, address, id, session } = await reviewable(t);
  const entry = (await client.rpc('listSessions', { channel: 'ahp-root://' })).items.find((item: Json) => item.resource === session);
  assert.equal(server.app.store.getSecret(`ahp-annotations:${id}`), undefined, 'nobody commented yet');
  const advertised = entry.annotations.resource;
  assert.deepEqual(entry.annotations, { resource: advertised, annotationCount: 0, entryCount: 0 }, 'the session list names the channel before the first comment');
  assert.deepEqual((await client.rpc('subscribe', { channel: session })).snapshot.state.annotations, entry.annotations, 'the session state names the same channel');

  assert.deepEqual((await client.rpc('subscribe', { channel: advertised })).snapshot.state, { annotations: [] });
  client.notify('dispatchAction', { channel: advertised, clientSeq: 2, action: { type: 'annotations/set', annotation: comment('first', 'The first comment.') } });
  await client.until(message => action(message, advertised, 'annotations/set') && !message.params.rejectionReason);
  const counted = await client.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === session && Boolean(message.params.changes.annotations));
  assert.deepEqual(counted.params.changes.annotations, { resource: advertised, annotationCount: 1, entryCount: 1 }, 'the list learns the new count');

  const again = connect(address);
  t.after(() => again.close());
  await again.open;
  await again.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'review-second-window', clientInfo: vscodeAgentsWindow, _meta: { 'vscode.ahpSessionUris': true } });
  const seen = (await again.rpc('listSessions', { channel: 'ahp-root://' })).items.find((item: Json) => item.resource === session);
  assert.deepEqual(seen.annotations, { resource: advertised, annotationCount: 1, entryCount: 1 });
  assert.deepEqual((await again.rpc('subscribe', { channel: seen.annotations.resource })).snapshot.state.annotations.map((annotation: Json) => annotation.id), ['first'], 'a second window of the same person shows the first comment');

  server.app.store.addUser({ id: 'bob-channel', name: 'bob-channel', role: 'operator', passwordHash: 'unused' });
  const bob = connect(`${address.split('?')[0]}?tkn=${server.app.agentHost.issueToken({ id: 'bob-channel', name: 'bob-channel', role: 'operator' })}`);
  t.after(() => bob.close());
  await bob.open;
  await bob.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'bob-channel' });
  const bobs = (await bob.rpc('listSessions', { channel: 'ahp-root://' })).items as Json[];
  assert.ok(!bobs.some(item => item.resource === session || item.annotations?.resource === advertised), 'another person is named no channel');
  bob.notify('dispatchAction', { channel: advertised, clientSeq: 1, action: { type: 'annotations/set', annotation: comment('bob', 'Mine now.') } });
  await bob.until(message => action(message, advertised, 'annotations/set'));
  assert.equal(bob.inbox.find(message => action(message, advertised, 'annotations/set'))!.params.rejectionReason, 'Session not found');
});

test('feedback comments are read from both attachment shapes VS Code 1.141 sends, with file paths and one-based lines', () => {
  const annotation = comment('a1', 'From the channel.', 9);
  const comments = feedbackComments({ attachments: [
    { type: 'annotations', annotationIds: ['a1'] },
    { type: 'simple', _meta: { agentFeedback: { feedbackItems: [{ id: 'f1', text: { markdown: 'Rename **this**.' }, resourceUri: 'vscode-agent-host://h/file/-/workspace/repository/lib/a%20b.ts', range: { start: { line: 0, character: 0 }, end: { line: 2, character: 1 } }, replies: ['ok'] }, { id: 'empty', text: '', resourceUri: orderFile }] } } },
  ] }, [annotation]);
  assert.deepEqual(comments, [{ id: 'a1', path: 'src/order.js', lines: '10', text: 'From the channel.', replies: [] }, { id: 'f1', path: 'lib/a b.ts', lines: '1-3', text: 'Rename **this**.', replies: ['ok'] }]);
  assert.deepEqual(feedbackComments({ text: 'plain' }), []);
  assert.deepEqual(openComments([annotation, { ...comment('r', 'Resolved.'), resolved: true }, { ...comment('s', 'Sent.'), _meta: { 'vscode.agentFeedback': { state: 'submitted' } } }]).map(item => item.id), ['a1']);
  assert.equal(changesInstruction({ title: 'Fix' } as Session, '', comments.slice(0, 1)), 'Changes were requested on the candidate of the previous session, "Fix".\n\nComments on the candidate\'s files:\n- `src/order.js` line 10: From the channel.');
});

test('the annotations reducer follows AHP and keeps the host\'s limits', () => {
  const first = reduceAnnotations([], { type: 'annotations/set', annotation: comment('a', 'One.') }) as Json[];
  assert.equal(first.length, 1);
  assert.equal((reduceAnnotations(first, { type: 'annotations/updated', annotationId: 'a', resolved: true }) as Json[])[0].resolved, true);
  assert.deepEqual(reduceAnnotations(first, { type: 'annotations/updated', annotationId: 'missing', resolved: true }), first, 'an unknown id is a no-op');
  assert.equal((reduceAnnotations(first, { type: 'annotations/entrySet', annotationId: 'a', entry: { id: 'a:1', text: 'Two.' } }) as Json[])[0].entries.length, 2);
  assert.equal((reduceAnnotations(first, { type: 'annotations/entryRemoved', annotationId: 'a', entryId: 'a:0' }) as Json[])[0].entries.length, 0);
  assert.deepEqual(reduceAnnotations(first, { type: 'annotations/removed', annotationId: 'a' }), []);
  assert.equal(typeof reduceAnnotations(first, { type: 'annotations/set', annotation: { ...comment('b', 'x'), entries: [{ id: 'e', text: 'y'.repeat(8001) }] } }), 'string');
  assert.equal(typeof reduceAnnotations(first, { type: 'annotations/cleared' }), 'string');
  assert.deepEqual(parseAnnotationsChannel('ahp-session:/abc/annotations'), { id: 'abc', session: 'ahp-session:/abc' });
  assert.deepEqual(parseAnnotationsChannel('unfold:/abc/annotations'), { id: 'abc', session: 'unfold:/abc' });
  assert.equal(parseAnnotationsChannel('ahp-session:/abc'), undefined);
});

test('a task imported from a tracker is offered Accept and Reject but not Request changes, which would need a new import', () => {
  const session = { status: 'completed', sourceTask: { key: 'x' } } as unknown as Session;
  assert.deepEqual(reviewOperations(session, false).map(operation => operation.id), ['accept', 'reject']);
  assert.deepEqual(reviewOperations({ ...session, sourceTask: undefined } as Session, true), [], 'a delivery policy hands the review to the forge');
});

test('reviewed-file ticks are kept for the person who ticked them across a restart, a reconnect and a new window, and never reach another person', { timeout: testTimeout(90_000) }, async t => {
  const { server, client, address, changeset, stored } = await reviewable(t);
  const reviewedIds = (state: Json) => (state.files as Json[]).filter(file => file.reviewed === true).map(file => file.id);
  const files = (await client.rpc('subscribe', { channel: changeset })).snapshot.state.files as Json[];
  assert.ok(files.length > 0, 'the candidate has files to tick');
  assert.deepEqual(reviewedIds({ files }), [], 'nothing is ticked before anyone ticks it');
  const ticked = files[0].id;

  const window = connect(address);
  t.after(() => window.close());
  await window.open;
  await window.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'review-window', clientInfo: vscodeAgentsWindow, _meta: { 'vscode.ahpSessionUris': true } });
  await window.rpc('subscribe', { channel: changeset });
  server.app.store.addUser({ id: 'carol-review', name: 'carol-review', role: 'admin', passwordHash: 'unused' });
  const carol = connect(`${address.split('?')[0]}?tkn=${server.app.agentHost.issueToken({ id: 'carol-review', name: 'carol-review', role: 'admin' })}`);
  t.after(() => carol.close());
  await carol.open;
  await carol.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'carol-review' });
  await carol.rpc('subscribe', { channel: changeset });

  client.notify('dispatchAction', { channel: changeset, clientSeq: 2, action: { type: 'changeset/filesReviewChanged', files: [ticked, 'not-a-file'], reviewed: true } });
  const echoed = await client.until(message => action(message, changeset, 'changeset/filesReviewChanged'));
  assert.equal(echoed.params.rejectionReason, undefined);
  await window.until(message => action(message, changeset, 'changeset/filesReviewChanged'));
  await carol.rpc('ping', {});
  assert.ok(!carol.inbox.some(message => action(message, changeset, 'changeset/filesReviewChanged')), 'another person is not sent the tick');
  assert.deepEqual(reviewedIds((await window.rpc('subscribe', { channel: changeset })).snapshot.state), [ticked], 'a window of the same person reads the tick back');
  assert.deepEqual(reviewedIds((await carol.rpc('subscribe', { channel: changeset })).snapshot.state), [], 'another person who may see the session sees none of the ticks');

  const lastSeen = server.app.agentHost.serverSeq;
  for (const open of [client, window, carol]) open.close();
  await server.restart();
  const restarted = `${server.url.replace(/^http/, 'ws')}/?${address.split('?')[1]}`;
  const resumed = connect(restarted);
  t.after(() => resumed.close());
  await resumed.open;
  const result = await resumed.rpc('reconnect', { channel: 'ahp-root://', clientId: 'review', lastSeenServerSeq: lastSeen, subscriptions: ['ahp-root://', changeset], _meta: { 'vscode.ahpSessionUris': true } });
  assert.deepEqual(reviewedIds(result.snapshots.find((snapshot: Json) => snapshot.resource === changeset).state), [ticked], 'the tick survives a restart and a reconnect');
  const fresh = connect(restarted);
  t.after(() => fresh.close());
  await fresh.open;
  await fresh.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'review-new-window', clientInfo: vscodeAgentsWindow, _meta: { 'vscode.ahpSessionUris': true } });
  assert.deepEqual(reviewedIds((await fresh.rpc('subscribe', { channel: changeset })).snapshot.state), [ticked], 'a new window of the same person shows the tick');

  resumed.notify('dispatchAction', { channel: changeset, clientSeq: 3, action: { type: 'changeset/filesReviewChanged', files: [ticked], reviewed: false } });
  await resumed.until(message => action(message, changeset, 'changeset/filesReviewChanged') && message.params.origin?.clientSeq === 3);
  assert.deepEqual(reviewedIds((await fresh.rpc('subscribe', { channel: changeset })).snapshot.state), [], 'clearing the tick is kept too');

  resumed.notify('dispatchAction', { channel: changeset, clientSeq: 4, action: { type: 'changeset/filesReviewChanged', files: [ticked], reviewed: true } });
  await resumed.until(message => action(message, changeset, 'changeset/filesReviewChanged') && message.params.origin?.clientSeq === 4);
  assert.deepEqual(reviewedIds((await fresh.rpc('subscribe', { channel: changeset })).snapshot.state), [ticked]);
  server.app.store.db.prepare('UPDATE changeset_reviews SET digest=? WHERE session_id=?').run('content-before-it-changed', stored().id);
  assert.deepEqual(reviewedIds((await fresh.rpc('subscribe', { channel: changeset })).snapshot.state), [], 'a tick on content that changed since is dropped');
  assert.equal((server.app.store.db.prepare('SELECT COUNT(*) AS count FROM changeset_reviews WHERE session_id=?').get(stored().id) as { count: number }).count, 0, 'and is not kept');
});

test('a database written before reviewed-file ticks were kept opens with its data intact and keeps ticks per person from then on', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'unfold-ticks-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'unfold.sqlite');
  const before = new Store(path);
  before.setAgentHostView('alice', 's1', { session: 32, chat: 32 }, '2026-11-01T00:00:00.000Z');
  before.db.exec('DROP TABLE changeset_reviews');
  before.close();

  const after = new Store(path);
  t.after(() => after.close());
  assert.deepEqual(after.agentHostView('alice', 's1'), { session: 32, chat: 32 }, 'what was stored before is still there');
  const current = new Map([['a.ts', 'one'], ['b.ts', 'two']]);
  assert.deepEqual([...after.reviewedFiles('alice', 's1', current)], []);
  after.setReviewedFiles('alice', 's1', current, true, '2026-11-02T00:00:00.000Z');
  assert.deepEqual([...after.reviewedFiles('alice', 's1', current)].sort(), ['a.ts', 'b.ts']);
  assert.deepEqual([...after.reviewedFiles('bob', 's1', current)], [], 'another person has none of them');
  assert.deepEqual([...after.reviewedFiles('alice', 's1', new Map([['a.ts', 'one'], ['b.ts', 'changed']]))], ['a.ts'], 'a file whose content changed loses its tick');
  assert.deepEqual([...after.reviewedFiles('alice', 's1', current)], ['a.ts'], 'and does not get it back when the content returns');
});

