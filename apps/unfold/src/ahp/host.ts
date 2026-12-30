import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { escapeMathDelimiters } from '../markdown.ts';
import type { AgentHostView, Store } from '../store.ts';
import type { AppConfig, Repository, User } from '../types.ts';
import type { PersonProof } from '../person-proof.ts';
import type { PloegAttribution } from '../ploeg-attribution.ts';
import { repositoriesDirectory, repositoryFolderNames, sessionConfigCompletions } from './session-config.ts';
import { TrackerAutomations, automationsChannel, autonomousAutomationsMeta, isAutomationsChannel } from './automations.ts';
import { WebSocketConnection, connectionToken, isWebSocketUpgrade, rejectUpgrade, upgradeToWebSocket } from './websocket.ts';
import { Heartbeats, RememberedClients, ServerSequence, heartbeatCheckMs, restoreActiveClients, saveActiveClients } from './continuity.ts';
import { customizationRefusal, rootConfigRefusal } from './customizations.ts';
import { knownSecrets, plainRedactedText, withoutKnownSecrets } from '../redaction.ts';
import { clientTerminalState, clientTerminalUri, maxClientTerminals, noClientShell, noClientTerminals, parseTerminalChannel, readOnlyTerminal } from './terminals.ts';
import { catalogOf, isActionKnownToVersion, negotiateProtocolVersion, oldestBaseline, speaksCatalog, supportedVersions } from './versions.ts';
import { ChatAsks, type ChatAskService } from './asks.ts';
import { WorkItemSideChats, chatUrisClientMeta, parseSideChatUri, sideChatCapabilities, sideChatOrigin, sideChatText, sideChatUri, sideChatWithoutContextMeta, type SideChat } from './side-chats.ts';
import { parseRunChannel, runChatChannel, type Spelling } from './runs.ts';
import { WorkItemSessions, isPullRequestBannerPrompt, isWorkItemSession, workItemBannerReply, workItemChatState, workItemIdOf, workItemMessageRefusal, workItemQuestions, workItemRefusal, workItemRefusals, workItemRunChatState, workItemSessionState, workItemStatus, workItemSummary, type RoutedAction, type WorkItemRecord } from './work-items.ts';
import { RunLive, type LiveAction } from './run-live.ts';
import { WorkItemCommands, openShiftOf, promptClosedActions, promptInputNeeded, promptOpenActions, restartable, takesNotes, withPrompts, workItemCommandText, type WorkItemPrompt } from './work-item-commands.ts';
import { PloegClient, PloegError, type PloegDetail } from '../ploeg.ts';
import type { PloegContractGate } from '../ploeg-compatibility.ts';
import { refusalPlacement, refusalReply } from './refusals.ts';
import { forwardedMessage, messageLimits } from './attachments.ts';
import { editorLink, openElsewherePart, withLeadingPart, type EditorTarget, type EditorWindow } from './editor-window.ts';
import { ChatSessions, chatChatUri, chatProvider, chatSessionUri } from './chats.ts';
import type { ChatService } from '../chat/service.ts';
import { accountDisabled } from '../identity/accounts.ts';
import { agentHostOriginAllowed, renewedExpiry, reportUnlistedOrigin, upgradeToken } from './upgrade-auth.ts';
import { catalogueMessage, publicError } from '../error-catalogue.ts';
import { requestUrl } from '../request-url.ts';

export { repositoriesDirectory, repositoryFolderNames } from './session-config.ts';
export { MalformedVersion, negotiateProtocolVersion, protocolBaselines, protocolVersion, supportedVersions } from './versions.ts';
export const provider = 'unfold';
const rootChannel = 'ahp-root://';
const applicationVersion = (() => { try { return String(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version); } catch { return 'unknown'; } })();
const tokenCheckMs = 60_000;
const maxKnownClients = 1000;

/** The decoded path of a `file:` URI the folder picker names, without a trailing slash; undefined for any other URI. */
function pickerPath(uri: unknown): string | undefined {
  try { const url = new URL(String(uri)); return url.protocol === 'file:' ? decodeURIComponent(url.pathname).replace(/(.)\/+$/, '$1') : undefined; } catch { return undefined; }
}

/** Logs a request the host cannot answer, by its method and path only, so a client's next unexpected request shows in the pod logs. */
function logUnanswered(method: string, uri?: unknown): void {
  const path = uri === undefined ? undefined : pickerPath(uri) ?? String(uri).split(/[?#]/)[0].slice(0, 300);
  console.error(JSON.stringify({ level: 'warn', event: 'agent_host.unanswered_request', method: method.slice(0, 80), ...(path !== undefined ? { path } : {}) }));
}

/** Each repository's folder on this host as the Agents window's folder picker lists it, by repository id: the path a client puts after the host's connection authority to start a session there. */
export function repositoryFolderPaths(repositories: readonly Repository[]): Map<string, string> {
  const base = new URL(repositoriesDirectory).pathname;
  return new Map([...repositoryFolderNames(repositories)].map(([id, name]) => [id, `${base}/${name}`]));
}

/**
 * What VS Code shows for a repository as the session's project: `Unfold · <folder>`. Until 2026-10-17 it was also the
 * folder's name, so a working directory picked then still names the repository this way.
 */
export function repositoryWorkspaceNames(repositories: readonly Repository[]): Map<string, string> {
  return new Map([...repositoryFolderNames(repositories)].map(([id, folder]) => [id, `Unfold · ${folder}`]));
}

/** The `initialize` and `InitializeResult` `_meta` key by which VS Code declares it addresses sessions as `ahp-session:/<id>`. */
export const sessionUrisMeta = 'vscode.ahpSessionUris';

/** How a client spells session channels: by the provider for a VS Code window that does not declare {@link sessionUrisMeta}, as 1.141 does, and as `ahp-session` for every other client. */
export type SessionScheme = typeof provider | 'ahp-session';

const vscodeWindows = new Set(['vscode-editor-window', 'vscode-agents-window']);

function describedClient(clientInfo: unknown): { name?: string; version?: string } {
  const info = (clientInfo && typeof clientInfo === 'object' ? clientInfo : {}) as Record<string, unknown>;
  const field = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 100) : undefined;
  const name = field(info.name); const version = field(info.version);
  return { ...(name ? { name } : {}), ...(version ? { version } : {}) };
}

/** VS Code's own host rule: only a client whose `clientInfo` names a VS Code window and that does not declare {@link sessionUrisMeta} gets the provider spelling. */
export function sessionSchemeFor(clientInfo: unknown, meta: unknown): SessionScheme {
  const name = (clientInfo as { name?: unknown } | undefined)?.name;
  return typeof name === 'string' && vscodeWindows.has(name) && (meta as Record<string, unknown> | undefined)?.[sessionUrisMeta] !== true ? provider : 'ahp-session';
}

type Json = Record<string, any>;
type Client = { id: string; clientId?: string; scheme: SessionScheme; protocolVersion: string; connection: WebSocketConnection; user: User; token: string; checkedAt: number; connectedAt: string; clientInfo?: { name?: string; version?: string }; subscriptions: Set<string>; initialized: boolean; activeSessions?: number; terminals?: Map<string, unknown>; offersSideChats?: boolean };
/** One initialized connection as its owner sees it in `GET /api/agent-host`. */
export type AttachedClient = { name?: string; version?: string; protocolVersion: string; connectedAt: string; tokenId: string };
/** The session a link into the person's Agents window names, in that window's spelling, and whether an Agents window of theirs is attached now. */
export type AgentsWindowTarget = { session: string; attached: boolean };
type View = Pick<Client, 'user' | 'scheme' | 'protocolVersion'>;
type Origin = { clientId: string; clientSeq: number };
type ChannelKind = 'session' | 'chat';
type TokenRecord = { userId: string; name: string; role: User['role']; label: string; createdAt: string; expiresAt?: string; signIn?: string };

/** A session's channel in a client's spelling. VS Code 1.141 names it by the provider; VS Code 1.142 by `ahp-session`. */
export const sessionChannel = (id: string, scheme: SessionScheme = provider) => `${scheme}:/${id}`;
/** A session's default chat, in the shape VS Code derives from the session URI in the same spelling. */
export const chatChannel = (id: string, scheme: SessionScheme = provider) => `ahp-chat://default/${Buffer.from(sessionChannel(id, scheme)).toString('base64url')}`;

/** Parses a session or chat channel in its current or earlier spelling into its kind and public session id. */
export function parseChannel(uri: string): { kind: ChannelKind; id: string; run?: string } | undefined {
  const run = parseRunChannel(uri);
  if (run) return { kind: 'chat', ...run };
  const plain = /^(unfold|unfold-chat|ahp-session|ahp-chat):\/([A-Za-z0-9_-]{1,80})$/.exec(uri);
  if (plain) return { kind: plain[1] === 'ahp-chat' ? 'chat' : 'session', id: plain[2] };
  const chat = /^ahp-chat:\/\/default\/([A-Za-z0-9_-]{1,400})$/.exec(uri);
  if (!chat) return undefined;
  const owner = parseChannel(Buffer.from(chat[1], 'base64url').toString('utf8'));
  return owner?.kind === 'session' ? { kind: 'chat', id: owner.id } : undefined;
}
const sessionIdFrom = (uri: string) => parseChannel(uri)?.id;
const subscribedSessionId = (uri: string) => sessionIdFrom(uri) ?? parseTerminalChannel(uri)?.sessionId;
const clientTurnId = /^[A-Za-z0-9_.:-]{1,128}$/;
/** The Work Item session and chat id of a side chat's URI, in any spelling of the session. */
function parseSideChat(uri: string): { publicId: string; chatId: string } | undefined {
  const side = parseSideChatUri(uri);
  const owner = side ? parseChannel(side.session) : undefined;
  return side && owner?.kind === 'session' && isWorkItemSession(owner.id) ? { publicId: owner.id, chatId: side.chatId } : undefined;
}
type FoundSideChat = { chat: SideChat; entry: WorkItemRecord };
const sideChatUnread = 'Unfold could not read this Work Item from Ploeg. Try again in a minute.';
const channelKey = (uri: string) => { if (isAutomationsChannel(uri)) return automationsChannel; const parsed = parseChannel(uri); const side = parsed ? undefined : parseSideChat(uri); return parsed ? `${parsed.kind}:${parsed.id}${parsed.run ? `:${parsed.run}` : ''}` : side ? `side:${side.publicId}:${side.chatId}` : uri; };

/** Keeps the dollar signs of every Markdown part a client receives literal, so VS Code's chat typesets no maths. */
const plainDollars = (_key: string, value: unknown) => value && typeof value === 'object' && (value as Json).kind === 'markdown' && typeof (value as Json).content === 'string' ? { ...(value as Json), content: escapeMathDelimiters((value as Json).content) } : value;
/** Why `chat/configChanged` (AHP 1.1) is refused: no configuration property is `chatMutable`, because a budget or approval change must pass the browser's authorization. */
export const chatConfigRefusal = 'Unfold sets configuration per session, not per chat: change it on the session channel with session/configChanged, under the same rules as the browser.';
/** Why the resource writes are refused with `-32009`: the host's files are not the person's workspace, and a Run's workspace changes only through its Team. */
export const resourceWriteRefusal = 'This host does not let a client write, copy, move, delete or create files: a Run\'s workspace changes only through its Team, and its result is the candidate you review.';
/** Why `vscode/collectAgentHostDebugLogs` is refused: the host's logs cover every person's sessions, so they stay with the workbench's administrator. */
export const debugLogsRefusal = 'This host keeps its logs on the workbench, where they cover every person\'s sessions; ask its administrator for them. VS Code exports its own logs without them.';
/** Why `authenticate` is refused with `-32602` for every resource: no agent advertises a protected resource, so the host takes no token, ID token or account from a client beyond its connection token. */
export const authenticateRefusal = 'Unfold advertises no protected resource to sign in to: your connection token already identifies you, so this host takes no other token.';
const resourceWrites = new Set(['resourceWrite', 'resourceCopy', 'resourceDelete', 'resourceMove', 'resourceMkdir']);
const noSuchSession = 'Unfold has no such session, or it is not yours. Reopen it from the Unfold view.';
const codes = { parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603, sessionNotFound: -32001, providerNotFound: -32002, sessionExists: -32003, turnInProgress: -32004, unsupportedVersion: -32005, authRequired: -32007, notFound: -32008, permissionDenied: -32009, conflict: -32011 };

class RpcError extends Error { code: number; data?: unknown; constructor(code: number, message: string, data?: unknown) { super(message); this.code = code; this.data = data; } }


const statusBits = { idle: 1, error: 2, inProgress: 8, inputNeeded: 24, isRead: 32, isArchived: 64 };
const activityMask = 31;
const needingInput = (status: number) => (status & ~activityMask) | statusBits.inputNeeded;
type ViewFlag = { channel: 'session' | 'chat'; field: 'isRead' | 'isArchived'; bit: number };
const viewFlags = new Map<string, ViewFlag>([
  ['session/isReadChanged', { channel: 'session', field: 'isRead', bit: statusBits.isRead }],
  ['session/isArchivedChanged', { channel: 'session', field: 'isArchived', bit: statusBits.isArchived }],
  ['chat/isReadChanged', { channel: 'chat', field: 'isRead', bit: statusBits.isRead }],
  ['chat/isArchivedChanged', { channel: 'chat', field: 'isArchived', bit: statusBits.isArchived }],
]);

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
/** The identifier of a connection token: the SHA-256 digest the workbench stores instead of the token. */
export const agentHostTokenId = digest;


export class AgentHost {
  readonly config: AppConfig;
  readonly store: Store;
  readonly clients = new Set<Client>();
  private readonly queryTokens = new Set<string>();
  private readonly unlistedOrigins = new Map<string, number>();
  private readonly sequence: ServerSequence;
  /** The last sequence number the host gave an action. It never moves backwards, also not across a restart. */
  get serverSeq(): number { return this.sequence.current; }
  set serverSeq(next: number) { this.sequence.advanceTo(next); }
  private readonly activeClients: Map<string, Map<string, Json>>;
  private readonly knownClients: RememberedClients<SessionScheme>;
  private readonly heartbeats = new Heartbeats<Client>();
  private readonly heartbeat: ReturnType<typeof setInterval>;
  private readonly departing = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly lostSessions = new WeakMap<Client, string[]>();
  /** How long an active client whose last connection closed keeps its place, waiting for its reconnect: 30 seconds, as in VS Code's own host. */
  activeClientGraceMs = 30_000;
  /** The host's clock for provisional-session expiry; a test replaces it. */
  clock: () => number = () => Date.now();
  private readonly editorWindows = new Map<string, EditorWindow>();
  private timer?: ReturnType<typeof setInterval>;
  private closed = false;

  private readonly chatAsks: ChatAsks;
  private readonly sideChats: WorkItemSideChats;
  private readonly ploegClients: PloegClient[];
  /** Ploeg's tracker routes as a read-only automation catalogue. */
  readonly automations: TrackerAutomations;
  /** Ploeg's Work Items as read-only sessions. */
  readonly workItems: WorkItemSessions;
  /** The confirmed commands a person gives those Work Items. */
  readonly workItemCommands: WorkItemCommands;
  /** What Ploeg records of a watched running Run: its transcript and pod logs. */
  readonly runLive: RunLive;
  /** The person's conversations with Unfold, the `unfold-chat` agent. */
  readonly chats: ChatSessions;

  private readonly redact: (text: string) => string;

  constructor(config: AppConfig, store: Store, contract?: PloegContractGate) {
    this.config = config; this.store = store;
    const secrets = knownSecrets(config);
    this.redact = text => plainRedactedText(withoutKnownSecrets(text, secrets));
    this.sequence = new ServerSequence(store);
    this.knownClients = new RememberedClients(store, maxKnownClients);
    this.activeClients = restoreActiveClients(store);
    for (const clientId of new Set([...this.activeClients.values()].flatMap(clients => [...clients.keys()]))) this.awaitReturn(clientId);
    this.heartbeat = setInterval(() => this.checkHeartbeats(), heartbeatCheckMs);
    this.heartbeat.unref();
    this.chatAsks = new ChatAsks();
    this.sideChats = new WorkItemSideChats(store, this.chatAsks);
    this.ploegClients = [new PloegClient(config, contract), new PloegClient(config, contract)];
    this.automations = new TrackerAutomations(config, {
      watchers: () => [...new Map([...this.clients].filter(client => client.initialized && [...client.subscriptions].some(isAutomationsChannel)).map(client => [client.user.id, client.user])).values()],
      publish: (userId, action) => this.broadcast(automationsChannel, action, undefined, client => client.user.id === userId),
      workspaceFolder: repositoryId => { const name = repositoryFolderNames(this.config.repositories).get(repositoryId); return name ? `${repositoriesDirectory}/${encodeURIComponent(name)}` : undefined; },
    }, this.ploegClients[0]);
    this.workItems = new WorkItemSessions(config, {
      viewers: () => [...new Map([...this.clients].filter(client => client.initialized).map(client => [client.user.id, client.user])).values()],
      listed: (user, change) => this.announceWorkItems(user, change),
      transcript: (entry, actions) => this.publishWorkItemTranscript(entry, actions),
    }, this.ploegClients[1]);
    this.workItemCommands = new WorkItemCommands(store, this.workItems.client, config.maxBudgetUsd);
    this.runLive = new RunLive(this.workItems.client, {
      watchers: (publicId, toolCallId, terminal) => [...new Map([...this.clients].filter(client => client.initialized && [...client.subscriptions].some(channel => channel === terminal || (parseChannel(channel)?.id === publicId && parseChannel(channel)?.run === toolCallId))).map(client => [client.user.id, client.user])).values()],
      publish: (publicId, toolCallId, terminal, team, actions) => this.publishRunLive(publicId, toolCallId, terminal, team, actions),
    }, this.redact);
    const own = (ownerId: string) => (client: Client) => client.user.id === ownerId;
    this.chats = new ChatSessions(store, {
      broadcast: (channel, action, ownerId) => this.broadcast(channel, action, undefined, own(ownerId)),
      root: (method, params, ownerId) => this.notify(rootChannel, method, viewer => ({ channel: rootChannel, ...params(viewer) }), own(ownerId)),
      view: (userId, publicId) => this.store.agentHostView(userId, publicId),
      activeClients: publicId => this.activeClientsOf(publicId),
    });
  }

  /** Connects the chat service, so the Agents window lists the "Unfold" chat agent beside "Unfold teams" (Unfold ADR 0049, proposed). */
  useChat(service: ChatService): void { this.chats.service = service; }

  /** Connects the Ask service, so a person can ask about a session's Work Item from its chat without reaching the team (system ADR-0031). */
  useAsks(service: ChatAskService | undefined): void { this.chatAsks.service = service; }

  /** Sends each Ploeg change made from an editor with its person's token when one can be had (Unfold ADR 0055). */
  usePersonProof(proof: PersonProof | undefined, attribution?: PloegAttribution): void { for (const client of this.ploegClients) client.usePersonProof(proof, attribution); }

  private persistActiveClients(): void { saveActiveClients(this.store, this.activeClients); }

  /** Connection tokens expire after `auth.sessionHours` without use, and never outlive the sign-in that issued them. */
  issueToken(user: User, label = 'agent host', signIn?: string): string {
    const token = connectionToken();
    const key = digest(token);
    const bound = signIn && this.store.liveSignIn(signIn) ? signIn : undefined;
    const now = Date.now();
    const signInEnds = bound ? Date.parse(this.store.signInExpiresAt(bound) ?? '') : NaN;
    const expiresAt = Number.isFinite(signInEnds) ? Math.min(now + this.lifetimeMs(), signInEnds) : now + this.lifetimeMs();
    this.store.transaction(() => {
      this.store.setSecret(`ahp-token:${key}`, { userId: user.id, name: user.name, role: user.role, label, createdAt: new Date(now).toISOString(), expiresAt: new Date(expiresAt).toISOString(), ...(bound ? { signIn: bound } : {}) } satisfies TokenRecord);
      if (bound) this.store.setSecret(`ahp-sign-in:${bound}`, [...(this.store.getSecret<string[]>(`ahp-sign-in:${bound}`) ?? []), key]);
    });
    return token;
  }

  /** Remembers the VS Code editor window a person's extension registered last, so links in their Agents window open panels there. */
  rememberEditorWindow(user: User, window: EditorWindow): void { this.editorWindows.set(user.id, window); }

  /** Forgets a person's editor window; links in their Agents window then open only the browser. */
  forgetEditorWindow(user: User): boolean { return this.editorWindows.delete(user.id); }

  private openElsewhere(user: User, target: EditorTarget, page: string, noun: string, partId: string, pullRequest?: { url: string; number: number | null }): Json | undefined {
    const window = this.editorWindows.get(user.id);
    return openElsewherePart(partId, { editor: window ? editorLink(window, target, this.config.baseUrl) : '', page, ...(pullRequest ? { pullRequest } : {}) }, noun);
  }

  /** Who handed a Work Item off, as this person reads it: "you", the person's name, or their Ploeg id when Unfold does not know them. */
  private handedOffBy(user: User, workItemId: string): string | undefined {
    const person = this.workItems.admitter(workItemId);
    if (!person) return undefined;
    return person === user.id ? 'you' : this.store.getUser(person)?.name ?? person;
  }

  /** Whether one of a person's clients follows a session or one of its chats. */
  private follows(user: User, publicId: string): boolean {
    return [...this.clients].some(client => client.user.id === user.id && [...client.subscriptions].some(channel => sessionIdFrom(channel) === publicId));
  }

  private workItemPage(workItemId: string): string {
    return this.config.baseUrl ? `${this.config.baseUrl.replace(/\/+$/, '')}/#work/${encodeURIComponent(workItemId)}` : '';
  }

  /** Revokes every connection token issued by one sign-in and closes its connections. */
  revokeSignIn(signIn: string): number {
    const keys = this.store.getSecret<string[]>(`ahp-sign-in:${signIn}`) ?? [];
    for (const key of keys) this.revoke(key);
    this.store.deleteSecret(`ahp-sign-in:${signIn}`);
    return keys.length;
  }

  /** Revokes every connection token of one person, whichever sign-in issued it, closes their connections, and returns how many tokens it revoked. */
  revokeUser(userId: string): number {
    let revoked = 0;
    for (const id of this.store.secretIds('ahp-token:')) {
      const key = id.slice('ahp-token:'.length);
      if (this.store.getSecret<TokenRecord>(id)?.userId !== userId) continue;
      this.revoke(key);
      revoked++;
    }
    for (const client of [...this.clients]) if (client.user.id === userId) { this.clients.delete(client); client.connection.close(1008, 'Connection token revoked'); }
    return revoked;
  }

  /** Revokes one connection token its owner names by identifier and closes its connections. Returns false when the token is unknown or another person's. */
  revokeToken(user: User, id: string): boolean {
    if (!/^[0-9a-f]{64}$/.test(id)) return false;
    const record = this.store.getSecret<TokenRecord>(`ahp-token:${id}`);
    if (!record || record.userId !== user.id) return false;
    this.revoke(id);
    return true;
  }

  private revoke(key: string): void {
    const record = this.store.getSecret<TokenRecord>(`ahp-token:${key}`);
    this.store.deleteSecret(`ahp-token:${key}`);
    if (record?.signIn) {
      const remaining = (this.store.getSecret<string[]>(`ahp-sign-in:${record.signIn}`) ?? []).filter(item => item !== key);
      if (remaining.length) this.store.setSecret(`ahp-sign-in:${record.signIn}`, remaining); else this.store.deleteSecret(`ahp-sign-in:${record.signIn}`);
    }
    for (const client of this.clients) if (client.token === key) { this.clients.delete(client); client.connection.close(1008, 'Connection token revoked'); }
  }

  private lifetimeMs(): number { return this.config.auth.sessionHours * 3_600_000; }

  private valid(key: string, renew: boolean): TokenRecord | undefined {
    const record = this.store.getSecret<TokenRecord>(`ahp-token:${key}`);
    if (!record) return undefined;
    const now = Date.now();
    if (!record.expiresAt || !(Date.parse(record.expiresAt) > now) || (record.signIn && !this.store.liveSignIn(record.signIn)) || accountDisabled(this.store.db, record.userId)) { this.revoke(key); return undefined; }
    const signInEnds = record.signIn ? Date.parse(this.store.signInExpiresAt(record.signIn) ?? '') : NaN;
    const expiresAt = renewedExpiry(now, this.lifetimeMs(), Date.parse(record.expiresAt), Number.isFinite(signInEnds) ? signInEnds : undefined, Boolean(record.signIn));
    if (renew && expiresAt - Date.parse(record.expiresAt) >= 60_000) {
      this.store.setSecret(`ahp-token:${key}`, { ...record, expiresAt: new Date(expiresAt).toISOString() });
      if (record.signIn) this.store.touchEditorSignIn(record.signIn, new Date(now).toISOString());
    }
    return record;
  }

  private authenticate(token: string | null): { user: User; key: string } | undefined {
    if (!token || !/^[0-9A-Za-z_-]{16,128}$/.test(token)) return undefined;
    const key = digest(token);
    const record = this.valid(key, true);
    if (!record) return undefined;
    const stored = this.store.getUser(record.userId);
    if (stored) return { user: { id: stored.id, name: stored.name, role: stored.role }, key };
    return this.config.mode === 'demo' && record.userId === 'demo-operator' ? { user: { id: record.userId, name: record.name, role: record.role }, key } : undefined;
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const url = requestUrl(req);
    if (!['/', '/ahp'].includes(url.pathname)) return false;
    if (!isWebSocketUpgrade(req)) { rejectUpgrade(socket, 400, 'Bad Request'); return true; }
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (!agentHostOriginAllowed(origin, this.config.auth.agentHostOrigins, this.config.baseUrl)) {
      if (this.config.auth.agentHostOriginMode === 'enforce') {
        console.error(JSON.stringify({ level: 'warn', event: 'agent_host.origin_refused', origin: origin!.slice(0, 200) }));
        rejectUpgrade(socket, 403, 'Forbidden'); return true;
      }
      if (reportUnlistedOrigin(origin!.slice(0, 200), this.unlistedOrigins)) console.error(JSON.stringify({ level: 'warn', event: 'agent_host.origin_unlisted', origin: origin!.slice(0, 200) }));
    }
    const presented = upgradeToken(req, url);
    const authenticated = this.authenticate(presented.token);
    if (!authenticated) { rejectUpgrade(socket, 403, 'Forbidden'); return true; }
    if (presented.via === 'query' && !this.queryTokens.has(authenticated.key)) {
      this.queryTokens.add(authenticated.key);
      console.error(JSON.stringify({ level: 'info', event: 'agent_host.token_in_query', tokenId: authenticated.key.slice(0, 12), client: String(req.headers['user-agent'] ?? '').slice(0, 120) }));
    }
    const connection = upgradeToWebSocket(req, socket, head);
    const client: Client = { id: randomUUID(), scheme: provider, protocolVersion: oldestBaseline, connection, user: authenticated.user, token: authenticated.key, checkedAt: Date.now(), connectedAt: new Date().toISOString(), subscriptions: new Set(), initialized: false };
    this.clients.add(client);
    connection.on('message', text => void this.receive(client, text));
    connection.on('close', () => { this.clients.delete(client); this.dropActiveClient(client); if (!this.clients.size) this.stopPolling(); });
    connection.on('error', () => {});
    this.startPolling();
    return true;
  }

  /** The person's own initialized connections, oldest first, with what each client said about itself in `initialize`. */
  attachedClients(user: User): AttachedClient[] {
    return [...this.clients].filter(client => client.initialized && client.user.id === user.id)
      .map(client => ({ ...client.clientInfo, protocolVersion: client.protocolVersion, connectedAt: client.connectedAt, tokenId: client.token }))
      .sort((a, b) => a.connectedAt.localeCompare(b.connectedAt));
  }

  /** The person's newest attached Agents window, whose session spelling a link to their sessions uses. */
  private agentsWindowOf(user: User): Client | undefined {
    return [...this.clients].filter(client => client.initialized && client.user.id === user.id && client.clientInfo?.name === 'vscode-agents-window')
      .sort((a, b) => b.connectedAt.localeCompare(a.connectedAt))[0];
  }

  /** What a link opening session `publicId` in the person's Agents window names: the session URI in their Agents window's spelling, `ahp-session` when none is attached, and whether one is. */
  private linkTarget(user: User, publicId: string): AgentsWindowTarget {
    const window = this.agentsWindowOf(user);
    return { session: sessionChannel(publicId, window?.scheme ?? 'ahp-session'), attached: Boolean(window) };
  }

  /** The link target of a Ploeg Work Item's session, for a person Ploeg's team authorization lets open it. Undefined when it hides the Work Item, an Operator Execution owns it, or the host projects no Work Items. */
  async workItemLinkTarget(user: User, workItemId: string): Promise<AgentsWindowTarget | undefined> {
    if (!/^[1-9][0-9]{0,19}$/.test(workItemId)) return undefined;
    const found = await this.workItems.session(user, workItemId);
    return found ? this.linkTarget(user, found.entry.publicId) : undefined;
  }

  /** Whether a dropped active client is inside its grace period, waiting to reconnect; the signal a caller waits on instead of the wall clock. */
  isDeparting(clientId: string): boolean { return this.departing.has(clientId); }

  /** Pings each initialized client that is due and closes, as if it had closed itself, each one that left a `ping` unanswered too long. */
  checkHeartbeats(now = this.clock()): void {
    const { ping, silent } = this.heartbeats.check([...this.clients].filter(client => client.initialized), now);
    for (const client of silent) client.connection.close(1001, 'Client stopped answering ping');
    for (const { peer, id } of ping) this.send(peer, { jsonrpc: '2.0', id, method: 'ping', params: {} });
  }

  close(): void { this.closed = true; this.stopPolling(); clearInterval(this.heartbeat); this.automations.close(); this.workItems.close(); this.runLive.close(); for (const timer of this.departing.values()) clearTimeout(timer); this.departing.clear(); for (const client of this.clients) client.connection.close(1001, 'Server shutting down'); this.clients.clear(); }

  private startPolling(): void { if (!this.timer) this.timer = setInterval(() => this.refreshClients(), tokenCheckMs); }
  private stopPolling(): void { if (this.timer) { clearInterval(this.timer); this.timer = undefined; } }

  private send(client: Client, message: Json): void {
    const ownEnvelope = message.method === 'action' && client.clientId !== undefined && message.params?.origin?.clientId === client.clientId;
    if (message.method !== 'action' || ownEnvelope || isActionKnownToVersion(message.params?.action?.type, client.protocolVersion)) client.connection.send(JSON.stringify(message, plainDollars));
  }

  private notify(channelFilter: string, method: string, params: Json | ((client: Client) => Json), audience?: (client: Client) => boolean): void {
    for (const client of this.clients) if (client.initialized && client.subscriptions.has(channelFilter) && (!audience || audience(client))) this.send(client, { jsonrpc: '2.0', method, params: typeof params === 'function' ? params(client) : params });
  }

  private reject(sender: Client, channel: string, action: Json, origin: Origin, rejectionReason: string): void {
    const serverSeq = ++this.serverSeq;
    this.send(sender, { jsonrpc: '2.0', method: 'action', params: { channel, action, serverSeq, origin, rejectionReason } });
    for (const client of this.clients) if (client !== sender && client.initialized && client.user.id === sender.user.id) { const subscribed = this.subscribedAs(client, channel); if (subscribed) this.send(client, { jsonrpc: '2.0', method: 'action', params: { channel: subscribed, action, serverSeq, origin, rejectionReason } }); }
  }

  /** Shows a refused chat action's reason in its chat to the person who sent it, for a client that does not show `rejectionReason`. */
  private showRefusal(sender: Client, channel: string, action: Json, reason: string): void {
    const placement = refusalPlacement(action.type);
    const parsed = placement ? parseChannel(channel) : undefined;
    if (parsed?.kind !== 'chat' || (parsed.run && placement !== 'ownTurn')) return;
    const own = (viewer: Client) => viewer.user.id === sender.user.id;
    for (const reply of refusalReply(action, reason, parsed.run ? undefined : this.openTurnIn(sender, channel, parsed.id), randomUUID)) this.broadcast(channel, reply, undefined, own);
  }

  /** The turn still open in a session's default chat as this viewer sees it, read from what the host already holds. */
  private openTurnIn(viewer: Client, channel: string, publicId: string): string | undefined {
    if (this.chats.has(publicId)) return this.chats.openTurn(publicId);
    if (!isWorkItemSession(publicId)) return undefined;
    const entry = this.workItems.remembered(viewer.user, publicId);
    const detail = entry ? this.workItems.kept(entry.workItemId) : undefined;
    if (!entry || !detail) return undefined;
    const chat = workItemChatState(entry, detail, this.workItemSpelling(publicId, viewer), this.viewOf(viewer, publicId));
    return withPrompts(chat, this.workItemCommands.prompts(viewer.user.id, entry.workItemId), this.workItemCommands.notes(viewer.user.id, entry.workItemId)).activeTurn?.id;
  }

  private broadcast(channel: string, action: Json | ((client: Client) => Json), origin?: Origin, audience?: (client: Client) => boolean): void {
    const serverSeq = ++this.serverSeq;
    for (const client of this.clients) {
      const subscribed = client.initialized && (!audience || audience(client)) ? this.subscribedAs(client, channel) : undefined;
      if (subscribed) this.send(client, { jsonrpc: '2.0', method: 'action', params: { channel: subscribed, action: typeof action === 'function' ? action(client) : action, serverSeq, origin } });
    }
  }

  private echo(sender: Client, channel: string, action: Json, origin: Origin, audience?: (client: Client) => boolean): void {
    const serverSeq = ++this.serverSeq;
    for (const client of this.clients) {
      if (!client.initialized || (client !== sender && audience && !audience(client))) continue;
      const subscribed = client === sender ? channel : this.subscribedAs(client, channel);
      if (subscribed) this.send(client, { jsonrpc: '2.0', method: 'action', params: { channel: subscribed, action, serverSeq, origin } });
    }
  }

  private subscribedAs(client: Client, channel: string): string | undefined {
    if (client.subscriptions.has(channel)) return channel;
    const key = channelKey(channel);
    for (const subscription of client.subscriptions) if (channelKey(subscription) === key) return subscription;
    return undefined;
  }


  private viewOf(view: View, publicId: string): AgentHostView { return this.store.agentHostView(view.user.id, publicId); }

  /** What a new session with "Unfold teams" is told: the host starts no work itself, so it names the two places that do. */
  private startElsewhere(): string {
    const page = this.config.baseUrl ? ` (${this.config.baseUrl.replace(/\/+$/, '')})` : '';
    return `New work starts through Ploeg. ${this.chats.available ? 'Tell the agent Unfold in a chat what you want, or choose' : 'Choose'} Start work in Unfold${page}. The Work Item then shows here.`;
  }

  rootState(user: User, offersSideChats = false): Json {
    const teams = {
      provider, displayName: 'Unfold teams', description: `Follows the work your Teams do, and ends in a pull request for your review. ${this.startElsewhere()}`,
      models: [{ id: 'unfold-team', name: this.config.mode === 'demo' ? 'Demo team · no model calls' : 'Ploeg team', provider }],
      protectedResources: [], ...(offersSideChats ? { capabilities: sideChatCapabilities } : {}),
    };
    return { agents: this.chats.available ? [this.chats.agent(), teams] : [teams] };
  }

  /** Closes the connections whose token expired or was revoked and takes over a changed role, once a minute for each. */
  private refreshClients(): void { for (const client of [...this.clients]) if (Date.now() - client.checkedAt >= tokenCheckMs) this.current(client, false); }

  private current(client: Client, renew: boolean): boolean {
    if (!this.clients.has(client)) return false;
    client.checkedAt = Date.now();
    if (this.valid(client.token, renew)) {
      const stored = this.store.getUser(client.user.id);
      if (stored && stored.role !== client.user.role) client.user = { ...client.user, role: stored.role };
      return true;
    }
    if (this.clients.delete(client)) client.connection.close(1008, 'Connection token expired');
    return false;
  }

  private async receive(client: Client, text: string): Promise<void> {
    let message: Json | undefined;
    try { message = JSON.parse(text); } catch { message = undefined; }
    const pong = message !== undefined && this.answersPing(client, message);
    if (!this.current(client, !pong) || pong) return;
    if (message === undefined) { this.send(client, { jsonrpc: '2.0', id: null, error: { code: codes.parse, message: 'Parse error' } }); return; }
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') { this.send(client, { jsonrpc: '2.0', id: message?.id ?? null, error: { code: codes.invalidRequest, message: 'Invalid request' } }); return; }
    const params = (message.params ?? {}) as Json;
    if (message.id === undefined) { try { await this.notification(client, message.method, params); } catch {} return; }
    try {
      const result = await this.request(client, message.method, params);
      this.send(client, { jsonrpc: '2.0', id: message.id, result });
      if (message.method === 'reconnect') this.reloadChatHistories(client, result?.snapshots);
      this.announceLostSessions(client);
    } catch (error) {
      this.lostSessions.delete(client);
      const rpc = error instanceof RpcError ? error : new RpcError(codes.internal, error instanceof Error && 'status' in error ? publicError(error, true).message : catalogueMessage('internal_error'));
      this.send(client, { jsonrpc: '2.0', id: message.id, error: { code: rpc.code, message: rpc.message, ...(rpc.data !== undefined ? { data: rpc.data } : {}) } });
      if (rpc.code === codes.unsupportedVersion) { this.clients.delete(client); client.connection.close(1000, 'Unsupported protocol version'); }
    }
  }

  /**
   * A reconnect snapshot replaces a chat's turns without the client watching the turns it missed start, and VS Code 1.147
   * then truncates its history to the last turn it watched before the next message. An empty `chat/turnsLoaded` adds no
   * turn and is the action on which the client rebuilds its history from the turns it holds.
   */
  private reloadChatHistories(client: Client, snapshots: unknown): void {
    for (const snapshot of Array.isArray(snapshots) ? snapshots as Json[] : []) {
      if (!Array.isArray(snapshot?.state?.turns)) continue;
      const action = { type: 'chat/turnsLoaded', turns: [], ...(typeof snapshot.state.turnsNextCursor === 'string' ? { turnsNextCursor: snapshot.state.turnsNextCursor } : {}) };
      this.send(client, { jsonrpc: '2.0', method: 'action', params: { channel: snapshot.resource, action, serverSeq: ++this.serverSeq } });
    }
  }

  /** Every chat this host shows sends its whole history at once, so there is no older page and no cursor to recognise. */
  private fetchTurns(user: User, params: Json): Json {
    if (typeof params.channel !== 'string') throw new RpcError(codes.invalidParams, 'channel is required');
    if (params.cursor !== undefined && typeof params.cursor !== 'string') throw new RpcError(codes.invalidParams, 'cursor must be a string');
    if (!parseSideChat(params.channel)) {
      const parsed = parseChannel(params.channel);
      if (!parsed) throw new RpcError(codes.notFound, 'Unknown channel');
      if (parsed.kind !== 'chat') throw new RpcError(codes.invalidParams, 'channel must be a chat');
      if (!isWorkItemSession(parsed.id) && !this.chats.owns(user, parsed.id)) throw new RpcError(codes.sessionNotFound, noSuchSession);
    }
    if (params.cursor !== undefined) throw new RpcError(codes.invalidParams, 'This chat has no older turns before that cursor. Reopen the chat for a fresh one.');
    return {};
  }

  private answersPing(client: Client, message: Json): boolean {
    return typeof message === 'object' && message !== null && typeof message.method !== 'string' && ('result' in message || 'error' in message) && this.heartbeats.answered(client, message.id);
  }

  /**
   * A terminal VS Code asks for each time it shows one of this host's sessions. It starts no shell: it holds a notice that
   * says where the team's commands appear, refuses every action, and lives as long as the connection or until disposed.
   */
  private createClientTerminal(client: Client, params: Json): Json {
    const channel = params.channel;
    if (parseTerminalChannel(String(channel))) throw new RpcError(codes.permissionDenied, noClientTerminals);
    if (!clientTerminalUri(channel)) throw new RpcError(codes.invalidParams, 'channel must be a terminal URI of the client\'s own');
    const terminals = client.terminals ??= new Map();
    if (!terminals.has(channel) && terminals.size >= maxClientTerminals) throw new RpcError(codes.invalidParams, `A connection holds at most ${maxClientTerminals} terminals`);
    terminals.set(channel, params.name);
    return {};
  }

  private snapshot(client: Client, channel: string): Json {
    if (channel === rootChannel) return { resource: rootChannel, state: this.rootState(client.user, client.offersSideChats), fromSeq: this.serverSeq };
    if (client.terminals?.has(channel)) return { resource: channel, state: clientTerminalState(client.clientId ?? client.id, client.terminals.get(channel)), fromSeq: this.serverSeq };
    const parsed = parseTerminalChannel(channel) ? undefined : parseChannel(channel);
    throw parsed && !parsed.run ? new RpcError(codes.sessionNotFound, noSuchSession) : new RpcError(codes.notFound, 'Unknown channel');
  }

  private project(repository: Repository | undefined, repositoryId?: string): Json {
    if (repository) return { project: { uri: repository.url, displayName: repositoryWorkspaceNames(this.config.repositories).get(repository.id) } };
    return repositoryId ? { project: { uri: `${repositoriesDirectory}/${encodeURIComponent(repositoryId)}`, displayName: `Unfold · ${repositoryId}` } } : {};
  }

  /** The project a Work Item groups under: the configured repository its Ploeg target names, otherwise the target's own repository, otherwise its Team. */
  private workItemProject(item: WorkItemRecord['item']): Json {
    const target = item.target;
    const path = target ? `/${target.owner}/${target.repo}`.toLowerCase() : undefined;
    const repository = path ? this.config.repositories.find(repo => { try { return new URL(repo.url).pathname.replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase().endsWith(path); } catch { return false; } }) : undefined;
    if (repository) return this.project(repository);
    if (target) return { project: { uri: `${repositoriesDirectory}/${encodeURIComponent(`${target.owner}-${target.repo}`)}`, displayName: `Unfold · ${target.repo}` } };
    return { project: { uri: `${repositoriesDirectory}/${encodeURIComponent(`team-${item.team}`)}`, displayName: `Ploeg · ${item.team}` } };
  }

  private repositoryDirectories(): Json[] {
    return [...repositoryFolderNames(this.config.repositories).values()].map(name => ({ name, type: 'directory' }));
  }

  private repositoryFromPickedFolder(directory: unknown): string | undefined {
    const path = pickerPath(directory);
    const prefix = `${new URL(repositoriesDirectory).pathname}/`;
    if (!path?.startsWith(prefix)) return undefined;
    const name = path.slice(prefix.length);
    const named = (names: Map<string, string>) => [...names].find(([, folder]) => folder === name)?.[0];
    return named(repositoryFolderNames(this.config.repositories)) ?? named(repositoryWorkspaceNames(this.config.repositories));
  }

  /** What the folder picker finds at a path: the root, the repositories folder, one repository's folder, or nothing. */
  private pickerFolder(uri: unknown): 'root' | 'repositories' | 'repository' | undefined {
    const path = pickerPath(uri);
    if (path === '/') return 'root';
    if (path === new URL(repositoriesDirectory).pathname) return 'repositories';
    return this.repositoryFromPickedFolder(uri) ? 'repository' : undefined;
  }

  private listDirectory(uri: unknown): Json {
    const folder = this.pickerFolder(uri);
    if (folder === 'root') return { entries: [{ name: new URL(repositoriesDirectory).pathname.slice(1), type: 'directory' }] };
    if (folder === 'repositories') return { entries: this.repositoryDirectories() };
    if (folder === 'repository') return { entries: [] };
    logUnanswered('resourceList', uri);
    throw new RpcError(codes.notFound, 'This host lists only its repositories');
  }

  private resolveResource(uri: unknown): Json {
    if (this.pickerFolder(uri)) return { uri: String(uri), type: 'directory' };
    logUnanswered('resourceResolve', uri);
    throw new RpcError(codes.notFound, 'This host has only its repositories\' folders');
  }

  private async subscribe(client: Client, channel: string): Promise<Json> {
    if (isAutomationsChannel(channel)) { const state = await this.automations.snapshot(client.user); client.subscriptions.add(channel); return { resource: channel, state, fromSeq: this.serverSeq }; }
    const terminal = parseTerminalChannel(channel);
    if (terminal && isWorkItemSession(terminal.sessionId)) { const snapshot = await this.podLogsSnapshot(client, channel, terminal); client.subscriptions.add(channel); return snapshot; }
    const side = parseSideChat(channel);
    if (side) { const state = await this.sideChatState(client, side); client.subscriptions.add(channel); return { resource: channel, state, fromSeq: this.serverSeq }; }
    const parsed = parseChannel(channel);
    if (parsed && isWorkItemSession(parsed.id)) { const snapshot = await this.workItemSnapshot(client, channel, parsed); client.subscriptions.add(channel); return snapshot; }
    if (parsed && this.chats.has(parsed.id)) {
      const state = !parsed.run && this.chats.owns(client.user, parsed.id) ? await this.chats.snapshot(client.user, client, parsed.kind, parsed.id) : undefined;
      if (!state) throw new RpcError(codes.sessionNotFound, 'Session not found');
      client.subscriptions.add(channel);
      return { resource: channel, state, fromSeq: this.serverSeq };
    }
    const snapshot = this.snapshot(client, channel);
    client.subscriptions.add(channel);
    return snapshot;
  }

  /**
   * Subscribes each channel an `initialize` or `reconnect` names and leaves out, logged by its path, each one that does not
   * resolve, so one lost channel never fails the whole request. A session or chat channel whose session is gone or not the
   * person's is kept to be announced as removed once the answer is sent; the announcement says no more than the error would.
   */
  private async resubscribe(client: Client, method: string, channels: unknown[]): Promise<Json[]> {
    const snapshots: Json[] = [];
    const lost = new Map<string, string>();
    for (const channel of channels) {
      if (channel === rootChannel) { snapshots.push(await this.subscribe(client, rootChannel)); continue; }
      try { snapshots.push(await this.subscribe(client, channel as string)); }
      catch (error) {
        logUnanswered(method, channel);
        const parsed = typeof channel === 'string' && error instanceof RpcError && error.code === codes.sessionNotFound ? parseChannel(channel) : undefined;
        if (parsed && !parsed.run && !lost.has(parsed.id)) lost.set(parsed.id, parsed.kind === 'session' ? channel as string : sessionChannel(parsed.id, client.scheme));
      }
    }
    if (lost.size) this.lostSessions.set(client, [...lost.values()]);
    return snapshots;
  }

  private announceLostSessions(client: Client): void {
    const lost = this.lostSessions.get(client);
    this.lostSessions.delete(client);
    if (lost && client.subscriptions.has(rootChannel)) for (const session of lost) this.send(client, { jsonrpc: '2.0', method: 'root/sessionRemoved', params: { channel: rootChannel, session } });
  }

  private remember(clientId: string, user: User, scheme: SessionScheme, clientInfo: Client['clientInfo'], protocolVersion: string): void {
    this.knownClients.remember(clientId, { userId: user.id, scheme, protocolVersion, ...(clientInfo ? { clientInfo } : {}) });
  }

  private async request(client: Client, method: string, params: Json): Promise<Json | null> {
    if (method === 'ping') return {};
    if (method === 'initialize') {
      let negotiated: string | undefined;
      try { negotiated = negotiateProtocolVersion(Array.isArray(params.protocolVersions) ? params.protocolVersions : []); }
      catch (error) { throw new RpcError(codes.invalidParams, (error as Error).message); }
      if (!negotiated) throw new RpcError(codes.unsupportedVersion, `None of the offered protocol versions is in ${supportedVersions.join(', ')}`, { supportedVersions });
      if (typeof params.clientId !== 'string') throw new RpcError(codes.invalidParams, 'clientId is required');
      const declaresSessionUris = params._meta?.[sessionUrisMeta] === true;
      client.clientId = params.clientId; client.scheme = sessionSchemeFor(params.clientInfo, params._meta); client.offersSideChats = params._meta?.[chatUrisClientMeta] === true; client.initialized = true; client.clientInfo = describedClient(params.clientInfo); client.protocolVersion = negotiated;
      this.remember(params.clientId, client.user, client.scheme, client.clientInfo, negotiated);
      this.workItems.watch();
      this.resumeActiveClient(params.clientId, Array.isArray(params.initialSubscriptions) ? params.initialSubscriptions : [rootChannel]);
      const snapshots = await this.resubscribe(client, method, Array.isArray(params.initialSubscriptions) ? params.initialSubscriptions : [rootChannel]);
      return { protocolVersion: negotiated, serverSeq: this.serverSeq, serverInfo: { name: 'unfold', title: this.config.mode === 'demo' ? 'Unfold demo' : 'Unfold', version: applicationVersion }, defaultDirectory: repositoriesDirectory, environment: { pathStyle: 'posix' }, ...(this.automations.available ? { automations: this.automations.capabilities() } : {}), ...(declaresSessionUris || this.automations.available || client.offersSideChats ? { _meta: { ...(declaresSessionUris ? { [sessionUrisMeta]: true } : {}), ...(this.automations.available ? { [autonomousAutomationsMeta]: true } : {}), ...(client.offersSideChats ? { [sideChatWithoutContextMeta]: true } : {}) } } : {}), snapshots, terminalCommandPrefix: undefined };
    }
    if (method === 'reconnect' && !client.initialized) {
      const known = typeof params.clientId === 'string' ? this.knownClients.get(params.clientId) : undefined;
      if (!known || known.userId !== client.user.id) throw new RpcError(codes.notFound, 'This host does not know that client; initialize');
      client.clientId = params.clientId; client.scheme = params._meta?.[sessionUrisMeta] === true ? 'ahp-session' : known.scheme; client.offersSideChats = params._meta?.[chatUrisClientMeta] === true; client.initialized = true; client.clientInfo = known.clientInfo; client.protocolVersion = known.protocolVersion ?? oldestBaseline;
      this.remember(params.clientId, client.user, client.scheme, client.clientInfo, client.protocolVersion);
      this.workItems.watch();
      this.resumeActiveClient(params.clientId, Array.isArray(params.subscriptions) ? params.subscriptions : []);
    }
    if (!client.initialized) throw new RpcError(codes.invalidRequest, 'initialize first');
    switch (method) {
      case 'reconnect': return { type: 'snapshot', snapshots: await this.resubscribe(client, method, Array.isArray(params.subscriptions) ? params.subscriptions : []) };
      case 'subscribe': { if (typeof params.channel !== 'string') throw new RpcError(codes.invalidParams, 'channel is required'); return { snapshot: await this.subscribe(client, params.channel) }; }
      case 'listSessions': return { items: [...this.chats.list(client.user, client), ...await this.workItemSummaries(client)] };
      case 'resolveSessionConfig': if (params.provider === chatProvider && this.chats.available) return this.chats.resolve(client.user, params.config);
        return { schema: { type: 'object', properties: {} }, values: {} };
      case 'resourceList': return this.listDirectory(params.uri);
      case 'resourceResolve': return this.resolveResource(params.uri);
      case 'sessionConfigCompletions': if (params.provider === chatProvider && this.chats.available) return sessionConfigCompletions(await this.chats.schema(client.user), String(params.property));
        return { items: [] };
      case 'createSession': if (this.choosesChat(params)) return this.createChatSession(client, params);
        throw params.provider && params.provider !== provider ? new RpcError(codes.providerNotFound, 'Unknown provider') : new RpcError(codes.permissionDenied, this.startElsewhere());
      case 'createChat': return this.createChat(client, params);
      case 'createTerminal': return this.createClientTerminal(client, params);
      case 'disposeTerminal': if (parseTerminalChannel(String(params.channel))) throw new RpcError(codes.permissionDenied, noClientTerminals); client.terminals?.delete(String(params.channel)); return {};
      case 'disposeSession': return this.disposeSession(client, params);
      case 'disposeChat': return this.disposeSideChat(client, String(params.channel ?? ''));
      case 'fetchTurns': return this.fetchTurns(client.user, params);
      case 'completions': return { items: [] };
      case 'resourceRead': throw new RpcError(codes.notFound, 'Unfold has no such resource. Reopen it from the Unfold view.');
      case 'invokeChangesetOperation': throw new RpcError(codes.notFound, 'Unknown channel');
      case 'runAutomation': case 'fetchAutomationRuns': case 'listAutomationTriggerDefinitions': {
        if (!this.automations.available) throw new RpcError(codes.methodNotFound, `Method not found: ${method}`);
        const answer = await this.automations.command(client.user, method, params);
        if ('refused' in answer) throw new RpcError(codes[answer.code], answer.refused);
        return answer.result;
      }
      case 'authenticate': throw new RpcError(codes.invalidParams, authenticateRefusal);
      case 'getNetworkDiagnosticsInfo': return { version: applicationVersion, os: process.platform, arch: process.arch, proxySettings: {}, proxyEnv: {}, endpoints: [] };
      case 'vscode/stopBackgroundWork':
        if (typeof params.chat !== 'string' || typeof params.id !== 'string') throw new RpcError(codes.invalidParams, 'chat and id are required');
        return { stopped: false };
      case 'vscode/collectAgentHostDebugLogs': throw new RpcError(codes.permissionDenied, debugLogsRefusal);
      case 'vscode/cancelAgentHostDebugLogs':
        if (typeof params.progressToken !== 'string') throw new RpcError(codes.invalidParams, 'progressToken is required');
        return null;
      default:
        if (resourceWrites.has(method)) throw new RpcError(codes.permissionDenied, resourceWriteRefusal);
        logUnanswered(method);
        throw new RpcError(codes.methodNotFound, `Method not found: ${method}`);
    }
  }

  private choosesChat(params: Json): boolean { return params.provider === chatProvider || String(params.channel ?? params.session ?? '').startsWith(`${chatProvider}:/`); }

  /** Creates a chat with Unfold, which waits for its first message as an Unfold session does; nothing is admitted or spent until then. */
  private async createChatSession(client: Client, params: Json): Promise<Json> {
    const channel = String(params.channel ?? params.session ?? '');
    const parsed = parseChannel(channel);
    if (parsed?.kind !== 'session') throw new RpcError(codes.invalidParams, `session must be ${chatProvider}:/<id> or ahp-session:/<id>`);
    if (!this.chats.available) throw new RpcError(codes.providerNotFound, 'Unknown provider');
    if (isWorkItemSession(parsed.id) || this.chats.has(parsed.id)) throw new RpcError(codes.sessionExists, 'Session already exists');
    const activeClient = params.activeClient as Json | undefined;
    if (activeClient !== undefined && (!activeClient || typeof activeClient !== 'object' || activeClient.clientId !== client.clientId)) throw new RpcError(codes.invalidParams, 'activeClient.clientId must be the clientId this client initialized with');
    const refused = await this.chats.create(client.user, parsed.id, params.config);
    if (refused) throw new RpcError(codes.invalidParams, refused);
    if (activeClient) { this.activeClients.set(parsed.id, new Map([[client.clientId!, activeClient]])); this.persistActiveClients(); }
    client.subscriptions.add(channel);
    const own = (viewer: Client) => viewer.user.id === client.user.id;
    queueMicrotask(() => { this.broadcast(channel, { type: 'session/ready' }); if (activeClient) this.broadcast(channel, { type: 'session/activeClientSet', activeClient }); this.notify(rootChannel, 'root/sessionAdded', viewer => ({ channel: rootChannel, summary: this.chats.summary(parsed.id, viewer) }), own); });
    return {};
  }

  private createChat(client: Client, params: Json): Json {
    const channel = String(params.channel ?? '');
    const chat = String(params.chat ?? '');
    const chatId = sessionIdFrom(channel);
    if (chatId && this.chats.has(chatId)) {
      if (!this.chats.owns(client.user, chatId)) throw new RpcError(codes.sessionNotFound, noSuchSession);
      const named = parseChannel(chat);
      if (named?.kind !== 'chat' || named.id !== chatId || named.run) throw new RpcError(codes.conflict, `A chat with Unfold has exactly one chat: ${chatChatUri(chatId, client.scheme)}`);
      client.subscriptions.add(chat);
      if (params.initialMessage?.text) queueMicrotask(() => { this.chats.message(client.user, chatId, { type: 'chat/turnStarted', turnId: randomUUID(), message: params.initialMessage }, accepted => this.broadcast(chat, accepted, { clientId: client.clientId!, clientSeq: 0 }, viewer => viewer.user.id === client.user.id)); });
      return {};
    }
    if (chatId && isWorkItemSession(chatId) && params.source?.kind === 'sideChat') return this.createSideChat(client, chatId, chat, params);
    throw new RpcError(codes.sessionNotFound, noSuchSession);
  }

  private disposeSession(client: Client, params: Json): Json {
    const channel = String(params.channel ?? '');
    const workItem = sessionIdFrom(channel);
    if (workItem && this.chats.has(workItem)) {
      if (!this.chats.owns(client.user, workItem)) throw new RpcError(codes.sessionNotFound, noSuchSession);
      this.chats.dispose(client.user, workItem);
      for (const item of this.clients) for (const subscription of [...item.subscriptions]) if (subscribedSessionId(subscription) === workItem) item.subscriptions.delete(subscription);
      if (this.activeClients.delete(workItem)) this.persistActiveClients();
      this.notify(rootChannel, 'root/sessionRemoved', viewer => ({ channel: rootChannel, session: chatSessionUri(workItem, viewer.scheme) }), viewer => viewer.user.id === client.user.id);
      return {};
    }
    if (workItem && isWorkItemSession(workItem)) throw new RpcError(this.workItems.remembered(client.user, workItem) ? codes.permissionDenied : codes.sessionNotFound, this.workItems.remembered(client.user, workItem) ? workItemRefusals.dispose : 'Session not found');
    throw new RpcError(codes.sessionNotFound, noSuchSession);
  }

  /** Sets a person's own read or archive flag on a session, which no other person sees. */
  private setFlag(client: Client, channel: string, kind: ChannelKind, subject: { publicId: string; activityBits: number; summary: (viewer: Client) => Json; uris?: (viewer: Client) => { session: string; chat: string } }, action: Json, origin: Origin, flag: ViewFlag): string | undefined {
    if (kind !== flag.channel) return `${action.type} is dispatched on the ${flag.channel} channel`;
    if (typeof action[flag.field] !== 'boolean') return `${flag.field} must be true or false`;
    const { publicId, activityBits } = subject;
    const current = this.viewOf(client, publicId);
    const next = { ...current, [flag.channel]: action[flag.field] ? current[flag.channel] | flag.bit : current[flag.channel] & ~flag.bit };
    this.store.setAgentHostView(client.user.id, publicId, next, new Date().toISOString());
    const sameUser = (other: Client) => other.user.id === client.user.id;
    this.echo(client, channel, action, origin, sameUser);
    const uris = subject.uris ?? ((viewer: Client) => ({ session: sessionChannel(publicId, viewer.scheme), chat: chatChannel(publicId, viewer.scheme) }));
    if (flag.channel === 'session') this.notify(rootChannel, 'root/sessionSummaryChanged', viewer => ({ channel: rootChannel, session: uris(viewer).session, changes: { status: activityBits | next.session } }), sameUser);
    else {
      this.broadcast(sessionChannel(publicId), viewer => ({ type: 'session/chatUpdated', chat: uris(viewer).chat, changes: { status: activityBits | next.chat } }), undefined, sameUser);
      this.notify(rootChannel, 'root/sessionSummaryChanged', viewer => ({ channel: rootChannel, session: uris(viewer).session, changes: catalogOf(subject.summary(viewer)) }), viewer => sameUser(viewer) && speaksCatalog(viewer.protocolVersion));
    }
    return undefined;
  }

  private activeClientsOf(publicId: string): Json[] { return [...(this.activeClients.get(publicId)?.values() ?? [])]; }

  private workItemSpelling(publicId: string, view: Pick<View, 'scheme'>): Spelling { return { session: sessionChannel(publicId, view.scheme), chat: chatChannel(publicId, view.scheme) }; }

  private workItemSummary(entry: WorkItemRecord, view: View): Json {
    const summary = { ...workItemSummary(entry, this.workItemSpelling(entry.publicId, view), this.viewOf(view, entry.publicId), view.protocolVersion, this.handedOffBy(view.user, entry.workItemId)), ...this.workItemProject(entry.item) };
    return this.workItemCommands.open(view.user.id, entry.workItemId) ? this.awaitingPerson(summary) : summary;
  }

  /** A Work Item session or summary while one of the host's questions waits for the person: input needed on the session and its default chat. */
  private awaitingPerson(state: Json): Json {
    return { ...state, status: needingInput(state.status), ...(Array.isArray(state.chats) ? { chats: state.chats.map((chat: Json) => chat.resource === state.defaultChat ? { ...chat, status: needingInput(chat.status) } : chat) } : {}) };
  }

  /** Tells the person's clients a Work Item session's status after one of the host's questions opened or closed. */
  private announceWorkItemStatus(user: User, publicId: string): void {
    const entry = this.workItems.remembered(user, publicId);
    if (!entry) return;
    const own = (client: Client) => client.user.id === user.id;
    this.notify(rootChannel, 'root/sessionSummaryChanged', viewer => { const summary = this.workItemSummary(entry, viewer); return { channel: rootChannel, session: summary.resource, changes: { status: summary.status, ...catalogOf(summary) } }; }, own);
    this.broadcast(sessionChannel(publicId), viewer => { const summary = this.workItemSummary(entry, viewer); return { type: 'session/chatUpdated', chat: chatChannel(publicId, viewer.scheme), changes: { status: summary.chats?.[0]?.status ?? summary.status } }; }, undefined, own);
  }

  /** The person's Work Item sessions for `listSessions`. Whatever Ploeg does, Unfold's own sessions still list. */
  private async workItemSummaries(client: Client): Promise<Json[]> {
    try { return (await this.workItems.list(client.user)).map(entry => this.workItemSummary(entry, client)); }
    catch (error) {
      console.error(JSON.stringify({ level: 'warn', event: 'agent_host.work_items_unlisted', user: client.user.id, reason: error instanceof Error ? error.message.slice(0, 300) : 'unknown' }));
      return [];
    }
  }

  private async workItemSnapshot(client: Client, channel: string, parsed: { kind: ChannelKind; id: string; run?: string }): Promise<Json> {
    const workItemId = workItemIdOf(parsed.id);
    let found: Awaited<ReturnType<WorkItemSessions['session']>>;
    try { found = workItemId ? await this.workItems.session(client.user, workItemId) : undefined; }
    catch (error) { throw new RpcError(codes.internal, error instanceof Error && 'status' in error ? publicError(error, true).message : 'Unfold could not read this Work Item from Ploeg. Try again in a minute.'); }
    if (!found) throw new RpcError(codes.sessionNotFound, noSuchSession);
    if (!parsed.run) this.settleWorkItemPrompts(client.user, found.entry, found.detail);
    const spelling = this.workItemSpelling(parsed.id, client);
    const flags = this.viewOf(client, parsed.id);
    const by = this.handedOffBy(client.user, found.entry.workItemId);
    const open = this.workItemCommands.open(client.user.id, found.entry.workItemId);
    const sessionState = parsed.kind === 'session' && !parsed.run ? this.withSideChats(client, parsed.id, { ...workItemSessionState(found.entry, found.detail, spelling, flags, client.protocolVersion, this.activeClientsOf(parsed.id), by), ...this.workItemProject(found.entry.item), inputNeeded: open ? [promptInputNeeded(open, spelling.chat)] : [] }) : undefined;
    const pullRequest = found.entry.item.pullRequest;
    const lead = this.openElsewhere(client.user, { kind: 'work-item', id: found.entry.workItemId }, this.workItemPage(found.entry.workItemId), 'Work Item', `${parsed.id}-open-elsewhere`, pullRequest?.url ? { url: pullRequest.url, number: pullRequest.number } : undefined);
    const chatState = parsed.kind === 'chat' && !parsed.run ? withLeadingPart(withPrompts(workItemChatState(found.entry, found.detail, spelling, flags, by), this.workItemCommands.prompts(client.user.id, found.entry.workItemId), this.workItemCommands.notes(client.user.id, found.entry.workItemId)), lead) : undefined;
    const waiting = (state: Json) => open ? this.awaitingPerson(state) : state;
    const runChat = parsed.run ? workItemRunChatState(found.detail, parsed.run, spelling) : undefined;
    const state = parsed.run ? runChat && await this.runLive.chat(client.user, found.detail, parsed.run, runChat) : sessionState ? waiting(sessionState) : chatState ? waiting(chatState) : undefined;
    if (!state) throw new RpcError(codes.notFound, 'Unknown channel');
    return { resource: channel, state, fromSeq: this.serverSeq };
  }

  /** Tells one person's clients which Work Item sessions joined, changed or left their list. A Work Item that newly needs them becomes unread again. */
  private announceWorkItems(user: User, change: { added: WorkItemRecord[]; changed: WorkItemRecord[]; removed: string[] }): void {
    const own = (client: Client) => client.user.id === user.id;
    const at = new Date().toISOString();
    for (const entry of change.added) this.notify(rootChannel, 'root/sessionAdded', viewer => ({ channel: rootChannel, summary: this.workItemSummary(entry, viewer) }), own);
    for (const entry of change.changed) {
      if (workItemStatus(entry) === statusBits.inputNeeded && !entry.stale) this.store.clearAgentHostFlags(entry.publicId, statusBits.isRead, at);
      this.notify(rootChannel, 'root/sessionSummaryChanged', viewer => { const summary = this.workItemSummary(entry, viewer); return { channel: rootChannel, session: summary.resource, changes: { title: summary.title, status: summary.status, activity: summary.activity ?? null, modifiedAt: summary.modifiedAt, ...(summary.project ? { project: summary.project } : {}), ...catalogOf(summary), _meta: summary._meta } }; }, own);
      this.broadcast(sessionChannel(entry.publicId), viewer => { const summary = this.workItemSummary(entry, viewer); return { type: 'session/chatUpdated', chat: chatChannel(entry.publicId, viewer.scheme), changes: { title: summary.title, status: summary.chats?.[0]?.status ?? summary.status, activity: summary.activity ?? null, modifiedAt: summary.modifiedAt } }; }, undefined, own);
    }
    for (const publicId of change.removed) this.notify(rootChannel, 'root/sessionRemoved', viewer => ({ channel: rootChannel, session: sessionChannel(publicId, viewer.scheme) }), own);
    for (const entry of change.changed) {
      const detail = this.workItems.kept(entry.workItemId);
      if (detail && !entry.stale && this.follows(user, entry.publicId)) this.settleWorkItemPrompts(user, entry, detail, true);
    }
  }

  /** Sends a Work Item's transcript changes to the clients of every person Ploeg's team authorization lets see it, each in its own spelling. */
  private publishWorkItemTranscript(entry: WorkItemRecord, actions: (spelling: Spelling) => RoutedAction[]): void {
    const allowed = (client: Client) => this.workItems.allows(client.user, entry.item.team);
    const built = new Map<SessionScheme, RoutedAction[]>();
    const routed = (client: Client) => { let list = built.get(client.scheme); if (!list) { list = actions(this.workItemSpelling(entry.publicId, client)); built.set(client.scheme, list); } return list; };
    const reference = actions(this.workItemSpelling(entry.publicId, { scheme: provider }));
    reference.forEach((item, index) => {
      const channel = item.to === 'chat' ? chatChannel(entry.publicId) : item.to === 'session' ? sessionChannel(entry.publicId) : runChatChannel(sessionChannel(entry.publicId), item.to.run);
      this.broadcast(channel, client => routed(client)[index].action, undefined, allowed);
    });
  }

  private async podLogsSnapshot(client: Client, channel: string, terminal: { sessionId: string; commandId: string }): Promise<Json> {
    const workItemId = workItemIdOf(terminal.sessionId);
    let found: Awaited<ReturnType<WorkItemSessions['session']>>;
    try { found = workItemId ? await this.workItems.session(client.user, workItemId) : undefined; } catch { found = undefined; }
    const state = found && await this.runLive.terminal(client.user, found.detail, terminal.commandId, this.workItemSpelling(terminal.sessionId, client));
    if (!state) throw new RpcError(codes.notFound, 'Terminal not found');
    return { resource: channel, state, fromSeq: this.serverSeq };
  }

  private publishRunLive(publicId: string, toolCallId: string, terminal: string, team: string, actions: LiveAction[]): void {
    const allowed = (client: Client) => this.workItems.allows(client.user, team);
    const chat = runChatChannel(sessionChannel(publicId), toolCallId);
    for (const item of actions) this.broadcast(item.to === 'terminal' ? terminal : chat, item.action, undefined, allowed);
  }

  /**
   * A Work Item session takes the person's own read and archive flags, drafts and active-client presence, the answers to the
   * host's questions, and Stop, which only asks whether to withdraw. Every other change is refused, because Ploeg owns the
   * Work Item. Archiving is not cancelling. A draft and a half-typed answer go back to that person's own windows only:
   * everyone who may see the Work Item subscribes to the same chat, and unsent text is nobody else's.
   */
  private async dispatchToWorkItem(client: Client, channel: string, kind: ChannelKind, publicId: string, action: Json, origin: Origin): Promise<string | undefined> {
    const entry = this.workItems.remembered(client.user, publicId);
    if (!entry || !this.workItems.allows(client.user, entry.item.team)) return 'Session not found';
    const flag = viewFlags.get(String(action.type));
    if (flag) return this.setFlag(client, channel, kind, { publicId, activityBits: workItemStatus(entry), summary: viewer => this.workItemSummary(entry, viewer) }, action, origin, flag);
    switch (action.type) {
      case 'chat/turnCancelled': return kind === 'chat' ? this.stopWorkItem(client, channel, publicId, action, origin) : 'chat/turnCancelled is dispatched on the chat channel';
      case 'chat/inputCompleted': return kind === 'chat' ? this.answerWorkItem(client, channel, entry, action, origin) : 'chat/inputCompleted is dispatched on the chat channel';
      case 'chat/turnStarted': case 'chat/pendingMessageSet': return kind === 'chat' ? this.messageWorkItem(client, channel, publicId, action, origin) : `${action.type} is dispatched on the chat channel`;
      case 'chat/turnResume': return kind === 'chat' ? this.tryWorkItemAgain(client, channel, publicId, action, origin) : 'chat/turnResume is dispatched on the chat channel';
      case 'chat/draftChanged': case 'chat/inputAnswerChanged': this.echo(client, channel, action, origin, viewer => viewer.user.id === client.user.id); return undefined;
      case 'session/activeClientSet': case 'session/activeClientRemoved': return kind === 'session' ? this.setActiveClient(client, channel, publicId, action, origin) : `${action.type} is dispatched on the session channel`;
      default: return workItemRefusal(action.type);
    }
  }

  /** A Work Item session's chats with the viewer's own side chats after its default and Run chats. */
  private withSideChats(view: View, publicId: string, state: Json): Json {
    const side = this.sideChats.list(view.user.id, publicId).map(chat => this.sideChats.summary(chat, sessionChannel(publicId, view.scheme)));
    return side.length ? { ...state, chats: [...state.chats, ...side] } : state;
  }

  /**
   * A person's side chat with the Work Item it asks about, under the Work Item's own authorization. A Work Item the host
   * has not listed to them since it started is read from Ploeg as them, so a side chat kept across a restart opens before
   * the session list; a Work Item Ploeg or the team map hides from them hides the side chat too.
   */
  private async sideChatOf(user: User, side: { publicId: string; chatId: string }): Promise<FoundSideChat | undefined> {
    if (!this.sideChats.list(user.id, side.publicId).some(chat => chat.chatId === side.chatId)) return undefined;
    const workItemId = workItemIdOf(side.publicId);
    const entry = this.workItems.remembered(user, side.publicId) ?? (workItemId ? (await this.workItems.session(user, workItemId))?.entry : undefined);
    if (!entry || !this.workItems.allows(user, entry.item.team)) return undefined;
    const chat = this.sideChats.find(user.id, side.publicId, side.chatId);
    return chat ? { chat, entry } : undefined;
  }

  private async sideChatState(client: Client, side: { publicId: string; chatId: string }): Promise<Json> {
    let found: FoundSideChat | undefined;
    try { found = await this.sideChatOf(client.user, side); }
    catch (error) { throw new RpcError(codes.internal, error instanceof Error && 'status' in error ? publicError(error, true).message : sideChatUnread); }
    if (!found) throw new RpcError(codes.sessionNotFound, 'Unfold has no such chat, or it is not yours. Reopen the Work Item from the Unfold view.');
    return this.sideChats.state(found.chat, sessionChannel(side.publicId, client.scheme));
  }

  /**
   * Opens a side chat beside a Work Item's chat (VS Code 1.147): an Ask chat that only the person who opened it sees.
   * It never reaches the Team, starts a Run or writes to Ploeg. Unfold's own sessions keep exactly one chat.
   */
  private createSideChat(client: Client, publicId: string, chat: string, params: Json): Json {
    const user = client.user;
    const entry = this.workItems.remembered(user, publicId);
    if (!entry || !this.workItems.allows(user, entry.item.team)) throw new RpcError(codes.sessionNotFound, noSuchSession);
    const side = parseSideChat(chat);
    if (side?.publicId !== publicId) throw new RpcError(codes.invalidParams, `A side chat of ${publicId} needs a chat URI of that session`);
    const origin = sideChatOrigin(params);
    if ('refused' in origin) throw new RpcError(codes.invalidParams, origin.refused);
    const opened = this.sideChats.open(user, publicId, entry.workItemId, side.chatId, origin);
    client.subscriptions.add(chat);
    const own = (viewer: Client) => viewer.user.id === user.id;
    this.broadcast(sessionChannel(publicId), viewer => ({ type: 'session/chatAdded', summary: this.sideChats.summary(opened, sessionChannel(publicId, viewer.scheme)) }), undefined, own);
    if (params.initialMessage?.text) queueMicrotask(() => void this.dispatchToSideChat(client, chat, side, { type: 'chat/turnStarted', turnId: randomUUID(), message: { ...params.initialMessage, origin: { kind: 'user' } } }, { clientId: client.clientId!, clientSeq: 0 }));
    return {};
  }

  private disposeSideChat(client: Client, channel: string): Json {
    const side = parseSideChat(channel);
    if (!side || !this.sideChats.close(client.user.id, side.publicId, side.chatId)) return {};
    const own = (viewer: Client) => viewer.user.id === client.user.id;
    this.broadcast(sessionChannel(side.publicId), viewer => ({ type: 'session/chatRemoved', chat: sideChatUri(side.chatId, sessionChannel(side.publicId, viewer.scheme)) }), undefined, own);
    for (const item of this.clients) if (own(item)) for (const subscription of [...item.subscriptions]) if (channelKey(subscription) === channelKey(channel)) item.subscriptions.delete(subscription);
    return {};
  }

  /**
   * A side chat on a Work Item takes the person's questions and their answer to a spend confirmation, and nothing else.
   * Every question goes to the Ask path; none reaches the Work Item's own chat, its Team or Ploeg's commands.
   */
  private async dispatchToSideChat(client: Client, channel: string, side: { publicId: string; chatId: string }, action: Json, origin: Origin): Promise<string | undefined> {
    let found: FoundSideChat | undefined;
    try { found = await this.sideChatOf(client.user, side); } catch { return sideChatUnread; }
    if (!found) return 'Chat not found';
    const { chat, entry } = found;
    const own = (viewer: Client) => viewer.user.id === client.user.id;
    const session = sessionChannel(side.publicId);
    const outlet = {
      chat: (actions: Json[]) => { for (const item of actions) this.broadcast(channel, item, undefined, own); },
      status: (changed: SideChat) => this.broadcast(session, viewer => ({ type: 'session/chatUpdated', chat: sideChatUri(changed.chatId, sessionChannel(side.publicId, viewer.scheme)), changes: { status: this.sideChats.status(changed), modifiedAt: changed.modifiedAt } }), undefined, own),
    };
    const page = this.workItemPage(entry.workItemId);
    if (viewFlags.get(String(action.type))?.channel === 'chat') { this.echo(client, channel, action, origin, own); return undefined; }
    switch (action.type) {
      case 'chat/turnStarted': {
        if (action.message?.origin?.kind !== 'user') return 'Only a person\'s own question is asked';
        if (typeof action.turnId !== 'string' || !clientTurnId.test(action.turnId)) return 'A turn needs an id';
        const text = typeof action.message.text === 'string' ? action.message.text.trim() : '';
        const refused = this.sideChats.refusal(chat, text);
        if (refused) return refused;
        this.echo(client, channel, action, origin, own);
        await this.sideChats.ask(client.user, chat, action.turnId, text, entry.item.team, page, outlet);
        return undefined;
      }
      case 'chat/inputCompleted': {
        const requestId = String(action.requestId ?? '');
        if (!this.sideChats.waiting(chat, requestId)) return 'Unknown question';
        const response = action.response === 'accept' ? 'accept' : 'cancel';
        const answers = response === 'accept' && action.answers && typeof action.answers === 'object' ? action.answers as Json : undefined;
        this.echo(client, channel, { type: 'chat/inputCompleted', requestId, response, ...(answers ? { answers } : {}) }, origin, own);
        await this.sideChats.confirm(client.user, chat, requestId, response, answers, page, outlet);
        return undefined;
      }
      case 'chat/turnCancelled': {
        const requestId = `${String(action.turnId ?? '')}-confirm`;
        if (!this.sideChats.waiting(chat, requestId)) return 'An Ask on its way finishes on its own and spends nothing more after its answer.';
        this.echo(client, channel, { type: 'chat/inputCompleted', requestId, response: 'cancel' }, origin, own);
        await this.sideChats.confirm(client.user, chat, requestId, 'cancel', undefined, page, outlet);
        return undefined;
      }
      case 'chat/draftChanged': case 'chat/inputAnswerChanged': this.echo(client, channel, action, origin, own); return undefined;
      default: return sideChatText.readOnly;
    }
  }

  /**
   * A chat with Unfold takes the person's messages, Stop, their answers to tool calls awaiting confirmation, the Team
   * that pays and a title, their own read and archive flags, drafts and active-client presence. Only its owner may act.
   */
  private async dispatchToChat(client: Client, channel: string, kind: ChannelKind, publicId: string, action: Json, origin: Origin): Promise<string | undefined> {
    if (!this.chats.owns(client.user, publicId)) return 'Session not found';
    const own = (viewer: Client) => viewer.user.id === client.user.id;
    const onChat = kind === 'chat' ? undefined : `${String(action.type)} is dispatched on the chat channel`;
    const flag = viewFlags.get(String(action.type));
    if (flag) return this.setFlag(client, channel, kind, { publicId, activityBits: this.chats.status(publicId), summary: viewer => this.chats.summary(publicId, viewer) ?? {}, uris: viewer => ({ session: chatSessionUri(publicId, viewer.scheme), chat: chatChatUri(publicId, viewer.scheme) }) }, action, origin, flag);
    switch (action.type) {
      case 'chat/turnStarted': return onChat ?? (client.user.role === 'viewer' ? 'Viewers cannot chat with Unfold, because the chat spends from a Team\'s allowance' : this.chats.message(client.user, publicId, action, accepted => this.echo(client, channel, accepted, origin, own)));
      case 'chat/turnCancelled': { if (onChat) return onChat; const refused = this.chats.cancel(client.user, publicId, action.turnId); if (!refused) this.echo(client, channel, action, origin, own); return refused; }
      case 'chat/toolCallConfirmed': {
        if (onChat) return onChat;
        const answer = this.chats.confirmation(client.user, publicId, action);
        if ('refused' in answer) return answer.refused;
        this.echo(client, channel, answer.action, origin, own);
        answer.apply();
        return undefined;
      }
      case 'chat/pendingMessageSet': return onChat ?? 'Unfold answers one message at a time. Send it when this answer is done, or press Stop first.';
      case 'chat/pendingMessageRemoved': return 'Unfold keeps no pending messages in a chat';
      case 'chat/turnResume': return 'Send your message again to try again; each message is admitted on its own.';
      case 'chat/truncated': return 'Unfold keeps a chat\'s history; start a new chat instead';
      case 'chat/draftChanged': case 'chat/inputAnswerChanged': case 'chat/queuedMessagesReordered': this.echo(client, channel, action, origin, own); return undefined;
      case 'session/activeClientSet': case 'session/activeClientRemoved': return kind === 'session' ? this.setActiveClient(client, channel, publicId, action, origin) : `${action.type} is dispatched on the session channel`;
      case 'session/configChanged': {
        if (kind !== 'session') return 'session/configChanged is dispatched on the session channel';
        const changed = await this.chats.configure(client.user, publicId, action.config);
        if ('refused' in changed) return changed.refused;
        this.echo(client, channel, { type: 'session/configChanged', config: changed.values, replace: true }, origin, own);
        return undefined;
      }
      case 'session/titleChanged': {
        const title = this.chats.rename(client.user, publicId, action.title);
        if (!title) return 'A title needs some text';
        this.echo(client, channel, { ...action, title }, origin, own);
        if (kind === 'chat') this.broadcast(chatSessionUri(publicId, 'ahp-session'), { type: 'session/titleChanged', title }, undefined, own);
        return undefined;
      }
      default: return customizationRefusal(action.type) ?? `Unsupported action ${String(action.type)}`;
    }
  }

  /**
   * Asks a person who may act on a Work Item what only a person can answer: whether to approve a proposal, and the
   * questions its Runs asked a person (Ploeg ADR-0121). Closes, unanswered, a question the Work Item has moved past. A
   * live change never asks again questions the person already closed; opening the session does.
   */
  private settleWorkItemPrompts(user: User, entry: WorkItemRecord, detail: PloegDetail, live = false): void {
    const open = this.workItemCommands.open(user.id, entry.workItemId);
    const asked = entry.item.state === 'needs_human' && detail.item.id === entry.workItemId ? workItemQuestions(detail) : undefined;
    if (open?.kind === 'decide' && entry.item.state !== 'proposed') this.publishPromptDismissed(user, this.workItemCommands.close(open, 'cancel', undefined, workItemCommandText.noLongerProposed(entry.item.id)));
    const waitingIds = new Set(asked?.questions.map(question => question.id));
    if (open?.kind === 'answer' && !open.questions?.questions.every(question => waitingIds.has(question.id))) this.publishPromptDismissed(user, this.workItemCommands.close(open, 'cancel', undefined, workItemCommandText.noLongerWaiting(entry.item.id)));
    if (this.workItemCommands.open(user.id, entry.workItemId) || !this.workItemCommands.mayAct(user, entry.item.team)) return;
    if (entry.item.state === 'proposed') { if (!live) this.publishPromptOpened(user, this.workItemCommands.ask(user, entry, 'decide').prompt); }
    else if (asked && !(live && this.workItemCommands.prompts(user.id, entry.workItemId).some(prompt => prompt.kind === 'answer' && asked.questions.every(question => prompt.questions?.questions.some(seen => seen.id === question.id))))) this.publishPromptOpened(user, this.workItemCommands.ask(user, entry, 'answer', {}, undefined, asked).prompt);
  }

  /**
   * Stop on a Work Item never acts on the click: it refuses the cancel and asks, in the open Round's turn or a turn of its
   * own, whether to withdraw the Work Item. Stop on the turn of a question still open dismisses that question.
   */
  private async stopWorkItem(client: Client, channel: string, publicId: string, action: Json, origin: Origin): Promise<string | undefined> {
    const user = client.user;
    const projected = this.workItems.remembered(user, publicId);
    let found: Awaited<ReturnType<WorkItemSessions['session']>>;
    try { found = await this.workItems.session(user, workItemIdOf(publicId)!); } catch { return 'Ploeg could not be read, so nothing stopped. Try again shortly.'; }
    if (!found) return 'Session not found';
    const { entry, detail } = found;
    if (!this.workItemCommands.mayAct(user, entry.item.team)) return workItemCommandText.viewer(entry.item.team);
    const open = this.workItemCommands.open(user.id, entry.workItemId);
    if (open?.ownTurn && open.turnId === action.turnId) {
      this.publishPromptDismissed(user, this.workItemCommands.close(open, 'cancel', undefined, workItemCommandText.unchanged, 'cancelled'));
      this.echo(client, channel, action, origin, viewer => viewer.user.id === user.id);
      return undefined;
    }
    if (entry.item.state === 'done' || entry.item.state === 'withdrawn') return workItemCommandText.ended(entry.item.id);
    const round = workItemChatState(entry, detail, this.workItemSpelling(publicId, client), this.viewOf(client, publicId)).activeTurn?.id as string | undefined;
    const expectedShiftId = openShiftOf(projected ?? entry);
    const { prompt, created, replaced } = this.workItemCommands.ask(user, entry, 'withdraw', { ...(round ? { attachTo: round } : {}), ...(expectedShiftId !== undefined ? { expectedShiftId } : {}) });
    this.reject(client, channel, action, origin, workItemCommandText.confirmStop(entry.item.id));
    if (replaced) this.publishPromptDismissed(user, replaced);
    if (created) this.publishPromptOpened(user, prompt);
    return undefined;
  }

  private async readWorkItem(client: Client, publicId: string): Promise<{ entry: WorkItemRecord } | { refused: string }> {
    let found: Awaited<ReturnType<WorkItemSessions['session']>>;
    try { found = await this.workItems.session(client.user, workItemIdOf(publicId)!); } catch { return { refused: 'Ploeg could not be read, so nothing changed. Try again shortly.' }; }
    return found ? { entry: found.entry } : { refused: 'Session not found' };
  }

  /** Reads a Work Item a person commands and refuses the command when Ploeg would not restart it, or the person may not act. */
  private async restartableWorkItem(client: Client, publicId: string, refusal: string): Promise<{ entry: WorkItemRecord } | { refused: string }> {
    const found = await this.readWorkItem(client, publicId);
    return 'refused' in found ? found : this.restartRefusal(client.user, found.entry, refusal);
  }

  private restartRefusal(user: User, entry: WorkItemRecord, refusal: string): { entry: WorkItemRecord } | { refused: string } {
    if (entry.item.state === 'withdrawn') return { refused: workItemCommandText.withdrawn };
    if (!restartable(entry.item.state)) return { refused: refusal };
    if (!this.workItemCommands.mayAct(user, entry.item.team)) return { refused: workItemCommandText.viewer(entry.item.team) };
    return { entry };
  }

  /**
   * A message on a running or queued Work Item becomes a Ploeg note for its next Round (ADR 0023: steering reaches the next
   * Round, not the running Run), and its turn says so. A message on a Work Item that needs a person or went stale becomes
   * the note of a restart the person confirms first, in the message's own turn. A message on a withdrawn Work Item says how
   * Ploeg restarts it; on other work, or against a Ploeg that takes no notes, it is refused. The prompt of VS Code's Fix
   * Checks or Address Comments banner is refused in every state with the steer or Try Again that would act and its spend.
   */
  private async messageWorkItem(client: Client, channel: string, publicId: string, action: Json, origin: Origin): Promise<string | undefined> {
    const projected = this.workItems.remembered(client.user, publicId);
    const read = await this.readWorkItem(client, publicId);
    if ('refused' in read) return read.refused;
    if (isPullRequestBannerPrompt(action.message?.text)) return workItemBannerReply(read.entry.item);
    if (takesNotes(read.entry.item.state)) return this.noteWorkItem(client, channel, read.entry, projected ?? read.entry, action, origin);
    const found = this.restartRefusal(client.user, read.entry, workItemMessageRefusal(read.entry.item));
    if ('refused' in found) return found.refused;
    const message = this.workItemMessage(action);
    if ('refused' in message) return message.refused;
    const { text, queued } = message;
    const user = client.user;
    const own = (viewer: Client) => viewer.user.id === user.id;
    const opening = { text, origin: 'user' as const };
    const forwarded = forwardedMessage(action.message, text, repositoriesDirectory, messageLimits.workItemNote);
    const { prompt, replaced } = this.workItemCommands.ask(user, found.entry, 'requeue', { ...(queued ? {} : { ownTurnId: action.turnId }), opening, unsentAttachments: forwarded.unsent }, forwarded.text);
    if (queued) { this.echo(client, channel, action, origin, own); this.broadcast(channel, { type: 'chat/pendingMessageRemoved', kind: action.kind, id: action.id }, undefined, own); }
    if (replaced) this.publishPromptDismissed(user, replaced);
    if (!queued) this.echo(client, channel, action, origin, own);
    this.publishPromptOpened(user, prompt, !queued);
    return undefined;
  }

  private workItemMessage(action: Json): { text: string; queued: boolean } | { refused: string } {
    if (action.message?.origin?.kind !== 'user') return { refused: 'Only a person\'s own message becomes a note' };
    const text = typeof action.message?.text === 'string' ? action.message.text.trim() : '';
    if (!text) return { refused: 'Empty message' };
    if (text.length > 4096) return { refused: 'A note is at most 4096 characters' };
    const queued = action.type === 'chat/pendingMessageSet';
    if (queued && (typeof action.id !== 'string' || !action.id)) return { refused: 'A pending message needs an id' };
    if (!queued && (typeof action.turnId !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(action.turnId))) return { refused: 'A turn needs an id' };
    return { text, queued };
  }

  /**
   * Stores a message on a running or queued Work Item as a Ploeg note for its next Round, naming the Shift the person's
   * projection shows open, and only then shows the message's turn with what became of it. Nothing reaches the running Run.
   */
  private async noteWorkItem(client: Client, channel: string, entry: WorkItemRecord, projected: WorkItemRecord, action: Json, origin: Origin): Promise<string | undefined> {
    const user = client.user;
    if (!this.workItemCommands.mayAct(user, entry.item.team)) return workItemCommandText.viewer(entry.item.team);
    const message = this.workItemMessage(action);
    if ('refused' in message) return message.refused;
    const { text, queued } = message;
    const turnId = queued ? `${entry.publicId}-note-${randomUUID()}` : String(action.turnId);
    const forwarded = forwardedMessage(action.message, text, repositoriesDirectory, messageLimits.workItemNote);
    let reply: string;
    try { reply = (await this.workItemCommands.note(user, entry, forwarded.text, turnId, openShiftOf(projected), forwarded.unsent)).reply; }
    catch (error) {
      if (!(error instanceof PloegError)) throw error;
      return error.code === 'ploeg_notes_unsupported' ? workItemRefusals.message : error.message;
    }
    const own = (viewer: Client) => viewer.user.id === user.id;
    this.echo(client, channel, action, origin, own);
    if (queued) {
      this.broadcast(channel, { type: 'chat/pendingMessageRemoved', kind: action.kind, id: action.id }, undefined, own);
      this.broadcast(channel, { type: 'chat/turnStarted', turnId, startedAt: new Date().toISOString(), message: { text, origin: { kind: 'user' } } }, undefined, own);
    }
    this.broadcast(channel, { type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: `${turnId}-reply`, content: reply } }, undefined, own);
    this.broadcast(channel, { type: 'chat/turnComplete', turnId, duration: 0 }, undefined, own);
    return undefined;
  }

  /** Try Again on a Work Item that needs a person or went stale asks, in a turn of its own, whether to restart it from Round 1; the click alone restarts nothing. */
  private async tryWorkItemAgain(client: Client, channel: string, publicId: string, action: Json, origin: Origin): Promise<string | undefined> {
    const found = await this.restartableWorkItem(client, publicId, workItemRefusals.tryAgain);
    if ('refused' in found) return found.refused;
    const { prompt, created, replaced } = this.workItemCommands.ask(client.user, found.entry, 'requeue');
    this.reject(client, channel, action, origin, workItemCommandText.confirmTryAgain(found.entry.item.id));
    if (replaced) this.publishPromptDismissed(client.user, replaced);
    if (created) this.publishPromptOpened(client.user, prompt);
    return undefined;
  }

  /** The answer to one of the host's questions about a Work Item: recorded and shown first, then carried out as the person, then what came of it. */
  private async answerWorkItem(client: Client, channel: string, entry: WorkItemRecord, action: Json, origin: Origin): Promise<string | undefined> {
    const user = client.user;
    const prompt = this.workItemCommands.find(user.id, entry.workItemId, String(action.requestId ?? ''));
    if (!prompt || prompt.response) return 'Unknown question';
    if (!this.workItemCommands.mayAct(user, prompt.team)) return workItemCommandText.viewer(prompt.team);
    const own = (viewer: Client) => viewer.user.id === user.id;
    const response = action.response === 'accept' ? 'accept' : 'cancel';
    const answers = response === 'accept' && action.answers && typeof action.answers === 'object' ? action.answers as Json : undefined;
    this.workItemCommands.claim(prompt, response, answers);
    this.echo(client, channel, { type: 'chat/inputCompleted', requestId: prompt.requestId, response, ...(answers ? { answers } : {}) }, origin, own);
    this.broadcast(sessionChannel(prompt.publicId), { type: 'session/inputNeededRemoved', id: prompt.requestId }, undefined, own);
    this.announceWorkItemStatus(user, prompt.publicId);
    const outcome = await this.workItemCommands.carry(user, prompt);
    for (const closed of promptClosedActions(prompt)) this.broadcast(chatChannel(prompt.publicId), closed, undefined, own);
    if (outcome.askAgain) { const again = this.workItemCommands.ask(user, entry, prompt.kind, {}, undefined, prompt.questions); if (again.created) this.publishPromptOpened(user, again.prompt); }
    if (outcome.changed) await this.workItems.changed(entry.workItemId, entry.item.team);
    return undefined;
  }

  private publishPromptOpened(user: User, prompt: WorkItemPrompt, turnOpened = false): void {
    const own = (viewer: Client) => viewer.user.id === user.id;
    for (const opened of promptOpenActions(prompt, turnOpened)) this.broadcast(chatChannel(prompt.publicId), opened, undefined, own);
    this.broadcast(sessionChannel(prompt.publicId), viewer => ({ type: 'session/inputNeededSet', request: promptInputNeeded(prompt, chatChannel(prompt.publicId, viewer.scheme)) }), undefined, own);
    this.announceWorkItemStatus(user, prompt.publicId);
  }

  /** Tells the person's clients that a question closed without their answer, and why. */
  private publishPromptDismissed(user: User, prompt: WorkItemPrompt): void {
    const own = (viewer: Client) => viewer.user.id === user.id;
    this.broadcast(chatChannel(prompt.publicId), { type: 'chat/inputCompleted', requestId: prompt.requestId, response: 'cancel' }, undefined, own);
    this.broadcast(sessionChannel(prompt.publicId), { type: 'session/inputNeededRemoved', id: prompt.requestId }, undefined, own);
    for (const closed of promptClosedActions(prompt)) this.broadcast(chatChannel(prompt.publicId), closed, undefined, own);
    this.announceWorkItemStatus(user, prompt.publicId);
  }

  private setActiveClient(client: Client, channel: string, publicId: string, action: Json, origin: Origin): string | undefined {
    const setting = action.type === 'session/activeClientSet';
    const clientId = setting ? action.activeClient?.clientId : action.clientId;
    if (clientId !== origin.clientId) return 'A client can only set or remove itself as an active client';
    const clients = this.activeClients.get(publicId) ?? new Map<string, Json>();
    if (setting) clients.set(clientId, action.activeClient); else clients.delete(clientId);
    if (clients.size) this.activeClients.set(publicId, clients); else this.activeClients.delete(publicId);
    this.persistActiveClients();
    this.echo(client, channel, action, origin);
    return undefined;
  }

  private connected(clientId: string): boolean { return [...this.clients].some(other => other.clientId === clientId); }

  private dropActiveClient(client: Client): void {
    const clientId = client.clientId;
    if (this.closed || !clientId || this.connected(clientId) || ![...this.activeClients.values()].some(clients => clients.has(clientId))) return;
    this.awaitReturn(clientId);
  }

  private awaitReturn(clientId: string): void {
    clearTimeout(this.departing.get(clientId));
    const timer = setTimeout(() => { this.departing.delete(clientId); if (!this.connected(clientId)) this.removeActiveClient(clientId); }, this.activeClientGraceMs);
    timer.unref();
    this.departing.set(clientId, timer);
  }

  private resumeActiveClient(clientId: string, subscriptions: unknown[]): void {
    const timer = this.departing.get(clientId);
    if (!timer) return;
    clearTimeout(timer);
    this.departing.delete(clientId);
    const resubscribed = new Set(subscriptions.map(channel => typeof channel === 'string' ? parseChannel(channel) : undefined).filter(parsed => parsed !== undefined).map(parsed => parsed.id));
    this.removeActiveClient(clientId, publicId => resubscribed.has(publicId));
  }

  private removeActiveClient(clientId: string, keep: (publicId: string) => boolean = () => false): void {
    for (const [publicId, clients] of [...this.activeClients]) {
      if (keep(publicId) || !clients.delete(clientId)) continue;
      if (!clients.size) this.activeClients.delete(publicId);
      this.persistActiveClients();
      this.broadcast(sessionChannel(publicId), { type: 'session/activeClientRemoved', clientId });
    }
  }

  private async notification(client: Client, method: string, params: Json): Promise<void> {
    if (method === 'unsubscribe') { if (typeof params.channel === 'string') client.subscriptions.delete(params.channel); return; }
    if (method !== 'dispatchAction') return;
    const channel = String(params.channel ?? '');
    const dispatched = (params.action ?? {}) as Json;
    const action = ['chat/pendingMessageSet', 'chat/pendingMessageRemoved'].includes(dispatched.type) && dispatched.kind === undefined ? { ...dispatched, kind: 'queued' } : dispatched;
    const origin = { clientId: client.clientId ?? client.id, clientSeq: Number(params.clientSeq) || 0 };
    const reject = (reason: string) => { this.reject(client, channel, action, origin, reason); this.showRefusal(client, channel, action, reason); };
    try {
      if (channel === rootChannel) {
        const refusal = action.type === 'root/configChanged' ? rootConfigRefusal(action.config) : `Unsupported action ${String(action.type)}`;
        if (refusal) reject(refusal); else this.echo(client, channel, action, origin, () => false);
        return;
      }
      if (isAutomationsChannel(channel)) {
        const refused = action.type === 'automation/removed' ? await this.automations.remove(client.user, String(action.resource ?? '')) : this.automations.refuse(action);
        if (refused) reject(refused); else this.echo(client, channel, action, origin, viewer => viewer.user.id === client.user.id);
        return;
      }
      const terminal = parseTerminalChannel(channel);
      if (terminal) { reject(isWorkItemSession(terminal.sessionId) && client.subscriptions.has(channel) ? readOnlyTerminal : 'Terminal not found'); return; }
      if (client.terminals?.has(channel)) { reject(noClientShell); return; }
      const side = parseSideChat(channel);
      if (side) { const refused = await this.dispatchToSideChat(client, channel, side, action, origin); if (refused) reject(refused); return; }
      const parsed = parseChannel(channel);
      if (!parsed) { reject('Unknown channel'); return; }
      if (parsed.run) { reject('A Run\'s chat is read-only; send messages in the session\'s chat'); return; }
      if (action.type === 'chat/configChanged') { reject(chatConfigRefusal); return; }
      if (isWorkItemSession(parsed.id)) { const refused = await this.dispatchToWorkItem(client, channel, parsed.kind, parsed.id, action, origin); if (refused) reject(refused); return; }
      if (this.chats.has(parsed.id)) { const refused = await this.dispatchToChat(client, channel, parsed.kind, parsed.id, action, origin); if (refused) reject(refused); return; }
      reject('Session not found');
    } catch (error) {
      reject(error instanceof Error ? error.message : 'Action failed');
    }
  }
}
