import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { TestContext } from 'node:test';
import type { Vault } from '../extensions/orca/src/connection.ts';
import type { PanelState, Requests } from '../extensions/orca/src/contract.ts';
import type { OrcaHost } from '../extensions/orca/src/host.ts';
import { UnfoldPlugin, type PluginOptions } from '../extensions/orca/src/worker.ts';
import { runProgram, Workspaces, type Run } from '../extensions/orca/src/workspaces.ts';
import { deadlineAfter } from './timeframes.ts';

type Json = Record<string, any>;
type Call = { method: string; params: Json };

/** Refuses the texts Orca 1.4.327 refuses, in its words. */
function refuseUnfit(method: string, params: Json): void {
  const sizes: Record<string, Record<string, [number, number]>> = {
    'notifications.show': { title: [1, 120], body: [0, 1_000] },
    'statusBar.update': { text: [0, 64], tooltip: [0, 256] },
    'agent.launch': { prompt: [1, 4_096] },
  };
  for (const [name, [least, most]] of Object.entries(sizes[method] ?? {})) {
    const { length } = String(params[name] ?? 'x');
    if (length < least) throw new Error(`${name}: Too small: expected string to have >=${least} characters`);
    if (length > most) throw new Error(`${name}: Too big: expected string to have <=${most} characters`);
  }
}

/** A stand-in for the `orca` object Orca hands a worker. It answers with `workspaces` and `projects`, and keeps every call it took and every message. */
export function fakeOrca({ workspaces = [], projects = [], settings = {}, focus = null, protection = 'encrypted' }: { workspaces?: Json[]; projects?: Json[]; settings?: Json; focus?: Json | null; protection?: string } = {}) {
  const calls: Call[] = [];
  const posted: { event: string; payload: any }[] = [];
  const logged: string[] = [];
  const kept = new Map<string, any>();
  const secrets = new Map<string, string>();
  const chosen = new Map<string, any>(Object.entries(settings));
  const panel = new Map<string, (input: any) => unknown>();
  const commands = new Map<string, () => unknown>();
  const events = new Map<string, (payload: any) => unknown>();
  const hooks = new Map<string, (event: any, next: (event?: any) => any) => any>();
  const answers: Record<string, (params: Json) => unknown> = {
    'secrets.protection': () => ({ status: protection }),
    'workspace.readContext': () => focus,
    'workspace.list': () => ({ workspaces }),
    'project.list': () => ({ projects }),
    'agent.launch': () => ({ terminalId: 'terminal-1' }),
  };
  const registered = <T>(map: Map<string, T>) => (name: string, handler: T) => { map.set(name, handler); return { dispose: () => { map.delete(name); } }; };
  const host: OrcaHost = {
    host: { async call(method, params = {}) { refuseUnfit(method, params); calls.push({ method, params }); return answers[method]?.(params); }, has: () => true },
    commands: { register: registered(commands) },
    events: { on: registered(events) },
    hooks: { on: registered(hooks) },
    panels: { handle: registered(panel), post: (event, payload) => { posted.push({ event, payload }); } },
    storage: { get: async key => structuredClone(kept.get(key) ?? null), set: async (key, value) => { kept.set(key, structuredClone(value)); } },
    settings: { get: async key => chosen.get(key), set: async (key, value) => { chosen.set(key, value); }, onDidChange: () => ({ dispose() {} }) },
    secrets: { get: async key => secrets.get(key) ?? null, set: async (key, value) => { secrets.set(key, value); }, delete: async key => { secrets.delete(key); } },
    log: message => { logged.push(message); },
  };
  return { host, calls, posted, logged, workspaces, projects, settings: chosen, secrets, kept, answers, commands, events, hooks, panel, called: (method: string) => calls.filter(call => call.method === method).map(call => call.params) };
}

/** A place for the credential that lives as long as the test. */
export function memoryVault(value: string | null = null): Vault & { value: string | null } {
  return { value, async read() { return this.value; }, async write(next) { this.value = next; }, async forget() { this.value = null; } };
}

/** The plugin at work in a stand-in Orca, with `ask` for what its panel asks. It looks at Unfold only when told to. */
export async function plugin(t: TestContext, orca: ReturnType<typeof fakeOrca>, options: PluginOptions = {}) {
  const vault = memoryVault();
  const worker = new UnfoldPlugin(orca.host, { vault, claudeCodeServer: async () => '', lookEveryMs: 3_600_000, wait: () => delay(5), run: async () => '', ...options });
  t.after(() => worker.stop());
  await worker.ready;
  const ask = async <K extends keyof Requests>(name: K, ...input: Requests[K] extends { input: infer I } ? [I] : []): Promise<Requests[K]['output']> => await orca.panel.get(name)!(input[0]) as Requests[K]['output'];
  return { worker, vault, ask, status: () => orca.called('statusBar.update').at(-1)! };
}

/** Waits until the panel was told a state that `accepts`. */
export async function told(orca: ReturnType<typeof fakeOrca>, accepts: (state: PanelState) => boolean): Promise<PanelState> {
  const deadline = deadlineAfter(10_000);
  while (Date.now() < deadline) {
    const state = orca.posted.filter(({ event }) => event === 'state').map(({ payload }) => payload as PanelState).findLast(accepts);
    if (state) return state;
    await delay(5);
  }
  assert.fail(`the panel was never told that; it last heard ${JSON.stringify(orca.posted.at(-1))}`);
}

/** Runs that answer from `replies`, the first whose words the command line starts with, and are kept. */
export function scripted(replies: [string, string | Error][] = []): Run & { lines: string[] } {
  const lines: string[] = [];
  const run: Run = async (command, args) => {
    const line = [command, ...args].join(' ');
    lines.push(line);
    const reply = replies.find(([words]) => line.includes(words))?.[1] ?? '';
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return Object.assign(run, { lines });
}

/** Runs Git as a person with a name, and answers what it printed. */
export const git = (path: string, ...args: string[]) => execFileSync('git', ['-C', path, '-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** The branch an agent pushed to the forge of {@link forgeAndClone}. */
export const branch = 'agent/round-half-cents';

/** A forge with an agent's branch, a clone of it, and an Orca whose command line makes real worktrees. */
export async function forgeAndClone(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'unfold-orca-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const forge = join(folder, 'forge'), clone = join(folder, 'order-service'), tree = join(folder, 'work-item-105');
  execFileSync('git', ['init', '-q', '-b', 'main', forge]);
  git(forge, 'commit', '-q', '--allow-empty', '-m', 'chore: start');
  execFileSync('git', ['clone', '-q', forge, clone]);
  git(forge, 'switch', '-q', '-c', branch);
  git(forge, 'commit', '-q', '--allow-empty', '-m', 'fix: round half cents');
  git(forge, 'switch', '-q', 'main');
  const orca = fakeOrca({ projects: [{ id: 'p-0', kind: 'folder', path: folder, hostId: 'local' }, { id: 'p-9', kind: 'git', path: clone, hostId: 'ssh:elsewhere' }, { id: 'p-1', kind: 'git', path: clone, hostId: 'local' }] });
  const made: string[][] = [];
  const launches = { outcome: 'handed-to-terminal' };
  const run: Run = async (command, args, options) => {
    if (command === 'git' && args.includes('--get-regexp')) return git(args[1], 'rev-parse', '--git-dir') && 'remote.origin.url git@github.com:Example/order-service.git\n';
    if (command === 'git') return runProgram(command, args, options);
    made.push(args);
    if (args[0] === 'agent') return JSON.stringify({ ok: true, result: { prompt: { delivery: 'submit', outcome: launches.outcome } } });
    const [name, from] = ['--branch', '--base-branch'].map(option => args[args.indexOf(option) + 1]);
    if (from === name) git(clone, 'worktree', 'add', '-q', tree, name); else git(clone, 'worktree', 'add', '-q', '-b', name, tree, from);
    orca.workspaces.push({ id: 'identity:7', projectId: 'p-1', path: tree, branch: `refs/heads/${name}`, hostId: 'local' });
    return '{}';
  };
  const agentPushes = async (rounding: string) => {
    git(forge, 'switch', '-q', branch);
    await writeFile(join(forge, 'rounding.txt'), rounding);
    git(forge, 'add', 'rounding.txt');
    git(forge, 'commit', '-q', '-m', 'fix: cover the edge case');
    git(forge, 'switch', '-q', 'main');
    return git(forge, 'rev-parse', branch);
  };
  return { orca, run, made, launches, forge, clone, tree, agentPushes, workspaces: new Workspaces(orca.host, run, 'orca') };
}
