import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import type { TestContext } from 'node:test';
import type { Vault } from '../extensions/orca/src/connection.ts';
import type { PanelState, Requests } from '../extensions/orca/src/contract.ts';
import type { OrcaHost } from '../extensions/orca/src/host.ts';
import { UnfoldPlugin, type PluginOptions } from '../extensions/orca/src/worker.ts';
import type { Run } from '../extensions/orca/src/workspaces.ts';
import { deadlineAfter } from './timeframes.ts';

type Json = Record<string, any>;
type Call = { method: string; params: Json };

/** A stand-in for the `orca` object Orca hands a worker. It answers with `workspaces` and `projects`, and keeps every call and message. */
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
    host: { async call(method, params = {}) { calls.push({ method, params }); return answers[method]?.(params); }, has: () => true },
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
