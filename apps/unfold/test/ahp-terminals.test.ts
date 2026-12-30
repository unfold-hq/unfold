import test from 'node:test';
import assert from 'node:assert/strict';
import { action, connect, type Json } from './ahp-support.ts';
import { application, request } from './api-support.ts';
import { clientTerminalNotice, noClientShell, parseTerminalChannel, terminalChannel } from '../src/ahp/terminals.ts';

test('terminal channels name the session and the command', () => {
  assert.equal(terminalChannel('abc', '42'), 'ahp-terminal:/abc/42');
  assert.deepEqual(parseTerminalChannel('ahp-terminal:/abc/42'), { sessionId: 'abc', commandId: '42' });
  for (const uri of ['ahp-terminal:/abc', 'ahp-terminal:/abc/x', 'agenthost-terminal:/abc/42', 'ahp-terminal:/a b/1']) assert.equal(parseTerminalChannel(uri), undefined, uri);
});

test('the terminal VS Code opens for itself is accepted, starts no shell and belongs to its connection alone', async t => {
  const server = await application();
  t.after(() => server.close());
  const attach = async (clientId: string) => {
    const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: clientId } });
    const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`);
    t.after(() => client.close());
    await client.open;
    await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['1.0.0'], clientId, initialSubscriptions: ['ahp-root://'] });
    return client;
  };
  const [own, other] = [await attach('own'), await attach('other')];
  const claim = { kind: 'client', clientId: 'own' };
  let clientSeq = 0;
  for (const channel of ['agenthost-terminal:/0d5c7f4e-1b2a-4c3d-9e8f-a1b2c3d4e5f6', 'ahp-terminal:/7b1e9a52-3c4d-4e5f-8a6b-c7d8e9f0a1b2']) {
    assert.deepEqual(await own.rpc('createTerminal', { channel, claim, cwd: 'file:///home/own', cols: 80, rows: 24 }), {}, `${channel} is not shown as a launch failure`);
    const state = (await own.rpc('subscribe', { channel })).snapshot.state;
    assert.deepEqual(state.content, [{ type: 'unclassified', value: clientTerminalNotice }]);
    assert.equal(state.lifecycle.status, 'running');
    assert.equal(state.claim.kind, 'client');
    const input = ++clientSeq;
    own.notify('dispatchAction', { channel, clientSeq: input, action: { type: 'terminal/input', data: 'ls\r' } });
    assert.equal((await own.until(message => message.params?.origin?.clientSeq === input)).params.rejectionReason, noClientShell);
    await assert.rejects(other.rpc('subscribe', { channel }), 'another connection cannot read it');
    assert.deepEqual(await own.rpc('disposeTerminal', { channel }), {});
    await assert.rejects(own.rpc('subscribe', { channel }), 'a disposed terminal is gone');
  }
  for (const channel of ['ahp-terminal:/wi-202/abc', 'ahp-terminal:/unknown-session/7', 'ahp-terminal://authority/7b1e9a52']) await assert.rejects(own.rpc('createTerminal', { channel, claim }), (error: Json) => [-32602, -32009].includes(error.code), `${channel} stays closed to a client`);
  assert.equal(own.inbox.some(message => action(message, 'agenthost-terminal:/0d5c7f4e-1b2a-4c3d-9e8f-a1b2c3d4e5f6', 'terminal/input') && !message.params.rejectionReason), false, 'no input is ever echoed as accepted');
});
