import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { application, request } from './api-support.ts';
import { connect, defaultChatOf, vscodeAgentsWindow, type Json } from './ahp-support.ts';
import { authenticateRefusal } from '../src/ahp/host.ts';
import { testTimeout } from './timeframes.ts';

async function attached(t: { after: (fn: () => unknown) => void }) {
  const server = await application();
  t.after(() => server.close());
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'VS Code 1.144' } });
  const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`);
  t.after(() => client.close());
  await client.open;
  const clientId = randomUUID();
  await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['1.0.0', '0.10.0', '0.9.0'], clientId, clientInfo: vscodeAgentsWindow, _meta: { 'vscode.ahpSessionUris': true }, initialSubscriptions: ['ahp-root://'] });
  let seq = 0;
  const dispatch = (channel: string, dispatched: Json) => {
    const clientSeq = ++seq;
    client.notify('dispatchAction', { channel, clientSeq, action: dispatched });
    return client.until(message => message.method === 'action' && message.params.origin?.clientSeq === clientSeq);
  };
  return { server, client, dispatch };
}

test('authenticate with an MCP server target is refused because the host advertises no protected resource', { timeout: testTimeout(60_000) }, async t => {
  const { client, dispatch } = await attached(t);
  const id = randomUUID();
  const session = `ahp-session:/${id}`;
  const chat = defaultChatOf(session);
  await client.rpc('createSession', { channel: session, provider: 'unfold-chat' });
  await client.rpc('subscribe', { channel: session });
  await client.rpc('subscribe', { channel: chat });
  await assert.rejects(client.rpc('authenticate', { channel: 'ahp-root://', resource: 'https://mcp.example.test', token: 'opaque', target: { kind: 'mcpServer', session, customizationId: 'mcp-1' } }), (error: Json) => error.code === -32602 && error.message === authenticateRefusal);
});

test('authenticate carrying an ID token and an account is refused, and none of the token, the ID token or the account is logged or stored', { timeout: testTimeout(60_000) }, async t => {
  const { server, client } = await attached(t);
  const secrets = { token: `access-${randomUUID()}`, idToken: `eyJ${randomUUID()}.id-token`, accountId: `account-${randomUUID()}` };
  const logged: string[] = [];
  for (const method of ['log', 'info', 'warn', 'error'] as const) t.mock.method(console, method, (...line: unknown[]) => { logged.push(line.map(String).join(' ')); });
  for (const resource of ['https://mcp.example.test', 'https://unfold.example.test']) {
    await assert.rejects(client.rpc('authenticate', { channel: 'ahp-root://', resource, ...secrets }), (error: Json) => error.code === -32602 && error.message === authenticateRefusal, `${resource} was never advertised`);
  }
  assert.deepEqual(await client.rpc('ping', {}), {}, 'the connection stays open');
  t.mock.restoreAll();
  const stored = await Promise.all((await readdir(server.config.dataDir, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => readFile(join(entry.parentPath, entry.name))));
  for (const [name, value] of Object.entries(secrets)) {
    assert.ok(!logged.some(line => line.includes(value)), `${name} is not logged`);
    assert.ok(!stored.some(content => content.includes(value)), `${name} is not stored`);
  }
});
