import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { application, request } from './api-support.ts';
import { action, closed, connect, defaultChatOf, type Json } from './ahp-support.ts';
import { authenticateRefusal, repositoriesDirectory } from '../src/ahp/host.ts';
import { testTimeout } from './timeframes.ts';

type Server = Awaited<ReturnType<typeof application>>;

const vscode1150Offer = ['1.0.0', '0.10.0', '0.9.0'];
const vscodeEditorWindow = { name: 'vscode-editor-window', title: 'VS Code' };
const config = { repository: 'order-service', team: 'delivery', budgetUsd: 1 };
const unconfirmed = ['vscode.recentFolders', 'vscode.pluginManagement', 'vscode.customizationCatalogManagement', 'vscode.sandboxRequirements', 'vscode.agentHost.restart', 'vscode.askDecisions'];
const unsupportedRegistration = 'Unsupported action root/modelSourceRegisterRequested';
const unsupportedRemoval = 'Unsupported action root/modelSourceRemoved';

function vscode1150Meta(): Json {
  return {
    'vscode.telemetryLevel': 'all',
    'vscode.clientConnectionKind': 'direct_websocket',
    'vscode.clientMachineId': randomUUID(),
    'vscode.clientDevDeviceId': randomUUID(),
    'vscode.ahpSessionUris': true,
    'vscode.ahpChatUris': true,
    'vscode.recentFolders': true,
  };
}

async function window(t: TestContext, server: Server, token: string, declared: Json = {}) {
  const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${token}`);
  t.after(() => client.close());
  await client.open;
  const clientId = randomUUID();
  const initialized = await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: vscode1150Offer, clientId, clientInfo: vscodeEditorWindow, _meta: vscode1150Meta(), initialSubscriptions: ['ahp-root://'], ...declared });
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
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'VS Code 1.150' } });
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

async function provisional(client: Awaited<ReturnType<typeof window>>['client'], title = 'VS Code 1.150'): Promise<string> {
  const session = `ahp-session:/${randomUUID()}`;
  await client.rpc('createSession', { channel: session, provider: 'unfold', config: { ...config, title } });
  return session;
}

async function refusedOnTheRootWithNothingPublishedStoredOrLogged(t: TestContext, dispatched: Json, rejectionReason: string, markers: string[]) {
  const { server, token, client, dispatch } = await attached(t);
  const other = await window(t, server, token);
  server.app.store.addUser({ id: 'bob-model-source', name: 'bob-model-source', role: 'operator', passwordHash: 'unused' });
  const bob = await window(t, server, server.app.agentHost.issueToken({ id: 'bob-model-source', name: 'bob-model-source', role: 'operator' }));
  const logged = capturedLogs(t);
  const carries = (sent: unknown) => markers.some(marker => JSON.stringify(sent).includes(marker));
  const refused = await dispatch('ahp-root://', dispatched);
  assert.equal(refused.params.rejectionReason, rejectionReason);
  for (const reached of [client, other.client, bob.client]) assert.deepEqual(await reached.rpc('ping', {}), {});
  assert.deepEqual(client.inbox.filter(message => message !== refused && carries(message)), [], 'the host answers the sender with the refusal alone');
  assert.deepEqual(other.client.inbox.filter(message => carries(message) && message.params.rejectionReason !== rejectionReason), [], 'another window of the same person sees nothing of it but the refusal');
  assert.deepEqual(bob.client.inbox.filter(carries), [], 'another person receives nothing of it');
  for (const reached of [client, other.client, bob.client]) assert.equal(JSON.stringify(reached.inbox).includes('root/modelSourceSet'), false, 'no root/modelSourceSet is sent to anyone');
  const later = await window(t, server, token);
  const root = rootOf(later.initialized.snapshots);
  assert.equal('modelSources' in root, false, 'the root state lists no model source');
  assert.equal(carries(root), false, 'a later window\'s root snapshot has nothing of it');
  assert.deepEqual(logged.filter(carries), [], 'no log line carries it');
  const stored = await everythingStored(server);
  for (const marker of markers) assert.equal(stored.includes(marker), false, `no table, secret or file holds ${marker}`);
}

test('an initialize and a reconnect with the _meta of VS Code 1.150, which declares recent folders over a direct WebSocket, succeed, and neither answer nor a later root snapshot confirms recent folders or advertises plugin management, customization catalog management, sandbox requirements, an agent host restart or ask decisions, and no root state has a config or model sources', { timeout: testTimeout(60_000) }, async t => {
  const { server, token } = await host(t);
  const declared = vscode1150Meta();
  const { client, clientId, initialized } = await window(t, server, token, { _meta: declared });
  assert.equal(initialized.protocolVersion, '1.0.0');
  assert.equal(initialized._meta['vscode.ahpSessionUris'], true, 'the host still confirms what it does serve');
  client.close();
  await closed(client.socket);
  const resumed = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${token}`);
  t.after(() => resumed.close());
  await resumed.open;
  const reconnected = await resumed.rpc('reconnect', { channel: 'ahp-root://', clientId, lastSeenServerSeq: initialized.serverSeq, subscriptions: ['ahp-root://'], _meta: declared });
  assert.equal(reconnected.type, 'snapshot');
  assert.deepEqual(reconnected.snapshots.map((entry: Json) => entry.resource), ['ahp-root://']);
  const later = (await resumed.rpc('subscribe', { channel: 'ahp-root://' })).snapshot;
  const answers = { initialize: JSON.stringify(initialized), reconnect: JSON.stringify(reconnected), 'a later root snapshot': JSON.stringify(later) };
  for (const [answer, sent] of Object.entries(answers)) for (const name of unconfirmed) assert.equal(sent.includes(name), false, `${answer} does not name ${name}`);
  const roots = { initialize: rootOf(initialized.snapshots), reconnect: rootOf(reconnected.snapshots), 'a later root snapshot': later.state };
  for (const [answer, root] of Object.entries(roots)) {
    assert.ok(root.agents.length > 0, `the root state of ${answer} lists the host's agents`);
    assert.equal('config' in root, false, `the root state of ${answer} has no config`);
    assert.equal('modelSources' in root, false, `the root state of ${answer} has no model sources`);
  }
});

test('the seven root/configChanged VS Code 1.150 dispatches directly after initialize, each with client sequence 0, all come back to the sending window only, and their decision model, approval instructions and trusted folder are neither stored nor logged', { timeout: testTimeout(60_000) }, async t => {
  const { server, token } = await host(t);
  const other = await window(t, server, token);
  const logged = capturedLogs(t);
  const traces = { 'the decision model': randomUUID(), 'the approval instructions': randomUUID(), 'the trusted folder': randomUUID() };
  const handshake: Json[] = [
    { gitTurnCheckpoints: false, workPresentation: false, automationsRunInBackground: false, mcpToolRoutingEnabled: true, 'modelRouter.enabled': false, 'modelRouter.decisionModel': `decision-model-${traces['the decision model']}`, assistedApprovalInstructions: `Approve nothing that leaves the workspace ${traces['the approval instructions']}` },
    { dynamicAutoTiers: true },
    { telemetryLevel: 'all' },
    { terminalAutoApproveEnabled: true },
    { autoApprovePolicyRestricted: false },
    { workspaceTrust: { enabled: true, trustedUris: [`file:///${traces['the trusted folder']}/repositories/order-service`] } },
    { disableRepoInfoTelemetry: false },
  ];
  const { client, clientId } = await window(t, server, token);
  for (const mirrored of handshake) client.notify('dispatchAction', { channel: 'ahp-root://', clientSeq: 0, action: { type: 'root/configChanged', config: mirrored } });
  for (const mirrored of handshake) {
    const echoed = await client.until(message => action(message, 'ahp-root://', 'root/configChanged') && isDeepStrictEqual(message.params.action.config, mirrored));
    assert.equal(echoed.params.rejectionReason, undefined, echoed.params.rejectionReason);
    assert.deepEqual(echoed.params.action, { type: 'root/configChanged', config: mirrored }, 'the sender gets its own settings back');
    assert.deepEqual(echoed.params.origin, { clientId, clientSeq: 0 });
  }
  assert.deepEqual(await client.rpc('ping', {}), {});
  assert.equal(client.inbox.filter(message => action(message, 'ahp-root://', 'root/configChanged')).length, 7, 'the sender gets seven envelopes, one for each');
  assert.deepEqual(await other.client.rpc('ping', {}), {});
  assert.equal(other.client.inbox.some(message => action(message, 'ahp-root://', 'root/configChanged')), false, 'another window of the same person never receives them');
  const later = await window(t, server, token);
  const root = rootOf(later.initialized.snapshots);
  assert.equal('config' in root, false, 'a window that connects afterwards has no config in its root state');
  for (const [name, marker] of Object.entries(traces)) assert.equal(JSON.stringify(root).includes(marker), false, `a later window's root snapshot has nothing of ${name}`);
  for (const [name, marker] of Object.entries(traces)) assert.deepEqual(logged.filter(line => line.includes(marker)), [], `no log line carries ${name}`);
  const stored = await everythingStored(server);
  for (const [name, marker] of Object.entries(traces)) assert.equal(stored.includes(marker), false, `no table, secret or file holds ${name}`);
});

test('the setClientManagedSettingsPermissions notification VS Code 1.150 sends is answered with nothing, and a ping after it is still answered', { timeout: testTimeout(60_000) }, async t => {
  const { client } = await attached(t);
  const received = client.inbox.length;
  client.notify('setClientManagedSettingsPermissions', { permissions: {} });
  assert.deepEqual(await client.rpc('ping', {}), {}, 'the connection stays open');
  assert.deepEqual(client.inbox.slice(received), [], 'the host sends nothing in return');
});

test('the plugin, plugin marketplace, customization catalog, MCP server configuration, sandbox requirements, agent host restart and ask-decisions requests of VS Code 1.150 are refused as unknown methods and change nothing', { timeout: testTimeout(60_000) }, async t => {
  const { client } = await attached(t);
  const session = await provisional(client, 'Stays as it is');
  const chat = defaultChatOf(session);
  const read = async () => ({ listed: (await client.rpc('listSessions', {})).items, session: (await client.rpc('subscribe', { channel: session })).snapshot.state, chat: (await client.rpc('subscribe', { channel: chat })).snapshot.state });
  const before = await read();
  const folder = `${repositoriesDirectory}/order-service`;
  const marketplace = 'https://plugins.example.test/marketplace.json';
  const unanswered: Array<[string, Json]> = [
    ['vscode/installPlugin', { provider: 'unfold', marketplace, plugin: 'order-tools' }],
    ['vscode/listPluginInstallations', { provider: 'unfold' }],
    ['vscode/uninstallPlugin', { provider: 'unfold', plugin: 'order-tools' }],
    ['vscode/setPluginEnabled', { provider: 'unfold', plugin: 'order-tools', enabled: false }],
    ['vscode/listPluginMarketplaces', { provider: 'unfold' }],
    ['vscode/addPluginMarketplace', { provider: 'unfold', marketplace }],
    ['vscode/browsePluginMarketplace', { provider: 'unfold', marketplace }],
    ['vscode/removePluginMarketplace', { provider: 'unfold', marketplace }],
    ['vscode/refreshPluginMarketplaces', { provider: 'unfold' }],
    ['vscode/searchCustomizationMarketplace', { provider: 'unfold', query: 'rounding' }],
    ['vscode/listCustomizationInstallations', { provider: 'unfold' }],
    ['vscode/prepareCustomizationInstallation', { provider: 'unfold', customization: 'order-tools' }],
    ['vscode/applyCustomizationInstallation', { provider: 'unfold', installation: randomUUID() }],
    ['vscode/recoverCustomizationInstallations', { provider: 'unfold' }],
    ['vscode/addMcpServerConfiguration', { provider: 'unfold', name: 'order-tools', configuration: { type: 'http', url: 'https://mcp.example.test/mcp' } }],
    ['vscode/checkSandboxRequirements', { provider: 'unfold' }],
    ['vscode/verifySandboxRequirements', { provider: 'unfold', workingDirectory: folder }],
    ['vscode/restartAgentHost', { provider: 'unfold' }],
    ['vscode/askDecisions', { channel: chat, questions: [{ id: randomUUID(), question: 'Keep the helper signature?', options: ['Yes', 'No'] }] }],
  ];
  for (const [method, params] of unanswered) await assert.rejects(client.rpc(method, params), (error: any) => error.code === -32601 && error.message === `Method not found: ${method}`, method);
  assert.deepEqual(await read(), before, 'the session, its chat and the session list are as they were');
});

test('a provider group VS Code 1.150 registers as a model source with root/modelSourceRegisterRequested is refused as an unsupported action, no root/modelSourceSet reaches anyone, and its models are neither stored nor logged nor listed in the root state', { timeout: testTimeout(60_000) }, async t => {
  const group = `group-${randomUUID()}`;
  const model = randomUUID();
  const registration = { format: 'code.visualstudio.com/byok-endpoints@1', definition: { models: [{ id: `model-${model}`, name: `Model ${model}`, endpoint: { type: 'openai', wireApi: 'completions', baseUrl: 'https://api.openai.com/v1' }, toolCalling: true, aliases: [`openai/${group}/model-${model}`] }], requiresCredential: true } };
  await refusedOnTheRootWithNothingPublishedStoredOrLogged(t, { type: 'root/modelSourceRegisterRequested', modelSourceId: `vscode.byok/unfold/openai/${group}`, provider: 'unfold', displayName: group, registration, retention: 'contributingClient' }, unsupportedRegistration, [group, model]);
});

test('a model router VS Code 1.150 registers as a model source is refused as an unsupported action, no root/modelSourceSet reaches anyone, and its file name and router text are neither stored nor logged nor listed in the root state', { timeout: testTimeout(60_000) }, async t => {
  const name = `router-${randomUUID()}`;
  const text = randomUUID();
  const registration = { format: 'code.visualstudio.com/model-router@1', definition: { fileName: `${name}.model-router.yaml`, content: `decisionModel: decision-${text}\nroutes:\n  - when: the turn reviews a diff\n    model: review-${text}\n` } };
  await refusedOnTheRootWithNothingPublishedStoredOrLogged(t, { type: 'root/modelSourceRegisterRequested', modelSourceId: `vscode.model-router/unfold/${name}`, provider: 'unfold', displayName: name, registration, retention: 'contributingClient' }, unsupportedRegistration, [name, text]);
});

test('root/modelSourceRemoved for a provider group is refused as an unsupported action, and nothing of the model source is published, stored or logged', { timeout: testTimeout(60_000) }, async t => {
  const group = `group-${randomUUID()}`;
  await refusedOnTheRootWithNothingPublishedStoredOrLogged(t, { type: 'root/modelSourceRemoved', modelSourceId: `vscode.byok/unfold/openai/${group}` }, unsupportedRemoval, [group]);
});

test('authenticate with a key and an account id for a model source, as VS Code 1.150 sends them for a provider group, is refused, the connection stays open, and none of it is stored or logged', { timeout: testTimeout(60_000) }, async t => {
  const { server, client } = await attached(t);
  const logged = capturedLogs(t);
  const sent = { token: `sk-${randomUUID()}`, accountId: randomBytes(16).toString('hex'), modelSourceId: `vscode.byok/unfold/openai/group-${randomUUID()}` };
  await assert.rejects(client.rpc('authenticate', { channel: 'ahp-root://', resource: 'https://api.openai.com/v1', token: sent.token, expiresIn: 3000, accountId: sent.accountId, target: { kind: 'modelSource', modelSourceId: sent.modelSourceId } }), (error: any) => error.code === -32602 && error.message === authenticateRefusal);
  assert.deepEqual(await client.rpc('ping', {}), {}, 'the connection stays open');
  assert.equal('modelSources' in (await client.rpc('subscribe', { channel: 'ahp-root://' })).snapshot.state, false, 'no model source appears');
  const stored = await everythingStored(server);
  for (const [name, value] of Object.entries(sent)) {
    assert.deepEqual(logged.filter(line => line.includes(value)), [], `${name} is not logged`);
    assert.equal(stored.includes(value), false, `${name} is not stored`);
  }
});

test('no agent advertises model source registration to VS Code 1.150, in the root state of its initialize or of a later subscribe', { timeout: testTimeout(60_000) }, async t => {
  const { client, initialized } = await attached(t);
  const roots = { initialize: rootOf(initialized.snapshots), 'a later subscribe': (await client.rpc('subscribe', { channel: 'ahp-root://' })).snapshot.state };
  for (const [answer, root] of Object.entries(roots)) {
    assert.ok(root.agents.some((agent: Json) => agent.capabilities), `an agent advertises the capabilities it does have in the root state of ${answer}`);
    for (const agent of root.agents) assert.equal(agent.capabilities?.modelSourceRegistration, undefined, `${agent.provider} does not advertise model source registration in the root state of ${answer}`);
  }
});
