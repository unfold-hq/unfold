import { spawnSync } from 'node:child_process';
import { createHash, createCipheriv, createDecipheriv, publicEncrypt, privateDecrypt, randomBytes, createPublicKey } from 'node:crypto';
import { mkdirSync, lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { findSecrets } from './unfold-handoff.mjs';

const limit = 256 * 1024;
const hash = text => createHash('sha256').update(text).digest('hex');
const fingerprint = key => hash(key.export({ type: 'spki', format: 'der' }));

function check(ok) {
  if (!ok) throw new Error('Personal transfer refused.');
}

function git(cwd, args, input) {
  const result = spawnSync('git', ['--no-pager', '-c', 'core.hooksPath=/dev/null',
    '-c', 'core.autocrlf=false', '-c', 'core.eol=lf', ...args], {
    cwd, input, maxBuffer: limit, timeout: 30000,
    env: { SystemRoot: process.env.SystemRoot, USERPROFILE: process.env.USERPROFILE, PATH: process.env.PATH, HOME: process.env.HOME, GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1' },
  });
  check(!result.error && (result.status === 0 || (args.includes('--no-index') && result.status === 1)));
  return new TextDecoder('utf-8', { fatal: true }).decode(result.stdout);
}

function safe(text) {
  check(!text.includes('\0') && !findSecrets(text.split('\n').map(line => '+ ' + line).join('\n')).length);
  check(!/(?:password|api[_-]?key|access[_-]?token|secret)\s*[:=]\s*\S+|https?:\/\/[^/\s]+@/i.test(text));
}

function capture(root, session, notes, key) {
  check(key.asymmetricKeyType === 'rsa' && key.asymmetricKeyDetails.modulusLength >= 2048);
  check(['conversation', 'decisions', 'tasks'].every(field => typeof notes[field] === 'string'));
  check(git(root, ['rev-parse', '--show-prefix']).trim() === '');
  check(Object.keys(notes).length === 3 && Object.keys(session).sort().join() === 'chat,epoch,project,source,target');
  const origin = git(root, ['remote', 'get-url', 'origin']).trim();
  check(/^(https:\/\/|git@)[\w.-]+[/:][\w./-]+$/.test(origin));
  const base = git(root, ['rev-parse', 'HEAD']).trim();
  const names = args => git(root, [...args, '-z']).split('\0').filter(Boolean);
  const extra = names(['ls-files', '--others', '--exclude-standard']);
  const paths = [...new Set([...names(['diff', '--cached', '--name-only', '--no-renames']),
    ...names(['diff', '--name-only', '--no-renames']), ...extra])].sort();
  check(paths.length <= 128 && !git(root, ['ls-files', '-u']));
  for (const path of paths) {
    check(!/[\\:\x00-\x1f]/.test(path) && !/(^|\/)(\.git|\.env|\.ssh|\.npmrc|\.netrc|id_rsa|credentials|secrets?)|\.(pem|key|p12)$/i.test(path));
    const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
    check(!stat || (stat.isFile() && stat.size <= limit));
  }
  const diff = ['-c', 'diff.context=3', '-c', 'diff.mnemonicPrefix=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--full-index',
    '--src-prefix=a/', '--dst-prefix=b/', '--ignore-submodules=none', '--diff-algorithm=myers'];
  const staged = git(root, [...diff, '--cached']);
  const working = git(root, diff);
  let untracked = '';
  for (const path of extra.sort()) {
    untracked += git(root, [...diff, '--no-index', '--', '/dev/null', path]);
    check(untracked.length <= limit);
  }
  const snapshot = { version: 1, session, recipient: fingerprint(key), origin, base, paths, staged, working, untracked, notes };
  const raw = JSON.stringify(snapshot);
  check(Buffer.byteLength(raw) <= limit);
  const changes = [staged, working, untracked].join('\n');
  check(!/^(Binary files |GIT binary patch|[^+\n-].* (120000|160000)$)/m.test(changes));
  safe([changes, ...paths, ...Object.values(notes), JSON.stringify(session)].join('\n'));
  return { snapshot, digest: hash(raw) };
}

function seal(snapshot, key) {
  const secret = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(snapshot)), cipher.final()]);
  const wrapped = publicEncrypt({ key, oaepHash: 'sha256' }, secret);
  return JSON.stringify([wrapped, iv, body, cipher.getAuthTag()].map(value => value.toString('base64')));
}

function open(packet, key, session) {
  check(typeof packet === 'string' && packet.length <= 2 * limit);
  const [wrapped, iv, body, tag] = JSON.parse(packet).map(value => Buffer.from(value, 'base64'));
  check(iv.length === 12 && tag.length === 16);
  const cipher = createDecipheriv('aes-256-gcm', privateDecrypt({ key, oaepHash: 'sha256' }, wrapped), iv);
  cipher.setAuthTag(tag);
  const data = JSON.parse(Buffer.concat([cipher.update(body), cipher.final()]).toString());
  check(data.version === 1 && data.recipient === fingerprint(createPublicKey(key)));
  check(Object.keys(data.session).sort().join() === 'chat,epoch,project,source,target' &&
    Object.keys(data.session).every(field => data.session[field] === session[field]));
  return data;
}

export function linkedHost(url, credential, workspace, generation) {
  const endpoint = new URL('/api/desktop-chats', url);
  check(endpoint.protocol === 'https:' && !endpoint.username && !endpoint.password);
  return async (action, fields) => {
    const response = await fetch(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'X-Unfold-Request': '1', authorization: 'Bearer ' + await credential(), 'content-type': 'application/json' },
      body: JSON.stringify({ ...fields, version: 1, protocol: 1, op: 'portable', workspace, generation, action }),
    });
    check(response.ok);
    return response.json();
  };
}

function request(send, session, action, fields = {}) {
  const { epoch, chat, project } = session;
  const operation = hash(JSON.stringify([chat, epoch, action]));
  return send(action, { epoch, chat, id: project, operation, ...fields });
}

async function verifySource(send, session) {
  const state = await request(send, session, 'inspect');
  check(state.phase === 'stopping' && state.holder === session.source && state.target === session.target && state.epoch === session.epoch);
}

export async function freeze(root, session, notes, key, send, drain) {
  await request(send, session, 'move', { target: session.target, confirmed: true });
  await verifySource(send, session);
  check(await drain() === true);
  return capture(root, session, notes, key);
}

export async function publish(root, session, notes, key, send, approvedDigest, drained) {
  await verifySource(send, session);
  check(await drained() === true);
  const { snapshot, digest } = capture(root, session, notes, key);
  check(digest === approvedDigest);
  const packet = seal(snapshot, key);
  const result = await request(send, session, 'stopped', { checkpoint: hash(packet), drained: true, packet });
  check(result.phase === 'restoring' && result.checkpoint === hash(packet));
  return packet;
}

export async function download(session, send) {
  return (await request(send, session, 'download')).packet;
}

export async function pickup(repo, destination, session, key, send, confirm) {
  const packet = await download(session, send);
  const data = open(packet, key, session);
  check(data.origin === git(repo, ['remote', 'get-url', 'origin']).trim());
  if (await confirm({ ...data, nativeResume: false, excluded: ['terminals', 'credentials', 'provider state'] }) !== true) return;
  return restore(repo, destination, session, key, send, packet);
}

export async function restore(repo, destination, session, key, send, packet) {
  if (packet === undefined) packet = await download(session, send);
  const state = await request(send, session, 'inspect');
  check(state.phase === 'restoring' && state.holder === session.source && state.target === session.target &&
    state.epoch === session.epoch && state.checkpoint === hash(packet) && state.expires > Date.now());
  const data = open(packet, key, session);
  check(data.origin === git(repo, ['remote', 'get-url', 'origin']).trim() && /^[a-f0-9]{40,64}$/.test(data.base));
  mkdirSync(destination, { mode: 0o700 });
  const path = realpathSync(destination);
  git(repo, ['worktree', 'add', '--detach', '--', path, data.base]);
  for (const part of ['staged', 'working', 'untracked']) {
    if (data[part]) git(path, ['apply', '--whitespace=nowarn', ...(part === 'staged' ? ['--index'] : []), '-'], data[part]);
  }
  return recover(path, session, key, send, packet);
}

export async function recover(destination, session, key, send, packet) {
  const data = open(packet, key, session);
  const verified = capture(destination, data.session, data.notes, createPublicKey(key));
  check(verified.digest === hash(JSON.stringify(data)));
  const result = await request(send, session, 'ready', { verified: true, checkpoint: hash(packet) });
  check(result.phase === 'active' && result.holder === session.target && result.epoch === session.epoch + 1);
  return { ...result, notes: data.notes };
}
