import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conversationBounds, entriesOf, readConversation } from '../extensions/claude-code/scripts/conversation.mjs';
import { liveSessions, lockFile, readableSessions, relay, relaySettings, running, takeLock } from '../extensions/claude-code/scripts/unfold-relay.mjs';

const plugin = fileURLToPath(new URL('../extensions/claude-code/', import.meta.url));
const hook = join(plugin, 'scripts/unfold-hook.mjs');
const sessionId = 'conversation-session-1';
const cwd = '/home/dev/project';

const line = (value: Record<string, unknown>) => JSON.stringify({ uuid: randomUUID(), timestamp: '2026-10-25T10:00:00.000Z', isSidechain: false, cwd, ...value });
const prompt = (content: unknown, extra: Record<string, unknown> = {}) => line({ type: 'user', message: { role: 'user', content }, ...extra });
const assistant = (...content: unknown[]) => line({ type: 'assistant', message: { role: 'assistant', content } });

test('a transcript line gives the person’s prompt, the agent’s text and one redacted line per tool call, and nothing else', () => {
  assert.deepEqual(entriesOf(prompt('Fix the runner, the key is sk-ant-abc123def456ghi789')).map(entry => [entry.kind, entry.text]), [['prompt', 'Fix the runner, the key is [redacted]']]);
  assert.deepEqual(entriesOf(prompt([{ type: 'text', text: 'Look at this\n<system-reminder>internal</system-reminder>' }, { type: 'image', source: {} }])).map(entry => entry.text), ['Look at this']);
  assert.deepEqual(entriesOf(prompt('<command-name>/review</command-name><command-args>42</command-args>')).map(entry => entry.text), ['/review']);
  assert.deepEqual(entriesOf(prompt([{ type: 'tool_result', tool_use_id: 't1', content: 'kubectl output with a secret' }])), [], 'tool output never appears');
  assert.deepEqual(entriesOf(prompt('Caveat: hook output', { isMeta: true })), []);
  assert.deepEqual(entriesOf(prompt('subagent prompt', { isSidechain: true })), []);
  assert.deepEqual(entriesOf(assistant({ type: 'thinking', thinking: 'my private plan' })), [], 'thinking never appears');
  const reply = entriesOf(assistant({ type: 'text', text: 'Done. **Two** files changed.' }));
  assert.deepEqual(reply.map(entry => [entry.kind, entry.text]), [['reply', 'Done. **Two** files changed.']]);
  const tools = entriesOf(assistant(
    { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'curl -H "Authorization: Bearer abc" https://x | jq .', description: 'Fetch the status' } },
    { type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: `${cwd}/src/app.ts`, old_string: 'secret old', new_string: 'secret new' } },
  ), cwd);
  assert.deepEqual(tools.map(entry => [entry.kind, entry.text]), [['tool', 'Bash: Fetch the status'], ['tool', 'Edit: Edit src/app.ts']]);
  assert.notEqual(tools[0].id, tools[1].id, 'each part of one message has its own id');
  assert.deepEqual(entriesOf('{"type":"ai-title","aiTitle":"x"}'), []);
  assert.deepEqual(entriesOf('not json'), []);
});

test('reading from a cursor gives only what was written since, starts over when the transcript shrank, and keeps the newest entries within its bounds', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'unfold-conversation-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const transcript = join(dir, 'session.jsonl');
  await writeFile(transcript, `${prompt('first')}\n${assistant({ type: 'text', text: 'one' })}\n`);
  const first = readConversation(transcript, { cwd });
  assert.deepEqual(first.entries.map(entry => entry.text), ['first', 'one']);
  assert.equal(first.truncated, false);
  await appendFile(transcript, `${prompt('second')}\n{"type":"assistant","message":{"content":[{"type":"text","text":"half`);
  const second = readConversation(transcript, { after: first.cursor, cwd });
  assert.deepEqual(second.entries.map(entry => entry.text), ['second'], 'a line still being written waits for the next read');
  await appendFile(transcript, ` done"}]}}\n`);
  assert.deepEqual(readConversation(transcript, { after: second.cursor, cwd }).entries.map(entry => entry.text), ['half done']);
  await writeFile(transcript, `${prompt('rewritten')}\n`);
  const restarted = readConversation(transcript, { after: second.cursor + 1000, cwd });
  assert.equal(restarted.restarted, true);
  assert.deepEqual(restarted.entries.map(entry => entry.text), ['rewritten']);
  await writeFile(transcript, `${Array.from({ length: 260 }, (_, index) => prompt(`p${index} ${'x'.repeat(600)}`)).join('\n')}\n`);
  const bounded = readConversation(transcript, { cwd });
  assert.equal(bounded.truncated, true);
  assert.ok(bounded.entries.length <= conversationBounds.entries);
  assert.ok(Buffer.byteLength(JSON.stringify(bounded.entries)) <= conversationBounds.answerBytes);
  assert.match(bounded.entries.at(-1)!.text, /^p259 /);
});

async function fakeUnfold(options: { relayRoute?: boolean } = {}) {
  const answers: { path: string; body: any }[] = [];
  const polls: { session: string; authorization: string }[] = [];
  const relayPolls: { relay: string; sessions: string[] }[] = [];
  const wanted = new Map<string, string>();
  let holding = 0;
  let mostHeld = 0;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk as Buffer));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const path = String(req.url);
      if (path === '/api/linked-sessions/conversation/wants' && !options.relayRoute) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"not_found"}'); return; }
      res.writeHead(200, { 'content-type': 'application/json' });
      if (path === '/api/linked-sessions/events') { res.end(JSON.stringify({ session: { link: '', workItems: [] }, context: '' })); return; }
      if (path === '/api/linked-sessions/conversation/wants') {
        relayPolls.push({ relay: String(body.relay), sessions: Array.isArray(body.sessions) ? body.sessions : [] });
        const fresh = (body.sessions as string[]).filter(session => !wanted.has(session));
        if (fresh.length) {
          const wants = fresh.map(session => { const want = randomUUID(); wanted.set(session, want); return { sessionId: session, id: want, after: null }; });
          res.end(JSON.stringify({ wants }));
          return;
        }
        holding += 1; mostHeld = Math.max(mostHeld, holding);
        setTimeout(() => { holding -= 1; res.end(JSON.stringify({ wants: [] })); }, 200);
        return;
      }
      const asking = /^\/api\/linked-sessions\/([^/]+)\/conversation\/wants$/.exec(path);
      if (asking) {
        const session = decodeURIComponent(asking[1]);
        polls.push({ session, authorization: String(req.headers.authorization) });
        if (!wanted.has(session)) { const want = randomUUID(); wanted.set(session, want); res.end(JSON.stringify({ wants: [{ id: want, after: null }] })); return; }
        setTimeout(() => res.end(JSON.stringify({ wants: [] })), 200);
        return;
      }
      if (path.includes('/conversation/answers/')) answers.push({ path, body });
      res.end('{}');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { url: `http://127.0.0.1:${address.port}`, wanted, answers, polls, relayPolls, mostHeld: () => mostHeld, close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }) };
}

function runHook(payload: Record<string, unknown>, env: Record<string, string>) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [hook], { env: { PATH: process.env.PATH ?? '', ...env }, stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject);
    child.on('close', () => resolve());
    child.stdin.end(JSON.stringify({ session_id: sessionId, cwd: env.HOME, ...payload }));
  });
}

async function until<T>(check: () => T | undefined, ms = 5000): Promise<T | undefined> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) { const found = check(); if (found) return found; await new Promise(done => setTimeout(done, 50)); }
  return undefined;
}

async function relayHome(t: { after(fn: () => Promise<void>): void }, extra: Record<string, string> = {}, options: { relayRoute?: boolean } = {}) {
  const unfold = await fakeUnfold(options);
  const home = await mkdtemp(join(tmpdir(), 'unfold-relay-'));
  const data = join(home, 'data');
  t.after(async () => { await rm(home, { recursive: true, force: true }); await new Promise(done => setTimeout(done, 300)); await unfold.close(); });
  const env = { HOME: home, CLAUDE_PLUGIN_DATA: data, UNFOLD_URL: unfold.url, UNFOLD_TOKEN: 'vle_test', UNFOLD_RELAY_SCAN_MS: '100', UNFOLD_CONVERSATION_RETRY_MS: '100', ...extra };
  return { unfold, home, data, env };
}

const relayHolder = async (url: string, data: string) => Number((await readFile(lockFile(url, data), 'utf8').catch(() => '')).trim()) || 0;

test('against an Unfold without the relay route, one relay, started by the hook, answers reads for every live session with one request each, from the transcript the hooks found, with the owner’s credential', async t => {
  const { unfold, home, data, env } = await relayHome(t);
  const transcript = join(home, 'session.jsonl');
  await writeFile(transcript, `${prompt('relay me')}\n${assistant({ type: 'text', text: 'relayed' }, { type: 'tool_use', id: 't', name: 'Read', input: { file_path: join(home, 'notes.md') } })}\n${prompt([{ type: 'tool_result', tool_use_id: 't', content: 'file body never relayed' }])}\n`);
  const other = join(home, 'other.jsonl');
  await writeFile(other, `${prompt('the second session')}\n`);
  await runHook({ hook_event_name: 'SessionStart', source: 'startup', transcript_path: transcript }, env);
  const first = await until(() => unfold.answers.find(entry => entry.path.startsWith(`/api/linked-sessions/${sessionId}/`)));
  assert.ok(first, 'the relay answered the read');
  const holder = await relayHolder(unfold.url, data);
  assert.ok(running(holder), 'the relay holds its lock');
  assert.equal(first.path, `/api/linked-sessions/${sessionId}/conversation/answers/${unfold.wanted.get(sessionId)}`);
  assert.equal(unfold.polls[0].authorization, 'Bearer vle_test');
  assert.deepEqual(first.body.entries.map((entry: { kind: string; text: string }) => [entry.kind, entry.text]), [['prompt', 'relay me'], ['reply', 'relayed'], ['tool', 'Read: Read notes.md']]);
  assert.equal(JSON.stringify(first.body).includes('file body never relayed'), false);
  assert.ok(Number.isSafeInteger(first.body.cursor) && first.body.cursor > 0);

  const second = 'conversation-session-2';
  await runHook({ hook_event_name: 'SessionStart', source: 'startup', transcript_path: other, session_id: second }, env);
  const answered = await until(() => unfold.answers.find(entry => entry.path.startsWith(`/api/linked-sessions/${second}/`)));
  assert.deepEqual(answered?.body.entries.map((entry: { text: string }) => entry.text), ['the second session']);
  assert.equal(await relayHolder(unfold.url, data), holder, 'the second session is served by the same relay');
  assert.ok(await until(() => unfold.polls.filter(poll => poll.session === sessionId).length >= 2 || undefined), 'it keeps polling after answering');

  await runHook({ hook_event_name: 'SessionEnd', session_id: second }, env);
  assert.equal(liveSessions(data).has(second), false, 'a session the hooks saw end is no longer served');
  assert.equal(unfold.relayPolls.length, 0, 'the relay route answered 404, so the relay fell back');
});

test('against an Unfold with the relay route, one held request answers every session this machine can read, an ended one included', async t => {
  const { unfold, home, data, env } = await relayHome(t, {}, { relayRoute: true });
  const transcript = join(home, 'session.jsonl');
  await writeFile(transcript, `${prompt('the first session')}\n`);
  const ended = join(home, 'ended.jsonl');
  await writeFile(ended, `${prompt('a session that ended')}\n`);
  const gone = 'conversation-session-ended';
  await runHook({ hook_event_name: 'SessionStart', source: 'startup', transcript_path: ended, session_id: gone }, env);
  await runHook({ hook_event_name: 'SessionEnd', session_id: gone, transcript_path: ended }, env);
  await runHook({ hook_event_name: 'SessionStart', source: 'startup', transcript_path: transcript }, env);
  const first = await until(() => unfold.answers.find(entry => entry.path.startsWith(`/api/linked-sessions/${sessionId}/`)));
  const last = await until(() => unfold.answers.find(entry => entry.path.startsWith(`/api/linked-sessions/${gone}/`)));
  assert.deepEqual(first?.body.entries.map((entry: { text: string }) => entry.text), ['the first session']);
  assert.deepEqual(last?.body.entries.map((entry: { text: string }) => entry.text), ['a session that ended'], 'an ended session is read from the transcript it left');
  assert.ok(await until(() => unfold.relayPolls.length >= 3 || undefined), 'it keeps polling');
  assert.deepEqual(unfold.polls, [], 'no request per session');
  assert.equal(unfold.mostHeld(), 1, 'one request held at a time');
  assert.deepEqual([...new Set(unfold.relayPolls.map(poll => poll.relay))].length, 1, 'one relay id per relay');
  assert.ok(unfold.relayPolls.at(-1)!.sessions.includes(gone) && unfold.relayPolls.at(-1)!.sessions.includes(sessionId));
  assert.deepEqual(readableSessions(data).sort(), [gone, sessionId].sort());
});

test('a session counts as live while the process the hooks recorded runs, the relay was asked for it and it has not ended', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'unfold-relay-live-'));
  const sleepers = Array.from({ length: 4 }, () => spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' }));
  t.after(async () => { for (const child of sleepers) child.kill(); await rm(dir, { recursive: true, force: true }); });
  await mkdir(join(dir, 'processes'), { recursive: true });
  await mkdir(join(dir, 'sessions'), { recursive: true });
  const cases: [number, string, number, Record<string, unknown>][] = [
    [sleepers[0].pid!, 'live-session-1', 0, { relayed: true }],
    [sleepers[1].pid!, 'ended-session-1', 0, { relayed: true, ended: true }],
    [sleepers[2].pid!, 'copilot-session-1', 0, {}],
    [sleepers[3].pid!, 'host-session-1', 1, { relayed: true }],
    [999_999_999, 'gone-session-1', 0, { relayed: true }],
  ];
  for (const [pid, id, depth, state] of cases) {
    await writeFile(join(dir, 'sessions', `${id}.json`), JSON.stringify(state));
    await writeFile(join(dir, 'processes', `${pid}.json`), JSON.stringify({ sessionId: id, depth }));
  }
  assert.deepEqual([...liveSessions(dir)], ['live-session-1'], 'not one that ended, one the relay was not asked for, one known only by the editor or shell above it, or one whose process is gone');
});

test('with UNFOLD_CONVERSATION=0 the hook starts no relay and nothing polls', async t => {
  const { unfold, home, data, env } = await relayHome(t, { UNFOLD_CONVERSATION: '0' });
  await runHook({ hook_event_name: 'SessionStart', source: 'startup', transcript_path: join(home, 'none.jsonl') }, env);
  await new Promise(done => setTimeout(done, 500));
  assert.equal(unfold.polls.length, 0);
  assert.equal(await relayHolder(unfold.url, data), 0);
});

test('a lock left by a relay that is gone is taken over, a running one is respected, and a relay with no live session ends and frees its lock', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'unfold-relay-lock-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = lockFile('http://unfold.test', dir);
  await mkdir(join(file, '..'), { recursive: true });
  await writeFile(file, '999999999');
  assert.equal(takeLock(file, process.pid), true, 'a dead holder is replaced');
  assert.equal(takeLock(file, process.ppid), false, 'a running holder keeps it');
  await rm(file);
  const started = Date.now();
  await relay('http://unfold.test', { ...relaySettings({}), scanMs: 50, quietMs: 1000 }, dir);
  assert.ok(Date.now() - started >= 900, 'it waits out the quiet period');
  assert.equal(await readFile(file, 'utf8').catch(() => 'gone'), 'gone', 'it frees its lock');
});
