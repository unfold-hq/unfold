import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scaledTimeout } from './timeframes.ts';

const agentBin = fileURLToPath(new URL('../extensions/acp-agent/bin/unfold-acp-agent.mjs', import.meta.url));

type Message = { jsonrpc: '2.0'; id?: number | string; method?: string; params?: any; result?: any; error?: { code: number; message: string } };
type PermissionAnswer = (params: any) => { outcome: { outcome: 'cancelled' } | { outcome: 'selected'; optionId: string } };
export type ElicitationAnswer = (params: any) => { action: 'accept'; content: Record<string, unknown> } | { action: 'decline' } | { action: 'cancel' };

export async function until(check: () => boolean, what: string, ms = scaledTimeout(20_000)) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise(done => setTimeout(done, 10));
  }
}

/** A fake ACP client: it starts the agent as an editor does and answers its permission prompts with `answer`. */
export async function editor(url: string, env: Record<string, string> = {}) {
  const home = await mkdtemp(join(tmpdir(), 'unfold-acp-agent-'));
  const child = spawn(process.execPath, [agentBin], { env: { PATH: process.env.PATH ?? '', HOME: home, XDG_CONFIG_HOME: join(home, 'config'), UNFOLD_URL: url, UNFOLD_ACP_POLL_MS: '50', ...env }, stdio: ['pipe', 'pipe', 'pipe'] }) as ChildProcessWithoutNullStreams;
  const received: Message[] = [];
  const permissions: any[] = [];
  const elicitations: any[] = [];
  let answer: PermissionAnswer = () => ({ outcome: { outcome: 'cancelled' } });
  let elicited: ElicitationAnswer = () => ({ action: 'cancel' });
  let buffered = '';
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffered += chunk;
    let newline;
    while ((newline = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, newline);
      buffered = buffered.slice(newline + 1);
      const message = JSON.parse(line) as Message;
      received.push(message);
      if (message.method === 'session/request_permission') {
        permissions.push(message.params);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: answer(message.params) })}\n`);
      }
      if (message.method === 'elicitation/create') {
        elicitations.push(message.params);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: elicited(message.params) })}\n`);
      }
    }
  });
  let next = 1;
  const client = {
    home, received, permissions, elicitations, child,
    get stderr() { return stderr; },
    answerWith(handler: PermissionAnswer) { answer = handler; },
    elicitWith(handler: ElicitationAnswer) { elicited = handler; },
    send(method: string, params: unknown) {
      const id = next++;
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      return id;
    },
    notify(method: string, params: unknown) { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`); },
    async call(method: string, params: unknown) {
      const id = client.send(method, params);
      await until(() => received.some(entry => entry.id === id && !entry.method), `${method} answer`);
      return received.find(entry => entry.id === id && !entry.method)!;
    },
    /** Sends a prompt and answers the text the agent streamed for it, with the updates and the stop reason. */
    async prompt(sessionId: string, text: string) {
      const from = received.length;
      const answered = await client.call('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
      const updates = received.slice(from).filter(entry => entry.method === 'session/update' && entry.params.sessionId === sessionId).map(entry => entry.params.update);
      const said = updates.filter(update => update.sessionUpdate === 'agent_message_chunk').map(update => update.content.text).join('');
      return { answered, updates, said };
    },
    async close() {
      child.stdin.end();
      if (child.exitCode === null) await once(child, 'exit');
      await rm(home, { recursive: true, force: true });
    },
  };
  return client;
}

export async function start(client: Awaited<ReturnType<typeof editor>>, capabilities: Record<string, unknown> = {}) {
  const initialized = await client.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, ...capabilities }, clientInfo: { name: 'fake-phpstorm', version: '2026.3' } });
  assert.equal(initialized.error, undefined, JSON.stringify(initialized.error));
  return initialized.result;
}
