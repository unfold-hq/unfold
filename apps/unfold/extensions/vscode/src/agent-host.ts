import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { basename, dirname, join, posix } from 'node:path';
import { applyEdits, modify, parse, printParseErrorCode, type ParseError } from 'jsonc-parser';

/** The VS Code setting the Agents window reads its remote agent hosts from. */
export const agentHostsSetting = 'chat.remoteAgentHosts';

export type AgentHostEntry = { address?: string; name?: string; connectionToken?: string };

/** The VS Code setting Settings Sync leaves alone the settings it lists in. `chat.remoteAgentHosts` is application-scoped without `ignoreSync`, so Sync uploads it unless it is listed here. */
export const syncIgnoredSetting = 'settingsSync.ignoredSettings';

/** Whether Settings Sync ignores `chat.remoteAgentHosts`, given the value of `settingsSync.ignoredSettings`. A `-chat.remoteAgentHosts` entry syncs it again. */
export function agentHostsSyncIgnored(value: unknown): boolean {
  return Array.isArray(value) && value.includes(agentHostsSetting) && !value.includes(`-${agentHostsSetting}`);
}

/** `settingsSync.ignoredSettings` with `chat.remoteAgentHosts` added and a `-chat.remoteAgentHosts` removed, keeping every other entry; undefined when nothing changes. */
export function withAgentHostsSyncIgnored(value: unknown): string[] | undefined {
  if (agentHostsSyncIgnored(value)) return undefined;
  const current = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== `-${agentHostsSetting}`) : [];
  return [...current, agentHostsSetting];
}

function carriesToken(entries: readonly AgentHostEntry[]): boolean { return entries.some(item => typeof item.connectionToken === 'string' && item.connectionToken.length > 0); }

/** The address as the Agents window stores it: `ws://` hosts lose their scheme, `wss://` hosts keep it, and a root path is dropped. */
export function agentHostAddressKey(address: string | undefined): string | undefined {
  if (!address) return undefined;
  try {
    const url = new URL(/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(address) ? address : `ws://${address}`);
    const secure = url.protocol === 'wss:' || url.protocol === 'https:';
    if (!secure && url.protocol !== 'ws:' && url.protocol !== 'http:') return address;
    url.searchParams.delete('tkn');
    const path = url.pathname !== '/' ? url.pathname : '';
    return `${secure ? 'wss://' : ''}${url.host}${path}${url.search}`;
  } catch { return address; }
}

function sameHost(entry: AgentHostEntry | undefined, address: string): boolean {
  return Boolean(entry?.address) && agentHostAddressKey(entry!.address) === agentHostAddressKey(address);
}

export function agentHostEntry(entries: readonly AgentHostEntry[] | undefined, address: string): AgentHostEntry | undefined {
  return (entries ?? []).find(item => sameHost(item, address));
}

export function withAgentHost(entries: readonly AgentHostEntry[] | undefined, entry: AgentHostEntry): AgentHostEntry[] {
  return [...(entries ?? []).filter(item => !sameHost(item, entry.address ?? '')), entry];
}

/** A name Unfold gives its own entries: `Unfold`, or `Unfold (<host>)` when the person has more than one workbench. Any other name is the person's. */
export function isUnfoldAgentHostName(name: string | undefined): boolean {
  return name === 'Unfold' || (typeof name === 'string' && /^Unfold \([^()]+\)$/.test(name));
}

function hostOf(address: string): string {
  try { return new URL(/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(address) ? address : `ws://${address}`).host || address; } catch { return address; }
}

/**
 * Names every entry that carries an Unfold name: `Unfold` while it is the only one, `Unfold (<host>)` for each once there
 * are several workbenches. Entries the person renamed, and other hosts, keep their names.
 */
export function withAgentHostNames(entries: readonly AgentHostEntry[]): AgentHostEntry[] {
  const unfold = new Set(entries.filter(item => item.address && isUnfoldAgentHostName(item.name)).map(item => agentHostAddressKey(item.address)));
  return entries.map(item => {
    if (!item.address || !isUnfoldAgentHostName(item.name)) return item;
    const name = unfold.size > 1 ? `Unfold (${hostOf(item.address)})` : 'Unfold';
    return item.name === name ? item : { ...item, name };
  });
}

export function hasAgentHost(entries: readonly AgentHostEntry[] | undefined, address: string): boolean {
  return Boolean(agentHostEntry(entries, address));
}

export function withoutIssuedAgentHost(entries: readonly AgentHostEntry[] | undefined, address: string, issuedToken: string | undefined): AgentHostEntry[] {
  return (entries ?? []).filter(item => !(issuedToken && sameHost(item, address) && item.connectionToken === issuedToken));
}

/** The address with its connection token, as the Agents window's Add Remote Agent Host input accepts it. */
export function connectionAddress(address: string, token: string): string {
  const url = new URL(address);
  url.searchParams.set('tkn', token);
  return url.toString();
}

export type SettingsFileProblem = 'unparseable' | 'unwritable' | 'not-an-object';

export class SettingsFileError extends Error {
  readonly path: string;
  readonly problem: SettingsFileProblem;
  constructor(path: string, problem: SettingsFileProblem, message: string) { super(message); this.name = 'SettingsFileError'; this.path = path; this.problem = problem; }
}

export type SettingsLocation = { appName?: string; platform?: string; env?: Record<string, string | undefined>; home?: string };

const userDataFolders: Record<string, string> = {
  'Visual Studio Code': 'Code',
  'Visual Studio Code - Insiders': 'Code - Insiders',
  'Visual Studio Code - Exploration': 'Code - Exploration',
  'VSCodium': 'VSCodium',
  'VSCodium - Insiders': 'VSCodium - Insiders',
  'Cursor': 'Cursor',
};

/**
 * The default profile's `settings.json` of the running editor. Application-scoped settings live there whichever profile a window uses.
 * Derived from the extension's global storage (`<userData>/User[/profiles/<id>]/globalStorage/<extension>`), which also covers
 * portable installs and `--user-data-dir`; otherwise from the product name and the platform's application-data folder.
 */
export function userSettingsFile(globalStorage: string | undefined, location: SettingsLocation = {}): string | undefined {
  if (globalStorage && basename(dirname(globalStorage)) === 'globalStorage') {
    let user = dirname(dirname(globalStorage));
    if (basename(dirname(user)) === 'profiles') user = dirname(dirname(user));
    if (basename(user) === 'User') return join(user, 'settings.json');
  }
  const env = location.env ?? {};
  if (env.VSCODE_PORTABLE) return join(env.VSCODE_PORTABLE, 'user-data', 'User', 'settings.json');
  const folder = location.appName ? userDataFolders[location.appName] : undefined;
  if (!folder || !location.home) return undefined;
  const base = env.VSCODE_APPDATA
    ?? (location.platform === 'darwin' ? join(location.home, 'Library', 'Application Support')
      : location.platform === 'win32' ? env.APPDATA ?? join(location.home, 'AppData', 'Roaming')
        : env.XDG_CONFIG_HOME ?? join(location.home, '.config'));
  return join(base, folder, 'User', 'settings.json');
}

function parseSettings(path: string, text: string): Record<string, unknown> {
  if (!text.trim()) return {};
  const errors: ParseError[] = [];
  const value = parse(text, errors, { allowTrailingComma: true, disallowComments: false });
  if (errors.length) {
    const line = text.slice(0, errors[0].offset).split('\n').length;
    throw new SettingsFileError(path, 'unparseable', `${path} is not valid JSON with comments (${printParseErrorCode(errors[0].error)} on line ${line}), so Unfold left it unchanged.`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SettingsFileError(path, 'not-an-object', `${path} does not hold a settings object, so Unfold left it unchanged.`);
  return value as Record<string, unknown>;
}

function formattingOf(text: string): { insertSpaces: boolean; tabSize: number; eol: string } {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const indent = text.match(/^[ \t]+(?=\S)/m)?.[0];
  if (!indent || indent.startsWith('\t')) return { insertSpaces: false, tabSize: 4, eol };
  return { insertSpaces: true, tabSize: indent.length, eol };
}

/** Reads one top-level setting from settings text; throws a SettingsFileError when the text cannot be parsed. */
export function readSetting(path: string, text: string, key: string): unknown {
  return parseSettings(path, text)[key];
}

/** Sets or, for `undefined`, removes one top-level setting, keeping comments, other keys and the file's indentation. */
export function editSetting(path: string, text: string, key: string, value: unknown): string {
  parseSettings(path, text);
  const base = text.trim() ? text : '{}';
  return applyEdits(base, modify(base, [key], value, { formattingOptions: formattingOf(text) }));
}

async function existing(path: string): Promise<string | undefined> {
  try { return await readFile(path, 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
}

async function resolved(path: string): Promise<string> {
  try { return await realpath(path); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return path; throw error; }
}

async function nearestFolder(path: string): Promise<string> {
  let folder = dirname(path);
  while (true) {
    try { await stat(folder); return folder; } catch { const parent = dirname(folder); if (parent === folder) return folder; folder = parent; }
  }
}

async function assertWritable(path: string): Promise<void> {
  const target = await resolved(path);
  const exists = await stat(target).then(() => true, () => false);
  try { await access(exists ? target : await nearestFolder(target), constants.W_OK); }
  catch { throw new SettingsFileError(path, 'unwritable', `${path} is not writable, so Unfold cannot add itself to the Agents window.`); }
}

/** Replaces the file in one rename, through a symlink to its target, keeping the file's permissions. A new file is readable by its owner only. */
export async function writeFileAtomically(path: string, text: string): Promise<void> {
  const target = await resolved(path);
  await mkdir(dirname(target), { recursive: true });
  const mode = await stat(target).then(info => info.mode & 0o777, () => 0o600);
  const temporary = join(dirname(target), `.${basename(target)}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    await writeFile(temporary, text, { mode, flag: 'wx' });
    await rename(temporary, target);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

/** Where the `chat.remoteAgentHosts` entries are read and written. */
export interface AgentHostStore {
  readonly kind: 'configuration' | 'file';
  readonly location: string;
  /** The current entries; throws a SettingsFileError when a later update could not be written. */
  read(): Promise<AgentHostEntry[] | undefined>;
  /** Whether Settings Sync ignores `chat.remoteAgentHosts` in this store. */
  syncIgnored(): Promise<boolean>;
  /** Writes the changed entries. When they carry a connection token, `chat.remoteAgentHosts` is added to `settingsSync.ignoredSettings` first, or in the same write. */
  update(change: (entries: AgentHostEntry[] | undefined) => AgentHostEntry[]): Promise<void>;
}

export type SettingsConfiguration = {
  inspect(key: string): { defaultValue?: unknown; globalValue?: unknown } | undefined;
  update(key: string, value: unknown, global: boolean): PromiseLike<void>;
};

function entriesOf(value: unknown): AgentHostEntry[] | undefined {
  return Array.isArray(value) ? value.filter(item => item && typeof item === 'object') as AgentHostEntry[] : undefined;
}

export function configurationStore(configuration: SettingsConfiguration): AgentHostStore {
  return {
    kind: 'configuration',
    location: 'User Settings',
    read: async () => entriesOf(configuration.inspect(agentHostsSetting)?.globalValue),
    syncIgnored: async () => agentHostsSyncIgnored(configuration.inspect(syncIgnoredSetting)?.globalValue),
    update: async change => {
      const next = change(entriesOf(configuration.inspect(agentHostsSetting)?.globalValue));
      const ignored = carriesToken(next) ? withAgentHostsSyncIgnored(configuration.inspect(syncIgnoredSetting)?.globalValue) : undefined;
      if (ignored) await configuration.update(syncIgnoredSetting, ignored, true);
      await configuration.update(agentHostsSetting, next, true);
    },
  };
}

export function fileStore(path: string): AgentHostStore {
  return {
    kind: 'file',
    location: path,
    read: async () => {
      const entries = entriesOf(readSetting(path, (await existing(path)) ?? '', agentHostsSetting));
      await assertWritable(path);
      return entries;
    },
    syncIgnored: async () => agentHostsSyncIgnored(readSetting(path, (await existing(path)) ?? '', syncIgnoredSetting)),
    update: async change => {
      const text = (await existing(path)) ?? '';
      const current = readSetting(path, text, agentHostsSetting);
      const next = change(entriesOf(current));
      if (!next.length && current === undefined) return;
      const ignored = carriesToken(next) ? withAgentHostsSyncIgnored(readSetting(path, text, syncIgnoredSetting)) : undefined;
      const withIgnore = ignored ? editSetting(path, text, syncIgnoredSetting, ignored) : text;
      await writeFileAtomically(path, editSetting(path, withIgnore, agentHostsSetting, next));
    },
  };
}

/** True when this window registers `chat.remoteAgentHosts`, so the configuration API accepts it. VS Code 1.141 registers it only in the Agents window. */
export function agentHostsSettingRegistered(configuration: SettingsConfiguration): boolean {
  return Array.isArray(configuration.inspect(agentHostsSetting)?.defaultValue);
}

/** The configuration API when the setting is registered in this window, otherwise the default profile's settings file. */
export function agentHostStore(configuration: SettingsConfiguration, settingsFile: string | undefined): AgentHostStore {
  if (agentHostsSettingRegistered(configuration)) return configurationStore(configuration);
  if (!settingsFile) throw new Error('Unfold could not locate the user settings file of this editor.');
  return fileStore(settingsFile);
}

export type TokenProbe = 'valid' | 'invalid' | 'unknown';

/**
 * Opens and immediately closes a WebSocket handshake with the token in an `Authorization` header, so it stays out of URLs that
 * proxies log: 101 means valid, 401 or 403 invalid, anything else unknown.
 */
export function probeAgentHostToken(address: string, token: string, timeoutMs = 5_000): Promise<TokenProbe> {
  return new Promise(resolve => {
    let url: URL;
    try { url = new URL(address); } catch { resolve('unknown'); return; }
    url.searchParams.delete('tkn');
    const secure = url.protocol === 'wss:';
    if (!secure && url.protocol !== 'ws:') { resolve('unknown'); return; }
    url.protocol = secure ? 'https:' : 'http:';
    const send = secure ? httpsRequest : httpRequest;
    const req = send(url, { method: 'GET', timeout: timeoutMs, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': randomBytes(16).toString('base64'), Authorization: `Bearer ${token}` } });
    req.on('upgrade', (_response, socket) => { socket.destroy(); resolve('valid'); });
    req.on('response', response => { response.resume(); resolve(response.statusCode === 401 || response.statusCode === 403 ? 'invalid' : 'unknown'); });
    req.on('timeout', () => { req.destroy(); resolve('unknown'); });
    req.on('error', () => resolve('unknown'));
    req.end();
  });
}

/** The workbench's identifier of a connection token, the SHA-256 digest it stores, which names the token in `DELETE /api/agent-host/tokens/:id`. */
export function agentHostTokenId(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export type IssuedAgentHost = { token: string; entry: AgentHostEntry };

export type AttachRequest = {
  store: AgentHostStore;
  address: string;
  storedToken: string | undefined;
  when: 'always' | 'missing' | 'present';
  probe(token: string): Promise<TokenProbe>;
  mint(): Promise<IssuedAgentHost>;
  remember(token: string): PromiseLike<void>;
  retire?(token: string): Promise<void>;
};

export type AttachOutcome = { status: 'attached' | 'unchanged' | 'skipped'; minted: boolean; registered?: boolean };

/** The host the `remoteAgentHost` proposal registers in place of a `chat.remoteAgentHosts` entry: the same name, address and token the entry would carry. */
export function registeredAgentHost(address: string, connectionToken: string): { name: string; address: string; connectionToken: string } {
  return { name: 'Unfold', address, connectionToken };
}

/**
 * Adds or refreshes the Unfold entry. The store is read first, so an unparseable or unwritable file stops before a token is minted.
 * A stored token is reused unless the workbench rejects it or Settings Sync could have uploaded it, and a minted token is remembered
 * before the write so a failed write leaves nothing to orphan. A replaced token is then retired on the workbench.
 */
export async function attachAgentHost(request: AttachRequest): Promise<AttachOutcome> {
  const existingEntry = agentHostEntry(await request.store.read(), request.address);
  if ((request.when === 'missing' && existingEntry) || (request.when === 'present' && !existingEntry)) return { status: 'skipped', minted: false };
  const exposed = Boolean(existingEntry?.connectionToken) && !(await request.store.syncIgnored());
  const reusable = request.storedToken && !exposed && (await request.probe(request.storedToken)) !== 'invalid' ? request.storedToken : undefined;
  const named = (entries: readonly AgentHostEntry[] | undefined, entry: AgentHostEntry) => withAgentHostNames(withAgentHost(entries, entry));
  if (reusable && existingEntry?.connectionToken === reusable) {
    const entries = await request.store.read();
    const renamed = named(entries, existingEntry);
    if (JSON.stringify(renamed) === JSON.stringify(withAgentHost(entries, existingEntry))) return { status: 'unchanged', minted: false };
    await request.store.update(current => named(current, existingEntry));
    return { status: 'attached', minted: false };
  }
  const issued = reusable ? { token: reusable, entry: { address: request.address, name: 'Unfold', connectionToken: reusable } } : await request.mint();
  if (!reusable) {
    await request.remember(issued.token);
    if (request.storedToken) await request.retire?.(request.storedToken).catch(() => undefined);
  }
  const entry = { ...issued.entry, name: existingEntry?.name && !isUnfoldAgentHostName(existingEntry.name) ? existingEntry.name : 'Unfold' };
  await request.store.update(current => named(current, entry));
  return { status: 'attached', minted: !reusable };
}

/** What VS Code did with a registration: registered it, already had it with this token, or refused the proposal. */
export type RegistrationResult = 'registered' | 'unchanged' | 'unavailable';

export type RegisterRequest = {
  store(): AgentHostStore;
  address: string;
  storedToken: string | undefined;
  probe(token: string): Promise<TokenProbe>;
  mint(): Promise<IssuedAgentHost>;
  remember(token: string): PromiseLike<void>;
  retire(token: string): Promise<void>;
  register(token: string): RegistrationResult;
};

export type RegisterOutcome = { result: RegistrationResult; minted: boolean; removedEntry: boolean };

async function issuedEntryOf(request: RegisterRequest): Promise<AgentHostEntry | undefined> {
  if (!request.storedToken) return undefined;
  try { return (await request.store().read())?.find(item => sameHost(item, request.address) && item.connectionToken === request.storedToken); }
  catch { return undefined; }
}

/**
 * Registers the host through the `remoteAgentHost` proposal in place of a `chat.remoteAgentHosts` entry. When this editor wrote
 * an entry for the host earlier, its token sat in `settings.json`: the registration gets a new token, and only once VS Code
 * accepted it is that entry removed and its token retired. Entries this editor did not write stay. A registration VS Code
 * refuses retires the token minted for it and leaves the entry and the stored token as they were.
 */
export async function registerAgentHostInPlaceOfEntry(request: RegisterRequest): Promise<RegisterOutcome> {
  const written = await issuedEntryOf(request);
  const reusable = request.storedToken && !written && (await request.probe(request.storedToken)) !== 'invalid' ? request.storedToken : undefined;
  if (reusable) return { result: request.register(reusable), minted: false, removedEntry: false };
  const issued = await request.mint();
  const result = request.register(issued.token);
  if (result === 'unavailable') { await request.retire(issued.token).catch(() => undefined); return { result, minted: false, removedEntry: false }; }
  await request.remember(issued.token);
  const removedEntry = written ? await detachAgentHost(request.store(), request.address, request.storedToken).catch(() => false) : false;
  if (request.storedToken) await request.retire(request.storedToken).catch(() => undefined);
  return { result, minted: true, removedEntry };
}

/** Removes the entry only when it carries the token this editor issued; an entry pasted from elsewhere stays. */
export async function detachAgentHost(store: AgentHostStore, address: string, issuedToken: string | undefined): Promise<boolean> {
  if (!issuedToken) return false;
  const entries = await store.read();
  if (withoutIssuedAgentHost(entries, address, issuedToken).length === (entries ?? []).length) return false;
  await store.update(current => withAgentHostNames(withoutIssuedAgentHost(current, address, issuedToken)));
  return true;
}

/** One connection the workbench lists under `attached` in `GET /api/agent-host`: only the signed-in person's own. */
export type AttachedClient = { name?: string; version?: string; connectedAt: string; tokenId?: string };

export type AgentsWindowState =
  | { status: 'connected'; client: AttachedClient }
  | { status: 'not-connected' }
  | { status: 'unknown' };

const agentsWindowClient = 'vscode-agents-window';

/** The client name of a VS Code 1.148 editor window that dials a host its extension registered. */
const editorWindowClient = 'vscode-editor-window';

const vscodeWindowClients: readonly string[] = [agentsWindowClient, editorWindowClient];

/**
 * Whether a VS Code window, the Agents window or an editor window, is attached with this editor's token; an Agents window
 * is preferred. `unknown` means the workbench predates the `attached` list, so nothing can be confirmed either way.
 */
export function agentsWindowState(attached: readonly AttachedClient[] | undefined, tokenId: string | undefined): AgentsWindowState {
  if (!Array.isArray(attached)) return { status: 'unknown' };
  const windows = attached.filter(client => vscodeWindowClients.includes(client.name ?? '')).sort((a, b) => Number(b.name === agentsWindowClient) - Number(a.name === agentsWindowClient));
  const client = windows.find(item => tokenId && item.tokenId === tokenId) ?? (tokenId ? undefined : windows[0]);
  return client ? { status: 'connected', client } : { status: 'not-connected' };
}

/** The status bar text, tooltip and command for an Agents window state; undefined hides the item. Once attached, the item starts a session there. */
export function agentsWindowStatusText(state: AgentsWindowState, host: string): { text: string; tooltip: string; command: string } | undefined {
  if (state.status === 'unknown') return undefined;
  if (state.status === 'connected') return { text: '$(unfold-mark) Start an Unfold session', tooltip: `Start an Unfold session in the Agents window. ${state.client.name === editorWindowClient ? 'A VS Code editor window' : 'The Agents window'} is attached to Unfold at ${host}${state.client.version ? ` (VS Code ${state.client.version})` : ''}.`, command: 'unfold.startInAgentsWindow' };
  return { text: '$(debug-disconnect) Unfold · Agents window not connected', tooltip: `No Agents window is attached to Unfold at ${host} with this editor's token. Click to troubleshoot.`, command: 'unfold.agentsWindowStatus' };
}

/** A repository's folder on the workbench, as `GET /api/agent-host` lists it. */
export type AgentHostFolder = { repositoryId: string; name: string; path: string };

/** The URI scheme VS Code's Agents window gives a remote agent host's files and folders. */
export const agentHostFolderScheme = 'vscode-agent-host';

/** A workbench folder as the Agents window addresses it, `vscode-agent-host://<connection authority><path>`, or undefined when either part is unusable. */
export function agentsWindowFolder(connectionAuthority: string | undefined, path: string | undefined): { scheme: string; authority: string; path: string } | undefined {
  if (!connectionAuthority || !/^[a-z0-9._-]+$/.test(connectionAuthority) || !path || !/^\/[^?#]*$/.test(path)) return undefined;
  return { scheme: agentHostFolderScheme, authority: connectionAuthority, path };
}

/** The folders in the order a picker offers them: the last one picked first, then as the workbench lists them. */
export function foldersByLastPick(folders: readonly AgentHostFolder[], last: string | undefined): AgentHostFolder[] {
  const picked = folders.find(folder => folder.repositoryId === last);
  return picked ? [picked, ...folders.filter(folder => folder !== picked)] : [...folders];
}

/** What the Agents window link endpoints serve: the session URI in the person's Agents window spelling, whether one of theirs is attached, and the host address. */
export type AgentsWindowLinkView = { session: string; attached: boolean; address: string };

/** What an Agents window link opens: a session (`sessions`) or a Ploeg Work Item's session (`work-items`), by the id the workbench API uses. */
export type AgentsWindowSubject = { kind: 'sessions' | 'work-items'; id: string };

const subjectId = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value) ? value : undefined;

/** The subject of a command argument: a session id, a Sessions or Now row for a session, or a Now or Ploeg row for a Work Item or its Run. */
export function agentsWindowSubject(value: unknown): AgentsWindowSubject | undefined {
  if (typeof value === 'string') { const id = subjectId(value); return id ? { kind: 'sessions', id } : undefined; }
  const entry = value as { kind?: string; session?: { id?: unknown }; row?: { session?: { id?: unknown } }; item?: { id?: unknown }; run?: { workItemId?: unknown } } | undefined;
  const sessionId = subjectId(entry?.row?.session?.id ?? entry?.session?.id);
  if (sessionId && (entry?.kind === 'session' || entry?.kind === undefined)) return { kind: 'sessions', id: sessionId };
  const workItemId = subjectId(entry?.kind === 'item' ? entry.item?.id : entry?.kind === 'run' ? entry.run?.workItemId : undefined);
  return workItemId ? { kind: 'work-items', id: workItemId } : undefined;
}

export type AgentsWindowPlan =
  | { kind: 'open'; url: string; attached: boolean }
  | { kind: 'connect' }
  | { kind: 'token-in-address'; address: string }
  | { kind: 'unusable' };

/**
 * What opening a session in the Agents window does from this editor. VS Code derives the connection authority from the
 * address as the `chat.remoteAgentHosts` entry spells it, so the link names the person's own entry for this host; without
 * one there is no host to name and the person connects first. An entry whose address carries its token (`?tkn=`) would put
 * the token into the authority and so into the link, so it opens nothing until the token moves to `connectionToken`. `build` is the shared link builder
 * (`public/core/agents-window.js`), `protocol` this editor's `vscode.env.uriScheme`.
 */
export type SessionLinkBuilder = (options: { protocol: string; session: string; address: string; registered?: boolean }) => string;

export function agentsWindowPlan(view: AgentsWindowLinkView, entries: readonly AgentHostEntry[] | undefined, protocol: string, build: SessionLinkBuilder): AgentsWindowPlan {
  const entry = agentHostEntry(entries, view.address);
  if (!entry?.address) return { kind: 'connect' };
  if (/[?&#]tkn=/i.test(entry.address)) return { kind: 'token-in-address', address: agentHostAddressKey(entry.address) ?? '' };
  const url = build({ protocol, session: view.session, address: entry.address });
  return url ? { kind: 'open', url, attached: view.attached } : { kind: 'unusable' };
}

/** What opening a session does for a host this editor registered through the `remoteAgentHost` proposal: VS Code keys that host on the registered address as it canonicalises it, so the link does too. */
export function registeredAgentsWindowPlan(view: AgentsWindowLinkView, registeredAddress: string, protocol: string, build: SessionLinkBuilder): AgentsWindowPlan {
  const url = build({ protocol, session: view.session, address: registeredAddress, registered: true });
  return url ? { kind: 'open', url, attached: view.attached } : { kind: 'unusable' };
}

/** This editor window as the workbench needs it to address links at it: the URL protocol and window id of the extension's own link after `env.asExternalUri`. Undefined for a link without a window id, as in VS Code for the Web. */
/** The workspace file VS Code opens in its Agents window, under the user settings folder (VS Code 1.143 `agentSessionsWorkspace`). */
export const agentsWindowWorkspaceFile = 'agent-sessions.code-workspace';

/** Whether the extension runs in VS Code's Agents window rather than an editor window, read from the workspace that window opens. */
export function isAgentsWindowWorkspace(workspaceFile: { scheme: string; path: string } | undefined): boolean {
  return workspaceFile?.scheme === 'file' && posix.basename(workspaceFile.path) === agentsWindowWorkspaceFile;
}

export type WindowWorkspace = { readonly workspaceFile: { scheme: string; path: string } | undefined; readonly isAgentManaged?: unknown };

function agentManagedAnswer(workspace: WindowWorkspace): boolean | undefined {
  try {
    const answer = workspace.isAgentManaged;
    return typeof answer === 'boolean' ? answer : undefined;
  } catch {
    return undefined;
  }
}

export function isAgentsWindow(workspace: WindowWorkspace): boolean {
  return agentManagedAnswer(workspace) ?? isAgentsWindowWorkspace(workspace.workspaceFile);
}

export function editorWindowOf(externalLink: string): { protocol: string; windowId: string } | undefined {
  let url: URL;
  try { url = new URL(externalLink); } catch { return undefined; }
  const windowId = url.searchParams.get('windowId') ?? '';
  const protocol = url.protocol.replace(/:$/, '');
  return url.host === 'unfold-hq.unfold-workbench' && /^[1-9][0-9]{0,8}$/.test(windowId) && /^[a-z][a-z0-9-]*$/.test(protocol) ? { protocol, windowId } : undefined;
}
