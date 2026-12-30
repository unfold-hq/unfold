#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, renameSync, openSync, readSync, fstatSync, closeSync, existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, isAbsolute } from 'node:path';
import { addedLines, attribute, mainAgent, remember, traceRecord, writtenText } from './agent-trace.mjs';
import { cockpitOf } from './cockpit.mjs';
import { mentionsIn } from './mentions.mjs';
import { deliver } from './inbox.mjs';
import { pushAgentTrace } from './push-agent-trace.mjs';
import { awaitRemoteAnswer, waitSettings } from './permission.mjs';
import { recordEvidence } from './evidence.mjs';
import { credentialKey, credentialStore, redacted, resolveCredential, unfoldAddress } from './credentials.mjs';
import { renewSilently, signInNotice } from './sign-in.mjs';
import { ensureRelay } from './unfold-relay.mjs';

const unfoldUrl = unfoldAddress(process.env.UNFOLD_URL);
let token = '';
const timeoutMs = Number(process.env.UNFOLD_HOOK_TIMEOUT_MS) || 3000;
const gitTimeoutMs = Number(process.env.UNFOLD_HOOK_GIT_TIMEOUT_MS) || 2000;
const commitAttempts = 3;
const waitingKinds = new Set(['permission_prompt', 'idle_prompt', 'elicitation_dialog', 'agent_needs_input']);
const editingTools = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const shareTranscript = process.env.UNFOLD_SHARE_TRANSCRIPT === '1';
const remoteApproval = process.env.UNFOLD_REMOTE_APPROVAL === '1';
const inVsCode = process.argv.includes('--vscode');
const harness = inVsCode ? 'vscode-copilot' : 'claude-code';
const terminalTool = inVsCode ? 'run_in_terminal' : 'Bash';
const cockpit = inVsCode ? null : cockpitOf();
const titleRepeatsPrompt = cockpit?.app === 't3-code' && !shareTranscript;

function stateDir() {
  const base = process.env.CLAUDE_PLUGIN_DATA || join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'unfold-claude-code');
  const dir = join(base, 'sessions');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function loadState(sessionId) {
  let state;
  try { state = JSON.parse(readFileSync(join(stateDir(), `${sessionId}.json`), 'utf8')); } catch { state = { link: '', workItems: [], model: '', harnessVersion: '' }; }
  state.repos ??= {};
  if (state.written || state.head) { state.legacy = { written: state.written ?? {}, head: state.head ?? '' }; delete state.written; delete state.head; }
  return state;
}

function saveState(sessionId, state) {
  const file = join(stateDir(), `${sessionId}.json`);
  writeFileSync(`${file}.tmp`, JSON.stringify(state), { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

function gitAnswer(cwd, args, input) {
  try { return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: gitTimeoutMs, maxBuffer: 16 * 1024 * 1024, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'], ...(input === undefined ? {} : { input }) }).trim(); } catch { return null; }
}

function git(cwd, args, input) {
  return gitAnswer(cwd, args, input) ?? '';
}

function debug(message) {
  if (process.env.UNFOLD_HOOK_DEBUG) process.stderr.write(`unfold: ${redacted(message)}\n`);
}

function transcriptFacts(transcriptPath) {
  const none = { version: '', model: '', title: '', pullRequests: [] };
  if (!transcriptPath) return none;
  let fd;
  try {
    fd = openSync(transcriptPath, 'r');
    const size = fstatSync(fd).size;
    const length = Math.min(size, 262_144);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    const text = buffer.toString('utf8');
    const last = (pattern, key) => { const line = [...text.matchAll(pattern)].at(-1)?.[0]; try { return line ? String(JSON.parse(line)[key] ?? '') : ''; } catch { return ''; } };
    const title = last(/^\{"type":"custom-title".*$/gm, 'customTitle') || (shareTranscript ? last(/^\{"type":"ai-title".*$/gm, 'aiTitle') : '');
    const pullRequests = [...new Set([...text.matchAll(/^\{"type":"pr-link".*$/gm)].map(match => { try { return String(JSON.parse(match[0]).prUrl ?? ''); } catch { return ''; } }).filter(url => /^https:\/\/[^\s"]+$/.test(url)))].slice(-5);
    return { version: [...text.matchAll(/"version":"(\d+\.\d+\.\d+[\w.-]*)"/g)].at(-1)?.[1] ?? '', model: [...text.matchAll(/"model":"(claude-[\w.[\]-]{1,80})"/g)].at(-1)?.[1] ?? '', title, pullRequests };
  } catch { return none; } finally { if (fd !== undefined) closeSync(fd); }
}

function learn(input, state) {
  const facts = transcriptFacts(inVsCode ? '' : input.transcript_path);
  state.harnessVersion = facts.version || state.harnessVersion || '';
  state.model = String(input.model ?? '') || state.model || facts.model || '';
  if (facts.title && !titleRepeatsPrompt) state.title = facts.title.slice(0, 160);
  state.sentPulls ??= [];
  state.pendingPulls = facts.pullRequests.filter(url => !state.sentPulls.includes(url));
}

async function post(path, body, waitMs = timeoutMs) {
  const response = await fetch(`${unfoldUrl}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-unfold-request': '1', 'x-unfold-client': 'claude-code-plugin' }, body: JSON.stringify(body), signal: AbortSignal.timeout(waitMs) });
  const text = await response.text();
  if (!response.ok) throw Object.assign(new Error(`Unfold answered ${response.status}: ${text.slice(0, 200)}`), { status: response.status });
  return text ? JSON.parse(text) : {};
}

function repository(cwd) {
  const top = git(cwd, ['rev-parse', '--show-toplevel']);
  if (!top) return null;
  return { top, branch: git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']), remote: git(cwd, ['remote', 'get-url', 'origin']), head: git(cwd, ['rev-parse', 'HEAD']) };
}

function remoteUrl() {
  const bridge = process.env.CLAUDE_CODE_BRIDGE_SESSION_ID ?? '';
  return /^session_[A-Za-z0-9_-]{8,120}$/.test(bridge) ? `https://claude.ai/code/${bridge}` : '';
}

async function report(input, state, event, extra = {}) {
  const repo = repository(input.cwd ?? process.cwd());
  const answer = await post('/api/linked-sessions/events', {
    harness, sessionId: input.session_id, event, harnessVersion: state.harnessVersion, model: state.model,
    repository: repo?.remote ?? '', branch: repo && repo.branch !== 'HEAD' ? repo.branch : '', remoteUrl: remoteUrl(),
    ...(state.title ? { title: state.title } : {}),
    ...(cockpit ? { cockpit } : {}),
    ...(process.env.UNFOLD_WORK_ITEM ? { workItem: process.env.UNFOLD_WORK_ITEM } : {}), ...extra,
    ...(state.pendingPulls?.length ? { pullRequests: [...new Set([...(extra.pullRequests ?? []), ...state.pendingPulls])] } : {}),
  });
  if (state.pendingPulls?.length) { state.sentPulls = [...(state.sentPulls ?? []), ...state.pendingPulls].slice(-20); state.pendingPulls = []; }
  if (Array.isArray(answer.trackerPrefixes)) state.prefixes = answer.trackerPrefixes.filter(prefix => typeof prefix === 'string').slice(0, 10);
  if (answer.session) { state.link = answer.session.link; state.workItems = answer.session.workItems.map(item => ({ id: item.id, url: `${unfoldUrl}/#work/${encodeURIComponent(item.id)}` })); }
  return { answer, repo };
}

function relayFor(state) {
  if (inVsCode) return;
  state.relayed = true;
  try { ensureRelay(unfoldUrl); } catch (error) { debug(`relay: ${error.message}`); }
}

function tracked(state, top) {
  if (!state.repos[top]) {
    state.repos[top] = state.legacy ? { ...state.legacy } : { written: {}, head: git(top, ['rev-parse', 'HEAD']) };
    delete state.legacy;
  }
  return state.repos[top];
}

function shownCommit(top, sha) {
  const message = gitAnswer(top, ['show', '-s', '--format=%B', sha]);
  const diff = gitAnswer(top, ['show', '--format=', '--unified=0', '--no-color', '--no-renames', '--no-ext-diff', sha]);
  return message === null || diff === null ? null : { message, diff };
}

async function commits(input, state) {
  learn(input, state);
  const here = repository(input.cwd ?? process.cwd());
  if (here) tracked(state, here.top);
  for (const top of Object.keys(state.repos).slice(0, 20)) {
    const repo = state.repos[top];
    const head = git(top, ['rev-parse', 'HEAD']);
    if (!head || head === repo.head) continue;
    const listed = repo.head ? gitAnswer(top, ['rev-list', '--max-count=10', `${repo.head}..${head}`]) : head;
    if (listed === null) { repo.head = head; continue; }
    const handled = await commitsOf(input, state, top, repo, listed.split('\n').filter(Boolean).reverse());
    if (handled) repo.head = head;
  }
}

async function commitsOf(input, state, top, repo, fresh) {
  for (const sha of fresh) {
    const commit = shownCommit(top, sha);
    if (!commit) {
      const attempts = (repo.stalled?.sha === sha ? repo.stalled.attempts : 0) + 1;
      if (attempts < commitAttempts) { repo.stalled = { sha, attempts }; debug(`git could not show ${sha} within ${gitTimeoutMs} ms; the next hook tries again`); return false; }
      debug(`git could not show ${sha} ${attempts} times; it stays unreported`);
      delete repo.stalled;
      repo.head = sha;
      continue;
    }
    delete repo.stalled;
    const named = mentionsIn(commit.message, state.prefixes, unfoldUrl);
    await report(input, state, 'commit', { commit: { sha, subject: commit.message.split('\n')[0].slice(0, 200), trailer: /^Unfold-Session: /m.test(commit.message) }, ...(named ? { mentions: named } : {}) });
    const files = attribute(addedLines(commit.diff), repo.written);
    const record = traceRecord({ revision: sha, timestamp: git(top, ['show', '-s', '--format=%cI', sha]) || new Date().toISOString(), files, sessionId: input.session_id, sessionUrl: state.link || `${unfoldUrl}/#linked-session/${encodeURIComponent(input.session_id)}`, remoteUrl: remoteUrl(), model: state.model, harnessVersion: state.harnessVersion, workItems: state.workItems });
    repo.head = sha;
    if (!record) continue;
    git(top, ['notes', '--ref=agent-trace', 'add', '-f', '-F', '-', sha], `${JSON.stringify(record)}\n`);
    await post(`/api/linked-sessions/${encodeURIComponent(input.session_id)}/traces`, record);
  }
  return true;
}

function pullRequests(input) {
  const command = String(input.tool_input?.command ?? '');
  if (!/\bpr\s+create\b|\/pulls\b|\bpull-request\b/.test(command)) return [];
  return [...new Set(JSON.stringify(input.tool_response ?? '').match(/https:\/\/[^\s"'\\]+\/pulls?\/\d+/g) ?? [])].slice(0, 5);
}

async function handle(input) {
  const state = loadState(input.session_id);
  if (typeof input.transcript_path === 'string' && input.transcript_path) Object.assign(state, { transcriptPath: input.transcript_path, cwd: String(input.cwd ?? '') });
  const output = {};
  switch (input.hook_event_name) {
    case 'SessionStart': {
      learn(input, state);
      const { answer, repo } = await report(input, state, 'start', { remoteApproval, ...(input.session_title && !titleRepeatsPrompt ? { title: input.session_title } : {}) });
      state.started = true;
      delete state.ended;
      if (repo) tracked(state, repo.top);
      relayFor(state);
      const hookSpecificOutput = { hookEventName: 'SessionStart', additionalContext: String(answer.context ?? '') };
      if (answer.suggestedTitle && !input.session_title && ['startup', 'resume', 'fork'].includes(input.source)) hookSpecificOutput.sessionTitle = answer.suggestedTitle;
      output.hookSpecificOutput = hookSpecificOutput;
      break;
    }
    case 'UserPromptSubmit': {
      if (!state.started && !state.link) {
        learn(input, state);
        const { answer, repo } = await report(input, state, 'start', { remoteApproval });
        state.started = true;
        if (repo) tracked(state, repo.top);
        if (answer.context) output.hookSpecificOutput = { hookEventName: 'UserPromptSubmit', additionalContext: String(answer.context) };
      }
      const named = mentionsIn(String(input.prompt ?? ''), state.prefixes, unfoldUrl);
      await report(input, state, 'prompt', named ? { mentions: named } : {});
      relayFor(state);
      break;
    }
    case 'Notification': if (waitingKinds.has(input.notification_type)) await report(input, state, 'waiting', { waitingFor: input.notification_type }); break;
    case 'Stop': learn(input, state); await commits(input, state); await report(input, state, 'idle'); break;
    case 'SessionEnd': state.ended = true; await commits(input, state); await report(input, state, 'end'); break;
    case 'PostToolUse': {
      if (editingTools.has(input.tool_name)) {
        const given = String(input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? '');
        const file = given && (isAbsolute(given) ? given : join(input.cwd ?? process.cwd(), given));
        let folder = file ? dirname(file) : '';
        while (folder && !existsSync(folder) && dirname(folder) !== folder) folder = dirname(folder);
        const top = folder ? git(folder, ['rev-parse', '--show-toplevel']) : '';
        if (top) {
          const path = relative(top, join(realpathSync(folder), relative(folder, file)));
          const agent = typeof input.agent_type === 'string' && input.agent_type ? input.agent_type.slice(0, 80) : input.agent_id ? 'subagent' : mainAgent;
          if (!path.startsWith('..')) remember(tracked(state, top).written, path.split('\\').join('/'), writtenText(input.tool_name, input.tool_input), agent);
        }
      } else if (input.tool_name === terminalTool) {
        await commits(input, state);
        if (process.env.UNFOLD_PUSH_AGENT_TRACE === '1') pushAgentTrace({ cwd: input.cwd ?? process.cwd(), command: String(input.tool_input?.command ?? ''), deadlineMs: Number(process.env.UNFOLD_PUSH_AGENT_TRACE_TIMEOUT_MS) || 8000 });
        const found = pullRequests(input);
        if (found.length) await report(input, state, 'prompt', { pullRequests: found });
      }
      break;
    }
    default: break;
  }
  const delivered = await deliver(input, state, post);
  const context = [output.hookSpecificOutput?.additionalContext, delivered.hookSpecificOutput?.additionalContext].filter(Boolean).join('\n\n');
  Object.assign(output, delivered);
  if (context) output.hookSpecificOutput = { ...output.hookSpecificOutput, additionalContext: context };
  saveState(input.session_id, state);
  return output;
}

async function permission(input) {
  if (!remoteApproval) return {};
  const state = loadState(input.session_id);
  const stopped = new AbortController();
  process.once('SIGTERM', () => stopped.abort());
  return awaitRemoteAnswer({ input, post, settings: waitSettings(), signal: stopped.signal, reportWaiting: () => report(input, state, 'waiting', { waitingFor: 'permission_prompt' }) });
}

async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  let input;
  try { input = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return; }
  if (!input || typeof input.session_id !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(input.session_id)) return;
  if (input.hook_event_name === 'PostToolUse' || input.hook_event_name === 'PostToolUseFailure') {
    try { recordEvidence(input); } catch (error) { if (process.env.UNFOLD_HOOK_DEBUG) process.stderr.write(`unfold: ${error.message}\n`); }
  }
  if (input.hook_event_name === 'PostToolUseFailure') return;
  if (!unfoldUrl) return;
  const event = input.hook_event_name;
  const asking = event === 'SessionStart' || event === 'UserPromptSubmit';
  const silently = async current => { try { return await renewSilently({ url: unfoldUrl, credential: current, timeoutMs }); } catch (error) { debug(error.message); return current; } };
  const notify = async current => { try { return await signInNotice({ url: unfoldUrl, credential: current, event, timeoutMs }); } catch (error) { debug(error.message); return null; } };
  const found = resolveCredential(unfoldUrl);
  const credential = asking ? await silently(found) : found;
  token = credential.token;
  let notice = asking ? await notify(credential) : null;
  let output = {};
  if (token) {
    try {
      output = event === 'PermissionRequest' ? await permission(input) : await handle(input);
    } catch (error) {
      debug(error.message);
      if (error.status === 401 && credential.source === 'stored') {
        forgetRefused(credential.token);
        if (asking && !notice) {
          const fresh = await silently({ ...credential, token: '', source: 'none' });
          if (!fresh.token) notice = await notify(fresh);
        }
      }
    }
  }
  if (notice) output = withNotice(output, notice, event);
  if (Object.keys(output).length) process.stdout.write(`${JSON.stringify(output)}\n`);
}

function forgetRefused(refused) {
  try {
    const store = credentialStore();
    const key = credentialKey(unfoldUrl);
    if (store.read(key)?.token === refused) store.forget(key);
  } catch (error) { debug(error.message); }
}

function withNotice(output, notice, event) {
  const next = { ...output, systemMessage: notice.systemMessage };
  if (notice.context) next.hookSpecificOutput = { hookEventName: event, ...output.hookSpecificOutput, additionalContext: [output.hookSpecificOutput?.additionalContext, notice.context].filter(Boolean).join('\n\n') };
  return next;
}

await main().catch(error => debug(error.message));
process.exitCode = 0;
