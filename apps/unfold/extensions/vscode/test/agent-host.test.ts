import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { chmod, lstat, mkdtemp, readFile, readdir, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SettingsFileError, agentHostStore, agentHostTokenId, agentsWindowFolder, agentsWindowState, agentsWindowStatusText, foldersByLastPick, attachAgentHost, connectionAddress, detachAgentHost, editSetting, editorWindowOf, fileStore, hasAgentHost, isAgentsWindow, isAgentsWindowWorkspace,
  agentHostsSyncIgnored, isUnfoldAgentHostName, probeAgentHostToken, registerAgentHostInPlaceOfEntry, userSettingsFile, withAgentHost, withAgentHostNames, withAgentHostsSyncIgnored, withoutIssuedAgentHost,
  type AgentHostEntry, type AgentHostStore, type AttachRequest, type RegisterRequest, type RegistrationResult, type SettingsConfiguration, type TokenProbe,
} from '../src/agent-host.ts';

const address = 'wss://unfold.example';

async function folder(t: test.TestContext): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), 'unfold-agent-host-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

function attachRequest(store: AgentHostStore, overrides: Partial<AttachRequest> & { probed?: TokenProbe } = {}) {
  const calls = { minted: 0, remembered: [] as string[], probed: [] as string[], retired: [] as string[] };
  const request: AttachRequest = {
    store,
    address,
    storedToken: undefined,
    when: 'always',
    probe: async token => { calls.probed.push(token); return overrides.probed ?? 'valid'; },
    mint: async () => { calls.minted++; return { token: `minted-${calls.minted}`, entry: { address, name: 'Unfold', connectionToken: `minted-${calls.minted}` } }; },
    remember: async token => { calls.remembered.push(token); },
    retire: async token => { calls.retired.push(token); },
    ...overrides,
  };
  return { request, calls };
}

function fakeConfiguration(registered: boolean, globalValue?: AgentHostEntry[], ignoredSettings?: unknown) {
  const updates: Array<{ key: string; value: unknown; global: boolean }> = [];
  let value = globalValue;
  let ignored = ignoredSettings;
  const configuration: SettingsConfiguration = {
    inspect: key => key === 'chat.remoteAgentHosts' ? { ...(registered ? { defaultValue: [] } : {}), globalValue: value } : key === 'settingsSync.ignoredSettings' ? { defaultValue: [], globalValue: ignored } : undefined,
    update: async (key, next, global) => { updates.push({ key, value: next, global }); if (key === 'chat.remoteAgentHosts') value = next as AgentHostEntry[] | undefined; else ignored = next; },
  };
  return { configuration, updates };
}

test('a renewed agent host token replaces the entry for the same address and keeps others', () => {
  const entries = [{ address, name: 'Unfold', connectionToken: 'old' }, { address: 'ws://other', name: 'Other', connectionToken: 'kept' }];
  assert.deepEqual(withAgentHost(entries, { address, name: 'Unfold', connectionToken: 'new' }), [{ address: 'ws://other', name: 'Other', connectionToken: 'kept' }, { address, name: 'Unfold', connectionToken: 'new' }]);
  assert.deepEqual(withAgentHost(undefined, { address, connectionToken: 'new' }), [{ address, connectionToken: 'new' }]);
  assert.equal(hasAgentHost(entries, address), true);
  assert.equal(hasAgentHost(entries, 'wss://unknown'), false);
});

test('an address matches the form the Agents window stores, without the ws scheme or a root path', () => {
  assert.equal(hasAgentHost([{ address: '127.0.0.1:4091' }], 'ws://127.0.0.1:4091'), true);
  assert.equal(hasAgentHost([{ address: 'wss://unfold.example/' }], address), true);
  assert.equal(hasAgentHost([{ address: 'unfold.example' }], address), false);
  assert.equal(connectionAddress('ws://127.0.0.1:4091', 'abc'), 'ws://127.0.0.1:4091/?tkn=abc');
});

test('signing out removes only the agent host entry whose token this editor issued', () => {
  const entries = [{ address, name: 'Unfold', connectionToken: 'issued' }, { address: 'ws://other', connectionToken: 'issued' }];
  assert.deepEqual(withoutIssuedAgentHost(entries, address, 'issued'), [{ address: 'ws://other', connectionToken: 'issued' }]);
  assert.deepEqual(withoutIssuedAgentHost(entries, address, 'pasted-elsewhere'), entries);
  assert.deepEqual(withoutIssuedAgentHost(entries, address, undefined), entries);
});

test('the user settings file is the default profile\'s, whichever profile the window uses', () => {
  assert.equal(userSettingsFile('/data/Code/User/globalStorage/unfold-hq.unfold-workbench'), '/data/Code/User/settings.json');
  assert.equal(userSettingsFile('/data/Code/User/profiles/-6e54893e/globalStorage/unfold-hq.unfold-workbench'), '/data/Code/User/settings.json');
  assert.equal(userSettingsFile('/portable/data/user-data/User/globalStorage/unfold-hq.unfold-workbench'), '/portable/data/user-data/User/settings.json');
  assert.equal(userSettingsFile(undefined, { appName: 'Visual Studio Code - Insiders', platform: 'darwin', home: '/Users/me' }), '/Users/me/Library/Application Support/Code - Insiders/User/settings.json');
  assert.equal(userSettingsFile(undefined, { appName: 'VSCodium', platform: 'linux', home: '/home/me', env: {} }), '/home/me/.config/VSCodium/User/settings.json');
  assert.equal(userSettingsFile(undefined, { appName: 'Cursor', platform: 'linux', home: '/home/me', env: { XDG_CONFIG_HOME: '/xdg' } }), '/xdg/Cursor/User/settings.json');
  assert.equal(userSettingsFile('/elsewhere/storage', { appName: 'Visual Studio Code', platform: 'linux', home: '/home/me', env: { VSCODE_PORTABLE: '/usb/code' } }), '/usb/code/user-data/User/settings.json');
  assert.equal(userSettingsFile(undefined, { appName: 'Unknown Editor', platform: 'linux', home: '/home/me' }), undefined);
});

test('the settings writer keeps comments, other keys and the file\'s indentation', async t => {
  const path = join(await folder(t), 'settings.json');
  await writeFile(path, '{\n  // keep me\n  "editor.fontSize": 14, /* and me */\n  "chat.remoteAgentHosts": [\n    { "address": "ws://other", "name": "Other" },\n  ],\n}\n');
  const { request } = attachRequest(fileStore(path));
  assert.deepEqual(await attachAgentHost(request), { status: 'attached', minted: true });
  const text = await readFile(path, 'utf8');
  assert.match(text, /\/\/ keep me/);
  assert.match(text, /\/\* and me \*\//);
  assert.match(text, /"editor\.fontSize": 14/);
  assert.match(text, /\n  "chat\.remoteAgentHosts": \[\n    \{/);
  assert.doesNotMatch(text, /\t/);
  assert.match(text, /"address": "ws:\/\/other"/);
  assert.match(text, /"connectionToken": "minted-1"/);
});

test('a tab-indented file stays tab-indented and a missing file is created readable by its owner only', async t => {
  const dir = await folder(t);
  const tabbed = join(dir, 'tabbed.json');
  await writeFile(tabbed, '{\n\t"a": 1\n}');
  assert.match(editSetting(tabbed, await readFile(tabbed, 'utf8'), 'b', [1]), /\n\t"b": \[\n\t\t1\n\t\]/);
  const created = join(dir, 'User', 'settings.json');
  const { request } = attachRequest(fileStore(created));
  await attachAgentHost(request);
  assert.deepEqual(JSON.parse(await readFile(created, 'utf8')), { 'settingsSync.ignoredSettings': ['chat.remoteAgentHosts'], 'chat.remoteAgentHosts': [{ address, name: 'Unfold', connectionToken: 'minted-1' }] });
  if (process.platform !== 'win32') assert.equal((await stat(created)).mode & 0o777, 0o600);
});

test('attaching replaces the entry for the same address, keeps a name the person chose, and leaves no temporary files', async t => {
  const dir = await folder(t);
  const path = join(dir, 'settings.json');
  await writeFile(path, JSON.stringify({ 'chat.remoteAgentHosts': [{ address: 'unfold.example', name: 'Work', connectionToken: 'stale' }, { address: 'wss://unfold.example/', name: 'Mine', connectionToken: 'stale' }] }, null, 4));
  const { request, calls } = attachRequest(fileStore(path), { storedToken: 'stale', probed: 'invalid' });
  assert.deepEqual(await attachAgentHost(request), { status: 'attached', minted: true });
  assert.deepEqual(calls.remembered, ['minted-1']);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8'))['chat.remoteAgentHosts'], [{ address: 'unfold.example', name: 'Work', connectionToken: 'stale' }, { address, name: 'Mine', connectionToken: 'minted-1' }]);
  assert.deepEqual(await readdir(dir), ['settings.json']);
});

test('a stored token the workbench still accepts is reused instead of minting another', async t => {
  const path = join(await folder(t), 'settings.json');
  const reuse = attachRequest(fileStore(path), { storedToken: 'kept', probed: 'valid' });
  assert.deepEqual(await attachAgentHost(reuse.request), { status: 'attached', minted: false });
  assert.equal(reuse.calls.minted, 0);
  assert.deepEqual(reuse.calls.remembered, []);
  const again = attachRequest(fileStore(path), { storedToken: 'kept', probed: 'unknown' });
  assert.deepEqual(await attachAgentHost(again.request), { status: 'unchanged', minted: false });
  const missing = attachRequest(fileStore(path), { storedToken: 'kept', when: 'missing' });
  assert.deepEqual(await attachAgentHost(missing.request), { status: 'skipped', minted: false });
  assert.deepEqual(missing.calls.probed, []);
  const optedOut = attachRequest(fileStore(join(path, '..', 'other.json')), { when: 'present' });
  assert.deepEqual(await attachAgentHost(optedOut.request), { status: 'skipped', minted: false });
  assert.equal(optedOut.calls.minted, 0);
});

test('an unparseable settings file is refused before any token is minted and stays byte for byte', async t => {
  const path = join(await folder(t), 'settings.json');
  const broken = '{\n  "editor.fontSize": 14\n  "oops": true\n';
  await writeFile(path, broken);
  const { request, calls } = attachRequest(fileStore(path));
  await assert.rejects(attachAgentHost(request), (error: unknown) => error instanceof SettingsFileError && error.problem === 'unparseable' && /line 3/.test(error.message));
  assert.equal(calls.minted, 0);
  assert.equal(await readFile(path, 'utf8'), broken);
  await writeFile(path, '[]');
  await assert.rejects(attachAgentHost(request), (error: unknown) => error instanceof SettingsFileError && error.problem === 'not-an-object');
});

test('an unwritable settings file is refused before any token is minted', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async t => {
  const path = join(await folder(t), 'settings.json');
  await writeFile(path, '{}');
  await chmod(path, 0o400);
  const { request, calls } = attachRequest(fileStore(path));
  await assert.rejects(attachAgentHost(request), (error: unknown) => error instanceof SettingsFileError && error.problem === 'unwritable');
  assert.equal(calls.minted, 0);
});

test('a minted token is remembered before the write, so a failed write leaves nothing orphaned', async () => {
  const store: AgentHostStore = { kind: 'file', location: 'memory', read: async () => [], syncIgnored: async () => true, update: async () => { throw new Error('disk full'); } };
  const { request, calls } = attachRequest(store);
  await assert.rejects(attachAgentHost(request), /disk full/);
  assert.deepEqual(calls.remembered, ['minted-1']);
});

test('signing out removes the issued entry from the file and keeps the comments around it', async t => {
  const path = join(await folder(t), 'settings.json');
  await writeFile(path, '{\n  // mine\n  "chat.remoteAgentHosts": [{ "address": "wss://unfold.example", "name": "Unfold", "connectionToken": "issued" }],\n  // about other\n  "other": 1\n}');
  assert.equal(await detachAgentHost(fileStore(path), address, 'pasted-elsewhere'), false);
  assert.equal(await detachAgentHost(fileStore(path), address, 'issued'), true);
  const text = await readFile(path, 'utf8');
  assert.match(text, /"chat\.remoteAgentHosts": \[\]/);
  assert.match(text, /\/\/ mine/);
  assert.match(text, /\/\/ about other/);
  assert.match(text, /"other": 1/);
  await writeFile(path, JSON.stringify({ 'chat.remoteAgentHosts': [{ address, connectionToken: 'issued' }, { address: 'ws://other', connectionToken: 'x' }] }));
  await detachAgentHost(fileStore(path), address, 'issued');
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { 'settingsSync.ignoredSettings': ['chat.remoteAgentHosts'], 'chat.remoteAgentHosts': [{ address: 'ws://other', connectionToken: 'x' }] }, 'an entry left with a token is kept out of Settings Sync too');
});

test('a symlinked settings file is written through the link, which stays a link', { skip: process.platform === 'win32' }, async t => {
  const dir = await folder(t);
  const real = join(dir, 'dotfiles.json');
  const link = join(dir, 'settings.json');
  await writeFile(real, '{}');
  await symlink(real, link);
  await attachAgentHost(attachRequest(fileStore(link)).request);
  assert.equal((await lstat(link)).isSymbolicLink(), true);
  assert.equal(await readlink(link), real);
  assert.match(await readFile(real, 'utf8'), /minted-1/);
});

test('when the window registers chat.remoteAgentHosts the configuration API is used and the file is untouched', async t => {
  const path = join(await folder(t), 'settings.json');
  const { configuration, updates } = fakeConfiguration(true, [{ address: 'ws://other', connectionToken: 'x' }]);
  const store = agentHostStore(configuration, path);
  assert.equal(store.kind, 'configuration');
  await attachAgentHost(attachRequest(store).request);
  assert.deepEqual(updates, [
    { key: 'settingsSync.ignoredSettings', value: ['chat.remoteAgentHosts'], global: true },
    { key: 'chat.remoteAgentHosts', value: [{ address: 'ws://other', connectionToken: 'x' }, { address, name: 'Unfold', connectionToken: 'minted-1' }], global: true },
  ], 'Settings Sync is told to ignore the setting before a token reaches it');
  await assert.rejects(readFile(path, 'utf8'), { code: 'ENOENT' });
  updates.splice(0, updates.length);
  await detachAgentHost(store, address, 'minted-1');
  assert.deepEqual(updates.at(-1), { key: 'chat.remoteAgentHosts', value: [{ address: 'ws://other', connectionToken: 'x' }], global: true });
  const unregistered = agentHostStore(fakeConfiguration(false).configuration, path);
  assert.equal(unregistered.kind, 'file');
  assert.equal(unregistered.location, path);
  assert.throws(() => agentHostStore(fakeConfiguration(false).configuration, undefined), /could not locate/);
});

test('a token probe sends the token in a header, never in the URL, and tells an accepted handshake from a rejected one', async t => {
  const seen: string[] = [];
  const server = createServer((_req, res) => { res.writeHead(404); res.end(); });
  server.on('upgrade', (req, socket) => {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    seen.push(req.url ?? '');
    if (token === 'good') socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: x\r\n\r\n');
    else socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address() as { port: number };
  assert.equal(await probeAgentHostToken(`ws://127.0.0.1:${port}`, 'good'), 'valid');
  assert.equal(await probeAgentHostToken(`ws://127.0.0.1:${port}`, 'bad'), 'invalid');
  assert.equal(await probeAgentHostToken('ws://127.0.0.1:1', 'good', 500), 'unknown');
  assert.equal(await probeAgentHostToken(`ws://127.0.0.1:${port}/?tkn=good`, 'good'), 'valid');
  assert.ok(seen.length >= 3 && seen.every(url => !url.includes('tkn') && !url.includes('good')), 'no probe puts the token into the request line');
});

test('Settings Sync ignores chat.remoteAgentHosts once the extension writes a token, and other ignored settings stay', async t => {
  assert.deepEqual(withAgentHostsSyncIgnored(undefined), ['chat.remoteAgentHosts']);
  assert.deepEqual(withAgentHostsSyncIgnored(['editor.fontSize']), ['editor.fontSize', 'chat.remoteAgentHosts']);
  assert.deepEqual(withAgentHostsSyncIgnored(['-chat.remoteAgentHosts', 'a']), ['a', 'chat.remoteAgentHosts'], 'a re-include is replaced by the ignore');
  assert.equal(withAgentHostsSyncIgnored(['chat.remoteAgentHosts']), undefined);
  assert.equal(agentHostsSyncIgnored(['chat.remoteAgentHosts', '-chat.remoteAgentHosts']), false);
  const path = join(await folder(t), 'settings.json');
  await writeFile(path, '{\n  // mine\n  "settingsSync.ignoredSettings": ["editor.fontSize"]\n}\n');
  await attachAgentHost(attachRequest(fileStore(path)).request);
  const text = await readFile(path, 'utf8');
  assert.match(text, /\/\/ mine/);
  assert.deepEqual(JSON.parse(text.replace(/\/\/.*$/m, ''))['settingsSync.ignoredSettings'], ['editor.fontSize', 'chat.remoteAgentHosts']);
  assert.equal(await fileStore(path).syncIgnored(), true);
  await detachAgentHost(fileStore(path), address, 'minted-1');
  assert.equal(await fileStore(path).syncIgnored(), true, 'signing out leaves the ignore, so a later token is never synced either');
});

test('a token that sat in a synced chat.remoteAgentHosts is replaced and retired, because Settings Sync may have uploaded it', async t => {
  const path = join(await folder(t), 'settings.json');
  await writeFile(path, JSON.stringify({ 'chat.remoteAgentHosts': [{ address, name: 'Unfold', connectionToken: 'synced' }] }));
  const exposed = attachRequest(fileStore(path), { storedToken: 'synced', probed: 'valid' });
  assert.deepEqual(await attachAgentHost(exposed.request), { status: 'attached', minted: true });
  assert.deepEqual(exposed.calls.probed, [], 'an exposed token is not even probed');
  assert.deepEqual(exposed.calls.retired, ['synced']);
  const settings = JSON.parse(await readFile(path, 'utf8'));
  assert.deepEqual(settings['chat.remoteAgentHosts'], [{ address, name: 'Unfold', connectionToken: 'minted-1' }]);
  assert.deepEqual(settings['settingsSync.ignoredSettings'], ['chat.remoteAgentHosts']);
  const later = attachRequest(fileStore(path), { storedToken: 'minted-1', probed: 'valid' });
  assert.deepEqual(await attachAgentHost(later.request), { status: 'unchanged', minted: false }, 'once ignored, the token is reused');
});

test('a token the workbench rejected is retired after its replacement is remembered; a reused token is not', async t => {
  const path = join(await folder(t), 'settings.json');
  const order: string[] = [];
  const replaced = attachRequest(fileStore(path), { storedToken: 'rejected', probed: 'invalid', remember: async token => { order.push(`remember ${token}`); }, retire: async token => { order.push(`retire ${token}`); } });
  assert.deepEqual(await attachAgentHost(replaced.request), { status: 'attached', minted: true });
  assert.deepEqual(order, ['remember minted-1', 'retire rejected']);
  const reused = attachRequest(fileStore(path), { storedToken: 'minted-1', probed: 'valid' });
  await attachAgentHost(reused.request);
  assert.deepEqual(reused.calls.retired, []);
  const unreachable = attachRequest(fileStore(join(path, '..', 'other.json')), { storedToken: 'rejected', probed: 'invalid', retire: async () => { throw new Error('offline'); } });
  assert.deepEqual(await attachAgentHost(unreachable.request), { status: 'attached', minted: true }, 'a failed revocation does not undo the attach');
});

test('a token\'s identifier is the SHA-256 digest the workbench stores', () => {
  assert.equal(agentHostTokenId('token-value'), createHash('sha256').update('token-value').digest('hex'));
  assert.match(agentHostTokenId('x'), /^[0-9a-f]{64}$/);
});

test('the Agents window counts as attached only when it connected with this editor\'s token', () => {
  const mine = agentHostTokenId('mine');
  const window = { name: 'vscode-agents-window', version: '1.141.0', connectedAt: '2026-10-10T12:00:00.000Z', tokenId: mine };
  const otherDevice = { ...window, tokenId: agentHostTokenId('laptop') };
  const probe = { name: 'unfold-cli', connectedAt: '2026-10-10T12:00:00.000Z', tokenId: mine };
  assert.deepEqual(agentsWindowState([probe, window], mine), { status: 'connected', client: window });
  assert.deepEqual(agentsWindowState([otherDevice, probe], mine), { status: 'not-connected' }, 'another device\'s Agents window does not confirm this one');
  assert.deepEqual(agentsWindowState([], mine), { status: 'not-connected' });
  assert.deepEqual(agentsWindowState(undefined, mine), { status: 'unknown' }, 'a workbench without the attached list confirms nothing');
  const connected = agentsWindowStatusText({ status: 'connected', client: window }, 'unfold.example')!;
  assert.deepEqual({ text: connected.text, command: connected.command }, { text: '$(unfold-mark) Start an Unfold session', command: 'unfold.startInAgentsWindow' }, 'once attached, the item is the way to start a session');
  assert.equal(agentsWindowStatusText({ status: 'not-connected' }, 'unfold.example')!.command, 'unfold.agentsWindowStatus');
  assert.match(agentsWindowStatusText({ status: 'connected', client: window }, 'unfold.example')!.tooltip, /unfold\.example \(VS Code 1\.141\.0\)/);
  assert.match(agentsWindowStatusText({ status: 'not-connected' }, 'unfold.example')!.text, /not connected/);
  assert.equal(agentsWindowStatusText({ status: 'unknown' }, 'unfold.example'), undefined);
});

test('the entry is named Unfold for one workbench and Unfold (<host>) for each once there are several, keeping names the person chose', async t => {
  const path = join(await folder(t), 'settings.json');
  const entries = async () => JSON.parse(await readFile(path, 'utf8'))['chat.remoteAgentHosts'] as AgentHostEntry[];
  const second = 'wss://second.example';
  await writeFile(path, JSON.stringify({ 'chat.remoteAgentHosts': [{ address: 'dev-box:8080', name: 'Dev box' }] }));
  await attachAgentHost(attachRequest(fileStore(path)).request);
  assert.deepEqual((await entries()).map(item => item.name), ['Dev box', 'Unfold'], 'one workbench is just Unfold, and other hosts are left alone');
  await attachAgentHost(attachRequest(fileStore(path), { address: second, mint: async () => ({ token: 'second-token', entry: { address: second, name: 'Unfold', connectionToken: 'second-token' } }) }).request);
  assert.deepEqual((await entries()).map(item => [item.address, item.name]), [['dev-box:8080', 'Dev box'], [address, 'Unfold (unfold.example)'], [second, 'Unfold (second.example)']]);
  assert.deepEqual(await attachAgentHost(attachRequest(fileStore(path), { storedToken: 'minted-1', probed: 'valid' }).request), { status: 'unchanged', minted: false });
  assert.equal(await detachAgentHost(fileStore(path), second, 'second-token'), true);
  assert.deepEqual((await entries()).map(item => item.name), ['Dev box', 'Unfold'], 'back to one workbench, back to Unfold');
});

test('a renamed entry keeps its name and no longer counts as one of Unfold\'s', () => {
  const renamed = withAgentHostNames([{ address: 'wss://a.example', name: 'Team workbench' }, { address: 'wss://b.example', name: 'Unfold (old.example)' }]);
  assert.deepEqual(renamed.map(item => item.name), ['Team workbench', 'Unfold']);
  assert.deepEqual(withAgentHostNames([{ address: 'wss://a.example', name: 'Unfold' }, { address: 'wss://a.example/', name: 'Unfold' }]).map(item => item.name), ['Unfold', 'Unfold'], 'two spellings of one address are one workbench');
  assert.equal(isUnfoldAgentHostName('Unfold (127.0.0.1:4080)'), true);
  assert.equal(isUnfoldAgentHostName('Unfold staging'), false);
  assert.equal(isUnfoldAgentHostName(undefined), false);
});

test('the editor window is read from the extension\'s own link after env.asExternalUri', () => {
  assert.deepEqual(editorWindowOf('vscode://unfold-hq.unfold-workbench/?windowId=3'), { protocol: 'vscode', windowId: '3' });
  assert.deepEqual(editorWindowOf('vscode-insiders://unfold-hq.unfold-workbench/?windowId=12'), { protocol: 'vscode-insiders', windowId: '12' });
  assert.equal(editorWindowOf('https://vscode.dev/callback?windowId=3'), undefined, 'VS Code for the Web resolves the link to its own page');
  assert.equal(editorWindowOf('vscode://unfold-hq.unfold-workbench/'), undefined, 'no window id, nothing to address');
  assert.equal(editorWindowOf('vscode://other.extension/?windowId=3'), undefined);
  assert.equal(editorWindowOf('not a link'), undefined);
});

test('a workbench folder becomes the vscode-agent-host URI the Agents window resolves to that host', () => {
  assert.deepEqual(agentsWindowFolder('unfold.example.com', '/unfold-repositories/order-service'), { scheme: 'vscode-agent-host', authority: 'unfold.example.com', path: '/unfold-repositories/order-service' });
  assert.deepEqual(agentsWindowFolder('localhost__8787', '/unfold-repositories/a b')?.authority, 'localhost__8787');
  assert.equal(agentsWindowFolder(undefined, '/unfold-repositories/x'), undefined);
  assert.equal(agentsWindowFolder('Unfold.Example', '/x'), undefined, 'an authority VS Code would not derive is refused');
  assert.equal(agentsWindowFolder('unfold.example.com', 'relative'), undefined);
  assert.equal(agentsWindowFolder('unfold.example.com', '/x?tkn=secret'), undefined, 'a path never carries a query');
});

test('the repository picked last is offered first', () => {
  const folders = [{ repositoryId: 'a', name: 'a', path: '/unfold-repositories/a' }, { repositoryId: 'b', name: 'b', path: '/unfold-repositories/b' }];
  assert.deepEqual(foldersByLastPick(folders, 'b').map(folder => folder.repositoryId), ['b', 'a']);
  assert.deepEqual(foldersByLastPick(folders, 'gone').map(folder => folder.repositoryId), ['a', 'b']);
  assert.deepEqual(foldersByLastPick(folders, undefined).map(folder => folder.repositoryId), ['a', 'b']);
});

test('the Agents window is recognised by the workspace file VS Code opens in it, on every platform and edition', () => {
  assert.equal(isAgentsWindowWorkspace({ scheme: 'file', path: '/home/ryan/.config/Code/User/agent-sessions.code-workspace' }), true);
  assert.equal(isAgentsWindowWorkspace({ scheme: 'file', path: '/Users/ryan/Library/Application Support/Code - Insiders/User/agent-sessions.code-workspace' }), true);
  assert.equal(isAgentsWindowWorkspace({ scheme: 'file', path: '/c:/Users/ryan/AppData/Roaming/Code/User/agent-sessions.code-workspace' }), true);
  assert.equal(isAgentsWindowWorkspace(undefined), false, 'a folder or empty editor window has no workspace file');
  assert.equal(isAgentsWindowWorkspace({ scheme: 'file', path: '/home/ryan/projects/unfold.code-workspace' }), false);
  assert.equal(isAgentsWindowWorkspace({ scheme: 'untitled', path: '/agent-sessions.code-workspace' }), false, 'an untitled workspace is an editor window');
  assert.equal(isAgentsWindowWorkspace({ scheme: 'file', path: '/home/ryan/agent-sessions.code-workspace.bak' }), false);
});

const agentsWindowFile = { scheme: 'file', path: '/home/dev/.config/Code/User/agent-sessions.code-workspace' };
const projectFile = { scheme: 'file', path: '/home/dev/projects/unfold.code-workspace' };

test('where VS Code answers workspace.isAgentManaged, that flag decides whether this is the Agents window, whatever the workspace file is called', () => {
  assert.equal(isAgentsWindow({ workspaceFile: projectFile, isAgentManaged: true }), true, 'the flag says Agents window under another file name');
  assert.equal(isAgentsWindow({ workspaceFile: undefined, isAgentManaged: true }), true, 'the flag says Agents window without a workspace file');
  assert.equal(isAgentsWindow({ workspaceFile: agentsWindowFile, isAgentManaged: false }), false, 'an editor window that shows a workspace file named like the Agents window\'s stays an editor window');
  assert.equal(isAgentsWindow({ workspaceFile: agentsWindowFile, isAgentManaged: true }), true);
  assert.equal(isAgentsWindow({ workspaceFile: projectFile, isAgentManaged: false }), false);
});

test('a VS Code that refuses workspace.isAgentManaged without its API proposal is recognised by the workspace file name', () => {
  const refusing = (workspaceFile: { scheme: string; path: string } | undefined) => ({
    workspaceFile,
    get isAgentManaged(): boolean {
      throw new Error('Extension \'unfold-hq.unfold-workbench\' CANNOT use API proposal: agentSessionsWorkspace.\nIts package.json#enabledApiProposals-property declares: [] but NOT agentSessionsWorkspace.');
    },
  });
  assert.equal(isAgentsWindow(refusing(agentsWindowFile)), true);
  assert.equal(isAgentsWindow(refusing(projectFile)), false);
  assert.equal(isAgentsWindow(refusing(undefined)), false);
});

test('a VS Code older than workspace.isAgentManaged is recognised by the workspace file name, as before', () => {
  assert.equal(isAgentsWindow({ workspaceFile: agentsWindowFile }), true);
  assert.equal(isAgentsWindow({ workspaceFile: projectFile }), false);
  assert.equal(isAgentsWindow({ workspaceFile: undefined }), false, 'a folder or empty editor window');
  assert.equal(isAgentsWindow({ workspaceFile: agentsWindowFile, isAgentManaged: undefined }), true);
});

test('a workspace.isAgentManaged that is not a boolean is never read as an answer', () => {
  for (const value of ['true', 'false', 0, 1, null, {}, () => true]) {
    assert.equal(isAgentsWindow({ workspaceFile: agentsWindowFile, isAgentManaged: value }), true, `${JSON.stringify(value) ?? String(value)} leaves the Agents window's file name to decide`);
    assert.equal(isAgentsWindow({ workspaceFile: projectFile, isAgentManaged: value }), false, `${JSON.stringify(value) ?? String(value)} leaves another file name to decide`);
  }
});

function registerRequest(store: AgentHostStore, overrides: Partial<RegisterRequest> & { probed?: TokenProbe; result?: RegistrationResult } = {}) {
  const calls = { minted: 0, remembered: [] as string[], probed: [] as string[], retired: [] as string[], registered: [] as string[], order: [] as string[] };
  const request: RegisterRequest = {
    store: () => store,
    address,
    storedToken: undefined,
    probe: async token => { calls.probed.push(token); return overrides.probed ?? 'valid'; },
    mint: async () => { calls.minted++; return { token: `minted-${calls.minted}`, entry: { address, name: 'Unfold', connectionToken: `minted-${calls.minted}` } }; },
    remember: async token => { calls.remembered.push(token); calls.order.push(`remember ${token}`); },
    retire: async token => { calls.retired.push(token); calls.order.push(`retire ${token}`); },
    register: token => { calls.registered.push(token); calls.order.push(`register ${token}`); return overrides.result ?? 'registered'; },
    ...overrides,
  };
  return { request, calls };
}

test('once VS Code registers the host, the settings entry this editor wrote is removed and its token retired, and other entries stay', async t => {
  const path = join(await folder(t), 'settings.json');
  const mine = { address, name: 'Unfold', connectionToken: 'written' };
  const pasted = { address, name: 'Unfold', connectionToken: 'pasted-elsewhere' };
  const other = { address: 'ws://other', name: 'Other', connectionToken: 'kept' };
  await writeFile(path, JSON.stringify({ 'chat.remoteAgentHosts': [other, mine] }));
  const { request, calls } = registerRequest(fileStore(path), { storedToken: 'written' });
  assert.deepEqual(await registerAgentHostInPlaceOfEntry(request), { result: 'registered', minted: true, removedEntry: true });
  assert.deepEqual(calls.order, ['register minted-1', 'remember minted-1', 'retire written'], 'the token that sat in settings.json is retired only after the registration took a new one');
  assert.deepEqual(calls.probed, [], 'a token that sat in settings.json is not reused');
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8'))['chat.remoteAgentHosts'], [other]);
  await writeFile(path, JSON.stringify({ 'chat.remoteAgentHosts': [other, pasted] }));
  const again = registerRequest(fileStore(path), { storedToken: 'minted-1' });
  assert.deepEqual(await registerAgentHostInPlaceOfEntry(again.request), { result: 'registered', minted: false, removedEntry: false });
  assert.deepEqual(again.calls.retired, []);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8'))['chat.remoteAgentHosts'], [other, pasted], 'an entry with a token this editor did not issue is the person\'s');
});

test('a registration VS Code refuses retires the token minted for it and leaves the settings entry and the stored token', async t => {
  const path = join(await folder(t), 'settings.json');
  const mine = { address, name: 'Unfold', connectionToken: 'written' };
  await writeFile(path, JSON.stringify({ 'chat.remoteAgentHosts': [mine] }));
  const { request, calls } = registerRequest(fileStore(path), { storedToken: 'written', result: 'unavailable' });
  assert.deepEqual(await registerAgentHostInPlaceOfEntry(request), { result: 'unavailable', minted: false, removedEntry: false });
  assert.deepEqual(calls.retired, ['minted-1']);
  assert.deepEqual(calls.remembered, []);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8'))['chat.remoteAgentHosts'], [mine]);
});

test('without a settings entry the stored token is registered again, and an unreadable settings file does not stop the registration', async t => {
  const path = join(await folder(t), 'settings.json');
  const reused = registerRequest(fileStore(path), { storedToken: 'stored', result: 'unchanged' });
  assert.deepEqual(await registerAgentHostInPlaceOfEntry(reused.request), { result: 'unchanged', minted: false, removedEntry: false });
  assert.deepEqual(reused.calls.registered, ['stored']);
  const rejected = registerRequest(fileStore(path), { storedToken: 'stored', probed: 'invalid' });
  assert.deepEqual(await registerAgentHostInPlaceOfEntry(rejected.request), { result: 'registered', minted: true, removedEntry: false });
  assert.deepEqual(rejected.calls.order, ['register minted-1', 'remember minted-1', 'retire stored']);
  await writeFile(path, '{ not json');
  const unreadable = registerRequest(fileStore(path), { storedToken: 'stored' });
  assert.deepEqual(await registerAgentHostInPlaceOfEntry(unreadable.request), { result: 'registered', minted: false, removedEntry: false });
  assert.equal(await readFile(path, 'utf8'), '{ not json');
});

test('an editor window VS Code 1.148 connects to a registered host counts as attached, and an Agents window is preferred', () => {
  const mine = agentHostTokenId('mine');
  const editor = { name: 'vscode-editor-window', version: '1.148.0', connectedAt: '2026-11-26T12:00:00.000Z', tokenId: mine };
  const agents = { ...editor, name: 'vscode-agents-window' };
  assert.deepEqual(agentsWindowState([editor], mine), { status: 'connected', client: editor });
  assert.deepEqual(agentsWindowState([editor, agents], mine), { status: 'connected', client: agents });
  assert.deepEqual(agentsWindowState([{ ...editor, tokenId: agentHostTokenId('laptop') }], mine), { status: 'not-connected' });
  assert.match(agentsWindowStatusText({ status: 'connected', client: editor }, 'unfold.example')!.tooltip, /A VS Code editor window is attached to Unfold at unfold\.example \(VS Code 1\.148\.0\)/);
  assert.match(agentsWindowStatusText({ status: 'connected', client: agents }, 'unfold.example')!.tooltip, /The Agents window is attached/);
});
