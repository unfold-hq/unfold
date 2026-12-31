import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { application, login, request } from './api-support.ts';
import { chatChannel, parseChannel } from '../src/ahp/host.ts';
import { settle, testTimeout, waitFor } from './timeframes.ts';
import { action, closed, connect, defaultChatOf, vscodeAgentsWindow, type Json } from './ahp-support.ts';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

test('agent host tokens expire without use, renew when used and are rejected afterwards', async t => {
  const server = await application('live');
  t.after(() => server.close());
  const auth = await login(server.url);
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: auth.cookie, body: { label: 'lifetime' } });
  assert.equal(issued.status, 201, issued.text);
  const address = `${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`;
  const key = `ahp-token:${sha256(issued.body.token)}`;
  const store = server.app.store;
  const lifetimeMs = server.config.auth.sessionHours * 3_600_000;
  const first = store.getSecret<{ expiresAt: string }>(key)!;
  assert.ok(Math.abs(Date.parse(first.expiresAt) - (Date.now() + lifetimeMs)) < 10_000, 'a new token carries a bounded lifetime');

  store.setSecret(key, { ...first, expiresAt: new Date(Date.now() + 120_000).toISOString() });
  const used = connect(address);
  t.after(() => used.close());
  await used.open;
  assert.deepEqual(await used.rpc('ping', { channel: 'ahp-root://' }), {});
  const renewed = store.getSecret<{ expiresAt: string }>(key)!;
  assert.ok(Date.parse(renewed.expiresAt) > Date.now() + lifetimeMs - 10_000, 'use renews the lifetime');

  store.setSecret(key, { ...renewed, expiresAt: new Date(Date.now() - 1000).toISOString() });
  const ending = closed(used.socket);
  used.notify('ping', { channel: 'ahp-root://' });
  assert.equal(await ending, 1008, 'an expired token closes its open connection on next use');
  assert.equal(store.getSecret(key), undefined, 'an expired token is revoked');
  await assert.rejects(connect(address).open);
});

test('signing out or the end of the issuing sign-in revokes agent host tokens and closes their connections', async t => {
  const server = await application('live');
  t.after(() => server.close());
  const store = server.app.store;
  const address = (token: string) => `${server.url.replace(/^http/, 'ws')}/?tkn=${token}`;

  const signedOut = await login(server.url);
  const other = await login(server.url);
  const revokedToken = (await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: signedOut.cookie, body: {} })).body.token;
  const keptToken = (await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: other.cookie, body: {} })).body.token;
  const attached = connect(address(revokedToken));
  t.after(() => attached.close());
  await attached.open;
  const ending = closed(attached.socket);
  assert.equal((await request(server.url, '/api/logout', { method: 'POST', cookie: signedOut.cookie })).status, 200);
  assert.equal(await ending, 1008, 'signing out closes the connection immediately');
  assert.equal(store.getSecret(`ahp-token:${sha256(revokedToken)}`), undefined);
  await assert.rejects(connect(address(revokedToken)).open);
  const kept = connect(address(keptToken));
  t.after(() => kept.close());
  await kept.open;
  assert.deepEqual(await kept.rpc('ping', { channel: 'ahp-root://' }), {}, 'another sign-in keeps its own tokens');

  const signIn = sha256(other.cookie.slice(other.cookie.indexOf('=') + 1));
  const record = store.getLogin(signIn)!;
  store.deleteLogin(signIn);
  store.createLogin(signIn, record.userId, new Date(Date.now() - 1000).toISOString());
  const expiring = closed(kept.socket);
  kept.notify('ping', { channel: 'ahp-root://' });
  assert.equal(await expiring, 1008, 'a token ends with the sign-in session that issued it');
  assert.equal(store.getSecret(`ahp-token:${sha256(keptToken)}`), undefined);
  await assert.rejects(connect(address(keptToken)).open);
});

test('an owner revokes one agent host token by its identifier, which closes its connections and leaves the others', async t => {
  const server = await application('live');
  t.after(() => server.close());
  const { hashPassword } = await import('../src/auth.ts');
  server.app.store.addUser({ id: 'mallory-ahp', name: 'mallory-ahp', role: 'operator', passwordHash: await hashPassword('operator-password-314159') });
  const owner = await login(server.url);
  const other = await login(server.url, 'mallory-ahp', 'operator-password-314159');
  const address = (token: string) => `${server.url.replace(/^http/, 'ws')}/?tkn=${token}`;
  const revoked = (await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: owner.cookie, body: { label: 'replaced' } })).body;
  const kept = (await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: owner.cookie, body: { label: 'kept' } })).body;
  assert.equal(revoked.id, sha256(revoked.token), 'the identifier is the digest the workbench stores, so an editor can derive it from its token');
  const attached = connect(address(revoked.token));
  t.after(() => attached.close());
  await attached.open;

  const path = `/api/agent-host/tokens/${revoked.id}`;
  assert.equal((await request(server.url, path, { method: 'DELETE', cookie: owner.cookie, csrf: false })).status, 403, 'the mutation header is required, as for minting');
  assert.equal((await request(server.url, path, { method: 'DELETE', cookie: other.cookie })).status, 404, 'another person cannot revoke or probe the token');
  assert.equal((await request(server.url, '/api/agent-host/tokens/not-an-identifier', { method: 'DELETE', cookie: owner.cookie })).status, 404);
  const ending = closed(attached.socket);
  const deleted = await request(server.url, path, { method: 'DELETE', cookie: owner.cookie });
  assert.equal(deleted.status, 200, deleted.text);
  assert.deepEqual(deleted.body, { revoked: true });
  assert.equal(await ending, 1008, 'the open connection closes at once');
  assert.equal(server.app.store.getSecret(`ahp-token:${revoked.id}`), undefined);
  await assert.rejects(connect(address(revoked.token)).open);
  assert.equal((await request(server.url, path, { method: 'DELETE', cookie: owner.cookie })).status, 404, 'a revoked token is gone');

  const still = connect(address(kept.token));
  t.after(() => still.close());
  await still.open;
  assert.deepEqual(await still.rpc('ping', { channel: 'ahp-root://' }), {}, 'the person\'s other tokens keep working');
});

test('GET /api/agent-host lists only the caller\'s own initialized clients, with what each said about itself', async t => {
  const server = await application('live');
  t.after(() => server.close());
  const { hashPassword } = await import('../src/auth.ts');
  server.app.store.addUser({ id: 'peer-ahp', name: 'peer-ahp', role: 'operator', passwordHash: await hashPassword('operator-password-314159') });
  const owner = await login(server.url);
  const peer = await login(server.url, 'peer-ahp', 'operator-password-314159');
  const address = (token: string) => `${server.url.replace(/^http/, 'ws')}/?tkn=${token}`;
  const mine = (await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: owner.cookie, body: {} })).body;
  const theirs = (await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: peer.cookie, body: {} })).body;
  assert.deepEqual((await request(server.url, '/api/agent-host', { cookie: owner.cookie })).body.attached, []);

  const pending = connect(address(mine.token));
  t.after(() => pending.close());
  await pending.open;
  const window = connect(address(mine.token));
  t.after(() => window.close());
  await window.open;
  await window.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'owner-window', clientInfo: { ...vscodeAgentsWindow, version: '1.141.0' }, initialSubscriptions: [] });
  const other = connect(address(theirs.token));
  t.after(() => other.close());
  await other.open;
  await other.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'peer-window', clientInfo: { name: 'peer-secret-client', version: '9' }, initialSubscriptions: [] });

  const view = (await request(server.url, '/api/agent-host', { cookie: owner.cookie })).body;
  assert.equal(view.clients, 1, 'the count is the caller\'s own, not the workbench\'s');
  assert.equal(view.attached.length, 1, 'a connection that has not initialized is not attached yet');
  const [attached] = view.attached;
  assert.equal(attached.name, 'vscode-agents-window');
  assert.equal(attached.version, '1.141.0');
  assert.equal(attached.protocolVersion, '0.9.0', 'the version this connection negotiated');
  assert.equal(attached.tokenId, mine.id, 'the editor can tell its own token from another device\'s');
  assert.ok(Math.abs(Date.parse(attached.connectedAt) - Date.now()) < 60_000);
  assert.ok(!JSON.stringify(view).includes('peer-secret-client') && !JSON.stringify(view).includes(theirs.id), 'another person\'s clients never appear');
  assert.equal((await request(server.url, '/api/agent-host', { cookie: peer.cookie })).body.attached[0].name, 'peer-secret-client');

  const gone = closed(window.socket);
  window.close();
  await gone;
  await waitFor(async () => (await request(server.url, '/api/agent-host', { cookie: owner.cookie })).body.attached, attached => attached.length === 0, { reason: 'a closed window is no longer attached', withinMs: 10_000 });
});

test('the agent host keeps each user to their own sessions, summaries and rejections', { timeout: testTimeout(60_000) }, async t => {
  const server = await application('live');
  t.after(() => server.close());
  const { hashPassword } = await import('../src/auth.ts');
  for (const name of ['alice-ahp', 'bob-ahp']) server.app.store.addUser({ id: name, name, role: 'operator', passwordHash: await hashPassword('operator-password-314159') });
  const address = server.url.replace(/^http/, 'ws');
  const attach = async (name: string) => {
    const auth = await login(server.url, name, 'operator-password-314159');
    assert.ok(auth.cookie, `${name} signs in`);
    const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: auth.cookie, body: { label: name } });
    assert.equal(issued.status, 201, issued.text);
    const client = connect(`${address}/?tkn=${issued.body.token}`);
    t.after(() => client.close());
    await client.open;
    await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: name, clientInfo: vscodeAgentsWindow, initialSubscriptions: ['ahp-root://'] });
    return client;
  };
  const alice = await attach('alice-ahp');
  const bob = await attach('bob-ahp');

  const sessionUri = `unfold-chat:/${randomUUID()}`;
  await alice.rpc('createSession', { channel: sessionUri, provider: 'unfold-chat' });
  await alice.until(message => message.method === 'root/sessionAdded' && message.params.summary.resource === sessionUri);
  await assert.rejects(bob.rpc('subscribe', { channel: sessionUri }), (error: any) => error.code === -32001, 'another user cannot subscribe to a pending session');
  await assert.rejects(bob.rpc('disposeSession', { channel: sessionUri }), (error: any) => error.code === -32001, 'another user cannot dispose a pending session');

  const aliceElsewhere = await attach('alice-ahp');
  await aliceElsewhere.rpc('subscribe', { channel: sessionUri });
  alice.notify('dispatchAction', { channel: 'ahp-root://', clientSeq: 7, action: { type: 'root/configChanged', config: { trustedUris: ['file:///home/alice/alice-only'] } } });
  const configured = await alice.until(message => message.method === 'action' && message.params.origin?.clientId === 'alice-ahp' && message.params.origin?.clientSeq === 7);
  assert.equal(configured.params.rejectionReason, undefined, 'the sender\'s root configuration is accepted and echoed back to it');
  alice.notify('dispatchAction', { channel: sessionUri, clientSeq: 8, action: { type: 'session/notAnAction', title: 'Alice private work, renamed' } });
  const rejected = await alice.until(message => message.method === 'action' && message.params.origin?.clientSeq === 8);
  assert.ok(rejected.params.rejectionReason, 'the sender is told its action was rejected');
  await aliceElsewhere.until(message => message.method === 'action' && message.params.origin?.clientSeq === 8);
  assert.ok(!aliceElsewhere.inbox.some(message => JSON.stringify(message).includes('alice-only')), 'root configuration never reaches another client, even the same person\'s');

  await alice.rpc('disposeSession', { channel: sessionUri });
  await alice.until(message => message.method === 'root/sessionRemoved' && message.params.session === sessionUri);
  await settle(500);
  const leaked = bob.inbox.filter(message => JSON.stringify(message).includes(sessionUri) || JSON.stringify(message).includes('alice-only') || JSON.stringify(message).includes('Alice private work'));
  assert.deepEqual(leaked, [], 'nothing about Alice reaches Bob');
  assert.deepEqual((await bob.rpc('listSessions', { channel: 'ahp-root://' })).items, []);
});

test('channels parse in the VS Code spelling and in the earlier ahp- spelling', () => {
  const id = 'abc-123';
  assert.deepEqual(parseChannel(`unfold:/${id}`), { kind: 'session', id });
  assert.deepEqual(parseChannel(`ahp-session:/${id}`), { kind: 'session', id });
  assert.deepEqual(parseChannel(chatChannel(id)), { kind: 'chat', id });
  assert.deepEqual(parseChannel(`ahp-chat://default/${Buffer.from(`ahp-session:/${id}`).toString('base64url')}`), { kind: 'chat', id });
  assert.deepEqual(parseChannel(`ahp-chat:/${id}`), { kind: 'chat', id });
  assert.equal(parseChannel(`ahp-chat://default/${Buffer.from('ahp-root://').toString('base64url')}`), undefined);
  assert.equal(parseChannel(`copilot:/${id}`), undefined);
  assert.equal(parseChannel('ahp-root://'), undefined);
});

test('a client that is not VS Code keeps the ahp-session spelling it created a session with, across the first turn and a restart', { timeout: testTimeout(60_000) }, async t => {
  const server = await application();
  t.after(() => server.close());
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'legacy' } });
  const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`);
  t.after(() => client.close());
  await client.open;
  await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'legacy', initialSubscriptions: ['ahp-root://'] });
  const id = randomUUID();
  await client.rpc('createSession', { channel: `ahp-session:/${id}`, provider: 'unfold-chat' });
  await client.until(message => action(message, `ahp-session:/${id}`, 'session/ready'));
  await client.until(message => message.method === 'root/sessionAdded' && message.params.summary.resource === `ahp-session:/${id}`);
  await client.rpc('subscribe', { channel: `ahp-chat:/${id}` });
  client.notify('dispatchAction', { channel: `ahp-chat:/${id}`, clientSeq: 1, action: { type: 'chat/turnStarted', turnId: 'legacy-turn', startedAt: new Date().toISOString(), message: { text: 'Reproduce the rounding regression and fix it with the tests intact.', origin: { kind: 'user' } } } });
  await client.until(message => action(message, `ahp-chat:/${id}`, 'chat/turnComplete'));
  const listed = await client.rpc('listSessions', { channel: 'ahp-root://' });
  assert.ok(listed.items.some((item: Json) => item.resource === `ahp-session:/${id}`), 'the client-chosen URI survives the first turn');
  assert.ok(!JSON.stringify(client.inbox).includes(`unfold-chat:/${id}`), 'the provider spelling never reaches a client that is not VS Code');

  client.close();
  await server.restart();
  const reissued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'after restart' } });
  const again = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${reissued.body.token}`);
  t.after(() => again.close());
  await again.open;
  await again.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'again' });
  assert.ok((await again.rpc('listSessions', { channel: 'ahp-root://' })).items.some((item: Json) => item.resource === `ahp-session:/${id}`), 'the client-chosen URI survives a restart');
  const window = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${reissued.body.token}`);
  t.after(() => window.close());
  await window.open;
  await window.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: 'window', clientInfo: vscodeAgentsWindow });
  assert.ok((await window.rpc('listSessions', { channel: 'ahp-root://' })).items.some((item: Json) => item.resource === `unfold-chat:/${id}`), 'a VS Code 1.141 window sees it under the provider spelling');
  const chat = await again.rpc('subscribe', { channel: chatChannel(id) });
  assert.equal(chat.snapshot.state.turns.at(-1).state, 'complete');
});

test('each client sees every session in its own spelling: unfold-chat:/ for a VS Code 1.141 window, ahp-session:/ for VS Code once it declares vscode.ahpSessionUris and for any other client', { timeout: testTimeout(60_000) }, async t => {
  const server = await application();
  t.after(() => server.close());
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'spelling' } });
  const address = `${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`;
  const attach = async (clientId: string, meta?: Json, clientInfo: Json | undefined = vscodeAgentsWindow) => {
    const client = connect(address);
    t.after(() => client.close());
    await client.open;
    const result = await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId, ...(clientInfo ? { clientInfo } : {}), ...(meta ? { _meta: meta } : {}), initialSubscriptions: ['ahp-root://'] });
    return { client, result };
  };
  const { client: modern, result: modernInit } = await attach('modern', { 'vscode.ahpSessionUris': true });
  const { client: legacy, result: legacyInit } = await attach('legacy');
  const { client: plain } = await attach('plain', undefined, { name: 'agent-host-protocol-sdk', version: '1.0.0' });
  assert.equal(modernInit._meta?.['vscode.ahpSessionUris'], true, 'the host confirms the capability the client declared');
  assert.equal(modernInit._meta?.['vscode.agentHost'], undefined, 'the host never presents itself as VS Code\'s own');
  assert.equal(legacyInit._meta, undefined);

  const id = randomUUID();
  const modernUri = `ahp-session:/${id}`;
  const legacyUri = `unfold-chat:/${id}`;
  const modernChat = defaultChatOf(modernUri);
  await modern.rpc('createSession', { channel: modernUri, provider: 'unfold-chat' });
  assert.equal((await modern.until(message => message.method === 'root/sessionAdded')).params.summary.resource, modernUri);
  assert.equal((await legacy.until(message => message.method === 'root/sessionAdded')).params.summary.resource, legacyUri);
  assert.equal((await plain.until(message => message.method === 'root/sessionAdded')).params.summary.resource, modernUri, 'a client that is not VS Code gets the ahp-session spelling without declaring anything');
  const drafted = (await modern.rpc('subscribe', { channel: modernUri })).snapshot.state;
  assert.equal(drafted.resource, modernUri);
  assert.equal(drafted.defaultChat, modernChat, 'the default chat is derived from the session URI the client chose');
  assert.deepEqual(drafted.chats.map((chat: Json) => chat.resource), [modernChat]);
  assert.equal((await modern.rpc('subscribe', { channel: modernChat })).snapshot.state.resource, modernChat);

  modern.notify('dispatchAction', { channel: modernChat, clientSeq: 1, action: { type: 'chat/turnStarted', turnId: 'modern-turn', startedAt: new Date().toISOString(), message: { text: 'Reproduce the rounding regression and fix it with the tests intact.', origin: { kind: 'user' } } } });
  await modern.until(message => action(message, modernChat, 'chat/turnComplete'));
  assert.equal((await modern.until(message => message.method === 'root/sessionSummaryChanged')).params.session, modernUri);
  assert.equal((await legacy.until(message => message.method === 'root/sessionSummaryChanged')).params.session, legacyUri);
  const chatUpdates = modern.inbox.filter(message => action(message, modernUri, 'session/chatUpdated'));
  const modernRunChats = `ahp-chat://subagent/${Buffer.from(modernUri).toString('base64url')}/`;
  assert.ok(chatUpdates.some(message => message.params.action.chat === modernChat) && chatUpdates.every(message => message.params.action.chat === modernChat || message.params.action.chat.startsWith(modernRunChats)), 'the default chat and each Run\'s chat are named in the client\'s spelling');
  assert.deepEqual((await modern.rpc('listSessions', { channel: 'ahp-root://' })).items.map((item: Json) => item.resource), [modernUri]);
  assert.deepEqual((await legacy.rpc('listSessions', { channel: 'ahp-root://' })).items.map((item: Json) => item.resource), [legacyUri]);
  assert.deepEqual((await plain.rpc('listSessions', { channel: 'ahp-root://' })).items.map((item: Json) => item.resource), [modernUri]);
  const plainState = (await plain.rpc('subscribe', { channel: modernUri })).snapshot.state;
  assert.deepEqual([plainState.resource, plainState.defaultChat], [modernUri, modernChat], 'its session state names the URI it subscribed to');

  const legacyState = (await legacy.rpc('subscribe', { channel: legacyUri })).snapshot.state;
  assert.equal(legacyState.resource, legacyUri);
  assert.equal(legacyState.defaultChat, defaultChatOf(legacyUri));
  assert.equal((await legacy.rpc('subscribe', { channel: defaultChatOf(legacyUri) })).snapshot.state.turns.at(-1).state, 'complete');
  const mentions = (client: typeof modern, text: string) => client.inbox.some(message => JSON.stringify(message).includes(text));
  assert.ok(!mentions(legacy, modernUri) && !mentions(legacy, modernChat), 'the 1.141 client never sees the ahp-session spelling');
  assert.ok(!mentions(modern, legacyUri) && !mentions(modern, defaultChatOf(legacyUri)), 'the declaring client never sees the provider spelling');

  const returning = connect(address);
  t.after(() => returning.close());
  await returning.open;
  const again = await returning.rpc('reconnect', { channel: 'ahp-root://', clientId: 'modern', lastSeenServerSeq: 0, subscriptions: ['ahp-root://', modernUri], _meta: { 'vscode.ahpSessionUris': true } });
  assert.equal(again.type, 'snapshot');
  assert.equal(again.snapshots[1].state.resource, modernUri);
  assert.equal(again.snapshots[1].state.defaultChat, modernChat);
});

test('read and archived marks belong to the person who set them, survive summary updates and restarts, and reach nobody else', { timeout: testTimeout(60_000) }, async t => {
  const server = await application('live');
  t.after(() => server.close());
  const { hashPassword } = await import('../src/auth.ts');
  for (const name of ['alice-marks', 'bob-marks']) server.app.store.addUser({ id: name, name, role: 'operator', passwordHash: await hashPassword('operator-password-314159') });
  const attach = async (name: string, password: string, meta?: Json) => {
    const auth = await login(server.url, name, password);
    const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie: auth.cookie, body: { label: name } });
    const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`);
    t.after(() => client.close());
    await client.open;
    await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.9.0'], clientId: `${name}-${randomUUID()}`, clientInfo: vscodeAgentsWindow, ...(meta ? { _meta: meta } : {}), initialSubscriptions: ['ahp-root://'] });
    return client;
  };
  const alice = await attach('alice-marks', 'operator-password-314159', { 'vscode.ahpSessionUris': true });
  const aliceElsewhere = await attach('alice-marks', 'operator-password-314159');
  const bob = await attach('bob-marks', 'operator-password-314159');
  const session = { id: randomUUID() };
  await alice.rpc('createSession', { channel: `ahp-session:/${session.id}`, provider: 'unfold-chat' });
  const aliceUri = `ahp-session:/${session.id}`;
  const aliceChat = defaultChatOf(aliceUri);
  const legacyUri = `unfold-chat:/${session.id}`;
  for (const channel of [aliceUri, aliceChat]) await alice.rpc('subscribe', { channel });
  for (const channel of [legacyUri, defaultChatOf(legacyUri)]) await aliceElsewhere.rpc('subscribe', { channel });
  const read = 32;
  const archived = 64;
  const statusOf = async (client: typeof alice) => (await client.rpc('listSessions', { channel: 'ahp-root://' })).items.find((item: Json) => item.resource.endsWith(session.id)).status;

  alice.notify('dispatchAction', { channel: aliceChat, clientSeq: 1, action: { type: 'session/isReadChanged', isRead: true } });
  assert.match((await alice.until(message => message.params?.origin?.clientSeq === 1)).params.rejectionReason, /session channel/, 'a session mark belongs on the session channel');
  alice.notify('dispatchAction', { channel: aliceUri, clientSeq: 2, action: { type: 'session/isArchivedChanged', isArchived: 'yes' } });
  assert.ok((await alice.until(message => message.params?.origin?.clientSeq === 2)).params.rejectionReason);
  const marks = [
    { channel: aliceUri, action: { type: 'session/isReadChanged', isRead: true } },
    { channel: aliceUri, action: { type: 'session/isArchivedChanged', isArchived: true } },
    { channel: aliceChat, action: { type: 'chat/isReadChanged', isRead: true } },
    { channel: aliceChat, action: { type: 'chat/isArchivedChanged', isArchived: true } },
  ];
  for (const [index, mark] of marks.entries()) {
    alice.notify('dispatchAction', { channel: mark.channel, clientSeq: 10 + index, action: mark.action });
    const echoed = await alice.until(message => message.params?.origin?.clientSeq === 10 + index);
    assert.equal(echoed.params.channel, mark.channel);
    assert.deepEqual(echoed.params.action, mark.action);
    assert.equal(echoed.params.rejectionReason, undefined, `${mark.action.type} is accepted and echoed`);
  }
  const elsewhere = await aliceElsewhere.until(message => action(message, legacyUri, 'session/isArchivedChanged') && !message.params.rejectionReason);
  assert.equal(elsewhere.params.origin.clientSeq, 11, 'the same person\'s other client sees the mark in its own spelling');
  await aliceElsewhere.until(message => action(message, defaultChatOf(legacyUri), 'chat/isArchivedChanged'));
  const summaryChanges = aliceElsewhere.inbox.filter(message => message.method === 'root/sessionSummaryChanged' && message.params.session === legacyUri);
  assert.equal(summaryChanges.at(-1)?.params.changes.status & (read | archived), read | archived);
  assert.equal(await statusOf(alice) & (read | archived), read | archived);
  assert.equal((await alice.rpc('subscribe', { channel: aliceUri })).snapshot.state.status & (read | archived), read | archived);
  assert.equal((await alice.rpc('subscribe', { channel: aliceUri })).snapshot.state.chats[0].status & (read | archived), read | archived);
  assert.equal((await alice.rpc('subscribe', { channel: aliceChat })).snapshot.state.status & (read | archived), read | archived);

  alice.inbox.length = 0;
  aliceElsewhere.notify('dispatchAction', { channel: defaultChatOf(legacyUri), clientSeq: 1, action: { type: 'chat/turnStarted', turnId: randomUUID(), startedAt: new Date().toISOString(), message: { text: 'Which helper rounds an order?', origin: { kind: 'user' } } } });
  const unread = await alice.until(message => message.method === 'root/sessionSummaryChanged' && message.params.session === aliceUri);
  assert.equal(unread.params.changes.status & (read | archived), archived, 'a new turn makes the session unread, and the summary update keeps it archived');
  const chatUnread = await alice.until(message => action(message, aliceUri, 'session/chatUpdated'));
  assert.equal(chatUnread.params.action.changes.status & (read | archived), archived);
  alice.notify('dispatchAction', { channel: aliceUri, clientSeq: 20, action: { type: 'session/isReadChanged', isRead: true } });
  await alice.until(message => message.params?.origin?.clientSeq === 20);
  assert.equal(await statusOf(alice) & (read | archived), read | archived);

  await settle(200);
  const leaked = bob.inbox.filter(message => /is(Read|Archived)Changed/.test(String(message.params?.action?.type)));
  assert.deepEqual(leaked, [], 'nobody else receives the marks');
  assert.ok(!bob.inbox.some(message => JSON.stringify(message).includes(session.id)));

  await server.restart();
  const returned = await attach('alice-marks', 'operator-password-314159', { 'vscode.ahpSessionUris': true });
  assert.equal(await statusOf(returned) & (read | archived), read | archived, 'the marks survive a restart');
});

test('initialize names the host Unfold with its release version, and the demo says it is one', { timeout: testTimeout(30_000) }, async t => {
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  for (const mode of ['live', 'demo'] as const) {
    const server = await application(mode);
    t.after(() => server.close());
    const cookie = mode === 'live' ? (await login(server.url)).cookie : undefined;
    const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', cookie, body: { label: `server info ${mode}` } });
    const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`);
    t.after(() => client.close());
    await client.open;
    const initialized = await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['1.0.0', '0.9.0'], clientId: randomUUID(), clientInfo: vscodeAgentsWindow, initialSubscriptions: ['ahp-root://'] });
    assert.deepEqual(initialized.serverInfo, { name: 'unfold', title: mode === 'demo' ? 'Unfold demo' : 'Unfold', version }, `VS Code's Troubleshoot page reads "Server version ${initialized.serverInfo.title} ${version}"`);
  }
});

test('the host answers VS Code\'s getNetworkDiagnosticsInfo with its version, platform and architecture and no account', async t => {
  const server = await application();
  t.after(() => server.close());
  const issued = await request(server.url, '/api/agent-host/tokens', { method: 'POST', body: { label: 'diagnostics' } });
  const client = connect(`${server.url.replace(/^http/, 'ws')}/?tkn=${issued.body.token}`);
  t.after(() => client.close());
  await client.open;
  await assert.rejects(client.rpc('getNetworkDiagnosticsInfo', {}), (error: any) => error.code === -32600, 'only an initialized client is answered');
  await client.rpc('initialize', { channel: 'ahp-root://', protocolVersions: ['0.10.0', '0.9.0'], clientId: 'diagnostics' });
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(await client.rpc('getNetworkDiagnosticsInfo', {}), { version, os: process.platform, arch: process.arch, proxySettings: {}, proxyEnv: {}, endpoints: [] });
});
