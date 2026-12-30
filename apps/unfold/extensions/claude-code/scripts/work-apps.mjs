import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { isCloneOf } from './unfold-start.mjs';

const run = promisify(execFile);
const output = { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 };
/** The longest task passed to an app as one argument; Linux refuses one of 128 KiB. */
export const taskLimit = 120_000;

/**
 * An app in which a person works with agents, as this machine reaches it. `clone` finds the repository's clone the app
 * knows; `start` gives an agent the task on its branch, in a checkout of its own, and answers where that is.
 * @typedef {{ path: string, id?: string }} Clone
 * @typedef {{ id: string, title: string, branch: string, ref: string, branchExists: boolean, prompt: string, tidy: (path: string) => void }} Task `tidy` clears what an earlier step left in a checkout that is used again.
 * @typedef {{ name: string, clone: (repository: string) => Promise<Clone | null>, start: (clone: Clone, task: Task) => Promise<{ path: string, branch: string }> }} WorkApp
 */

const git = async (path, ...args) => (await run('git', ['-C', path, ...args], { ...output, timeout: 60_000 })).stdout.trim();
const originOf = path => git(path, 'remote', 'get-url', 'origin').catch(() => '');
const real = path => { try { return realpathSync(path); } catch { return path; } };
/** The checkout that `cwd` stands in and the clone it is a worktree of; empty outside git. */
const standingIn = cwd => Promise.all([git(cwd, 'rev-parse', '--show-toplevel'), git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir').then(dirname)]).catch(() => []);
const branchName = ref => String(ref ?? '').replace(/^refs\/heads\//, '');
const fetched = (path, name) => git(path, 'fetch', '-q', 'origin', `+refs/heads/${name}:refs/remotes/origin/${name}`);
const startOf = ({ branch, ref, branchExists }) => branchExists ? branch : branchName(ref);

function refusalOf(error) {
  try {
    const { error: said } = JSON.parse(String(error?.stdout ?? ''));
    if (said?.message) return String(said.message);
  } catch { return String(error?.stderr || error?.message || error).trim().split('\n')[0]; }
  return String(error?.message ?? error).split('\n')[0];
}

/** Where Orca's command line is: `UNFOLD_ORCA_BIN`, the app on macOS, or `orca-ide` on Linux, where `orca` is the screen reader. */
export function orcaCommand(env = process.env, platform = process.platform, exists = existsSync) {
  if (env.UNFOLD_ORCA_BIN) return env.UNFOLD_ORCA_BIN;
  if (platform === 'linux') return 'orca-ide';
  const inside = 'Orca.app/Contents/Resources/bin/orca';
  return ['/Applications', join(homedir(), 'Applications')].map(folder => join(folder, inside)).find(exists) ?? 'orca';
}

/** The name of a task's workspace. Orca adds a number to the name and to the branch when another workspace has that name, so the title is in it. */
export function workspaceName({ id, title }) {
  return [id, ...String(title).toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s-]/g, '').split(/[\s-]+/).filter(Boolean)].join('-').slice(0, 48).replace(/-+$/, '');
}

/**
 * Orca (https://orca.dev), over its command line: each task becomes a workspace with its own worktree. Of several clones
 * with the same owner and name, such as a forge and its mirror, it takes the one the person stands in and else asks.
 */
export function orca(command = orcaCommand(), agent = process.env.UNFOLD_WORK_AGENT || 'claude', cwd = process.cwd()) {
  const call = async (...args) => {
    try { return JSON.parse((await run(command, [...args, '--json'], { ...output, timeout: 180_000 })).stdout).result; }
    catch (error) { throw new Error(`Orca: ${error?.code === 'ENOENT' ? 'its command line is not on this machine' : refusalOf(error)}.`.replace(/\.\.$/, '.')); }
  };
  return {
    name: 'Orca',
    async clone(repository) {
      const status = await call('status');
      if (!status?.runtime?.reachable) await call('open');
      const { repos = [] } = await call('repo', 'list');
      const clones = repos.filter(repo => isCloneOf(repo.gitRemoteIdentity?.remoteUrl, repository));
      const mine = clones.length > 1 ? (await standingIn(cwd)).map(real) : [];
      const found = clones.length > 1 ? clones.find(({ path }) => mine.includes(real(path))) : clones[0];
      if (!found && clones.length) throw new Error(`Orca has ${clones.length} clones of ${repository}: ${clones.map(({ path }) => path).join(', ')}. Run this in the one Ploeg works with. Nothing was taken.`);
      return found ? { path: found.path, id: found.id } : null;
    },
    async start({ path, id }, task) {
      const start = startOf(task);
      await fetched(path, start);
      const { worktrees = [] } = await call('worktree', 'list', '--repo', `id:${id}`);
      const standing = worktrees.find(worktree => !worktree.isMainWorktree && branchName(worktree.branch) === task.branch);
      if (standing) {
        task.tidy(standing.path);
        await call('agent', 'launch', '--agent', agent, '--worktree', `path:${standing.path}`, '--prompt', task.prompt, '--focus');
        return { path: standing.path, branch: task.branch };
      }
      const { worktree } = await call('worktree', 'create', '--repo', `id:${id}`, '--name', workspaceName(task), '--branch', task.branch, '--base-branch', `origin/${start}`, '--no-parent', '--activate', '--agent', agent, '--prompt', task.prompt);
      return { path: worktree.path, branch: branchName(worktree.branch) };
    },
  };
}

/** The model a thread of T3 Code runs, as the options that start another thread on it; none for one of Unfold's own agent, which writes no code. */
const sameModel = thread => thread?.providerInstanceId && thread.model && !/unfold/i.test(thread.providerInstanceId) ? ['--provider', thread.providerInstanceId, '--model', thread.model] : [];

/**
 * T3 Code (https://t3.codes), over its command line: each task becomes a thread with its own worktree, and its next round
 * goes to that thread. It is asked from the clone the person stands in. The agent is the one `UNFOLD_T3_MODEL`
 * (`<provider>/<model>`) names, else the one of the thread this runs in, else the project's default, else the one of the
 * project's newest thread: T3 Code sets no default model by itself.
 */
export function t3Code(command = process.env.UNFOLD_T3_BIN || 't3', cwd = process.cwd(), env = process.env) {
  const call = async (path, ...args) => {
    try { return JSON.parse((await run(command, [...args, '--json'], { ...output, cwd: path, timeout: 180_000 })).stdout || 'null'); }
    catch (error) { throw new Error(`T3 Code: ${error?.code === 'ENOENT' ? 'its command t3 is not on this machine.' : refusalOf(error)}`); }
  };
  const threadsIn = async path => await call(path, 'thread', 'list') ?? [];
  const [, provider, slug] = /^([^/]+)\/(.+)$/.exec(env.UNFOLD_T3_MODEL ?? '') ?? [];
  const startThread = async (path, threads, args) => {
    const chosen = provider ? ['--provider', provider, '--model', slug] : sameModel(threads.find(({ threadId }) => threadId === env.T3CODE_THREAD_ID));
    try { return await call(path, 'thread', 'start', path, ...args, ...chosen); }
    catch (error) {
      if (chosen.length || !/no default model/i.test(error.message)) throw error;
      const newest = threads.map(sameModel).find(options => options.length);
      if (!newest) throw new Error('T3 Code does not know which model to use in this project. Choose a default model in the project\'s settings there, or set UNFOLD_T3_MODEL to <provider>/<model>.');
      return call(path, 'thread', 'start', path, ...args, ...newest);
    }
  };
  return {
    name: 'T3 Code',
    async clone(repository) {
      if (!isCloneOf(await originOf(cwd), repository)) return null;
      const path = await git(cwd, 'rev-parse', '--show-toplevel');
      await threadsIn(path).catch(error => { throw /no T3 Code project matches/i.test(error.message) ? new Error(`T3 Code does not have ${path} yet. Add it there as a project, then run this again. Nothing was taken.`) : error; });
      return { path };
    },
    async start({ path }, task) {
      const start = startOf(task), mark = ` (#${task.id})`;
      await fetched(path, start);
      const standing = await worktreeOn(path, task.branch), threads = await threadsIn(path);
      const thread = standing && threads.find(({ title }) => String(title).endsWith(mark));
      if (thread) {
        task.tidy(standing);
        await call(path, 'thread', 'send', thread.threadId, task.prompt, '--fresh');
        return { path: standing, branch: task.branch };
      }
      if (standing) throw new Error(`The branch ${task.branch} is checked out in ${standing}. Remove that worktree, or run this there with --app here.`);
      await freed(path, task.branch);
      await startThread(path, threads, [task.prompt, '--title', `${task.title.slice(0, 160)}${mark}`, '--worktree', `origin/${start}`, '--branch', task.branch]);
      return { path: await madeWorktree(path, task.branch), branch: task.branch };
    },
  };
}

/** Removes a local branch that no worktree uses, so that an app can make it again; one with commits the forge does not have stays, and is refused. */
async function freed(path, branch) {
  const head = await git(path, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`).catch(() => '');
  if (!head) return;
  const kept = await git(path, 'merge-base', '--is-ancestor', head, `refs/remotes/origin/${branch}`).then(() => true, () => false);
  if (!kept) throw new Error(`Your clone has a branch ${branch} with commits that are not pushed. Push or remove it first.`);
  await git(path, 'branch', '-q', '-D', branch);
}

async function madeWorktree(path, branch, tries = 20) {
  for (let left = tries; left > 0; left -= 1) {
    const made = await worktreeOn(path, branch);
    if (made) return made;
    await new Promise(done => setTimeout(done, 500));
  }
  return path;
}

async function worktreeOn(path, branch) {
  const listed = await git(path, 'worktree', 'list', '--porcelain');
  return listed.split('\n\n').find(entry => entry.split('\n').includes(`branch refs/heads/${branch}`))?.match(/^worktree (.+)$/m)?.[1] ?? null;
}

/** The checkout the person stands in: the branch is checked out there and whoever asked carries out the task. */
export function here(cwd = process.cwd()) {
  return {
    name: 'this checkout',
    async clone(repository) {
      if (!isCloneOf(await originOf(cwd), repository)) return null;
      if (await git(cwd, 'status', '--porcelain', '--untracked-files=no')) throw new Error('This checkout has changes that are not committed. Commit or stash them first.');
      return { path: await git(cwd, 'rev-parse', '--show-toplevel') };
    },
    async start({ path }, task) {
      const start = startOf(task);
      await fetched(path, start);
      const known = await git(path, 'rev-parse', '--verify', '-q', `refs/heads/${task.branch}`).catch(() => '');
      if (known) await git(path, 'switch', '-q', task.branch);
      else await git(path, 'switch', '-q', '-c', task.branch, '--no-track', `origin/${start}`);
      task.tidy(path);
      return { path, branch: task.branch };
    },
  };
}

/** The apps a person can name, each with the driver that reaches it. */
export const workApps = Object.freeze({ orca: () => orca(), 't3-code': () => t3Code(), here: () => here() });
