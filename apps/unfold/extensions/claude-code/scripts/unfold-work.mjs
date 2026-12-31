#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dockerRun, removeSandbox, runHere, sandboxes, stopSandbox, sweepSandboxes } from './computer-sandbox.mjs';
import { dataDir, redacted, resolveCredential, unfoldAddress } from './credentials.mjs';
import { renewSilently } from './sign-in.mjs';
import { triedRuns } from './unfold-pickup.mjs';
import { workItemArgument } from './unfold-start.mjs';

const script = fileURLToPath(import.meta.url);
const usage = `Run a step of an Unfold Work Item on this computer. The cluster's own agent does it,
in closed containers in Docker: it reaches Ploeg, and nothing of this computer.

  unfold-work.mjs <work item>           start the step that waits for this computer
  unfold-work.mjs stop <work item>      stop its agent here
  unfold-work.mjs cluster <work item>   give the step to the cluster
  unfold-work.mjs list                  say what runs here
  unfold-work.mjs watch [--once]        start every step that waits for you, one after the other`;
const steps = { stop: true, cluster: true, list: false, watch: false };
const passes = new Set(['docker_off', 'runs_here', 'team_full']);

/** A refusal in words for the person, with Unfold's code when it gave one. */
export class WorkError extends Error {
  constructor(message, code = '', exit = 1) { super(message); this.code = code; this.exit = exit; }
}

const say = text => process.stdout.write(`${redacted(text)}\n`);

/** What was typed, as a step, the Work Item and the options; an unknown option is refused rather than ignored. */
export function parsed(argv) {
  const [step, rest] = Object.hasOwn(steps, argv[0] ?? '') ? [argv[0], argv.slice(1)] : ['run', argv];
  const unknown = rest.find(word => word.startsWith('--') && !(word === '--once' && step === 'watch'));
  if (unknown) throw new WorkError(`${unknown} is no option of this command.\n\n${usage}`, 'usage', 2);
  const id = workItemArgument(rest[0]);
  if (steps[step] !== false && !id) throw new WorkError(`Name the Work Item: its number, or its Unfold link.\n\n${usage}`, 'usage', 2);
  return { step, id, once: rest.includes('--once') };
}

async function signedIn(url) {
  const { token } = await renewSilently({ url, credential: resolveCredential(url), timeoutMs: 10_000 });
  if (!token) throw new WorkError('This machine is not signed in to Unfold. Run /unfold:login, approve it in your browser, then run this again.', 'signed_out', 2);
  return token;
}

/** Unfold's API for the person this machine is signed in as. */
export function unfoldApi(url, token) {
  return async (path, body) => {
    const response = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'x-unfold-request': '1', 'x-unfold-client': 'claude-code-plugin', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(60_000),
    });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
    if (!response.ok) throw new WorkError(data?.error?.message || `Unfold answered ${response.status}.`, data?.error?.code ?? '');
    return data;
  };
}

/** Waits in the background until the agent of a sandbox is done and takes the sandbox away, because nothing else does when this command has ended. */
function tend({ session, worker }) {
  spawn(process.execPath, [script, 'tend', session, worker], { detached: true, stdio: 'ignore' }).unref();
}

/** Starts the step of a Work Item that waits for this computer, and answers what the person should know. */
export async function runStep({ id, url, api, docker, said, tended = tend }) {
  const started = await runHere({ workItemId: id, server: url, docker, said, order: () => api(`/api/ploeg/work-items/${id}/computer-run`, {}) });
  tended(started);
  return `The agent of the ${started.run.role || 'building'} step works on this computer, in closed containers. Follow it and leave it notes on its page: ${url}/#work/${id}`;
}

async function stopStep({ id, url, docker }) {
  const box = (await sandboxes(docker)).find(({ workItemId, server, running }) => running && workItemId === id && server === url);
  if (!box) throw new WorkError(`No agent works on Work Item ${id} on this computer.`, 'not_here');
  await stopSandbox(box, docker);
  return `The agent of Work Item ${id} is stopped and its containers are gone. What it pushed stays on its branch, and the step waits for you again.`;
}

async function waiting(api) {
  const [{ user }, { teams = [] }] = await Promise.all([api('/api/bootstrap'), api('/api/ploeg')]);
  const items = [];
  for (const team of teams) {
    let cursor = '0';
    do {
      const page = await api(`/api/ploeg/work-items?${new URLSearchParams({ team: team.id, state: 'needs_human', cursor })}`);
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
  }
  return { userId: user?.id, items };
}

/** The Work Items whose waiting step `userId` chose to run on their own computer and this machine did not try yet, the oldest Run first. One that somebody else handed over in a tracker is left for the person to start themselves. */
export function toStart(items, userId, tried) {
  return items.filter(({ waitingForClient: wait }) => userId && wait?.runsOn === 'own-computer' && wait.actsFor === userId && (!wait.handedBy || wait.handedBy === userId) && !tried.includes(wait.runId))
    .toSorted((a, b) => Number(a.waitingForClient.runId) - Number(b.waitingForClient.runId));
}

/** One pass of `watch`: takes away what finished, then starts the oldest step that waits. What can pass by itself, such as a Docker that is off, is tried again the next time. Answers what happened, in sentences. */
export async function watchOnce({ api, url, tried, docker, tended }) {
  await sweepSandboxes(docker);
  const { userId, items } = await waiting(api);
  const [item] = toStart(items, userId, tried.read());
  if (!item) return [];
  try {
    const started = await runStep({ id: item.id, url, api, docker, tended });
    tried.add(item.waitingForClient.runId);
    return [`Work Item ${item.id}: ${started}`];
  } catch (error) {
    if (!passes.has(error?.code)) tried.add(item.waitingForClient.runId);
    return [`Work Item ${item.id} did not start: ${error?.message ?? error}`];
  }
}

async function watch({ url, once, tried, docker }) {
  const seconds = Math.max(15, Number(process.env.UNFOLD_WORK_SECONDS) || 60);
  const told = new Map();
  if (!once) say('Waiting for steps you chose to run on this computer. Stop with Ctrl+C; an agent that works goes on.');
  for (;;) {
    const lines = await signedIn(url).then(token => watchOnce({ api: unfoldApi(url, token), url, tried, docker })).catch(error => [String(error?.message ?? error)]);
    for (const line of lines) if (Date.now() - (told.get(line) ?? 0) > 3600_000) { told.set(line, Date.now()); say(`${new Date().toISOString()} ${line.slice(0, 1000)}`); }
    if (once) return 0;
    await new Promise(done => setTimeout(done, seconds * 1000));
  }
}

async function list(docker) {
  const running = (await sandboxes(docker)).filter(box => box.running);
  return running.length ? running.map(({ workItemId, server }) => `Work Item ${workItemId}: ${server}/#work/${workItemId}`).join('\n') : 'No agent works on this computer.';
}

/** Where this machine keeps which Runs of one Unfold it tried: another Unfold has a Run with the same number. */
const keptFor = url => join(dataDir(), 'own-work', createHash('sha256').update(url).digest('hex').slice(0, 16));

async function main() {
  const [first, session, worker] = process.argv.slice(2), docker = dockerRun();
  if (['--help', '-h'].includes(first)) { say(usage); return 0; }
  if (first === 'tend') {
    await docker(['wait', worker], { timeoutMs: 0 }).catch(() => '');
    await removeSandbox(session, docker);
    return 0;
  }
  const { step, id, once } = parsed(process.argv.slice(2));
  if (step === 'list') { say(await list(docker)); return 0; }
  const url = unfoldAddress(process.env.UNFOLD_URL);
  if (!url) throw new WorkError('Set UNFOLD_URL first: your organisation sets it in Claude Code’s managed settings, or add it to the env block of ~/.claude/settings.json.', 'usage', 2);
  if (step === 'stop') { say(await stopStep({ id, url, docker })); return 0; }
  if (step === 'watch') return watch({ url, once, docker, tried: triedRuns(join(keptFor(url), 'runs.json')) });
  const api = unfoldApi(url, await signedIn(url));
  if (step === 'cluster') {
    await api(`/api/ploeg/work-items/${id}/computer-run/to-cluster`, {});
    say(`The cluster runs this step of Work Item ${id}.`);
    return 0;
  }
  say(await runStep({ id, url, api, docker, said: say }));
  return 0;
}

let invoked = '';
try { invoked = pathToFileURL(realpathSync(process.argv[1] ?? '')).href; } catch { invoked = ''; }
if (invoked === import.meta.url) {
  main().then(code => { process.exitCode = code; }, error => { say(String(error?.message ?? error).slice(0, 2000)); process.exitCode = error?.exit ?? 1; });
}
