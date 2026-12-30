import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

type Gateway = { url: string; masterKey: string; stats: { generated: number; modelCalls: number; unauthorized: number; unexpected: number }; keys: Map<string, { key_alias: string; max_budget: number; blocked: boolean }>; close(): Promise<void> };

export type LocalPloeg = {
  url: string;
  operatorToken: string;
  workerTokens: Record<LocalRole, string>;
  gateway: Gateway;
  pullRequest: string;
  /** The last lines Ploeg logged, without the tokens. */
  log(): string;
  stopped: Promise<never>;
  stop(): Promise<void>;
};

export const localRoles = ['implementer', 'reviewer'] as const;
export type LocalRole = (typeof localRoles)[number];

const root = fileURLToPath(new URL('../', import.meta.url));
const ploegModule = join(root, 'scripts/unified-demo');
const model = 'no-model-is-called';
/** The commit the stand-in agent says it pushed; the stand-in forge knows no other. */
export const standInCommit = 'e5'.repeat(20);

const settings = {
  targets: { 'order-service': { repo: 'example/order-service', branch: 'main', forge: 'forgejo' } },
  teams: { delivery: { maxRunning: 1, spendCap: { usd: 20, period: 'day' }, plan: { pool: '4', maxFixRounds: 0, rounds: [{ roles: [{ name: 'implementer', writes: true, cap: '3' }] }, { roles: [{ name: 'reviewer', writes: false, cap: '1' }] }] } } },
};

function postgresBinary(name: string): string {
  if (process.env.PG_BIN) return join(process.env.PG_BIN, name);
  const packaged = '/usr/lib/postgresql';
  const newest = existsSync(packaged) ? readdirSync(packaged).sort((a, b) => Number(b) - Number(a)).map(version => join(packaged, version, 'bin', name)).find(existsSync) : undefined;
  return newest ?? name;
}

class Processes {
  private readonly started: { child: ChildProcess; done: Promise<number | null> }[] = [];
  private stopping = false;
  private fail: (reason: Error) => void = () => undefined;
  readonly stopped = new Promise<never>((_, reject) => { this.fail = reject; });
  private readonly secrets: string[];

  constructor(secrets: string[]) { this.secrets = secrets; this.stopped.catch(() => undefined); }

  start(binary: string, args: string[], cwd: string, environment: Record<string, string> = {}) {
    const child = spawn(binary, args, { cwd, env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, LC_ALL: 'C', ...environment }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const append = (chunk: Buffer) => { output = this.secrets.reduce((text, secret) => text.split(secret).join('[redacted]'), output + chunk.toString()).slice(-24_000); };
    child.stdout.on('data', append); child.stderr.on('data', append);
    const done = new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    done.catch(() => undefined);
    this.started.push({ child, done });
    return { done, output: () => output };
  }

  async run(binary: string, args: string[], cwd: string, environment?: Record<string, string>) {
    const { done, output } = this.start(binary, args, cwd, environment);
    const status = await done;
    if (status !== 0) throw new Error(`${binary} failed (${status}): ${output()}`);
  }

  serve(name: string, ...command: Parameters<Processes['start']>) {
    const service = this.start(...command);
    service.done.then(status => { if (!this.stopping) this.fail(new Error(`${name} stopped (${status}): ${service.output()}`)); }, this.fail);
    return service.output;
  }

  async stop() {
    this.stopping = true;
    for (const { child, done } of [...this.started].reverse()) {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await Promise.race([done.catch(() => undefined), delay(10_000, undefined, { ref: false })]);
      if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await done.catch(() => undefined); }
    }
  }
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  assert(address && typeof address === 'object');
  return `http://127.0.0.1:${address.port}`;
}

async function freeAddress(): Promise<string> {
  const server = createServer();
  const url = await listen(server);
  await new Promise(done => server.close(done));
  return new URL(url).host;
}

function standInForge(): Server {
  const repository = '/api/v1/repos/example/order-service';
  const answers: Record<string, object> = {
    [repository]: { full_name: 'example/order-service', default_branch: 'main' },
    [`${repository}/contents/AGENTS.md`]: {},
    [`${repository}/pulls/1`]: { number: 1, state: 'open', merged: false, mergeable: true, title: 'Stand-in pull request', head: { sha: standInCommit, ref: 'agent/stand-in' }, base: { ref: 'main' } },
    [`${repository}/pulls/1/files`]: [],
    [`${repository}/issues/1/comments`]: [],
    '/api/v1/user': { login: 'stand-in-agent', id: 1, email: 'stand-in@example.invalid' },
    [`${repository}/commits/${standInCommit}/status`]: { state: 'success', sha: standInCommit, total_count: 1, statuses: [{ context: 'stand-in', status: 'success' }] },
  };
  return createServer((request, response) => {
    const answer = answers[new URL(request.url ?? '/', 'http://forge.invalid').pathname];
    response.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(answer ?? {}));
  });
}

async function startGateway(): Promise<Gateway> {
  const { startFakeLiteLLM } = await import(new URL('../../../scripts/fake-litellm.mjs', import.meta.url).href) as { startFakeLiteLLM(): Promise<Gateway> };
  return startFakeLiteLLM();
}

/**
 * Starts the pinned Ploeg release on a temporary PostgreSQL, with one Team, one repository on a stand-in forge and a
 * gateway that refuses every model call. Everything listens on 127.0.0.1 and lives in `directory`.
 */
export async function startLocalPloeg(directory: string): Promise<LocalPloeg> {
  if (process.platform === 'win32' || process.getuid?.() === 0) throw new Error('Run as a regular macOS or Linux user; PostgreSQL cannot run as root.');
  const secret = () => randomBytes(32).toString('hex');
  const operatorToken = secret(), workerTokens = { implementer: secret(), reviewer: secret() }, signingKey = secret();
  const processes = new Processes([operatorToken, signingKey, ...Object.values(workerTokens)]);
  const forge = standInForge();
  const gateway = await startGateway();
  const stop = async () => { await processes.stop(); forge.closeAllConnections(); await new Promise(done => forge.close(done)); await gateway.close(); };
  try {
    const forgeUrl = await listen(forge);
    const ploegd = join(directory, 'ploegd'), database = join(directory, 'database'), socket = join(directory, 'socket'), config = join(directory, 'ploeg.yaml');
    await mkdir(socket, { mode: 0o700 });
    await writeFile(config, JSON.stringify(settings));
    await Promise.all([
      processes.run('go', ['build', '-o', ploegd, 'github.com/ploeg-hq/ploeg/cmd/ploegd'], ploegModule),
      processes.run(postgresBinary('initdb'), ['-D', database, '-U', 'ploeg', '--auth-local=trust', '--auth-host=reject', '--no-instructions'], directory),
    ]);
    processes.serve('PostgreSQL', postgresBinary('postgres'), ['-D', database, '-k', socket, '-h', '', '-p', '5432'], directory);
    const address = await freeAddress();
    const log = processes.serve('Ploeg', ploegd, [], directory, {
      PLOEG_DATABASE_URL: `postgresql:///postgres?host=${encodeURIComponent(socket)}&user=ploeg`, PLOEG_LISTEN: address, PLOEG_CONFIG: config, PLOEG_SWEEP_INTERVAL: '1s',
      PLOEG_OPERATOR_CONSUMERS: JSON.stringify([{ name: 'local-workbench', tokenEnv: 'LOCAL_OPERATOR_TOKEN', teams: ['delivery'], execute: true, maxBudgetUsd: 4 }]), LOCAL_OPERATOR_TOKEN: operatorToken,
      PLOEG_WORKER_SIGNING_KEY: signingKey, PLOEG_WORKER_BOOTSTRAPS: JSON.stringify(localRoles.map(role => ({ team: 'delivery', role, token: workerTokens[role] }))),
      PLOEG_WORKER_LLM_POLICIES: JSON.stringify(localRoles.map((role, index) => ({ team: 'delivery', role, budgetUsd: index ? 1 : 3, models: [model], defaultModel: model, ttl: '1h' }))),
      LITELLM_ADMIN_URL: gateway.url, LITELLM_MASTER_KEY: gateway.masterKey,
      PLOEG_FORGEJO_URL: forgeUrl, PLOEG_FORGEJO_TOKEN: 'unused', PLOEG_SHARED_FORGE_TOKEN: 'on',
    });
    const url = `http://${address}`;
    const deadline = Date.now() + 30_000;
    const answers = () => fetch(`${url}/readyz`, { signal: AbortSignal.timeout(2_000) }).then(response => response.ok, () => false);
    while (!await Promise.race([answers(), processes.stopped])) { if (Date.now() > deadline) throw new Error('Ploeg did not become ready within 30 seconds.'); await delay(100); }
    return { url, operatorToken, workerTokens, gateway, pullRequest: `${forgeUrl}/example/order-service/pulls/1`, log, stopped: processes.stopped, stop };
  } catch (error) { await stop(); throw error; }
}
