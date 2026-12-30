import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS, isClientDispatchable,
  rootReducer, sessionReducer, chatReducer, changesetReducer,
} from '@microsoft/agent-host-protocol';
import { AhpClient, AhpStateMirror, RpcError } from '@microsoft/agent-host-protocol/client';
import { WebSocketTransport } from '@microsoft/agent-host-protocol/ws';
import { MultiHostClient, disabledPolicy } from '@microsoft/agent-host-protocol/hosts';
import { fixture, password } from '../ahp-work-items-support.ts';
import { login, request } from '../api-support.ts';

const appRoot = resolve(import.meta.dirname, '../..');
const timeoutScale = Math.max(1, Number(process.env.UNFOLD_TEST_TIMEOUT_SCALE) || 1);
const runBudgetMs = (Number(process.env.UNFOLD_AHP_E2E_TIMEOUT_MS) || 240_000) * timeoutScale;
const logDir = mkdtempSync(join(tmpdir(), 'unfold-ahp-e2e-logs-'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const READ = 32, ARCHIVED = 64, ACTIVITY = 31;
const vscode142Info = { name: 'vscode-agents-window', title: 'VS Code Agents Window', version: '1.142.0' };
const vscode142Offer = ['1.0.0', '0.10.0', '0.9.0'];
const pickedFolder = 'file:///unfold-repositories/order-service';
const windowInfo141 = { name: 'vscode-agents-window', title: 'VS Code Agents Window' };
const results = [];
const findings = [];

function record(scenario, step, ok, detail) {
  const entry = { scenario, step, ok: Boolean(ok), detail };
  results.push(entry);
  console.log(`${ok ? 'PASS' : 'FAIL'} [${scenario}] ${step}${ok || detail === undefined ? '' : ` :: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  return ok;
}
function note(scenario, text, data) { findings.push({ scenario, text, data }); appendFileSync(join(logDir, 'notes.log'), `NOTE [${scenario}] ${text}${data === undefined ? '' : ` :: ${JSON.stringify(data)}`}\n`); }
const defaultChatOf = uri => `ahp-chat://default/${Buffer.from(uri).toString('base64url')}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function issueToken(url, cookie, label) {
  const { response, body } = await request(url, '/api/agent-host/tokens', { method: 'POST', cookie, body: { label } });
  if (response.status !== 201) throw new Error(`token request failed ${response.status} ${JSON.stringify(body)}`);
  return body;
}

class LoggingTransport {
  constructor(inner, sink) { this.inner = inner; this.sink = sink; }
  send(message) { this.sink('out', typeof message === 'string' ? JSON.parse(message) : message); return this.inner.send(message); }
  async recv() {
    const frame = await this.inner.recv();
    if (frame === null) this.sink('close', this.inner.lastClose);
    else this.sink('in', frame.kind === 'text' ? JSON.parse(frame.text) : frame.kind === 'parsed' ? frame.message : { binary: frame.data.length });
    return frame;
  }
  close() { return this.inner.close(); }
  get lastClose() { return this.inner.lastClose; }
}

const reducers = { root: rootReducer, session: sessionReducer, chat: chatReducer, changeset: changesetReducer };

class Harness {
  constructor(scenario, clientId = randomUUID()) {
    this.scenario = scenario; this.clientId = clientId;
    this.wireFile = join(logDir, `wire-${stamp}-${scenario}.jsonl`);
    this.connection = 0;
  }

  wire(direction, message) { appendFileSync(this.wireFile, JSON.stringify({ t: new Date().toISOString(), connection: this.connection, direction, message }) + '\n'); }

  async open(url) {
    this.connection += 1;
    this.state = new Map(); this.kinds = new Map(); this.pending = new Map(); this.events = []; this.waiters = [];
    this.summaries = new Map(); this.noops = []; this.warnings = []; this.lastServerSeq = 0; this.seqViolations = []; this.unrouted = [];
    this.mirror = new AhpStateMirror();
    const socket = await WebSocketTransport.connect(url);
    this.transport = new LoggingTransport(socket, (direction, message) => this.wire(direction, message));
    this.client = new AhpClient(this.transport, { requestTimeoutMs: 20_000 });
    const stream = this.client.events();
    this.client.connect();
    this.pumping = (async () => { for await (const item of stream) this.handle(item.event); })();
  }

  track(uri, kind, state) { this.kinds.set(uri, kind); this.state.set(uri, state); }

  applySnapshot(snapshot, kind) {
    this.track(snapshot.resource, kind, snapshot.state);
    try { this.mirror.applySnapshot(snapshot); } catch (error) { this.warnings.push({ mirror: String(error) }); }
  }

  handle(event) {
    this.events.push(event);
    if (event.type === 'action') {
      const envelope = event.params;
      if (!(envelope.serverSeq > this.lastServerSeq)) this.seqViolations.push({ previous: this.lastServerSeq, got: envelope.serverSeq, type: envelope.action.type });
      this.lastServerSeq = Math.max(this.lastServerSeq, envelope.serverSeq);
      if (envelope.origin?.clientId === this.clientId) this.pending.delete(envelope.origin.clientSeq);
      if (!envelope.rejectionReason) {
        const kind = this.kinds.get(envelope.channel);
        const reducer = reducers[kind];
        if (!reducer) this.unrouted.push({ channel: envelope.channel, type: envelope.action.type, serverSeq: envelope.serverSeq });
        else {
          const before = this.state.get(envelope.channel);
          const after = reducer(before, envelope.action, message => this.warnings.push({ channel: envelope.channel, type: envelope.action.type, message }));
          if (after === before) this.noops.push({ channel: envelope.channel, type: envelope.action.type, serverSeq: envelope.serverSeq });
          this.state.set(envelope.channel, after);
        }
        this.mirror.apply(envelope);
      }
    } else if (event.type === 'sessionAdded') this.summaries.set(event.params.summary.resource, event.params.summary);
    else if (event.type === 'sessionRemoved') this.summaries.delete(event.params.session);
    else if (event.type === 'sessionSummaryChanged') {
      const existing = this.summaries.get(event.params.session);
      if (existing) this.summaries.set(event.params.session, { ...existing, ...Object.fromEntries(Object.entries(event.params.changes).filter(([, value]) => value !== undefined)) });
      else this.unrouted.push({ summaryFor: event.params.session });
    }
    for (const waiter of [...this.waiters]) if (waiter.test()) { this.waiters.splice(this.waiters.indexOf(waiter), 1); waiter.resolve(); }
  }

  waitFor(test, label, timeoutMs = 20_000) {
    if (test()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiters.splice(this.waiters.indexOf(waiter), 1); reject(new Error(`timed out waiting for ${label}; last events: ${this.events.slice(-8).map(event => event.type === 'action' ? `${event.params.action.type}@${event.params.channel}${event.params.rejectionReason ? `!${event.params.rejectionReason}` : ''}` : event.type).join(', ')}`)); }, timeoutMs);
      const waiter = { test, resolve: () => { clearTimeout(timer); resolve(); } };
      this.waiters.push(waiter);
    });
  }

  findEvent(predicate) { return this.events.find(predicate); }

  view(uri) {
    let state = this.state.get(uri);
    const reducer = reducers[this.kinds.get(uri)];
    for (const [, item] of [...this.pending].sort((a, b) => a[0] - b[0])) if (item.channel === uri && reducer && state) state = reducer(state, item.action, () => {});
    return state;
  }

  async dispatch(channel, action, { expectReject = false, label = action.type } = {}) {
    const dispatchable = isClientDispatchable(action);
    const { clientSeq } = this.client.dispatch(channel, action);
    this.pending.set(clientSeq, { channel, action });
    const optimistic = this.view(channel);
    let envelope;
    try {
      await this.waitFor(() => (envelope = this.events.find(event => event.type === 'action' && event.params.origin?.clientId === this.clientId && event.params.origin.clientSeq === clientSeq)?.params), `echo of ${label} clientSeq ${clientSeq}`, 15_000);
    } catch (error) {
      record(this.scenario, `${label}: echo received`, false, { channel, clientSeq, error: error.message, stillPending: this.pending.has(clientSeq) });
      return undefined;
    }
    const sameChannel = envelope.channel === channel;
    const sameType = envelope.action.type === action.type;
    const rejected = envelope.rejectionReason !== undefined;
    const ok = sameChannel && sameType && rejected === expectReject && !this.pending.has(clientSeq);
    const echoDiff = diff(action, envelope.action);
    if (echoDiff.length) note(this.scenario, `${label}: the echoed action differs from the dispatched one`, echoDiff.map(item => ({ path: item.path, sent: item.reduced, echoed: item.snapshot })));
    record(this.scenario, `${label}: echoed${expectReject ? ' as rejection' : ''} with own origin, channel and no pending action`, ok, { clientDispatchable: dispatchable, clientSeq, echoChannel: envelope.channel, sentChannel: channel, serverSeq: envelope.serverSeq, origin: envelope.origin, rejectionReason: envelope.rejectionReason, stillPending: this.pending.has(clientSeq), pendingTotal: this.pending.size });
    const confirmed = this.state.get(channel);
    if (!rejected && optimistic !== undefined && confirmed !== undefined && 'status' in (optimistic ?? {})) {
      record(this.scenario, `${label}: confirmed state matches the optimistic state for status`, (optimistic.status ?? null) === (confirmed.status ?? null) || this.kinds.get(channel) === 'chat', { optimistic: optimistic.status, confirmed: confirmed.status });
    }
    return envelope;
  }

  async request(method, params) {
    try { return { ok: true, result: await this.client.request(method, params) }; }
    catch (error) { return { ok: false, error: error instanceof RpcError ? { code: error.code, message: error.message, data: error.data } : { name: error.name, message: error.message } }; }
  }

  async subscribe(uri, kind) {
    const { result } = await this.client.subscribe(uri);
    const snapshot = result.snapshot;
    this.applySnapshot(snapshot, kind);
    return snapshot;
  }

  async shutdown() { await this.client.shutdown(); await this.pumping.catch(() => {}); }

  compareSummaries(items, label) {
    const differences = items.flatMap(item => { const cached = this.summaries.get(item.resource); if (!cached) return [{ resource: item.resource, missing: true }]; return diff({ title: cached.title, status: cached.status, activity: cached.activity ?? null }, { title: item.title, status: item.status, activity: item.activity ?? null }, item.resource); });
    record(this.scenario, `${label}: root summaries reduced from notifications equal listSessions`, differences.length === 0, differences.length ? differences : undefined);
  }

  duplicatedDeltas() {
    const parts = new Map();
    const duplicates = [];
    for (const event of this.events) {
      if (event.type !== 'action') continue;
      const action = event.params.action;
      if (action.type === 'chat/responsePart' && action.part.kind === 'markdown') parts.set(action.part.id, { serverSeq: event.params.serverSeq, content: action.part.content });
      if (action.type === 'chat/delta') { const part = parts.get(action.partId); if (part && part.content.length && part.content.endsWith(action.content)) duplicates.push({ partId: action.partId, responsePartSeq: part.serverSeq, deltaSeq: event.params.serverSeq, length: action.content.length }); }
    }
    return duplicates;
  }

  report(label) {
    const duplicates = this.duplicatedDeltas();
    record(this.scenario, `${label}: no chat/delta repeats text already carried by its chat/responsePart`, duplicates.length === 0, duplicates.length ? duplicates : undefined);
    if (this.noops.length) note(this.scenario, `${label}: actions that the SDK reducers applied as no-ops`, this.noops);
    if (this.warnings.length) note(this.scenario, `${label}: reducer warnings`, this.warnings);
    if (this.unrouted.length) note(this.scenario, `${label}: envelopes or summaries for channels without local state`, this.unrouted);
    record(this.scenario, `${label}: serverSeq strictly increasing`, this.seqViolations.length === 0, this.seqViolations.length ? this.seqViolations : undefined);
    record(this.scenario, `${label}: no dispatched action left pending`, this.pending.size === 0, this.pending.size ? [...this.pending] : undefined);
  }
}

function sessionShape(state) {
  return state && { resource: state.resource, title: state.title, status: state.status, activity: state.activity ?? null, lifecycle: state.lifecycle, defaultChat: state.defaultChat, chats: (state.chats ?? []).map(chat => ({ resource: chat.resource, status: chat.status, title: chat.title, activity: chat.activity ?? null })), inputNeeded: (state.inputNeeded ?? []).length, activeClients: (state.activeClients ?? []).map(client => client.clientId) };
}
function chatShape(state) {
  return state && { resource: state.resource, status: state.status, title: state.title, activity: state.activity ?? null, activeTurn: state.activeTurn?.id ?? null, turns: (state.turns ?? []).map(turn => ({ id: turn.id, state: turn.state, parts: turn.responseParts.length, kinds: turn.responseParts.map(part => part.kind).join(','), text: turn.message?.text?.slice(0, 40), markdown: turn.responseParts.filter(part => part.kind === 'markdown').map(part => part.content.length) })) };
}
function diff(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap(key => diff(a[key], b[key], `${path}.${key}`));
  }
  return [{ path, reduced: a, snapshot: b }];
}

async function compareWithFreshSnapshot(h, uri, kind, label) {
  const fresh = await h.request('subscribe', { channel: uri });
  if (!fresh.ok) return record(h.scenario, `${label}: fresh snapshot of ${kind}`, false, fresh.error);
  const reduced = h.state.get(uri);
  const shape = kind === 'session' ? sessionShape : chatShape;
  const differences = diff(shape(reduced), shape(fresh.result.snapshot.state));
  return record(h.scenario, `${label}: SDK-reduced ${kind} state equals a fresh host snapshot`, differences.length === 0, differences.length ? differences : undefined);
}

function wireMentions(h, needle) {
  return h.events.some(event => JSON.stringify(event).includes(needle));
}

function firstWorkItem(listed) {
  return listed.ok ? listed.result.items.find(item => /^(?:ahp-session|unfold):\/wi-\d+$/.test(item.resource))?.resource : undefined;
}

async function noAgentStartsHere(h, S, session) {
  const refused = await h.request('createSession', { channel: session, provider: 'unfold', workingDirectories: [pickedFolder] });
  record(S, 'createSession is refused with -32009, because Unfold starts no agent itself', !refused.ok && refused.error.code === -32009, refused.ok ? refused.result : refused.error);
}

async function openWorkItem(h, S, session) {
  const snapshot = await h.subscribe(session, 'session');
  record(S, 'the Work Item is a session under the URI it is listed as', snapshot.resource === session && snapshot.state.resource === session, { snapshotResource: snapshot.resource, stateResource: snapshot.state.resource });
  const chat = snapshot.state.defaultChat;
  record(S, 'defaultChat is ahp-chat://default/<base64url(session URI)> and listed in chats', chat === defaultChatOf(session) && snapshot.state.chats.some(item => item.resource === chat), { defaultChat: chat, derived: defaultChatOf(session) });
  const chatSnapshot = await h.subscribe(chat, 'chat');
  record(S, 'the chat of a Work Item has a turn, its brief', chatSnapshot.state.resource === chat && chatSnapshot.state.turns.length + (chatSnapshot.state.activeTurn ? 1 : 0) > 0, { turns: chatSnapshot.state.turns.length });
  return chat;
}

async function markRead(h, S, session) {
  await h.dispatch(session, { type: 'session/isReadChanged', isRead: true });
  await h.dispatch(session, { type: 'session/isArchivedChanged', isArchived: true });
  record(S, 'SDK-reduced session state has IsRead and IsArchived', (h.state.get(session).status & (READ | ARCHIVED)) === (READ | ARCHIVED), { sessionStatus: h.state.get(session).status });
  await h.waitFor(() => (h.summaries.get(session)?.status & (READ | ARCHIVED)) === (READ | ARCHIVED), 'root summary bits', 5_000).catch(() => {});
  record(S, 'root summary carries IsRead and IsArchived', (h.summaries.get(session)?.status & (READ | ARCHIVED)) === (READ | ARCHIVED), { status: h.summaries.get(session)?.status });
}

async function scenario142(url) {
  const S = 'A-vscode-1.142';
  const h = new Harness(S);
  await h.open(url);
  const clientMeta = { 'vscode.clientConnectionKind': 'remote', 'vscode.telemetryLevel': 0, 'vscode.ahpSessionUris': true };
  const init = await h.request('initialize', { channel: 'ahp-root://', protocolVersions: vscode142Offer, clientId: h.clientId, clientInfo: vscode142Info, _meta: clientMeta, initialSubscriptions: ['ahp-root://'] });
  if (!record(S, 'initialize with 1.0.0, 0.10.0, 0.9.0 and vscode.ahpSessionUris negotiates 1.0.0', init.ok && init.result.protocolVersion === '1.0.0', init.ok ? { protocolVersion: init.result.protocolVersion } : init.error)) return;
  record(S, 'host confirms the vscode.ahpSessionUris capability in InitializeResult._meta', init.result._meta?.['vscode.ahpSessionUris'] === true, init.result._meta);
  for (const snapshot of init.result.snapshots) h.applySnapshot(snapshot, 'root');
  h.lastServerSeq = init.result.serverSeq;
  record(S, 'root snapshot names the unfold agent', h.state.get('ahp-root://')?.agents?.some(agent => agent.provider === 'unfold'), h.state.get('ahp-root://')?.agents?.map(agent => agent.provider));
  await h.dispatch('ahp-root://', { type: 'root/configChanged', config: { 'chat.agent.terminal.autoApprove': { 'npm test': true }, workspaceTrust: { enabled: true, trustedUris: ['file:///tmp/e2e'] }, telemetryLevel: 'off' } });
  const diagnostics = await h.request('getNetworkDiagnosticsInfo', { channel: 'ahp-root://' });
  record(S, 'getNetworkDiagnosticsInfo answered (VS Code extension method)', diagnostics.ok, diagnostics.ok ? diagnostics.result : diagnostics.error);
  const listed = await h.request('listSessions', { channel: 'ahp-root://' });
  for (const item of listed.ok ? listed.result.items : []) h.summaries.set(item.resource, item);
  const session = firstWorkItem(listed);
  if (!record(S, 'listSessions lists the demo\'s Work Items as ahp-session:/wi-<id>', session?.startsWith('ahp-session:/wi-'), listed.ok ? listed.result.items.map(item => item.resource) : listed.error)) return;
  await noAgentStartsHere(h, S, `ahp-session:/${randomUUID()}`);
  const chat = await openWorkItem(h, S, session);
  await h.dispatch(session, { type: 'session/activeClientSet', activeClient: { clientId: h.clientId, tools: [] } });
  record(S, 'SDK-reduced session lists this client as active', h.state.get(session).activeClients.some(client => client.clientId === h.clientId));
  await h.dispatch(chat, { type: 'chat/isReadChanged', isRead: true });
  record(S, 'SDK-reduced chat state has IsRead after chat/isReadChanged', (h.state.get(chat).status & READ) === READ, { chatStatus: h.state.get(chat).status });
  await markRead(h, S, session);
  record(S, 'AhpStateMirror tracks the ahp-session channel and agrees on status', h.mirror.getSession(session)?.status === h.state.get(session).status, { mirror: h.mirror.getSession(session)?.status, reduced: h.state.get(session).status });
  await compareWithFreshSnapshot(h, session, 'session', 'before disconnect');
  await compareWithFreshSnapshot(h, chat, 'chat', 'before disconnect');
  const name = session.slice('ahp-session:/'.length);
  record(S, 'the provider spelling unfold:/wi-<id> never reached this client', !wireMentions(h, `unfold:/${name}`));
  const listedBefore = await h.request('listSessions', { channel: 'ahp-root://' });
  if (listedBefore.ok) h.compareSummaries(listedBefore.result.items, 'first connection');
  h.report('first connection');
  const lastSeen = h.lastServerSeq;
  const before = { session: sessionShape(h.state.get(session)), chat: chatShape(h.state.get(chat)) };
  await h.shutdown();

  await h.open(url);
  const reconnected = await h.request('reconnect', { channel: 'ahp-root://', clientId: h.clientId, lastSeenServerSeq: lastSeen, subscriptions: ['ahp-root://', session, chat], _meta: clientMeta });
  if (!record(S, 'reconnect as the first message on a new connection returns {type:"snapshot"} with one snapshot per requested subscription, in order', reconnected.ok && reconnected.result.type === 'snapshot' && reconnected.result.snapshots.map(snapshot => snapshot.resource).join() === ['ahp-root://', session, chat].join(), reconnected.ok ? reconnected.result.snapshots?.map(snapshot => snapshot.resource) : reconnected.error)) return;
  const [rootAgain, sessionAgain, chatAgain] = reconnected.result.snapshots;
  h.applySnapshot(rootAgain, 'root'); h.applySnapshot(sessionAgain, 'session'); h.applySnapshot(chatAgain, 'chat');
  h.lastServerSeq = Math.max(...reconnected.result.snapshots.map(snapshot => snapshot.fromSeq));
  record(S, 'read and archive bits survive reconnect', (sessionAgain.state.status & (READ | ARCHIVED)) === (READ | ARCHIVED) && (chatAgain.state.status & READ) === READ, { sessionStatus: sessionAgain.state.status, chatStatus: chatAgain.state.status });
  const afterDiff = [...diff(before.session, sessionShape(sessionAgain.state), '.session'), ...diff(before.chat, chatShape(chatAgain.state), '.chat')];
  record(S, 'state reduced before disconnect equals snapshots after reconnect', afterDiff.length === 0, afterDiff.length ? afterDiff : undefined);
  const relisted = await h.request('listSessions', { channel: 'ahp-root://' });
  for (const entry of relisted.ok ? relisted.result.items : []) h.summaries.set(entry.resource, entry);
  const item = relisted.ok ? relisted.result.items.find(entry => entry.resource === session) : undefined;
  record(S, 'the reconnected connection is usable without initialize, and lists the Work Item with both bits', item && (item.status & (READ | ARCHIVED)) === (READ | ARCHIVED), relisted.ok ? { status: item?.status } : relisted.error);
  await h.dispatch(session, { type: 'session/isReadChanged', isRead: false });
  record(S, 'unread after reconnect clears only IsRead', (h.state.get(session).status & (READ | ARCHIVED)) === ARCHIVED, { status: h.state.get(session).status });
  await h.dispatch(session, { type: 'session/isReadChanged', isRead: true });
  h.report('second connection');
  await h.shutdown();

  const sdkReconnect = new Harness(`${S}-sdk-reconnect`, h.clientId);
  await sdkReconnect.open(url);
  let typed;
  try { typed = { ok: true, result: await sdkReconnect.client.reconnect({ clientId: h.clientId, lastSeenServerSeq: h.lastServerSeq, subscriptions: ['ahp-root://', session, chat] }) }; }
  catch (error) { typed = { ok: false, error: { code: error.code, message: error.message } }; }
  const typedSession = typed.ok ? typed.result.snapshots?.find(snapshot => snapshot.resource === session) : undefined;
  record(S, 'SDK typed reconnect() (it cannot carry _meta) for a client that declared vscode.ahpSessionUris keeps the ahp-session spelling', typed.ok && typedSession?.state.resource === session && typedSession?.state.defaultChat === chat, typed.ok ? typed.result.snapshots?.map(snapshot => snapshot.resource) : typed.error);
  await sdkReconnect.shutdown();

  const stranger = new Harness(`${S}-unknown-reconnect`);
  await stranger.open(url);
  const unknown = await stranger.request('reconnect', { channel: 'ahp-root://', clientId: stranger.clientId, lastSeenServerSeq: 0, subscriptions: ['ahp-root://'] });
  record(S, 'reconnect for a clientId this process never initialized is refused with -32008', !unknown.ok && unknown.error.code === -32008, unknown.ok ? unknown.result : unknown.error);
  const fallback = await stranger.request('initialize', { channel: 'ahp-root://', protocolVersions: vscode142Offer, clientId: stranger.clientId, clientInfo: vscode142Info, _meta: clientMeta, initialSubscriptions: ['ahp-root://'] });
  record(S, 'the same connection can initialize after the refused reconnect', fallback.ok && fallback.result.protocolVersion === '1.0.0', fallback.ok ? { protocolVersion: fallback.result.protocolVersion } : fallback.error);
  await stranger.shutdown();
}

async function scenario141(url) {
  const S = 'B-vscode-1.141';
  const h = new Harness(S);
  await h.open(url);
  const init = await h.request('initialize', { channel: 'ahp-root://', protocolVersions: ['0.10.0', '0.9.0', '0.7.0', '0.6.0', '0.5.2', '0.5.1'], clientId: h.clientId, clientInfo: windowInfo141, initialSubscriptions: ['ahp-root://'] });
  if (!record(S, 'initialize with the 1.141 offer, clientInfo vscode-agents-window and no _meta', init.ok && init.result.protocolVersion === '0.9.0' && init.result._meta === undefined, init.ok ? { protocolVersion: init.result.protocolVersion, _meta: init.result._meta } : init.error)) return;
  for (const snapshot of init.result.snapshots) h.applySnapshot(snapshot, 'root');
  h.lastServerSeq = init.result.serverSeq;
  const listed = await h.request('listSessions', { channel: 'ahp-root://' });
  for (const item of listed.ok ? listed.result.items : []) h.summaries.set(item.resource, item);
  const session = firstWorkItem(listed);
  if (!record(S, 'the Work Items are listed to 1.141 as unfold:/wi-<id>', session?.startsWith('unfold:/wi-'), listed.ok ? listed.result.items.map(item => item.resource) : listed.error)) return;
  await noAgentStartsHere(h, S, `unfold:/${randomUUID()}`);
  const chat = await openWorkItem(h, S, session);
  await markRead(h, S, session);
  record(S, 'AhpStateMirror ignores unfold:/ session channels (SDK routes sessions only by the ahp-session: prefix)', h.mirror.getSession(session) === undefined, { mirrorHasSession: h.mirror.getSession(session) !== undefined });
  record(S, 'a 1.141 client never sees the ahp-session spelling of a Work Item', !wireMentions(h, `ahp-session:/${session.slice('unfold:/'.length)}`));
  await compareWithFreshSnapshot(h, session, 'session', 'end');
  await compareWithFreshSnapshot(h, chat, 'chat', 'end');
  const listedEnd = await h.request('listSessions', { channel: 'ahp-root://' });
  if (listedEnd.ok) h.compareSummaries(listedEnd.result.items, 'end');
  h.report('connection');
  await h.shutdown();
}

async function scenarioPureSdk(url) {
  const S = 'C-pure-sdk-default';
  const h = new Harness(S);
  await h.open(url);
  let init;
  try { init = { ok: true, result: await h.client.initialize({ clientId: h.clientId, protocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS], initialSubscriptions: ['ahp-root://'] }) }; }
  catch (error) { init = { ok: false, error: { code: error.code, message: error.message, data: error.data } }; }
  if (!record(S, `SDK initialize() with SUPPORTED_PROTOCOL_VERSIONS ${JSON.stringify(SUPPORTED_PROTOCOL_VERSIONS)}`, init.ok && init.result.protocolVersion === '1.0.0', init.ok ? { protocolVersion: init.result.protocolVersion } : init.error)) return;
  for (const snapshot of init.result.snapshots) h.applySnapshot(snapshot, 'root');
  const listed = await h.request('listSessions', { channel: 'ahp-root://' });
  const session = firstWorkItem(listed);
  if (!record(S, 'a client without vendor _meta sees the Work Items as ahp-session:/wi-<id>', session?.startsWith('ahp-session:/wi-'), listed.ok ? listed.result.items.map(item => item.resource) : listed.error)) return;
  const chat = await openWorkItem(h, S, session);
  await h.dispatch(chat, { type: 'chat/isReadChanged', isRead: true });
  record(S, 'chat IsRead set in SDK-reduced state', (h.state.get(chat).status & READ) === READ);
  const rootFresh = await h.request('subscribe', { channel: 'ahp-root://' });
  record(S, 'SDK-reduced root activeSessions equals a fresh root snapshot', h.state.get('ahp-root://').activeSessions === rootFresh.result?.snapshot.state.activeSessions, { reduced: h.state.get('ahp-root://').activeSessions, snapshot: rootFresh.result?.snapshot.state.activeSessions });
  record(S, 'AhpStateMirror tracks the session', h.mirror.getSession(session) !== undefined);
  h.report('connection');
  await h.shutdown();
}

async function negotiationOnly(url, offered, label) {
  const S = 'D-negotiation';
  const h = new Harness(S);
  await h.open(url);
  let outcome;
  try { outcome = { ok: true, result: await h.client.initialize({ clientId: h.clientId, protocolVersions: offered, initialSubscriptions: ['ahp-root://'] }) }; }
  catch (error) { outcome = { ok: false, error: { name: error.name, code: error.code, message: error.message, data: error.data } }; }
  if (!outcome.ok) await h.waitFor(() => h.client.connectionState.status === 'closed', 'connection close', 3_000).catch(() => {});
  await sleep(300);
  const closed = h.client.connectionState.status === 'closed';
  const closeInfo = h.transport.lastClose;
  await h.shutdown();
  return { label, offered, outcome, closed, closeInfo };
}

async function scenarioNegotiation(url) {
  const S = 'D-negotiation';
  const only1 = await negotiationOnly(url, ['1.0.0'], '1.0.0 alone');
  record(S, '1.0.0 alone negotiates 1.0.0', only1.outcome.ok && only1.outcome.result.protocolVersion === '1.0.0', only1);
  const unsupported = await negotiationOnly(url, ['2.0.0', '0.8.0'], 'unsupported only');
  record(S, 'an offer with no version in either baseline: -32005 with data.supportedVersions and the connection closed', !unsupported.outcome.ok && unsupported.outcome.error.code === -32005 && Array.isArray(unsupported.outcome.error.data?.supportedVersions) && unsupported.closed, unsupported);
  const order = await negotiationOnly(url, ['0.9.0', '1.0.0'], 'order 0.9.0, 1.0.0');
  record(S, 'offer order 0.9.0, 1.0.0 negotiates the highest, 1.0.0', order.outcome.ok && order.outcome.result.protocolVersion === '1.0.0', { protocolVersion: order.outcome.result?.protocolVersion, error: order.outcome.error });
  const patch = await negotiationOnly(url, ['0.9.3', '0.9.1'], 'patch 0.9.3');
  record(S, 'highest offered 0.9.x is returned as the exact string', patch.outcome.ok && patch.outcome.result.protocolVersion === '0.9.3', { protocolVersion: patch.outcome.result?.protocolVersion, error: patch.outcome.error });
  const malformed = await negotiationOnly(url, ['1.0', '0.9.0'], 'malformed');
  record(S, 'a malformed entry is refused with -32602', !malformed.outcome.ok && malformed.outcome.error.code === -32602, { outcome: malformed.outcome.ok ? { protocolVersion: malformed.outcome.result.protocolVersion } : malformed.outcome.error, closed: malformed.closed });
}

async function scenarioMultiHost(url) {
  const S = 'E-multihost-default';
  const wireFile = join(logDir, `wire-${stamp}-${S}.jsonl`);
  const { multi, host } = await MultiHostClient.single({ id: 'unfold', label: 'Unfold demo', reconnectPolicy: disabledPolicy(), clientConfig: { requestTimeoutMs: 10_000 }, transportFactory: async () => new LoggingTransport(await WebSocketTransport.connect(url), (direction, message) => appendFileSync(wireFile, JSON.stringify({ t: new Date().toISOString(), direction, message }) + '\n')) });
  const states = [{ status: host.state.status }];
  const events = multi.hostEvents();
  const collect = (async () => { for await (const event of events) { states.push({ type: event.type, status: event.state?.status, error: event.lastError ? { name: event.lastError.name, message: event.lastError.message, code: event.lastError.code, data: event.lastError.data } : undefined }); if (event.state?.status === 'failed' || event.state?.status === 'connected') break; } })();
  await Promise.race([collect, sleep(8000)]);
  record(S, `MultiHostClient.single (offers [PROTOCOL_VERSION] = ['${PROTOCOL_VERSION}']) connects to the host`, host.state.status === 'connected' || states.some(state => state.status === 'connected'), states);
  await multi.shutdown();
}

function summarize() {
  const scenarios = [...new Set(results.map(item => item.scenario))];
  console.log('\nPass counts per profile:');
  for (const scenario of scenarios) {
    const own = results.filter(item => item.scenario === scenario);
    console.log(`  ${scenario.padEnd(32)} ${own.filter(item => item.ok).length}/${own.length}`);
  }
  const failed = results.filter(item => !item.ok);
  writeFileSync(join(logDir, `results-${stamp}.json`), JSON.stringify({ stamp, results, findings }, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed against @microsoft/agent-host-protocol ${sdkVersion}; wire logs, notes and results in ${logDir}`);
  return failed.length;
}

const sdkVersion = JSON.parse(readFileSync(join(appRoot, 'node_modules/@microsoft/agent-host-protocol/package.json'), 'utf8')).version;
const cleanups = [];
const stop = async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); };
const watchdog = setTimeout(() => {
  record('run', `finished within ${runBudgetMs / 1000} seconds`, false, 'the run budget ran out; the last PASS or FAIL line shows where it stopped');
  summarize();
  process.exit(1);
}, runBudgetMs);
let failures;
try {
  const { server } = await fixture({ after: cleanup => cleanups.push(cleanup) });
  const { cookie } = await login(server.url, 'op-1', password);
  const tokenA = await issueToken(server.url, cookie, 'VS Code 1.142 on sdk-e2e');
  const tokenB = await issueToken(server.url, cookie, 'VS Code 1.141 on sdk-e2e');
  const tokenC = await issueToken(server.url, cookie, 'sdk-e2e-pure');
  record('setup', 'POST /api/agent-host/tokens issues a connection token as the extension does', typeof tokenA.token === 'string' && tokenA.vscodeSetting?.entry?.connectionToken === tokenA.token, { address: tokenA.address, settingKey: tokenA.vscodeSetting?.key, entryName: tokenA.vscodeSetting?.entry?.name });
  const urlOf = token => `${server.url.replace(/^http/, 'ws')}/?tkn=${token.token}`;
  const run = async (name, fn) => { try { return await fn(); } catch (error) { record(name, 'scenario threw', false, { message: error.message, stack: error.stack?.split('\n').slice(0, 4).join(' | ') }); } };
  await run('A-vscode-1.142', () => scenario142(urlOf(tokenA)));
  await run('B-vscode-1.141', () => scenario141(urlOf(tokenB)));
  await run('C-pure-sdk-default', () => scenarioPureSdk(urlOf(tokenC)));
  await run('D-negotiation', () => scenarioNegotiation(urlOf(tokenC)));
  await run('E-multihost-default', () => scenarioMultiHost(urlOf(tokenC)));
} catch (error) {
  record('setup', 'start Unfold on a stand-in Ploeg and issue connection tokens', false, error.message);
} finally {
  clearTimeout(watchdog);
  failures = summarize();
  await stop();
}
process.exit(failures ? 1 : 0);
