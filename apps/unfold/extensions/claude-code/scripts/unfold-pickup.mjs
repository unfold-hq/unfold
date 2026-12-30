#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { dataDir, redacted, resolveCredential, unfoldAddress } from './credentials.mjs';
import { renewSilently } from './sign-in.mjs';

const run = promisify(execFile);
const startScript = fileURLToPath(new URL('./unfold-start.mjs', import.meta.url));
const rememberedRuns = 500;

/** The Work Items among `items` whose waiting Run acts for `userId` and was not tried before, the oldest Run first. A Run they do on their own computer is not one: `unfold-work.mjs` starts that. */
export function mine(items, userId, tried) {
  return items
    .filter(item => userId && item?.waitingForClient?.actsFor === userId && item.waitingForClient.harness !== 'own-computer' && item.target && !tried.includes(item.waitingForClient.runId))
    .toSorted((a, b) => Number(a.waitingForClient.runId) - Number(b.waitingForClient.runId));
}

/** The address of a Work Item's repository on the forge. The Team's runner clones it; this machine only names it. */
export function repositoryUrl(gitUrl, target) {
  const base = new URL(gitUrl);
  if (base.protocol !== 'https:' || base.username || base.password) throw new Error('UNFOLD_PICKUP_GIT_URL must be an https address without a user name or password.');
  const path = `${target.owner}/${target.repo}`;
  if (!/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('The Work Item names a repository this machine cannot name.');
  return `${base.href.replace(/\/+$/, '')}/${path}.git`;
}

/** The Runs this machine already tried, kept so that a Run is dispatched at most once, also after a restart. */
export function triedRuns(file) {
  const read = () => {
    try { const value = JSON.parse(readFileSync(file, 'utf8')); return Array.isArray(value) ? value.filter(id => typeof id === 'string') : []; } catch { return []; }
  };
  return {
    read,
    add(runId) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(`${file}.tmp`, JSON.stringify([...read(), runId].slice(-rememberedRuns)), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    },
  };
}

async function signedIn(url) {
  const credential = await renewSilently({ url, credential: resolveCredential(url), timeoutMs: 10_000 });
  if (!credential.token) throw new Error('This machine is not signed in to Unfold. Run /unfold:login.');
  return credential.token;
}

async function read(url, token, path) {
  const response = await fetch(`${url}${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'x-unfold-client': 'claude-code-plugin' }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Unfold answered ${response.status} for ${path.split('?')[0]}.`);
  return response.json();
}

async function waiting(url, token) {
  const [{ user }, { teams = [] }] = await Promise.all([read(url, token, '/api/bootstrap'), read(url, token, '/api/ploeg')]);
  const items = [];
  for (const team of teams) {
    let cursor = '0';
    do {
      const page = await read(url, token, `/api/ploeg/work-items?${new URLSearchParams({ team: team.id, state: 'needs_human', cursor })}`);
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
  }
  return { userId: user?.id, items };
}

async function start(url, token, gitUrl, item) {
  const dir = mkdtempSync(join(tmpdir(), 'unfold-pickup-'));
  try {
    await run('git', ['init', '-q', dir], { timeout: 10_000 });
    await run('git', ['-C', dir, '-c', 'user.name=Unfold', '-c', 'user.email=unfold@localhost', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'dispatch'], { timeout: 10_000 });
    await run('git', ['-C', dir, 'remote', 'add', 'origin', repositoryUrl(gitUrl, item.target)], { timeout: 10_000 });
    const { CLAUDE_CODE_SESSION_ID: _own, ...env } = process.env;
    const { stdout } = await run(process.execPath, [startScript, item.id], { cwd: dir, env: { ...env, UNFOLD_URL: url, UNFOLD_TOKEN: token }, timeout: 300_000 });
    return stdout.trim();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** One pass: starts the oldest Run that waits for this person and says what happened, or null when none waits. */
export async function pickUp({ url, gitUrl, tried }) {
  const token = await signedIn(url);
  const { userId, items } = await waiting(url, token);
  const [item] = mine(items, userId, tried.read());
  if (!item) return null;
  tried.add(item.waitingForClient.runId);
  try { return await start(url, token, gitUrl, item); } catch (error) {
    return `Work Item ${item.id} did not start: ${String(error?.stdout || error?.stderr || error?.message || error).trim()}`;
  }
}

async function main() {
  const url = unfoldAddress(process.env.UNFOLD_URL);
  const gitUrl = String(process.env.UNFOLD_PICKUP_GIT_URL ?? '').trim();
  const seconds = Number(process.env.UNFOLD_PICKUP_SECONDS) || 60;
  if (!url || !gitUrl) { process.stdout.write('Set UNFOLD_URL and UNFOLD_PICKUP_GIT_URL first.\n'); return 2; }
  const tried = triedRuns(join(dataDir(), 'picked-up-runs.json'));
  const once = process.argv.includes('--once');
  for (;;) {
    const said = await pickUp({ url, gitUrl, tried }).catch(error => String(error?.message ?? error));
    if (said) process.stdout.write(`${new Date().toISOString()} ${redacted(said).slice(0, 1000)}\n`);
    if (once) return 0;
    await new Promise(resolve => setTimeout(resolve, seconds * 1000));
  }
}

let invoked = '';
try { invoked = pathToFileURL(realpathSync(process.argv[1] ?? '')).href; } catch { invoked = ''; }
if (invoked === import.meta.url) process.exitCode = await main();
