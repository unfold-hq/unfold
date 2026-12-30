#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cockpitOf } from './cockpit.mjs';
import { dataDir, redacted, resolveCredential, unfoldAddress } from './credentials.mjs';
import { renewSilently } from './sign-in.mjs';
import { triedRuns } from './unfold-pickup.mjs';
import { workItemArgument } from './unfold-start.mjs';
import { taskLimit, workApps } from './work-apps.mjs';

const script = fileURLToPath(import.meta.url);
const reportName = 'ploeg-outcome.json';
const reportLimit = 256 * 1024;
const usage = `Do a step of an Unfold Work Item on this computer.

  unfold-work.mjs <work item> [--app orca|t3-code|here]   take it and start your agent on it
  unfold-work.mjs hand-in <work item> [--report <file>]   hand in what your agent pushed
  unfold-work.mjs give-back <work item> [--to-agent]      stop doing it, or give it to the agent
  unfold-work.mjs watch [--app orca] [--once]             start every step that waits for you, and hand in what is done`;

/** A refusal in words for the person, with Unfold's code when it gave one. */
export class WorkError extends Error {
  constructor(message, code = '', exit = 1) { super(message); this.code = code; this.exit = exit; }
}

const say = text => process.stdout.write(`${redacted(text)}\n`);
const quoted = text => `'${String(text).replaceAll("'", "'\\''")}'`;

/** What was typed, as a step, the Work Item and the options; an unknown option is refused rather than ignored. */
export function parsed(argv) {
  const steps = ['hand-in', 'give-back', 'watch'];
  const [step, rest] = steps.includes(argv[0]) ? [argv[0], argv.slice(1)] : ['take', argv];
  const options = { app: '', report: '', toAgent: false, once: false }, words = [];
  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index];
    if (word === '--app' || word === '--report') {
      const value = rest[index += 1];
      if (!value || value.startsWith('--')) throw new WorkError(`${word} needs a value.`, 'usage', 2);
      options[word.slice(2)] = value;
    } else if (word === '--to-agent') options.toAgent = true;
    else if (word === '--once') options.once = true;
    else if (word.startsWith('--')) throw new WorkError(`${word} is no option of this command.\n\n${usage}`, 'usage', 2);
    else words.push(word);
  }
  if (options.app && !Object.hasOwn(workApps, options.app)) throw new WorkError(`--app is one of ${Object.keys(workApps).join(', ')}.`, 'usage', 2);
  const id = workItemArgument(words[0]);
  if (step !== 'watch' && !id) throw new WorkError(`Name the Work Item: its number, or its Unfold link.\n\n${usage}`, 'usage', 2);
  return { step, id, ...options };
}

/** Which app a task starts in when the person names none: `UNFOLD_WORK_APP`, else the app this runs in, else Orca. */
export function chosenApp(named, env = process.env) {
  const wanted = named || env.UNFOLD_WORK_APP || cockpitOf(env)?.app || 'orca';
  if (!Object.hasOwn(workApps, wanted)) throw new WorkError(`UNFOLD_WORK_APP is one of ${Object.keys(workApps).join(', ')}.`, 'usage', 2);
  return wanted;
}

/** Where this machine keeps what it took from one Unfold: another Unfold has a Work Item with the same number. */
const keptFor = url => join(dataDir(), 'own-work', createHash('sha256').update(url).digest('hex').slice(0, 16));

/** The steps this machine took, one file each, so that a later command finds the checkout again. No token is in them. */
export function takenWork(dir) {
  const file = id => join(dir, `${id}.json`);
  const read = id => { try { return JSON.parse(readFileSync(file(id), 'utf8')); } catch { return null; } };
  return {
    read,
    all: () => existsSync(dir) ? readdirSync(dir).filter(name => /^[1-9][0-9]*\.json$/.test(name)).map(name => read(name.slice(0, -5))).filter(Boolean) : [],
    keep(work) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(`${file(work.id)}.tmp`, JSON.stringify(work), { mode: 0o600 });
      renameSync(`${file(work.id)}.tmp`, file(work.id));
    },
    forget: id => rmSync(file(id), { force: true }),
  };
}

/**
 * The task as the agent gets it: Ploeg's words, the Work Item's address, by which the plugin links the agent's session to
 * it, and the command that hands in what it delivered. The command holds no token.
 */
export function agentTask(prompt, { id, url, env = process.env, node = process.execPath }) {
  const where = env.CLAUDE_PLUGIN_DATA ? `CLAUDE_PLUGIN_DATA=${quoted(env.CLAUDE_PLUGIN_DATA)} ` : '';
  return `${prompt.trimEnd()}\n\n## Hand it in\n\nThis is Work Item ${id} in Unfold: ${url}/#work/${id}\n\nWhen the branch is pushed and the report file is written, run this once. It tells\nPloeg that the work is done, and Ploeg opens or updates the pull request:\n\n    ${where}UNFOLD_URL=${quoted(url)} ${quoted(node)} ${quoted(script)} hand-in ${id}\n\nTell the person what it printed. When it is refused, say why and stop: the person\ncan also hand it in on the Work Item's page in Unfold.\n`;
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

const git = (path, ...args) => execFileSync('git', ['-C', path, ...args], { encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const quiet = read => { try { return read(); } catch { return ''; } };

function reportFile(path) {
  const named = quiet(() => git(path, 'rev-parse', '--git-path', reportName));
  return named && (isAbsolute(named) ? named : join(path, named));
}

/** Takes the step that waits for the person and starts their agent on it. Nothing is taken before the app has the repository. */
export async function takeWork({ id, app, api, url, kept, apps = workApps }) {
  const { item } = await api(`/api/ploeg/work-items/${id}`);
  const repository = item?.target ? `${item.target.owner}/${item.target.repo}` : '';
  if (!repository) throw new WorkError(`Work Item ${id} has no repository yet, so nobody can work on it.`);
  const driver = apps[app](), clone = await driver.clone(repository);
  if (!clone) throw new WorkError(app === 'orca' ? `Orca does not have ${repository} yet. Add it in Orca as a project, then run this again. Nothing was taken.` : `This directory is not a clone of ${repository}. Run this in one. Nothing was taken.`);
  const { run, work, alreadyTaken } = await api(`/api/ploeg/work-items/${id}/take`, {});
  const prompt = agentTask(work.prompt, { id, url });
  if (Buffer.byteLength(prompt) > taskLimit && app !== 'here') throw new WorkError(`The task is too long to pass to ${driver.name}. It is yours now: run this again with --app here in a clone of ${repository}.`);
  const place = await driver.start(clone, { id, title: work.title, branch: work.branch, ref: work.ref, branchExists: work.branchExists, prompt, tidy: path => { if (!alreadyTaken) quiet(() => rmSync(reportFile(path), { force: true })); } }).catch(error => {
    throw new WorkError(`${error?.message ?? error} The step is yours, but no agent works on it. Run this again, or give it back: unfold-work.mjs give-back ${id}.`);
  });
  kept.keep({ id, runId: run.id, app, repository, branch: work.branch, path: place.path });
  return { run, work, prompt, driver, place, alreadyTaken };
}

/** Hands in what the agent pushed, with the report it wrote. Commits that are not on the forge are named before Ploeg is asked, because Ploeg only sees what was pushed. */
export async function handIn({ id, report, api, kept, cwd = process.cwd() }) {
  const work = kept.read(id);
  const path = work?.path && existsSync(work.path) ? work.path : cwd;
  const branch = quiet(() => git(path, 'branch', '--show-current'));
  if (work && branch === work.branch) {
    const head = git(path, 'rev-parse', 'HEAD'), pushed = quiet(() => git(path, 'ls-remote', 'origin', `refs/heads/${branch}`)).split(/\s/)[0];
    if (pushed && head !== pushed) quiet(() => git(path, 'fetch', '-q', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`));
    if (pushed && head !== pushed && !quiet(() => git(path, 'merge-base', '--is-ancestor', head, pushed) || 'yes')) throw new WorkError(`The newest commits of ${branch} are not pushed. Run git push -u origin ${branch} in ${path}, then hand it in again.`, 'not_pushed');
  }
  const file = report ? resolve(cwd, report) : reportFile(path);
  const text = file && existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (report && !text) throw new WorkError(`${file} holds no report.`);
  if (Buffer.byteLength(text) > reportLimit) throw new WorkError('The report is larger than 256 KiB.');
  let result;
  try { result = await api(`/api/ploeg/work-items/${id}/hand-in`, { ...(work?.runId ? { runId: work.runId } : {}), ...(text ? { report: text } : {}) }); }
  catch (error) {
    if (error.code !== 'already_handed_in') throw error;
    result = { outcome: 'already_handed_in', pullRequest: null };
  }
  if (file && !report) rmSync(file, { force: true });
  kept.forget(id);
  return result;
}

const handedIn = (id, { outcome, summary, stuckReason, pullRequest }) => outcome === 'already_handed_in' ? `Work Item ${id} was handed in already.`
  : outcome === 'stuck' ? `Handed in: Work Item ${id} is stuck. ${stuckReason || summary || ''}`.trim()
    : `Handed in: Work Item ${id}${pullRequest ? `, pull request ${pullRequest}` : ''}. Ploeg goes on with the next step.`;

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

/** The Work Items whose waiting step `userId` chose to do on their own computer and this machine did not try yet, the oldest Run first. One that somebody else handed over in a tracker is left for the person to take themselves. */
export function toStart(items, userId, tried) {
  return items.filter(({ waitingForClient: wait }) => userId && wait?.harness === 'own-computer' && wait.actsFor === userId && (!wait.handedBy || wait.handedBy === userId) && !tried.includes(wait.runId))
    .toSorted((a, b) => Number(a.waitingForClient.runId) - Number(b.waitingForClient.runId));
}

/** One pass of `watch`: hands in every step whose agent wrote its report, then starts the oldest that waits. Answers what happened, in sentences. */
export async function watchOnce({ api, app, url, kept, tried, apps = workApps }) {
  const said = [];
  for (const work of kept.all()) {
    const file = existsSync(work.path) ? reportFile(work.path) : '';
    if (!file || !existsSync(file)) continue;
    said.push(await handIn({ id: work.id, api, kept }).then(result => handedIn(work.id, result), error => `Work Item ${work.id} is not handed in: ${error.message}`));
  }
  const { userId, items } = await waiting(api);
  const [item] = toStart(items, userId, tried.read());
  if (!item) return said;
  tried.add(item.waitingForClient.runId);
  said.push(await takeWork({ id: item.id, app, api, url, kept, apps }).then(({ driver, place }) => `Started Work Item ${item.id} in ${driver.name}, on ${place.branch}.`, error => `Work Item ${item.id} did not start: ${error.message}`));
  return said;
}

async function watch({ url, app, once, kept, tried }) {
  const seconds = Math.max(15, Number(process.env.UNFOLD_WORK_SECONDS) || 60);
  const told = new Map();
  if (!once) say(`Waiting for steps you chose to do on your own computer. They start in ${workApps[app]().name}. Stop with Ctrl+C.`);
  for (;;) {
    const lines = await signedIn(url).then(token => watchOnce({ api: unfoldApi(url, token), app, url, kept, tried })).catch(error => [String(error?.message ?? error)]);
    for (const line of lines) if (Date.now() - (told.get(line) ?? 0) > 3600_000) { told.set(line, Date.now()); say(`${new Date().toISOString()} ${line.slice(0, 1000)}`); }
    if (once) return 0;
    await new Promise(done => setTimeout(done, seconds * 1000));
  }
}

async function main() {
  if (['--help', '-h'].includes(process.argv[2])) { say(usage); return 0; }
  const { step, id, app: named, report, toAgent, once } = parsed(process.argv.slice(2));
  const url = unfoldAddress(process.env.UNFOLD_URL);
  if (!url) throw new WorkError('Set UNFOLD_URL first: your organisation sets it in Claude Code’s managed settings, or add it to the env block of ~/.claude/settings.json.', 'usage', 2);
  const kept = takenWork(join(keptFor(url), 'steps'));
  if (step === 'watch') return watch({ url, app: chosenApp(named), once, kept, tried: triedRuns(join(keptFor(url), 'runs.json')) });
  const api = unfoldApi(url, await signedIn(url));
  if (step === 'hand-in') { say(handedIn(id, await handIn({ id, report, api, kept }))); return 0; }
  if (step === 'give-back') {
    const work = kept.read(id);
    await api(`/api/ploeg/work-items/${id}/give-back`, { ...(work?.runId ? { runId: work.runId } : {}), ...(toAgent ? { toAgent: true } : {}) });
    kept.forget(id);
    say(toAgent ? `The agent does this step of Work Item ${id} now.` : `Work Item ${id} waits for you again. What was pushed stays on its branch.`);
    return 0;
  }
  const app = chosenApp(named);
  const { work, prompt, driver, place } = await takeWork({ id, app, api, url, kept });
  if (app === 'here') { say(`Work Item ${id} is yours, on branch ${work.branch} in ${place.path}. Carry out the task below now, in this checkout.\n\n${prompt}`); return 0; }
  say(`Started: your agent works on Work Item ${id} in ${driver.name}, on branch ${place.branch} in ${place.path}. It hands the work in when it is done. Unfold: ${url}/#work/${id}`);
  if (place.branch !== work.branch) say(`${driver.name} named the branch ${place.branch}, because ${work.branch} was taken. Tell your agent to push to ${work.branch}: Ploeg reads only that one.`);
  return 0;
}

let invoked = '';
try { invoked = pathToFileURL(realpathSync(process.argv[1] ?? '')).href; } catch { invoked = ''; }
if (invoked === import.meta.url) {
  main().then(code => { process.exitCode = code; }, error => { say(String(error?.message ?? error).slice(0, 2000)); process.exitCode = error?.exit ?? 1; });
}
