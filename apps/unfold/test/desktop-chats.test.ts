import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { linkedHost, freeze, publish, restore, recover, pickup } from '../extensions/claude-code/scripts/unfold-transfer.mjs';

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DesktopChats } from '../src/desktop/chats.ts';
import { ChatService, type ChatAuthority } from '../src/chat/service.ts';
import { ChatAllowanceUsedUp } from '../src/ploeg.ts';
import { isAction } from '../src/action-records.ts';
import type { User } from '../src/types.ts';

const first: User = { id: 'alice', name: 'Alice', role: 'admin' };
const second: User = { id: 'bob', name: 'Bob', role: 'admin' };
const context = { id: 'project1', workspace: 'folder1', version: 1, agent: 'codex', session: 'same-local-id' };
function fixture(overrides: Partial<ConstructorParameters<typeof DesktopChats>[3]> = {}) {
  let now = Date.now(), active = true;
  const db = new DatabaseSync(':memory:');
  const guard = new DatabaseSync(':memory:');
  const key = randomBytes(32);
  const registry = new Map([['project1','tenant1'], ['project2','tenant2']]);
  const create = (current = key, previous?: Buffer) => new DesktopChats(db, current, previous, {
    guard, clock: () => now,
    tenant: (_, project) => active ? registry.get(project) : undefined,
    teams: async () => ['team1'],
    offers: { team1: ['alpha', 'beta'] },
    work: async () => false,
    analytics: true, ...overrides,
  });
  const chats = create();
  const ask = (op: string, extra: Record<string, unknown> = {}, owner = first, device = 'host1') => chats.request(owner, device, { ...context, op, ...extra });
  return { ask, db, guard, create, key, time: () => now, advance: (days: number) => { now += days * 86400000; }, revoke: () => { active = false; } };
}

test('older clients fail closed and the private protocol stays out of action records', async () => {
  const { ask } = fixture();
  assert.equal(isAction('POST', '/api/desktop-chats'), false);
  await assert.rejects(ask('status', { version: 0 }), { status: 409 });
  assert.equal((await ask('status')).generation, undefined);
  await assert.rejects(ask('link'), { status: 400 });
});

test('one local id in two workspaces never joins owners, devices or tenants', async () => {
  const { ask, revoke } = fixture();
  const { generation } = await ask('link', { confirmed: true });
  const other = await ask('link', { confirmed: true, id: 'project2', workspace: 'folder2' }, second);
  assert.notEqual(other.generation, generation);
  const { chat } = await ask('sync', { generation, entries: [], sequence: 1 });
  for (const [user, device] of [[second, 'host1'], [first, 'host2']] as const)
    await assert.rejects(ask('sync', { generation, sequence: 2, entries: [] }, user, device), { status: 404 });
  await assert.rejects(ask('read', { chat }, second), { status: 404 });
  await assert.rejects(ask('sync', { generation, workItem: '123', sequence: 2, entries: [] }), { status: 404 });
  revoke();
  await assert.rejects(ask('read', { chat }), { status: 404 });
});

test('sync repairs gaps, encrypts messages, fences cancellation and recovers after lost acknowledgement', async () => {
  const { ask, time, db, create, key, advance } = fixture();
  const { generation } = await ask('link', { confirmed: true });
  const entry = { id: 'one', at: time(), revision: 1, kind: 'prompt', text: 'private-marker', partial: true };
  const batch = { generation, sequence: 1, entries: [entry] };
  await assert.rejects(ask('sync', { ...batch, sequence: 2 }), { status: 409 });
  const { chat, revision } = await ask('sync', batch);
  assert.equal((await ask('sync', batch)).entries.length, 1);
  const a = { chat, revision, message: randomUUID(), text: 'second-private-marker' };
  const b = { ...a, message: randomUUID() };
  for (const msg of [a, a, b]) await ask('send', msg, first, '');
  assert.equal((await ask('read', { chat }, first, '')).messages.length, 2);
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM desktop_links').all()), /private-marker/);
  await assert.rejects(ask('accept', { ...b, generation, ready: true }), { status: 409 });
  await ask('cancel', a, first, '');
  await assert.rejects(ask('accept', { ...a, generation, ready: true }), { status: 409 });
  await ask('accept', { ...b, generation, ready: true });
  const restored = create(randomBytes(32), key);
  const request = (op: string) => restored.request(first, 'host1', { ...context, ...b, generation, op, ready: true });
  assert.equal((await request('pending')).messages[1].state, 'uncertain');
  await assert.rejects(request('accept'), { status: 409 });
  advance(31);
  restored.purge();
  assert.equal((await request('pending')).entries.length, 0);
  await request('unlink');
  await assert.rejects(request('pending'), { status: 404 });
});

test('a queued correction expires after one day and a stale link cannot repopulate erased history', async () => {
  const { ask, advance } = fixture();
  const { generation } = await ask('link', { confirmed: true });
  const batch = { generation, sequence: 1, entries: [] };
  const { chat, revision } = await ask('sync', batch);
  const msg = { chat, revision, message: randomUUID(), text: 'later' };
  await ask('send', msg, first, '');
  advance(1);
  await assert.rejects(ask('accept', { ...msg, generation, ready: true }), { status: 409 });
  const state = await ask('read', { chat }, first, '');
  assert.equal(state.messages[0].state, 'expired');
  assert.equal(state.messages[0].text, '');
  await ask('erase', { chat }, first, '');
  await assert.rejects(ask('sync', batch), { status: 404 });
});

test('managed turns check both allowlists, never issue tools or replay and finish each grant', async () => {
  let grants = 0, finished = 0, calls = 0, admitBeta = true;
  const authority: ChatAuthority = {
    teams: async () => [], allowance: async () => null,
    admit: async (_, team, chatId) => {
      grants++;
      return { team, chatId, key: randomUUID(), runId: randomUUID(), models: admitBeta ? ['alpha', 'beta'] : ['alpha'], budgetUsd: 1, expiresAt: '', allowance: null };
    },
    finish: async () => { finished++; },
  };
  const service = new ChatService(authority, undefined, { demo: false, gatewayUrl: 'https://gateway.invalid', secrets: [],
    fetch: async (_, init) => {
      calls++;
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, 'beta');
      assert.equal(body.tools, undefined);
      return Response.json({ model: 'routed', usage: { prompt_tokens: 3, completion_tokens: 7 }, choices: [{ message: { content: 'ok' } }] });
    } });
  let tokens = 0;
  const respond = (model: string) => service.respond(first, 'team1', 'hello', [], { admitted() {}, say() {}, tool() { throw new Error(); } }, new AbortController().signal,
    { id: randomUUID(), model, allowed: ['alpha','beta'], active: () => true, usage: (_, i, o) => { tokens = (i ?? 0) + (o ?? 0); } });
  assert.equal((await respond('beta')).state, 'complete');
  assert.equal(tokens, 10);
  admitBeta = false;
  assert.equal((await respond('beta')).state, 'error');
  assert.equal((await respond('other')).state, 'error');
  assert.deepEqual([calls, grants, finished], [1,2,2]);
});

test('a replaced snapshot cannot resurrect a removed entry, an erased chat or a revoked device', async () => {
  const { ask, db, create, time } = fixture();
  const { generation } = await ask('link', { confirmed: true });
  const reply = { id: 'reply', kind: 'reply', at: time(), revision: 1, partial: true, text: 'first' };
  const upload = { generation, sequence: 1, entries: [reply], snapshot: true };
  const { chat } = await ask('sync', upload);
  assert.throws(() => create(randomBytes(32)), /key unavailable/);
  await assert.rejects(ask('sync', { ...upload, entries: [{ ...reply, text: 'conflict' }] }), { status: 409 });
  const revised = { ...reply, text: 'finished', partial: false, revision: 2 };
  assert.equal((await ask('sync', { ...upload, sequence: 2, entries: [revised] })).entries[0].partial, false);
  await ask('sync', { ...upload, sequence: 3, entries: [] });
  assert.equal((await ask('sync', { ...upload, sequence: 4 })).entries.length, 0);
  const old = db.prepare('SELECT * FROM desktop_links').get()!;
  const restore = () => db.prepare('INSERT OR REPLACE INTO desktop_links VALUES(?,?,?,?)').run(old.generation!, old.binding!, old.principal!, old.payload!);
  await ask('erase', { chat }, first, '');
  restore();
  assert.equal((await create().request(first, '', { version: 1, op: 'list' })).chats.length, 0);
  await assert.rejects(ask('sync', upload), { status: 404 });
  const next = await ask('link', { confirmed: true });
  assert.notEqual(next.generation, generation);
  await ask('unlink', { generation: next.generation });
  restore();
  await assert.rejects(create().request(first, '', { version: 1, op: 'read', chat }), { status: 404 });
});

test('two offline messages use the original host in order and cancellation cannot overtake acceptance', async () => {
  const { ask, time } = fixture();
  const { generation } = await ask('link', { confirmed: true });
  const { chat, revision } = await ask('sync', { generation, sequence: 1, entries: [] });
  const send = (message: string) => ask('send', { chat, message, revision, text: message }, first, '');
  await send('one');
  await send('two');
  await ask('open', { chat }, first, '');
  assert.equal((await ask('opened', { generation })).opened, true);
  assert.equal((await ask('opened', { generation })).opened, false);
  const firstSend = { generation, message: 'one', revision, ready: true };
  await assert.rejects(ask('accept', firstSend, first, 'host2'), { status: 404 });
  await ask('accept', firstSend);
  await assert.rejects(ask('cancel', { chat, message: 'one' }, first, ''), { status: 409 });
  await assert.rejects(ask('accept', firstSend), { status: 409 });
  const entries = [{ id: 'answer', at: time(), kind: 'reply', revision: 1, text: 'done' }];
  const current = await ask('sync', { generation, sequence: 2, entries });
  for (let i = 0; i < 2; i++) await ask('receipt', { ...firstSend, state: 'complete' });
  const state = await ask('accept', { generation, message: 'two', revision: current.revision, ready: true });
  assert.deepEqual(state.messages.map((m: { state: string }) => m.state), ['complete','accepted']);
  await assert.rejects(ask('receipt', { ...firstSend, message: 'two', state: 'approve' }), { status: 400 });
});

test('cancelling after admission closes one grant without releasing its key or repeating inference', async () => {
  let calls = 0, grants = 0, finished = 0;
  const key = randomUUID();
  let admission = '';
  const authority: ChatAuthority = {
    teams: async () => [], allowance: async () => null,
    admit: async (_, team, chatId) => {
      grants++;
      admission = chatId;
      return { team, chatId, key, runId: randomUUID(), models: ['alpha','beta'], budgetUsd: 1, expiresAt: '', allowance: null };
    },
    finish: async () => { finished++; },
  };
  let notify!: () => void;
  const started = new Promise<void>(resolve => { notify = resolve; });
  const service = new ChatService(authority, undefined, { demo: false, gatewayUrl: 'https://gateway.invalid', secrets: [],
    fetch: async (_, init) => {
      calls++;
      notify();
      return new Promise<Response>((_, reject) => {
        init!.signal!.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true });
      });
    } });
  const { ask } = fixture({ service });
  const { generation } = await ask('link', { confirmed: true });
  assert.equal((await ask('status')).offers[1].model, 'beta');
  await assert.rejects(ask('managed', { generation, team: 'another', model: 'beta' }), { status: 403 });
  const { chat, revision } = await ask('managed', { generation, team: 'team1', model: 'beta' });
  assert.equal(grants, 0);
  const send = { message: 'm', revision, chat, text: 'private' };
  await ask('send', send, first, '');
  await ask('accept', { generation, message: 'm', revision, ready: true });
  await started;
  await ask('cancel', { chat, message: 'm' }, first, '');
  await new Promise(resolve => setImmediate(resolve));
  const result = await ask('read', { chat }, first, '');
  assert.equal(result.messages[0].state, 'cancelled');
  assert.equal(JSON.stringify(result).includes(key), false);
  assert.ok(admission);
  await assert.rejects(ask('accept', { generation, message: 'm', revision, ready: true }), { status: 409 });
  assert.deepEqual([calls, grants, finished], [1, 1, 1]);
});

test('an uncertain managed admission settles once by its original ID, without another inference', async () => {
  let calls = 0, grants = 0, finished = 0, settled = false;
  let admission = '';
  const authority: ChatAuthority = {
    teams: async () => [], allowance: async () => null,
    admit: async (_, team, chatId) => {
      grants++;
      admission = chatId;
      return { team, chatId, key: randomUUID(), runId: randomUUID(), models: ['alpha','beta'], budgetUsd: 1, expiresAt: '', allowance: null };
    },
    finish: async () => { finished++; },
  };
  const service = new ChatService(authority, undefined, { demo: false, gatewayUrl: 'https://gateway.invalid', secrets: [],
    fetch: async () => {
      calls++;
      throw new DOMException('timeout', 'TimeoutError');
    } });
  const { ask, create } = fixture({ service, record: async (_, team, chatId) => {
    assert.equal(team, 'team1');
    assert.equal(chatId, admission);
    return { chatId, state: 'finished', costStatus: settled ? 'settled' : 'provisional', usd: settled ? 0.02 : null };
  } });
  const { generation } = await ask('link', { confirmed: true });
  assert.equal((await ask('status')).offers[1].model, 'beta');
  await assert.rejects(ask('managed', { generation, team: 'another', model: 'beta' }), { status: 403 });
  const { chat, revision } = await ask('managed', { generation, team: 'team1', model: 'beta' });
  assert.equal(grants, 0);
  const send = { message: 'm', revision, chat, text: 'private' };
  await ask('send', send, first, '');
  await ask('accept', { generation, message: 'm', revision, ready: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await ask('read', { chat }, first, '')).messages[0].costStatus, 'provisional');
  const restarted = create();
  settled = true;
  const response = await restarted.request(first, '', { op: 'read', version: 1, chat });
  assert.equal(response.messages[0].usd, 0.02);
  assert.equal(response.messages[0].state, 'failed');
  await restarted.request(first, '', { op: 'send', version: 1, ...send });
  assert.deepEqual([calls, grants, finished], [1,1,1]);
});

test('weekly Team data excludes private fields, replayed measurements and small groups, then honors withdrawn consent', async () => {
  const { ask, time } = fixture({ work: async () => 'done', evidence: () => ({ estimate: 42, handoff: true }) });
  const stats = async () => (await ask('usage', {}, first, '')).groups;
  let generation = '';
  for (let i = 0; i < 5; i++) {
    const owner = { ...first, id: 'private-owner-' + i };
    generation = (await ask('link', { confirmed: true }, owner)).generation;
    const turn = { id: 't', revision: 1, at: time(), provider: 'codex', input: 5, output: 3 };
    const batch = { generation, entries: [], analytics: true, sequence: 1, turns: [turn, { ...turn, id: 'u', provider: 'claude', output: null }], workItem: '7', alias: 'private-alias' };
    const { chat } = await ask('sync', batch, owner);
    await ask('sync', batch, owner);
    assert.equal((await ask('read', { chat }, owner, '')).estimate, 42);
    if (i < 4) assert.deepEqual(await stats(), []);
  }
  const [values] = await stats();
  assert.doesNotMatch(JSON.stringify(values), /private|alias|owner|sessionId|workItem|admission/);
  assert.deepEqual([values.sessions,values.turns,values.measured,values.tokens,values.usd,values.switches,values.handoffs,values.finished], [5,10,5,40,0,5,5,5]);
  await ask('status', { generation, analytics: false }, { ...first, id: 'private-owner-4' });
  assert.deepEqual(await stats(), []);
});

test('unavailable, unapproved and demo models never cause a paid fallback', async () => {
  let admissions = 0, calls = 0;
  const authority: ChatAuthority = {
    teams: async () => [], allowance: async () => null, finish: async () => {},
    admit: async () => { admissions++; throw new ChatAllowanceUsedUp(new Date().toISOString()); },
  };
  const ask = (demo: boolean, gatewayUrl?: string) => new ChatService(authority, undefined, {
    demo, gatewayUrl, secrets: [], fetch: async () => { calls++; throw new Error(); },
  }).respond(first, 'team1', 'hello', [], { admitted: assert.fail, say: value => assert.match(value, /demo/i), tool: () => assert.fail() },
    new AbortController().signal, { id: randomUUID(), model: 'beta', allowed: ['alpha','beta'], active: () => true, usage: () => assert.fail() });
  assert.equal((await ask(true)).state, 'complete');
  assert.equal((await ask(false)).state, 'error');
  const refused = await ask(false, 'https://gateway.invalid');
  assert.equal(refused.state === 'error' && refused.error.errorType, 'allowance_exhausted');
  assert.deepEqual([admissions,calls], [1,0]);
  const { ask: host } = fixture({ teams: async () => [] });
  assert.deepEqual((await host('status')).offers, []);
  const { generation } = await host('link', { confirmed: true });
  await assert.rejects(host('managed', { generation, model: 'beta', team: 'team1' }), { status: 403 });
});

test('a provider switch keeps the same chat and a fork gets a new identity, even with overlapping aliases', async () => {
  const { ask } = fixture({ evidence: () => ({ handoff: false }) });
  const { generation } = await ask('link', { confirmed: true });
  const base = { generation, alias: 'same-provider', entries: [], sequence: 1 };
  const firstChat = await ask('sync', base);
  const updated = await ask('sync', { ...base, agent: 'claude', sequence: 2 });
  const fork = await ask('sync', { ...base, session: 'fork' });
  assert.equal(updated.chat, firstChat.chat);
  assert.notEqual(fork.chat, firstChat.chat);
  assert.equal((await ask('list', {}, first, '')).chats.length, 2);
});

test('rollback cancels waiting messages and does not restore dispatch when writes resume', async () => {
  const config = { readOnly: false };
  const db = new DatabaseSync(':memory:'), guard = new DatabaseSync(':memory:');
  const key = randomBytes(32);
  const boot = () => new DesktopChats(db, key, undefined, {
    guard, ...config, clock: Date.now, tenant: () => 'tenant', teams: async () => [], offers: {}, work: async () => false, analytics: false,
  });
  const server = boot();
  const { generation } = await server.request(first, 'device', { ...context, op: 'link', confirmed: true });
  const { chat, revision } = await server.request(first, 'device', { ...context, generation, op: 'sync', sequence: 1, entries: [] });
  const send = { version: 1, op: 'send', chat, revision, message: 'queued', text: 'do not dispatch' };
  await server.request(first, '', send);
  config.readOnly = true;
  const paused = boot();
  await assert.rejects(paused.request(first, '', send), { code: 'desktop_read_only' });
  config.readOnly = false;
  const resumed = boot();
  const read = await resumed.request(first, '', { version: 1, op: 'read', chat });
  assert.equal(read.messages[0].state, 'cancelled');
  assert.equal(read.messages[0].text, '');
  await assert.rejects(resumed.request(first, 'device', { ...context, generation, op: 'accept', revision, message: 'queued', ready: true }), { status: 409 });
  resumed.close();
});

async function portableFixture(kind = 'kubernetes') {
  const fixtureState = fixture({ portable: true });
  const { ask } = fixtureState;
  const source = (await ask('link', { confirmed: true })).generation;
  const target = (await ask('link', { confirmed: true }, first, 'host2')).generation;
  const { chat } = await ask('sync', { generation: source, sequence: 1, entries: [] });
  const call = (action: string, generation = source, fields: Record<string, unknown> = {}) =>
    ask('portable', { protocol: 1, action, generation, chat, epoch: 1, operation: action, ...fields }, first, generation === target ? 'host2' : 'host1');
  await call('register', source, { kind: 'local', confirmed: true });
  await call('register', target, { kind, confirmed: true });
  await call('enroll', source, { confirmed: true });
  return { ...fixtureState, call, source, target, chat };
}

test('personal hosts require explicit negotiation and project access', async () => {
  const { ask } = fixture();
  await assert.rejects(ask('portable', { protocol: 1, action: 'hosts' }), { status: 404 });
  const f = await portableFixture();
  assert.equal((await f.call('hosts')).hosts.length, 2);
  await assert.rejects(f.call('hosts', f.source, { protocol: 2 }), { status: 409 });
  await assert.rejects(f.ask('portable', { protocol: 1, action: 'hosts', generation: f.source }, second), { status: 404 });
  await assert.rejects(f.ask('portable', { protocol: 1, action: 'hosts', generation: f.source }, first, 'host2'), { status: 404 });
  f.revoke();
  await assert.rejects(f.call('hosts'), { status: 404 });
});

test('one move wins and a disconnected source never transfers control by timeout', async () => {
  const { call, source, target, advance, ask, chat } = await portableFixture();
  const move = (operation: string) => call('move', source, { operation, target, confirmed: true });
  const results = await Promise.allSettled([move('a'), move('b')]);
  assert.deepEqual(results.map(r => r.status), ['fulfilled', 'rejected']);
  assert.equal((await move('a')).replayed, true);
  advance(2);
  assert.equal((await call('inspect')).phase, 'stopping');
  await assert.rejects(call('ready', target, { checkpoint: 'a'.repeat(64), verified: true }), { status: 409 });
  await assert.rejects(call('stopped', target, { checkpoint: 'a'.repeat(64), drained: true }), { status: 409 });
  await assert.rejects(ask('send', { chat, message: 'late', text: 'late', revision: 1 }, first, ''), { status: 409 });
  await assert.rejects(ask('sync', { generation: source, sequence: 2, entries: [] }), { status: 409 });
});

test('a verified move survives a lost reply and restart without a second execution grant', async () => {
  const { call, source, target, create, chat } = await portableFixture();
  const checkpoint = 'a'.repeat(64);
  await call('move', source, { target, confirmed: true });
  await call('stopped', source, { checkpoint, drained: true });
  await assert.rejects(call('ready', target, { checkpoint: 'b'.repeat(64), verified: true }), { status: 409 });
  const result = await call('ready', target, { checkpoint, verified: true });
  assert.equal(result.epoch, 2);
  assert.equal(result.holder, target);
  assert.equal(result.grant, true);
  const restarted = create();
  const replay = await restarted.request(first, 'host2', { ...context, op: 'portable', protocol: 1, generation: target, chat, action: 'ready', operation: 'ready', checkpoint, verified: true, epoch: 1 });
  assert.equal(replay.replayed, true);
  assert.equal(replay.grant, false);
  await assert.rejects(call('move', source, { operation: 'late', confirmed: true, target }), { status: 409 });
  await assert.rejects(call('ready', target, { checkpoint: 'c'.repeat(64), verified: true }), { status: 409 });
  assert.equal((await call('move', target, { operation: 'return', epoch: 2, target: source, confirmed: true })).phase, 'stopping');
});

test('expiry and explicit cancellation fence delayed restores and keep the original private history', async () => {
  const { call, source, target, advance, ask, chat } = await portableFixture();
  const checkpoint = 'c'.repeat(64);
  await call('move', source, { target, confirmed: true });
  await call('stopped', source, { checkpoint, drained: true });
  advance(1);
  await assert.rejects(call('ready', target, { checkpoint, verified: true }), { status: 409 });
  await assert.rejects(call('cancel', target, { confirmed: true }), { status: 409 });
  const result = await call('cancel', source, { confirmed: true });
  assert.equal(result.epoch, 2);
  assert.equal(result.holder, source);
  assert.equal(result.checkpoint, undefined);
  assert.equal(result.grant, false);
  await assert.rejects(call('ready', target, { checkpoint, verified: true }), { status: 409 });
  assert.equal((await ask('read', { chat }, first, '')).chat, chat);
  await ask('erase', { chat }, first, '');
  await assert.rejects(call('inspect'), { status: 404 });
});

test('unsupported and revoked hosts cannot receive work, even after the source drains', async () => {
  const { call, source, target, ask } = await portableFixture();
  const other = await ask('link', { id: 'project2', workspace: 'folder2', confirmed: true });
  await assert.rejects(call('move', source, { target: other.generation, confirmed: true }), { status: 409 });
  const old = await ask('link', { confirmed: true }, first, 'host3');
  await assert.rejects(call('move', source, { target: old.generation, confirmed: true }), { status: 409 });
  await call('move', source, { target, confirmed: true });
  const checkpoint = 'd'.repeat(64);
  await call('stopped', source, { checkpoint, drained: true });
  await ask('unlink', { generation: target }, first, 'host2');
  await assert.rejects(call('ready', target, { checkpoint, verified: true }), { status: 404 });
  assert.equal((await call('cancel', source, { confirmed: true })).holder, source);
});

test('host discovery needs no paired machine and never exposes a device or private chat', async () => {
  const { ask, revoke } = await portableFixture();
  const read = { protocol: 1, action: 'directory' };
  const expected = ['kubernetes', 'local'];
  const status = await ask('status');
  assert.equal(status.personal.protocol, 1);
  assert.equal(status.personal.registered, true);
  assert.deepEqual(status.personal.hosts.map((host: { kind: string }) => host.kind).sort(), expected);
  assert.equal((await fixture().ask('status')).personal, undefined);
  for (const device of ['', 'android']) {
    const { hosts } = await ask('portable', read, first, device);
    assert.deepEqual(hosts.map((host: { kind: string }) => host.kind).sort(), expected);
    assert.deepEqual(Object.keys(hosts[0]).sort(), ['kind', 'project', 'seen']);
  }
  assert.deepEqual((await ask('portable', read, second, 'android')).hosts, []);
  revoke();
  assert.deepEqual((await ask('portable', read, first, 'android')).hosts, []);
});

test('a reviewed private transfer survives partitions without starting twice', async t => {
  const { call, source, target, chat } = await portableFixture();
  const root = mkdtempSync(join(tmpdir(), 'personal-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'source');
  const dest = join(root, 'destination');
  const remote = join(root, 'independent-clone');
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  git(root, 'init', '-q', repo);
  git(repo, 'remote', 'add', 'origin', 'https://example.org/repo.git');
  const file = join(repo, 'a');
  writeFileSync(file, 'original');
  git(repo, 'add', '--', 'a');
  git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'initial');
  git(root, 'clone', '-q', '--no-local', repo, remote);
  git(remote, 'remote', 'set-url', 'origin', 'https://example.org/repo.git');
  writeFileSync(file, 'staged');
  git(repo, 'add', '--', 'a');
  writeFileSync(file, 'working');
  writeFileSync(join(repo, 'new'), 'untracked');
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const session = { source, target, chat, epoch: 1, project: context.id };
  const notes = { conversation: 'Summary', decisions: 'Keep', tasks: 'Test' };
  const send = (generation: string) => (action: string, fields: Record<string, unknown>) => call(action, generation, fields);
  const from = send(source);
  const to = send(target);
  const prepare = () => freeze(repo, session, notes, publicKey, from, async () => true);
  await assert.rejects(freeze(repo, session, notes, publicKey, from, async () => false));
  symlinkSync(file, join(repo, 'link'));
  await assert.rejects(prepare());
  rmSync(join(repo, 'link'));
  writeFileSync(join(repo, '.env'), 'fixture');
  await assert.rejects(prepare());
  rmSync(join(repo, '.env'));
  await assert.rejects(freeze(repo, session, { ...notes, tasks: 'sk-' + 'x'.repeat(40) }, publicKey, from, async () => true));
  const preview = await prepare();
  await assert.rejects(publish(repo, session, notes, publicKey, from, preview.digest, async () => false));
  writeFileSync(file, 'changed');
  await assert.rejects(publish(repo, session, notes, publicKey, from, preview.digest, async () => true));
  writeFileSync(file, 'working');
  const packet = await publish(repo, session, notes, publicKey, from, preview.digest, async () => true);
  assert.equal(packet.includes('untracked'), false);
  await assert.rejects(call('download', source), { status: 404 });
  assert.equal((await call('inspect', target)).packet, undefined);
  assert.equal((await call('download', target)).packet, packet);
  await assert.rejects(restore(remote, dest, session, privateKey, to, packet + 'x'));
  await assert.rejects(restore(remote, repo, session, privateKey, to, packet));
  const drop = (after: boolean) => async (action: string, fields: Record<string, unknown>) => {
    if (action !== 'ready') return to(action, fields);
    if (after) await to(action, fields);
    throw new Error('offline');
  };
  await assert.rejects(restore(remote, dest, session, privateKey, drop(false), undefined), /offline/);
  assert.equal((await call('inspect')).phase, 'restoring');
  await assert.rejects(recover(dest, session, privateKey, drop(true), packet), /offline/);
  const receipt = await recover(dest, session, privateKey, to, packet);
  await assert.rejects(call('download', target), { status: 404 });
  assert.equal(receipt.grant, false);
  assert.equal(receipt.holder, target);
  assert.equal(receipt.epoch, 2);
  assert.deepEqual(receipt.notes, notes);
  assert.equal(git(dest, 'show', ':a'), 'staged');
  assert.equal(readFileSync(join(dest, 'a'), 'utf8'), 'working');
  assert.equal(readFileSync(join(dest, 'new'), 'utf8'), 'untracked');
  await assert.rejects(call('cancel', source, { confirmed: true }), { status: 409 });
  const back = { ...session, source: target, target: source, epoch: 2 };
  const local = generateKeyPairSync('rsa', { modulusLength: 2048 });
  writeFileSync(join(dest, 'new'), 'updated remotely');
  const review = await freeze(dest, back, notes, local.publicKey, to, async () => true);
  const returning = await publish(dest, back, notes, local.publicKey, to, review.digest, async () => true);
  const returned = join(root, 'returned');
  await assert.rejects(restore(repo, returned, back, privateKey, from, returning));
  const result = await restore(repo, returned, back, local.privateKey, from, returning);
  assert.equal(result.grant, true);
  assert.equal(result.epoch, 3);
  assert.equal(result.holder, source);
  assert.equal(readFileSync(join(returned, 'new'), 'utf8'), 'updated remotely');
  assert.equal(readFileSync(join(repo, 'new'), 'utf8'), 'untracked');
});

test('steering and transfers serialize across devices, including a lost claim response', async () => {
  const { call, source, target, ask, chat, create, time } = await portableFixture();
  const steer = { ...context, op: 'portable', protocol: 1, action: 'steer', epoch: 1, holder: source,
    operation: 'phone', chat, text: 'review the latest edits' };
  await assert.rejects(ask('portable', steer, second, 'android'), { status: 404 });
  const directory = { protocol: 1, action: 'sessions' };
  const sessions = (await ask('portable', directory, first, 'android')).sessions;
  assert.deepEqual(sessions, [{ chat, holder: source, epoch: 1, phase: 'active', agent: 'codex', synced: time(), kind: 'local', delivery: 'idle' }]);
  assert.deepEqual((await ask('portable', directory, second, 'android')).sessions, []);
  const results = await Promise.allSettled([
    ask('portable', steer, first, 'android'),
    call('move', source, { target, confirmed: true }),
  ]);
  assert.deepEqual(results.map(r => r.status), ['fulfilled', 'rejected']);
  assert.equal((await ask('portable', steer, first, 'android')).replayed, true);
  await assert.rejects(ask('portable', { ...steer, text: 'changed' }, first, 'android'), { status: 409 });
  assert.equal((await call('inspect', target)).delivery, undefined);
  const fields = { command: 'phone' };
  await assert.rejects(call('claim', target, fields), { status: 409 });
  const claimed = await call('claim', source, fields);
  assert.equal(claimed.delivery, steer.text);
  assert.equal((await ask('portable', directory, first, 'android')).sessions[0].delivery, 'claimed');
  const retry = await create().request(first, 'host1', { ...context, op: 'portable', protocol: 1, action: 'claim',
    operation: 'claim', epoch: 1, generation: source, chat, ...fields });
  assert.equal(retry.replayed, true);
  assert.equal(retry.delivery, undefined);
  await assert.rejects(call('claim', source, { ...fields, operation: 'repeat' }), { status: 409 });
  await assert.rejects(call('move', source, { target, confirmed: true }), { status: 409 });
  await call('settle', source, { ...fields, drained: true });
  await call('move', source, { target, confirmed: true });
  const checkpoint = 'e'.repeat(64);
  await call('stopped', source, { checkpoint, drained: true });
  await call('ready', target, { checkpoint, verified: true });
  await assert.rejects(ask('portable', { ...steer, operation: 'late' }, first, 'android'), { status: 409 });
  assert.equal((await ask('portable', steer, first, 'android')).delivery, undefined);
  await assert.rejects(call('claim', source, { ...fields, operation: 'old' }), { status: 409 });
  const next = await ask('portable', { ...steer, epoch: 2, holder: target, operation: 'next' }, first, 'android');
  assert.equal(next.pending, 'next');
});

test('unclaimed steering expires while a claimed command fences a move until reconciliation', async () => {
  const { call, source, target, advance } = await portableFixture();
  const steer = (operation: string) => call('steer', target, { holder: source, text: 'review', operation });
  await steer('unused');
  advance(1);
  assert.equal((await call('inspect')).pending, undefined);
  assert.equal((await steer('unused')).replayed, true);
  await assert.rejects(call('claim', source, { command: 'unused' }), { status: 409 });
  await steer('active');
  await call('claim', source, { command: 'active' });
  advance(1);
  await assert.rejects(call('move', source, { target, confirmed: true }), { status: 409 });
  await assert.rejects(call('settle', target, { command: 'active', drained: true }), { status: 409 });
  await call('settle', source, { command: 'active', drained: true });
  await call('move', source, { target, confirmed: true });
  await assert.rejects(steer('late'), { status: 409 });
});

test('linked hosts identify mutations and refuse redirects', async t => {
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.pathname, '/api/desktop-chats');
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('x-unfold-request'), '1');
    return Response.json({ protocol: 1 });
  });
  const send = linkedHost('https://example.org', async () => 'fixture', 'workspace', 'generation');
  await send('sessions', { id: 'project1' });
});

test('explicit mobile access preserves Desktop delivery, revocation and session isolation', async () => {
  const { ask, revoke, advance } = fixture({ portable: true });
  const { generation } = await ask('link', { confirmed: true });
  const { chat } = await ask('sync', { generation, sequence: 1, entries: [] });
  const control = (action: string, fields = {}) => ask('portable', { protocol: 1, action, generation, chat, ...fields });
  const phone = (action: string, fields = {}, user = first) => ask('portable', { protocol: 1, action, chat, ...fields }, user, 'android');
  await control('register', { kind: 'local', confirmed: true });
  assert.deepEqual((await phone('sessions')).sessions, []);
  await assert.rejects(phone('share', { generation, confirmed: true }), { status: 404 });
  await assert.rejects(control('share'), { status: 409 });
  await control('share', { confirmed: true, shareRevision: 0 });
  const [row] = (await phone('sessions')).sessions;
  const target = { holder: row.holder, epoch: row.epoch, access: row.access };
  const command = { ...target, text: 'review', operation: 'one' };
  await assert.rejects(phone('history', target, second), { status: 404 });
  await assert.rejects(phone('steer', { ...command, epoch: 0 }), { status: 409 });
  await phone('steer', command);
  await phone('steer', command);
  assert.equal((await ask('pending', { generation })).messages.length, 1);
  assert.equal((await phone('history', target)).messages[0].text, 'review');
  await control('unshare', { access: row.access });
  assert.equal((await ask('pending', { generation })).messages[0].state, 'cancelled');
  await assert.rejects(phone('history', target), { status: 404 });
  await assert.rejects(control('share', { confirmed: true, shareRevision: 0 }), { status: 409 });
  await control('share', { confirmed: true, shareRevision: 1 });
  await assert.rejects(phone('steer', command), { status: 404 });
  const [again] = (await phone('sessions')).sessions;
  await phone('steer', { ...command, operation: 'two', access: again.access });
  advance(2 / 1440);
  assert.equal((await ask('pending', { generation })).messages[1].state, 'expired');
  await control('unshare', { access: again.access });
  await control('enroll', { operation: 'enroll', epoch: 1, confirmed: true });
  await assert.rejects(phone('steer', { ...command, epoch: 1 }), { status: 404 });
  revoke();
  await assert.rejects(phone('sessions'), { status: 404 });
});

test('Windows picks up an approved local transfer without contacting the source', async t => {
  const { call, source, target, chat, ask, advance, revoke } = await portableFixture('local');
  const root = mkdtempSync(join(tmpdir(), 'two computers '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'mac');
  const clone = join(root, 'windows');
  const dest = join(root, 'picked up');
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  git(root, 'init', '-q', repo);
  git(repo, 'config', 'core.autocrlf', 'false');
  git(repo, 'remote', 'add', 'origin', 'https://example.org/repo.git');
  writeFileSync(join(repo, 'a.txt'), 'original\n');
  git(repo, 'add', '--', 'a.txt');
  git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'base');
  git(root, 'clone', '-q', '--no-local', repo, clone);
  git(clone, 'remote', 'set-url', 'origin', 'https://example.org/repo.git');
  git(clone, 'config', 'core.autocrlf', 'true');
  writeFileSync(join(repo, 'a.txt'), 'index\n');
  git(repo, 'add', '--', 'a.txt');
  writeFileSync(join(repo, 'a.txt'), 'working\n');
  writeFileSync(join(repo, 'new file.txt'), 'extra\n');
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const session = { project: context.id, source, target, chat, epoch: 1 };
  const notes = { conversation: 'Summary', decisions: 'Keep', tasks: 'Test' };
  const from = (action: string, fields: Record<string, unknown>) => call(action, source, fields);
  const to = (action: string, fields: Record<string, unknown>) => call(action, target, fields);
  const drained = async () => true;
  const preview = await freeze(repo, session, notes, publicKey, from, drained);
  assert.deepEqual((await call('incoming', target)).transfers, []);
  await publish(repo, session, notes, publicKey, from, preview.digest, drained);
  rmSync(repo, { recursive: true });
  advance(5 / 1440);
  assert.deepEqual((await call('incoming', source)).transfers, []);
  await assert.rejects(ask('portable', { protocol: 1, action: 'incoming', generation: target }, second, 'host2'), { status: 404 });
  await assert.rejects(ask('portable', { protocol: 1, action: 'incoming', generation: target }, first, 'host1'), { status: 404 });
  const { transfers } = await call('incoming', target);
  assert.deepEqual(transfers, [{ session, expires: (await call('inspect', target)).expires }]);
  const receive = (approve: boolean) => pickup(clone, dest, transfers[0].session, privateKey, to, async (preview: { notes: typeof notes; paths: string[]; nativeResume: boolean }) => {
    assert.deepEqual(preview.notes, notes);
    assert.deepEqual(preview.paths, ['a.txt', 'new file.txt']);
    assert.equal(preview.nativeResume, false);
    return approve;
  });
  assert.equal(await receive(false), undefined);
  assert.equal((await call('inspect', target)).phase, 'restoring');
  const result = await receive(true);
  assert.ok(result);
  await assert.rejects(receive(true));
  assert.equal(result.grant, true);
  assert.deepEqual(result.notes, notes);
  assert.equal(git(dest, 'show', ':a.txt'), 'index\n');
  assert.equal(readFileSync(join(dest, 'a.txt'), 'utf8'), 'working\n');
  assert.equal(readFileSync(join(dest, 'new file.txt'), 'utf8'), 'extra\n');
  assert.equal(git(clone, 'config', 'core.autocrlf').trim(), 'true');
  assert.deepEqual((await call('incoming', target)).transfers, []);
  await assert.rejects(call('move', source, { target, confirmed: true }), { status: 409 });
  revoke();
  await assert.rejects(call('incoming', target), { status: 404 });
});

test('the pilot restricts registration and discovery to one project and tenant', async () => {
  const { ask } = fixture({ portable: true, pilot: { project: 'project1', tenant: 'tenant1' } });
  for (const id of ['project1', 'project2']) {
    const { generation } = await ask('link', { id, confirmed: true });
    const register = () => ask('portable', { id, generation, protocol: 1, action: 'register', kind: 'local', confirmed: true });
    if (id === 'project1') await register();
    else {
      assert.equal((await ask('status', { id })).personal, undefined);
      await assert.rejects(register(), { status: 404 });
      await assert.rejects(ask('portable', { id, protocol: 1, action: 'sessions' }), { status: 404 });
    }
  }
  const { hosts } = await ask('portable', { protocol: 1, action: 'directory' });
  assert.deepEqual(hosts.map((host: { project: string }) => host.project), ['project1']);
  const other = fixture({ portable: true, pilot: { project: 'project1', tenant: 'tenant2' } });
  await assert.rejects(other.ask('portable', { protocol: 1, action: 'sessions' }), { status: 404 });
});
