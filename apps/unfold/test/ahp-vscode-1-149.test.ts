import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { application, request } from './api-support.ts';
import { action, closed, connect, defaultChatOf, type Json } from './ahp-support.ts';
import { authenticateRefusal, repositoriesDirectory } from '../src/ahp/host.ts';
import { testTimeout } from './timeframes.ts';

type Server = Awaited<ReturnType<typeof application>>;

const vscode1149Offer = ['1.0.0', '0.10.0', '0.9.0'];
const vscodeEditorWindow = { name: 'vscode-editor-window', title: 'VS Code' };
const config = { repository: 'order-service', team: 'delivery', budgetUsd: 1 };
const objective = 'Reproduce the rounding regression and fix it with the tests intact.';
const unconfirmed = ['vscode.clientForwarding', 'vscode.devContainerEngines', 'vscode.devContainerFolderContainers', 'vscode.pluginManagement', 'vscode.sandboxRequirements'];
const unadvertisedCapabilities = ['modelSourceRegistration', 'multipleWorkingDirectories'];
const baseBranchOperations = ['list-base-branches', 'set-base-branch'];

function vscode1149Meta(): Json {
  return {
    'vscode.telemetryLevel': 'all',
    'vscode.clientConnectionKind': 'local',
    'vscode.clientMachineId': randomUUID(),
    'vscode.clientDevDeviceId': randomUUID(),
    'vscode.ahpSessionUris': true,
    'vscode.ahpChatUris': true,
  };
}

async function window(t: TestContext, server: Server, token: string, declared: Json = {}) {
  const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${token}`);
  t.after(() => client.close());
  await client.open;
  const clientId = randomUUID();
  const initialized = await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: vscode1149Offer, clientId, clientInfo: vscodeEditorWindow, _meta: vscode1149Meta(), initialSubscriptions: ['ahp-root://'], ...declared });
  let seq = 0;
  const dispatch = (channel: string, dispatched: Json) => {
    const clientSeq = ++seq;
    client.notify('dispatchAction', { channel, clientSeq, action: dispatched });
    return client.until(message => message.method === 'action' && message.params.origin?.clientId === clientId && message.params.origin?.clientSeq === clientSeq);
  };
  return { client, clientId, initialized, dispatch };
}

async function host(t: TestContext) {
  const server = await application('demo');
  t.after(() => server.close());
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'VS Code 1.149' } });
  return { server, token: issued.body.token as string };
}

async function attached(t: TestContext) {
  const { server, token } = await host(t);
  return { server, token, ...await window(t, server, token) };
}

function capturedLogs(t: TestContext): string[] {
  const logged: string[] = [];
  for (const method of ['error', 'warn', 'log', 'info', 'debug'] as const) t.mock.method(console, method, (...args: unknown[]) => { logged.push(args.map(arg => typeof arg === 'string' ? arg : JSON.stringify(arg)).join(' ')); });
  return logged;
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

const rootOf = (snapshots: Json[]): Json => snapshots.find(entry => entry.resource === 'ahp-root://')!.state;

async function provisional(client: Awaited<ReturnType<typeof window>>['client'], title = 'VS Code 1.149'): Promise<string> {
  const session = `ahp-session:/${randomUUID()}`;
  await client.rpc('createSession', { channel: session, provider: 'unfold', config: { ...config, title } });
  return session;
}

async function reviewable(t: TestContext) {
  const { server, token, client, dispatch } = await attached(t);
  const id = randomUUID();
  const session = `ahp-session:/${id}`;
  const chat = defaultChatOf(session);
  await client.rpc('createSession', { channel: session, provider: 'unfold', config: { ...config, title: 'Reviewable' } });
  for (const channel of [session, chat]) await client.rpc('subscribe', { channel });
  const turnId = randomUUID();
  const started = await dispatch(chat, { type: 'chat/turnStarted', turnId, startedAt: new Date().toISOString(), message: { text: objective, origin: { kind: 'user' } } });
  assert.equal(started.params.rejectionReason, undefined, started.params.rejectionReason);
  await client.until(message => action(message, chat, 'chat/turnComplete') && message.params.action.turnId === turnId);
  const stored = () => server.app.store.listSessions().find(item => item.id === id || server.app.store.getSecret(`ahp-alias:${id}`) === item.id)!;
  await client.until(() => stored().status === 'completed' && stored().candidate?.status === 'ready');
  return { server, token, client, session, chat, changeset: `ahp-changeset:/${id}`, stored };
}

test('the four settings VS Code 1.149 newly mirrors to every host in root/configChanged come back to the sending window only and are neither stored nor logged', { timeout: testTimeout(60_000) }, async t => {
  const { server, token, dispatch } = await attached(t);
  const other = await window(t, server, token);
  const logged = capturedLogs(t);
  const decisionModel = `decision-model-${randomUUID()}`;
  const mirrored = { gitCoalesceReads: true, 'modelRouter.decisionModel': decisionModel, programmaticToolCalling: true, computerUseEnabled: true };
  const traces = [...Object.keys(mirrored), decisionModel];
  const echoed = await dispatch('ahp-root://', { type: 'root/configChanged', config: mirrored });
  assert.equal(echoed.params.rejectionReason, undefined, echoed.params.rejectionReason);
  assert.deepEqual(echoed.params.action, { type: 'root/configChanged', config: mirrored }, 'the sender gets its own settings back');
  assert.deepEqual(await other.client.rpc('ping', {}), {});
  assert.equal(other.client.inbox.some(message => action(message, 'ahp-root://', 'root/configChanged')), false, 'another window of the same person never receives them');
  const later = await window(t, server, token);
  const root = JSON.stringify(rootOf(later.initialized.snapshots));
  for (const name of traces) assert.equal(root.includes(name), false, `a later window's root snapshot has no ${name}`);
  assert.deepEqual(logged.filter(line => traces.some(name => line.includes(name))), [], 'no log line carries a key or the decision model');
  const stored = await everythingStored(server);
  for (const name of traces) assert.equal(stored.includes(name), false, `no table, secret or file holds ${name}`);
});

test('detaching sessions from a workspace, the Dev Container engine and folder-container requests, createSearch and fetchDeferredTurns are refused as unknown methods and change nothing', { timeout: testTimeout(60_000) }, async t => {
  const { client } = await attached(t);
  const session = await provisional(client, 'Stays as it is');
  const chat = defaultChatOf(session);
  const read = async () => ({ listed: (await client.rpc('listSessions', {})).items, session: (await client.rpc('subscribe', { channel: session })).snapshot.state, chat: (await client.rpc('subscribe', { channel: chat })).snapshot.state });
  const before = await read();
  const folder = `${repositoriesDirectory}/order-service`;
  const unanswered: Array<[string, Json]> = [
    ['vscode/detachSessionsFromWorkspace', { workspaceFiles: [`${folder}/team.code-workspace`] }],
    ['vscode/devContainers/listFolderContainers', {}],
    ['vscode/devContainers/getEngines', { workspaceFolder: folder }],
    ['createSearch', { channel: `ahp-search:/${randomUUID()}`, query: { text: 'rounding', targets: [{ kind: 'sessions' }, { kind: 'chatMessages', chats: [chat] }] } }],
    ['fetchDeferredTurns', { channel: chat, turnId: randomUUID() }],
  ];
  for (const [method, params] of unanswered) await assert.rejects(client.rpc(method, params), (error: any) => error.code === -32601 && error.message === `Method not found: ${method}`, method);
  assert.deepEqual(await read(), before, 'the session, its chat and the session list are as they were');
});

test('a subscribe to a search channel is refused as an unknown channel, also after a createSearch that named it', { timeout: testTimeout(60_000) }, async t => {
  const { client } = await attached(t);
  const search = `ahp-search:/${randomUUID()}`;
  const refused = (error: any) => error.code === -32008 && error.message === 'Unknown channel';
  await assert.rejects(client.rpc('subscribe', { channel: search }), refused);
  await assert.rejects(client.rpc('createSearch', { channel: search, query: { text: 'rounding', targets: [{ kind: 'sessions' }] } }), (error: any) => error.code === -32601);
  await assert.rejects(client.rpc('subscribe', { channel: search }), refused, 'a refused createSearch opens no channel');
  assert.deepEqual(await client.rpc('ping', {}), {});
  assert.equal(client.inbox.some(message => message.params?.channel === search), false, 'nothing is ever sent on it');
});

test('an initialize and a reconnect that declare client forwarding succeed, and neither answer confirms it or advertises Dev Container engines, folder containers, plugin management or sandbox requirements', { timeout: testTimeout(60_000) }, async t => {
  const { server, token } = await host(t);
  const declaring = { ...vscode1149Meta(), 'vscode.clientForwarding': true };
  const { client, clientId, initialized } = await window(t, server, token, { _meta: declaring });
  assert.equal(initialized.protocolVersion, '1.0.0');
  assert.equal(initialized._meta['vscode.ahpSessionUris'], true, 'the host still confirms what it does serve');
  client.close();
  await closed(client.socket);
  const resumed = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${token}`);
  t.after(() => resumed.close());
  await resumed.open;
  const reconnected = await resumed.rpc('reconnect', { channel: 'ahp-root://', clientId, lastSeenServerSeq: initialized.serverSeq, subscriptions: ['ahp-root://'], _meta: declaring });
  assert.equal(reconnected.type, 'snapshot');
  assert.deepEqual(reconnected.snapshots.map((entry: Json) => entry.resource), ['ahp-root://']);
  const answers = { initialize: JSON.stringify(initialized), reconnect: JSON.stringify(reconnected), 'a later root snapshot': JSON.stringify((await resumed.rpc('subscribe', { channel: 'ahp-root://' })).snapshot) };
  for (const [answer, sent] of Object.entries(answers)) for (const name of unconfirmed) assert.equal(sent.includes(name), false, `${answer} does not name ${name}`);
});

test('no agent advertises model source registration or multiple working directories, and the root state lists no model sources', { timeout: testTimeout(60_000) }, async t => {
  const { client, initialized } = await attached(t);
  for (const root of [rootOf(initialized.snapshots), (await client.rpc('subscribe', { channel: 'ahp-root://' })).snapshot.state]) {
    assert.ok(root.agents.some((agent: Json) => agent.capabilities), 'an agent advertises the capabilities it does have');
    for (const agent of root.agents) for (const capability of unadvertisedCapabilities) assert.equal(agent.capabilities?.[capability], undefined, `${agent.provider} does not advertise ${capability}`);
    assert.equal('modelSources' in root, false, 'the root state has no model sources');
  }
});

test('a window that declares deferred turns at initialize gets every turn with its response, as a window that declares nothing does', { timeout: testTimeout(60_000) }, async t => {
  const { server, token, client, session, chat } = await reviewable(t);
  const plain = (await client.rpc('subscribe', { channel: chat })).snapshot.state;
  assert.ok(plain.turns.length > 0, 'the chat has a finished turn');
  const declaring = await window(t, server, token, { capabilities: { deferredTurns: {} }, initialSubscriptions: ['ahp-root://', session, chat] });
  const initial = declaring.initialized.snapshots.find((entry: Json) => entry.resource === chat).state;
  const subscribed = (await declaring.client.rpc('subscribe', { channel: chat })).snapshot.state;
  for (const state of [initial, subscribed]) {
    for (const turn of state.turns) {
      assert.equal(turn.isDeferred, undefined, `turn ${turn.id} is not deferred`);
      assert.ok(turn.responseParts.length > 0, `turn ${turn.id} carries its response`);
    }
    assert.deepEqual(state.turns, plain.turns, 'the same turns as without the declaration');
  }
});

test('a candidate\'s changeset offers no base-branch operation, and invoking list-base-branches or set-base-branch is refused and leaves the changeset as it was', { timeout: testTimeout(60_000) }, async t => {
  const { server, client, session, changeset, stored } = await reviewable(t);
  const read = async () => ({ changeset: (await client.rpc('subscribe', { channel: changeset })).snapshot.state, git: (await client.rpc('subscribe', { channel: session })).snapshot.state._meta.git });
  const before = await read();
  const offered = before.changeset.operations.map((operation: Json) => operation.id);
  assert.ok(offered.includes('accept'), 'the candidate waits for review with its own operations');
  for (const id of baseBranchOperations) assert.equal(offered.includes(id), false, `the changeset does not offer ${id}`);
  assert.equal(before.git.baseBranchName, 'main');
  assert.equal(JSON.stringify(before).includes('baseBranchRef'), false, 'no base branch ref is published');
  const refused = (id: string) => (error: any) => error.code === -32602 && error.message === `This changeset offers no operation ${JSON.stringify(id)}`;
  await assert.rejects(client.rpc('invokeChangesetOperation', { channel: changeset, operationId: 'list-base-branches' }), refused('list-base-branches'));
  await assert.rejects(client.rpc('invokeChangesetOperation', { channel: changeset, operationId: 'set-base-branch', _meta: { 'vscode.baseBranchRef': 'refs/remotes/origin/release' } }), refused('set-base-branch'));
  assert.deepEqual(await read(), before, 'the changeset and the session\'s branch facts are as they were');
  assert.equal(stored().review, undefined, 'nothing was reviewed');
  assert.deepEqual(server.app.store.events(stored().id).filter(event => event.type === 'choice.offered'), [], 'no review question opened');
});

test('root/modelSourceRegisterRequested is refused as an unsupported action, and its registration is neither stored nor logged nor listed in the root state', { timeout: testTimeout(60_000) }, async t => {
  const { server, token, client, dispatch } = await attached(t);
  const logged = capturedLogs(t);
  const marker = randomUUID();
  const registration = { type: 'root/modelSourceRegisterRequested', modelSourceId: `source-${marker}`, provider: 'unfold', displayName: `Router ${marker}`, registration: { format: 'openaiCompatible', definition: { endpoint: `https://models.example.test/${marker}/v1`, wireApi: 'chatCompletions', models: [{ id: `vendor/model-${marker}` }], headers: { 'x-title': `title-${marker}` } } }, retention: 'host' };
  const refused = await dispatch('ahp-root://', registration);
  assert.equal(refused.params.rejectionReason, 'Unsupported action root/modelSourceRegisterRequested');
  assert.deepEqual(await client.rpc('ping', {}), {});
  assert.deepEqual(client.inbox.filter(message => message !== refused && JSON.stringify(message).includes(marker)), [], 'the host answers with the refusal alone and publishes no model source');
  const later = await window(t, server, token);
  const root = rootOf(later.initialized.snapshots);
  assert.equal('modelSources' in root, false, 'the root state lists no model source');
  assert.equal(JSON.stringify(root).includes(marker), false, 'a later window\'s root snapshot has nothing of the registration');
  assert.deepEqual(logged.filter(line => line.includes(marker)), [], 'no log line carries it');
  assert.equal((await everythingStored(server)).includes(marker), false, 'no table, secret or file holds it');
});

test('authenticate for a model source, carrying an ID token and an account, is refused, and none of it is stored or logged', { timeout: testTimeout(60_000) }, async t => {
  const { server, client } = await attached(t);
  const logged = capturedLogs(t);
  const sent = { token: `access-${randomUUID()}`, idToken: `eyJ${randomUUID()}.id-token`, accountId: `account-${randomUUID()}`, modelSourceId: `source-${randomUUID()}` };
  const { modelSourceId, ...credentials } = sent;
  await assert.rejects(client.rpc('authenticate', { channel: 'ahp-root://', resource: 'https://models.example.test', ...credentials, target: { kind: 'modelSource', modelSourceId } }), (error: any) => error.code === -32602 && error.message === authenticateRefusal);
  assert.deepEqual(await client.rpc('ping', {}), {}, 'the connection stays open');
  assert.equal('modelSources' in (await client.rpc('subscribe', { channel: 'ahp-root://' })).snapshot.state, false, 'no model source appears');
  const stored = await everythingStored(server);
  for (const [name, value] of Object.entries(sent)) {
    assert.deepEqual(logged.filter(line => line.includes(value)), [], `${name} is not logged`);
    assert.equal(stored.includes(value), false, `${name} is not stored`);
  }
});
