import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const here = import.meta.dirname;
const unfold = resolve(here, '../../../apps/unfold');
const ports = { database: 5433, forge: 3000, ploeg: 8080, unfold: 4080, gateway: 4000, model: 8091 };
const at = port => `http://127.0.0.1:${port}`;
const secret = () => randomBytes(24).toString('hex');

export const addresses = Object.fromEntries(Object.entries(ports).map(([name, port]) => [name, at(port)]));
export { ports };

async function fetched(url, file) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
}

async function sumOf(url, name) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  const lines = (await answer.text()).trim().split('\n').map(line => line.trim().split(/\s+\*?/));
  return (lines.find(line => line[1]?.endsWith(name)) ?? lines[0])[0];
}

function check(file, expected) {
  const found = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (found !== expected) throw new Error(`${file} is not the released file`);
}

/**
 * Brings the programs of a round into one directory: Ploeg's release, Forgejo, PostgreSQL and Claude Code, each at its
 * pinned version. A program that is already there is kept, so a second round downloads nothing.
 *
 * @param {string} directory
 * @param {{ ploeg: string, forgejo: string, packages: string[] }} versions
 */
export async function bring(directory, versions) {
  const bin = join(directory, 'bin');
  mkdirSync(bin, { recursive: true });
  const jobs = [];
  if (!existsSync(join(bin, 'ploegd'))) jobs.push((async () => {
    const name = `ploeg_${versions.ploeg}_linux_amd64.tar.gz`;
    const release = `https://github.com/ploeg-hq/ploeg/releases/download/v${versions.ploeg}`;
    await fetched(`${release}/${name}`, join(directory, name));
    check(join(directory, name), await sumOf(`${release}/SHA256SUMS`, name));
    execFileSync('tar', ['-xzf', join(directory, name), '-C', bin, 'ploegd', 'ploeg-worker']);
  })());
  if (!existsSync(join(bin, 'forgejo'))) jobs.push((async () => {
    const release = `https://codeberg.org/forgejo/forgejo/releases/download/v${versions.forgejo}/forgejo-${versions.forgejo}-linux-amd64`;
    await fetched(release, join(directory, 'forgejo'));
    check(join(directory, 'forgejo'), await sumOf(`${release}.sha256`, 'forgejo'));
    cpSync(join(directory, 'forgejo'), join(bin, 'forgejo'));
    chmodSync(join(bin, 'forgejo'), 0o755);
  })());
  if (!existsSync(join(directory, 'node_modules'))) jobs.push((async () => {
    const named = versions.packages.map(entry => entry.slice(0, entry.lastIndexOf('@')));
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ private: true, allowScripts: Object.fromEntries(named.map(name => [name, true])) }));
    execFileSync('npm', ['install', '--no-audit', '--no-fund', ...versions.packages], { cwd: directory, stdio: 'inherit' });
  })());
  await Promise.all(jobs);
  return bin;
}


/**
 * One whole installation for one round, in one directory: PostgreSQL, Forgejo with the shop, Ploeg, Unfold and the agents.
 *
 * @param {{ home: string, tools: string, arm: { team: object, talk: boolean }, model: string, agents: number, logs: string, taskMinutes: number }} options
 */
export function installation({ home, tools, arm, model, agents, logs, taskMinutes }) {
  const secrets = { forge: secret(), signing: randomBytes(32).toString('hex'), bootstrap: secret(), operator: secret(), admin: secret(), gateway: `sk-${secret()}` };
  const programs = [];
  const bin = join(tools, 'bin');
  const base = { PATH: [bin, join(tools, 'node_modules/.bin'), dirname(process.execPath), process.env.PATH].join(delimiter), LANG: 'C.UTF-8', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
  mkdirSync(logs, { recursive: true });

  function start(name, command, args, { env = {}, cwd = home } = {}) {
    const log = openSync(join(logs, `${name}.log`), 'a');
    const child = spawn(command, args, { cwd, env: { ...base, HOME: home, ...env }, stdio: ['ignore', log, log] });
    child.on('error', error => writeFileSync(join(logs, `${name}.log`), `${error.message}\n`, { flag: 'a' }));
    programs.push(child);
    return child;
  }

  async function answers(url, name) {
    for (let second = 0; second < 60; second++) {
      if (await fetch(url).then(answer => answer.status < 500, () => false)) return;
      await pause(1000);
    }
    throw new Error(`${name} did not start:\n${readFileSync(join(logs, `${name}.log`), 'utf8').slice(-2000)}`);
  }

  const forge = (path, options = {}) => fetch(`${addresses.forge}/api/v1${path}`, { ...options, headers: { 'content-type': 'application/json', authorization: `token ${secrets.token}`, ...options.headers } });

  async function database() {
    const native = join(tools, 'node_modules/@embedded-postgres/linux-x64/native/bin');
    execFileSync(join(native, 'initdb'), ['-D', join(home, 'database'), '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C'], { env: { ...base, HOME: home }, stdio: 'ignore' });
    start('postgres', join(native, 'postgres'), ['-D', join(home, 'database'), '-p', String(ports.database), '-c', 'listen_addresses=127.0.0.1', '-c', `unix_socket_directories=${home}`]);
    for (let second = 0; second < 30 && !existsSync(join(home, `.s.PGSQL.${ports.database}`)); second++) await pause(1000);
  }

  async function forgejo() {
    const root = join(home, 'forgejo');
    mkdirSync(join(root, 'custom/conf'), { recursive: true });
    const user = execFileSync('id', ['-un'], { encoding: 'utf8' }).trim();
    writeFileSync(join(root, 'custom/conf/app.ini'), [
      `RUN_USER = ${user}`, `WORK_PATH = ${root}`,
      '[server]', 'HTTP_ADDR = 127.0.0.1', `HTTP_PORT = ${ports.forge}`, `ROOT_URL = ${addresses.forge}/`, 'OFFLINE_MODE = true', 'DISABLE_SSH = true',
      '[database]', 'DB_TYPE = sqlite3', `PATH = ${root}/forgejo.db`, '[repository]', `ROOT = ${root}/repositories`,
      '[security]', 'INSTALL_LOCK = true', '[service]', 'DISABLE_REGISTRATION = true', '[log]', 'LEVEL = Warn', '',
    ].join('\n'));
    const env = { GITEA_WORK_DIR: root, USER: user };
    start('forgejo', join(bin, 'forgejo'), ['web'], { env });
    await answers(`${addresses.forge}/api/healthz`, 'forgejo');
    const admin = args => execFileSync(join(bin, 'forgejo'), ['admin', 'user', ...args], { env: { ...base, HOME: home, ...env }, encoding: 'utf8' }).trim();
    admin(['create', '--admin', '--username', 'trial', '--email', 'trial@example.invalid', '--password', secrets.forge, '--must-change-password=false']);
    secrets.token = admin(['generate-access-token', '--username', 'trial', '--token-name', 'ploeg', '--scopes', 'all', '--raw']).split('\n').at(-1);
    const made = await forge('/user/repos', { method: 'POST', body: JSON.stringify({ name: 'shop', auto_init: false, default_branch: 'main' }) });
    if (!made.ok) throw new Error(`Forgejo refused the repository: ${made.status}`);
    const seed = mkdtempSync(join(home, 'seed-'));
    cpSync(join(here, 'shop'), seed, { recursive: true });
    const git = (...args) => execFileSync('git', ['-c', 'user.name=trial', '-c', 'user.email=trial@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: seed, env: { ...base, HOME: home }, stdio: 'ignore' });
    git('init', '-qb', 'main');
    git('add', '.');
    git('commit', '-qm', 'chore: start the shop');
    git('push', '-q', cloneUrl(), 'main');
    rmSync(seed, { recursive: true });
  }

  const cloneUrl = () => `http://trial:${secrets.token}@127.0.0.1:${ports.forge}/trial/shop.git`;

  async function ploeg() {
    writeFileSync(join(home, 'ploeg.yaml'), JSON.stringify({ targets: { shop: { repo: 'trial/shop', branch: 'main' } }, teams: { builders: arm.team } }));
    start('ploegd', join(bin, 'ploegd'), [], { env: {
      PLOEG_CONFIG: join(home, 'ploeg.yaml'), PLOEG_LISTEN: `127.0.0.1:${ports.ploeg}`, PLOEG_DATABASE_URL: `postgres://postgres@127.0.0.1:${ports.database}/postgres?sslmode=disable`,
      PLOEG_LIVE_MESSAGES: arm.talk ? 'on' : 'off', PLOEG_DEFAULT_TEAM: 'builders', PLOEG_LEASE_TTL: '5m', PLOEG_LLM_SETTLE_AFTER: '1m', PLOEG_SWEEP_INTERVAL: '5s', PLOEG_USAGE_REPORT: 'false', PLOEG_OPERATOR_ATTRIBUTION: 'asserted',
      PLOEG_TARGET_FORGE: 'forgejo', PLOEG_FORGEJO_URL: addresses.forge, PLOEG_FORGEJO_TOKEN: secrets.token, PLOEG_FORGEJO_BOT: 'trial', PLOEG_FORGEJO_BOT_PASSWORD: secrets.forge, PLOEG_WORKER_FORGE_TOKEN_ISOLATION: 'proxy',
      LITELLM_ADMIN_URL: addresses.gateway, LITELLM_MASTER_KEY: secrets.gateway, PLOEG_WORKER_AUTH_MODE: 'managed', PLOEG_WORKER_SIGNING_KEY: secrets.signing,
      PLOEG_WORKER_BOOTSTRAPS: JSON.stringify([{ token: secrets.bootstrap, team: 'builders', role: '' }]),
      PLOEG_WORKER_LLM_POLICIES: JSON.stringify([{ team: 'builders', role: '', models: [model], defaultModel: model, budgetUsd: 9, ttl: '8h' }]),
      PLOEG_OPERATOR_TOKEN: secrets.operator, PLOEG_OPERATOR_CONSUMERS: JSON.stringify([{ name: 'unfold', teams: ['builders'], tokenEnv: 'PLOEG_OPERATOR_TOKEN', execute: true, verify: true, readContent: true, maxBudgetUsd: 10 }]),
      PLOEG_TEAM_HARNESSES: JSON.stringify({ builders: { '': { name: 'claude-code', allowed: [{ name: 'claude-code', qualification: 'qualified' }], allowUnqualified: false } } }),
    } });
    await answers(`${addresses.ploeg}/readyz`, 'ploegd');
  }

  async function application() {
    writeFileSync(join(home, 'unfold.json'), JSON.stringify({
      mode: 'live', host: '127.0.0.1', port: ports.unfold, dataDir: join(home, 'unfold'),
      runtime: { kind: 'opencode', backends: ['local'], binary: 'opencode', timeoutMs: 3600000, agentEnvironment: [] }, maxConcurrentSessions: 1, maxBudgetUsd: 10,
      models: [{ id: 'coding', name: 'Coding', providerId: 'gateway', modelId: model }],
      repositories: [{ id: 'shop', name: 'Shop', description: 'A small shop', url: `${addresses.forge}/trial/shop.git`, baseBranch: 'main', verify: ['true'], executionOwner: 'ploeg' }],
      litellm: { baseUrl: `${addresses.gateway}/v1` }, ploeg: { url: addresses.ploeg, tokenEnv: 'PLOEG_OPERATOR_TOKEN', teams: ['builders'] }, execution: { team: 'builders', heartbeatMs: 15000 },
    }));
    mkdirSync(join(home, 'unfold'), { recursive: true });
    start('unfold', process.execPath, ['src/main.ts'], { cwd: unfold, env: { UNFOLD_CONFIG: join(home, 'unfold.json'), UNFOLD_ADMIN_NAME: 'admin', UNFOLD_ADMIN_PASSWORD: secrets.admin, PLOEG_OPERATOR_TOKEN: secrets.operator } });
    await answers(`${addresses.unfold}/api/auth/methods`, 'unfold');
  }

  let working = true;
  async function agent(number) {
    const place = join(home, `agent-${number}`);
    mkdirSync(join(place, 'work'), { recursive: true });
    mkdirSync(join(place, 'home'), { recursive: true });
    const limit = `${taskMinutes}m`;
    while (working) {
      const worker = start(`agent-${number}`, join(bin, 'ploeg-worker'), [], { cwd: place, env: {
        HOME: join(place, 'home'), TMPDIR: place, WORK_DIR: join(place, 'work'), PLOEG_API_URL: addresses.ploeg, PLOEG_TEAM: 'builders', PLOEG_HARNESS: 'claude-code', PLOEG_HARNESS_TIMEOUT: limit, PLOEG_HARNESS_IDLE_TIMEOUT: limit,
        LLM_MODEL: model, LLM_BASE_URL: `${addresses.gateway}/v1`, LITELLM_KEY_BUDGET: '9', LITELLM_KEY_DURATION: '8h', PLOEG_LLM_KEY_ISOLATION: 'proxy', PLOEG_FORGE_TOKEN_ISOLATION: 'proxy', PLOEG_LLM_CREDENTIAL_MODE: 'managed',
        PLOEG_WORKER_BOOTSTRAP_TOKEN: secrets.bootstrap, PLOEG_WORKER_ID: `trial-${number}-${Date.now()}`, PLOEG_TARGET_FORGE: 'forgejo', FORGE_URL: addresses.forge, AGENT_BUILDER_TOKEN: secrets.token, NODE_NAME: 'trial', POD_UID: `trial-${number}`,
      } });
      await new Promise(done => worker.once('close', done).once('error', done));
      await pause(3000);
    }
  }

  return {
    secrets,
    cloneUrl,
    async start() {
      await Promise.all([database(), forgejo()]);
      await ploeg();
      await application();
    },
    work() { for (let number = 1; number <= agents; number++) void agent(number); },
    async stop() {
      working = false;
      for (const child of programs.toReversed()) if (child.exitCode === null) child.kill('SIGTERM');
      await pause(3000);
      for (const child of programs) if (child.exitCode === null) child.kill('SIGKILL');
    },
  };
}
