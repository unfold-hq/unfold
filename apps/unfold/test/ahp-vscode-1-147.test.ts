import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { application, request } from './api-support.ts';
import { action, connect, defaultChatOf, vscodeAgentsWindow, type Json } from './ahp-support.ts';
import { testTimeout } from './timeframes.ts';

type Server = Awaited<ReturnType<typeof application>>;

const objective = 'Reproduce the rounding regression and fix it with the tests intact.';
const vscode1147Offer = ['1.2.0', '1.1.0', '1.0.0', '0.10.0', '0.9.0'];
const vscode1147Meta = { 'vscode.ahpSessionUris': true, 'vscode.multipleChatProviders': true };

async function window(t: TestContext, server: Server, token: string) {
  const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${token}`);
  t.after(() => client.close());
  await client.open;
  const clientId = randomUUID();
  const initialized = await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: vscode1147Offer, clientId, clientInfo: vscodeAgentsWindow, _meta: vscode1147Meta, initialSubscriptions: ['ahp-root://'] });
  let seq = 0;
  const dispatch = (channel: string, dispatched: Json) => {
    const clientSeq = ++seq;
    client.notify('dispatchAction', { channel, clientSeq, action: dispatched });
    return client.until(message => message.method === 'action' && message.params.origin?.clientId === clientId && message.params.origin?.clientSeq === clientSeq);
  };
  return { client, clientId, initialized, dispatch };
}

async function attached(t: TestContext) {
  const server = await application();
  t.after(() => server.close());
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'VS Code 1.147' } });
  return { server, token: issued.body.token as string, ...await window(t, server, issued.body.token) };
}

async function everythingStored(server: Server): Promise<string> {
  const { store } = server.app;
  const tables = (store.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(row => row.name);
  const rows = tables.map(table => JSON.stringify(store.db.prepare(`SELECT * FROM "${table}"`).all()));
  const secrets = (store.db.prepare('SELECT id FROM internal_state').all() as { id: string }[]).map(row => JSON.stringify(store.getSecret(row.id)));
  const files: string[] = [];
  for (const entry of await readdir(server.config.dataDir, { recursive: true, withFileTypes: true })) if (entry.isFile()) files.push((await readFile(join(entry.parentPath, entry.name))).toString('latin1'));
  return [...rows, ...secrets, ...files].join('\n');
}

test('VS Code 1.147 with the multi-harness setting offers protocol 1.2.0 first: the host answers it, lists sessions, opens one and takes a message', { timeout: testTimeout(60_000) }, async t => {
  const { client, initialized, dispatch } = await attached(t);
  assert.equal(initialized.protocolVersion, '1.2.0', 'the highest offer in the 1.x range');
  assert.equal(initialized.serverInfo.name, 'unfold');
  assert.deepEqual((await client.rpc('listSessions', {})).items, []);
  const session = `ahp-session:/${randomUUID()}`;
  const chat = defaultChatOf(session);
  await client.rpc('createSession', { channel: session, provider: 'unfold-chat' });
  const opened = (await client.rpc('subscribe', { channel: session })).snapshot.state;
  assert.equal(opened.defaultChat, chat, 'a 1.x client gets the chat catalogue');
  await client.rpc('subscribe', { channel: chat });
  const started = await dispatch(chat, { type: 'chat/turnStarted', turnId: randomUUID(), startedAt: new Date().toISOString(), message: { text: objective, origin: { kind: 'user' } } });
  assert.equal(started.params.rejectionReason, undefined, started.params.rejectionReason);
  assert.deepEqual((await client.rpc('listSessions', {})).items.map((item: Json) => item.resource), [session], 'the started session is listed under the URI the client opened');
});

test('Unfold reports its path style at connect, which VS Code 1.147 reads instead of asking for the host\'s platform', { timeout: testTimeout(60_000) }, async t => {
  const { initialized } = await attached(t);
  assert.deepEqual(initialized.environment, { pathStyle: 'posix' });
});

test('a person\'s reviewer instructions in root/configChanged come back to the window that sent them only, and reach no log line and no stored record', { timeout: testTimeout(60_000) }, async t => {
  const { server, token, client, dispatch } = await attached(t);
  const other = await window(t, server, token);
  const instructions = `Never approve a push to production; ask me first. ${randomUUID()}`;
  const logged: string[] = [];
  for (const method of ['error', 'warn', 'log', 'info', 'debug'] as const) t.mock.method(console, method, (...args: unknown[]) => { logged.push(args.map(arg => typeof arg === 'string' ? arg : JSON.stringify(arg)).join(' ')); });
  const config = { trustedUris: ['file:///Users/operator/projects'], assistedApprovalInstructions: instructions };
  const echoed = await dispatch('ahp-root://', { type: 'root/configChanged', config });
  assert.equal(echoed.params.rejectionReason, undefined, echoed.params.rejectionReason);
  assert.deepEqual(echoed.params.action, { type: 'root/configChanged', config }, 'the sender gets its own configuration back');
  assert.deepEqual(await other.client.rpc('ping', {}), {});
  assert.equal(JSON.stringify(other.client.inbox).includes(instructions), false, 'another window of the same person never sees them');
  assert.deepEqual(logged.filter(line => line.includes(instructions)), [], 'no log line carries them');
  assert.equal((await everythingStored(server)).includes(instructions), false, 'no table, secret or file in the data directory holds them');
  assert.equal(JSON.stringify(client.inbox.filter(message => message !== echoed)).includes(instructions), false, 'the sender receives them once, in its echo');
});

test('a repeated subscribe, also with a flowControl offer, gets a snapshot, and an unsubscribe for a channel that is not subscribed is ignored', { timeout: testTimeout(60_000) }, async t => {
  const { server, token, client } = await attached(t);
  const session = `ahp-session:/${randomUUID()}`;
  const chat = defaultChatOf(session);
  await client.rpc('createSession', { channel: session, provider: 'unfold-chat' });
  const first = await client.rpc('subscribe', { channel: session });
  const again = await client.rpc('subscribe', { channel: session, flowControl: { receive: { windowBytes: 1048576, maxFrameBytes: 262144 } } });
  assert.equal(again.snapshot.resource, session);
  assert.deepEqual(again.snapshot.state, first.snapshot.state, 'the same snapshot, not an error');
  await client.rpc('subscribe', { channel: chat });
  client.notify('unsubscribe', { channel: `ahp-session:/${randomUUID()}` });
  client.notify('unsubscribe', { channel: 'ahp-root://unknown' });
  assert.deepEqual(await client.rpc('ping', {}), {});
  assert.equal(client.inbox.some(message => message.error), false, 'a notification gets no answer, not even an error');
  const other = await window(t, server, token);
  await other.client.rpc('subscribe', { channel: chat });
  const draft = await other.dispatch(chat, { type: 'chat/draftChanged', draft: { text: 'Still subscribed', origin: { kind: 'user' } } });
  assert.equal(draft.params.rejectionReason, undefined, draft.params.rejectionReason);
  const delivered = await client.until(message => action(message, chat, 'chat/draftChanged') && message.params.origin?.clientId === other.clientId);
  assert.equal(delivered.params.action.draft.text, 'Still subscribed', 'the subscriptions the client holds still deliver');
});
