#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, dataDir, framed, sessionIdle, sessionTranscript } from './inbox.mjs';
import { relaySocket } from './relay-socket.mjs';
import { readConversation } from './conversation.mjs';
import { credentialKey, resolveCredential, unfoldAddress } from './credentials.mjs';

/** How the relay paces itself; every value can be shortened through the environment, for tests. */
export function relaySettings(env = process.env) {
  return {
    holdMs: 25_000,
    retryMs: Math.max(100, Number(env.UNFOLD_CONVERSATION_RETRY_MS) || 5000),
    absentMs: 60_000,
    scanMs: Math.max(100, Number(env.UNFOLD_RELAY_SCAN_MS) || 5000),
    quietMs: Math.max(1000, Number(env.UNFOLD_RELAY_QUIET_MS) || 30 * 60_000),
    timeoutMs: Number(env.UNFOLD_HOOK_TIMEOUT_MS) || 3000,
    relayRetryMs: Math.max(1000, Number(env.UNFOLD_RELAY_PERSON_RETRY_MS) || 10 * 60_000),
    sessionsCap: 1000,
  };
}

const sessionPattern = /^[A-Za-z0-9_-]{8,128}$/;

/** Whether a process with this id runs; a process of another user counts as running. */
export function running(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error?.code === 'EPERM'; }
}

/** The lock file of the one relay for this Unfold address on this machine, in the plugin's data directory. */
export function lockFile(url, dir = dataDir()) {
  const key = credentialKey(url) || unfoldAddress(url);
  return join(dir, 'relay', `${createHash('sha256').update(key).digest('hex').slice(0, 16)}.lock`);
}

function holder(file) {
  try { return Number(readFileSync(file, 'utf8').trim()) || 0; } catch { return 0; }
}

/** Takes the lock for `pid`; false when a running process already holds it. A lock left by a process that is gone is taken over. */
export function takeLock(file, pid = process.pid) {
  mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(file, 'wx', 0o600);
      writeSync(fd, String(pid));
      closeSync(fd);
      return true;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const current = holder(file);
      if (current === pid) return true;
      if (running(current)) return false;
      rmSync(file, { force: true });
    }
  }
  return false;
}

function releaseLock(file, pid = process.pid) {
  if (holder(file) === pid) rmSync(file, { force: true });
}

/**
 * The Claude Code sessions whose process still runs: the hooks record the process above them in `processes/<pid>.json`,
 * and only the nearest, the Claude Code process itself, counts: the ones above it, an editor's extension host or a
 * terminal's shell, outlive the session. Only sessions the hooks marked for the relay and did not see end.
 */
export function liveSessions(dir = dataDir()) {
  const live = new Set();
  let files = [];
  try { files = readdirSync(join(dir, 'processes')); } catch { return live; }
  for (const name of files) {
    const pid = Number(/^(\d+)\.json$/.exec(name)?.[1]);
    if (!pid) continue;
    let entry;
    try { entry = JSON.parse(readFileSync(join(dir, 'processes', name), 'utf8')); } catch { continue; }
    if (typeof entry?.sessionId !== 'string' || !sessionPattern.test(entry.sessionId) || Number(entry.depth) !== 0) continue;
    if (!running(pid) || !relayed(dir, entry.sessionId)) continue;
    live.add(entry.sessionId);
  }
  return live;
}

/**
 * The sessions this machine can read a conversation of: every session the hooks recorded whose transcript is still on
 * disk, ended ones too, newest first and at most `cap`.
 */
export function readableSessions(dir = dataDir(), cap = 1000) {
  let names = [];
  try { names = readdirSync(join(dir, 'sessions')); } catch { return []; }
  const found = [];
  for (const name of names) {
    const sessionId = /^(.+)\.json$/.exec(name)?.[1];
    if (!sessionId || !sessionPattern.test(sessionId)) continue;
    try {
      const file = join(dir, 'sessions', name);
      const { transcriptPath } = JSON.parse(readFileSync(file, 'utf8'));
      if (typeof transcriptPath === 'string' && transcriptPath && existsSync(transcriptPath)) found.push({ sessionId, at: statSync(file).mtimeMs });
    } catch { continue; }
  }
  return found.sort((a, b) => b.at - a.at).slice(0, cap).map(entry => entry.sessionId);
}

function relayed(dir, sessionId) {
  try {
    const state = JSON.parse(readFileSync(join(dir, 'sessions', `${sessionId}.json`), 'utf8'));
    return state.relayed === true && state.ended !== true;
  } catch { return false; }
}

/**
 * Starts the relay for `url` unless one already runs, or neither the conversation (`UNFOLD_CONVERSATION=0`) nor the
 * channel (`UNFOLD_CHANNEL=1`) needs it. The relay is detached, so the hook
 * that starts it returns at once. Returns whether it started one.
 */
export function ensureRelay(url, env = process.env) {
  if (!url || (env.UNFOLD_CONVERSATION === '0' && env.UNFOLD_CHANNEL !== '1')) return false;
  if (running(holder(lockFile(url)))) return false;
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], { detached: true, stdio: 'ignore', env });
  child.unref();
  return true;
}

class UnfoldRefused extends Error {
  constructor(status, text) { super(`Unfold answered ${status}: ${text.slice(0, 200)}`); this.status = status; }
}

function relayer(url, settings) {
  const token = () => resolveCredential(url).token;
  async function post(path, body, waitMs, signal) {
    const response = await fetch(`${url}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json', 'x-unfold-request': '1', 'x-unfold-client': 'claude-code-relay' }, body: JSON.stringify(body), signal: AbortSignal.any([AbortSignal.timeout(waitMs), signal]) });
    const text = await response.text();
    if (!response.ok) throw new UnfoldRefused(response.status, text);
    return text ? JSON.parse(text) : {};
  }
  function answerOf(sessionId, want) {
    const { transcriptPath, cwd } = sessionTranscript(sessionId);
    if (!transcriptPath) return { entries: [], cursor: 0, truncated: false, restarted: false, missing: true };
    try { return readConversation(transcriptPath, { after: Number.isSafeInteger(want.after) ? want.after : null, cwd }); }
    catch { return { entries: [], cursor: 0, truncated: false, restarted: false, missing: true }; }
  }
  async function once(sessionId, signal) {
    if (!token()) return settings.absentMs;
    const path = `/api/linked-sessions/${encodeURIComponent(sessionId)}/conversation`;
    const asked = Date.now();
    try {
      const { wants } = await post(`${path}/wants`, {}, settings.holdMs + 5000, signal);
      const valid = (Array.isArray(wants) ? wants.slice(0, 10) : []).filter(want => typeof want?.id === 'string' && /^[0-9a-f-]{36}$/.test(want.id));
      for (const want of valid) await post(`${path}/answers/${want.id}`, answerOf(sessionId, want), settings.timeoutMs, signal).catch(() => undefined);
      return valid.length || Date.now() - asked >= settings.retryMs ? 0 : settings.retryMs;
    } catch (error) {
      if (signal.aborted) return 0;
      if (process.env.UNFOLD_HOOK_DEBUG) process.stderr.write(`unfold relay: ${error.message}\n`);
      return error instanceof UnfoldRefused && (error.status === 404 || error.status === 405) ? settings.absentMs : settings.retryMs;
    }
  }
  const relayId = randomUUID();
  /**
   * One poll for every session this machine can read. Returns `absent` when this Unfold has no such route (an older
   * server), else how long to wait before the next poll.
   */
  async function onceForAll(dir, signal) {
    if (!token()) return { absent: false, wait: settings.absentMs };
    const asked = Date.now();
    try {
      const { wants } = await post('/api/linked-sessions/conversation/wants', { relay: relayId, sessions: readableSessions(dir, settings.sessionsCap) }, settings.holdMs + 5000, signal);
      const valid = (Array.isArray(wants) ? wants.slice(0, 50) : []).filter(want => typeof want?.id === 'string' && /^[0-9a-f-]{36}$/.test(want.id) && typeof want.sessionId === 'string' && sessionPattern.test(want.sessionId));
      for (const want of valid) await post(`/api/linked-sessions/${encodeURIComponent(want.sessionId)}/conversation/answers/${want.id}`, answerOf(want.sessionId, want), settings.timeoutMs, signal).catch(() => undefined);
      return { absent: false, wait: valid.length || Date.now() - asked >= settings.retryMs ? 0 : settings.retryMs };
    } catch (error) {
      if (signal.aborted) return { absent: false, wait: 0 };
      if (process.env.UNFOLD_HOOK_DEBUG) process.stderr.write(`unfold relay: ${error.message}\n`);
      if (error instanceof UnfoldRefused && (error.status === 404 || error.status === 405)) return { absent: true, wait: 0 };
      return { absent: false, wait: settings.retryMs };
    }
  }
  async function inbox(sessionId) {
    if (!token()) return [];
    const messages = await collect((path, body) => post(path, body, settings.timeoutMs, new AbortController().signal), sessionId);
    return messages.map(message => ({ content: framed(message), kind: String(message.kind), sender: String(message.createdBy ?? '').replace(/[^\w .@-]/g, '').slice(0, 80) }));
  }
  return { once, onceForAll, inbox };
}

/** The session whose Claude Code process is `pid`, as the hooks recorded it; empty when they did not. */
export function sessionOfClaude(pid, dir = dataDir()) {
  try {
    const { sessionId, depth } = JSON.parse(readFileSync(join(dir, 'processes', `${Number(pid)}.json`), 'utf8'));
    return typeof sessionId === 'string' && sessionPattern.test(sessionId) && Number(depth) === 0 ? sessionId : '';
  } catch { return ''; }
}

/**
 * Answers the `unfold-channel` plugin's servers on the relay's socket: one JSON line `{"op":"inbox","pid":<the Claude
 * Code process>}` in, one line `{"messages":[...]}` out, each message already framed. Only a session the hooks last saw
 * idle gets its messages; a busy one gets them from the hooks. The socket is the person's own: mode 0600 in a 0700 folder.
 */
function listen(path, inbox, dir) {
  if (process.platform !== 'win32') { mkdirSync(dirname(path), { recursive: true, mode: 0o700 }); rmSync(path, { force: true }); }
  const server = createServer(socket => {
    let buffer = '';
    socket.setTimeout(15_000, () => socket.destroy());
    socket.on('error', () => undefined);
    socket.on('data', async chunk => {
      buffer += chunk;
      if (buffer.length > 4096) { socket.destroy(); return; }
      const end = buffer.indexOf('\n');
      if (end < 0) return;
      let messages = [];
      try {
        const asked = JSON.parse(buffer.slice(0, end));
        const sessionId = asked?.op === 'inbox' ? sessionOfClaude(asked.pid, dir) : '';
        if (sessionId && sessionIdle(sessionId)) messages = await inbox(sessionId);
      } catch (error) { if (process.env.UNFOLD_HOOK_DEBUG) process.stderr.write(`unfold relay: socket: ${error.message}\n`); }
      socket.end(`${JSON.stringify({ messages })}\n`);
    });
  });
  server.on('error', error => { if (process.env.UNFOLD_HOOK_DEBUG) process.stderr.write(`unfold relay: socket: ${error.message}\n`); });
  server.listen(path, () => { if (process.platform !== 'win32') { try { chmodSync(path, 0o600); } catch { server.close(); } } });
  return () => { server.close(); if (process.platform !== 'win32') rmSync(path, { force: true }); };
}

const pause = (ms, signal) => new Promise(done => {
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); done(); }, { once: true });
});

/**
 * Serves conversation reads with one held request for every session this machine can read, ended ones included, or,
 * against an Unfold without that route, with one request per live session, trying the one request again every
 * `relayRetryMs`. Also answers the channel servers' inbox questions on its socket, until no session has run for `quietMs` or the plugin's data directory is gone. Holds
 * the lock for `url` while it runs.
 */
export async function relay(url, settings = relaySettings(), dir = dataDir()) {
  const lock = lockFile(url, dir);
  if (!takeLock(lock)) return;
  const { once, onceForAll, inbox } = relayer(url, settings);
  const relaying = process.env.UNFOLD_CONVERSATION !== '0';
  const close = listen(relaySocket(url), inbox, dir);
  const serving = new Map();
  let lastLive = Date.now();
  let forAll = null;
  let perSessionUntil = 0;
  const pollForAll = () => {
    const stop = new AbortController();
    forAll = stop;
    void (async () => {
      while (!stop.signal.aborted) {
        const { absent, wait } = await onceForAll(dir, stop.signal);
        if (absent) { perSessionUntil = Date.now() + settings.relayRetryMs; break; }
        if (wait) await pause(wait, stop.signal);
      }
      if (forAll === stop) forAll = null;
    })();
  };
  const serve = sessionId => {
    const stop = new AbortController();
    serving.set(sessionId, stop);
    void (async () => {
      while (!stop.signal.aborted) {
        const wait = await once(sessionId, stop.signal);
        if (wait) await pause(wait, stop.signal);
      }
    })();
  };
  try {
    while (existsSync(dir) && holder(lock) === process.pid) {
      const live = liveSessions(dir);
      const oneForAll = relaying && Date.now() >= perSessionUntil;
      if (oneForAll && !forAll) pollForAll();
      for (const sessionId of live) if (relaying && !oneForAll && !serving.has(sessionId)) serve(sessionId);
      for (const [sessionId, stop] of serving) if (oneForAll || !live.has(sessionId)) { stop.abort(); serving.delete(sessionId); }
      if (live.size) lastLive = Date.now();
      else if (Date.now() - lastLive >= settings.quietMs) break;
      await pause(settings.scanMs);
    }
  } finally {
    for (const stop of serving.values()) stop.abort();
    forAll?.abort();
    close();
    releaseLock(lock);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url = unfoldAddress(process.env.UNFOLD_URL);
  if (url && (process.env.UNFOLD_CONVERSATION !== '0' || process.env.UNFOLD_CHANNEL === '1')) await relay(url);
  process.exit(0);
}
