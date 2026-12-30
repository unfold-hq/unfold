import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { checkoutableBranch } from '../shared/public/core/checkout.js';
import { expectedRepository, followUpstream, parseRemote, remoteMatches, type FollowResult } from '../shared/extensions/vscode/src/git-remotes.ts';
import { WorkRefused } from '../shared/src/work-plans.ts';
import type { Change, WorkView } from './contract.ts';
import { longest, type OrcaHost } from './host.ts';

type Json = Record<string, any>;
/** Runs a program and answers what it printed. */
export type Run = (command: string, args: string[], options?: { timeoutMs?: number }) => Promise<string>;
type Project = { path: string; remotes: { name: string; url: string }[] };
/** `launchId` is how a hook names the workspace that Orca lists as `id`. */
type Workspace = { id: string; launchId: string; path: string; branch: string };
type Place = { project?: Project; remote?: string; workspace?: Workspace };
type Branch = { branch: string; remote: string; path: string };
/** A checkout of a Work Item's branch on this computer, with the remote its forge is. */
export type Checkout = { path: string; remote: string };
/** A workspace that shows a Work Item's branch: what to tell the person, and the name Orca lists it by. */
export type Opened = { said: string; workspace: string };

const execute = promisify(execFile);
const remotesKeptMs = 5 * 60_000;
const createTimeoutMs = 110_000;

/** Runs a program without a shell, so nothing in a branch name or a title is ever read as a command. */
export const runProgram: Run = async (command, args, { timeoutMs = 15_000 } = {}) => (await execute(command, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 })).stdout;

const followed: Record<FollowResult, string> = {
  current: '',
  'own-commits': ' It holds commits of your own, so it does not have what the agents pushed since.',
  'own-edits': ' It holds edits you did not commit, so it does not have what the agents pushed since.',
};

const onThisComputer = (hostId: unknown) => hostId === null || hostId === undefined || hostId === 'local';
const branchName = (value: unknown) => String(value ?? '').replace(/^refs\/heads\//, '');

/** What the command line said went wrong, without the noise around it. */
function failureOf(error: unknown): string {
  const { stdout = '', stderr = '', message = '' } = (error ?? {}) as { stdout?: string; stderr?: string; message?: string };
  for (const text of [stdout, stderr]) {
    try { const said = JSON.parse(text)?.error?.message; if (said) return String(said); } catch { continue; }
  }
  return (stderr || message).trim().split('\n')[0] || 'Orca gave no reason.';
}

/** Whether Orca's command line says that the agent it started took its first message. */
function messageArrived(answer: string): boolean {
  try { return JSON.parse(answer).result.prompt.outcome !== 'not-delivered'; } catch { return true; }
}

/** The person's own workspaces in Orca, and how a Work Item's branch becomes one. */
export class Workspaces {
  #orca: OrcaHost;
  #run: Run;
  #command: string;
  #remotes = new Map<string, { at: number; remotes: Project['remotes'] }>();

  constructor(orca: OrcaHost, run: Run = runProgram, command = process.env.ORCA_CLI_COMMAND || 'orca') {
    this.#orca = orca;
    this.#run = run;
    this.#command = command;
  }

  /** Every workspace on this computer that has a branch checked out. */
  async list(): Promise<Workspace[]> {
    const { workspaces } = await this.#orca.host.call('workspace.list') as { workspaces: Json[] };
    return workspaces.filter(entry => entry.branch && onThisComputer(entry.hostId)).map(entry => ({ id: String(entry.id), launchId: `${entry.projectId}::${entry.path}`, path: String(entry.path), branch: branchName(entry.branch) }));
  }

  /** `owner/repo` of every remote of the workspace with this id, to fill in where work starts. */
  async repositoriesOf(workspaceId: string): Promise<string[]> {
    const workspace = (await this.list()).find(entry => entry.id === workspaceId);
    const remotes = workspace ? await this.#remotesOf(workspace.path) : [];
    return remotes.flatMap(remote => parseRemote(remote.url)?.path ?? []);
  }

  /** Whether the branch of a Work Item is open as a workspace, can be opened as one, or why not. `own` says the person does the work themselves. */
  async standing(change: Change | null, own = false): Promise<WorkView['workspace']> {
    if (!change) return { state: 'no-branch', note: '' };
    const { branch, baseBranch, branchExists, repository } = change;
    const { workspace, project } = await this.#placeOf(change);
    if (workspace) return { state: 'open', note: `${branch} is open in Orca.` };
    if (!project) return { state: 'no-project', note: `Add ${repository.slug} to Orca as a project to open this work here.` };
    return { state: 'can-open', note: branchExists ? `Opens ${branch} in a worktree of its own.` : `${own ? 'Starts your branch' : 'No agent pushed a branch yet. Starts a new one for you'}, ${branch}${baseBranch ? `, from ${baseBranch}` : ''}.` };
  }

  /** Where the branch is checked out in Orca, or null when no workspace has it. */
  async checkoutOf(change: Omit<Change, 'prompt'>): Promise<Checkout | null> {
    const { workspace, remote } = await this.#placeOf(change);
    return workspace && remote ? { path: workspace.path, remote } : null;
  }

  /** Shows the workspace that has the branch, as it is, or answers null when none has it. */
  async show(change: Change): Promise<Opened | null> {
    const { workspace } = await this.#placeOf(change);
    if (!workspace) return null;
    await this.#orca.host.call('workspace.open', { workspaceId: workspace.id });
    return { said: `Showing ${change.branch}.`, workspace: change.workItem.title };
  }

  /** Shows the workspace of a Work Item's branch, and makes it first when there is none. With `agent`, that agent starts there with the prompt of the work. */
  async open(change: Change | null, agent = ''): Promise<Opened> {
    if (!change) throw new WorkRefused('no_branch', 'No agent pushed a branch for this Work Item yet.');
    if (!checkoutableBranch(change.branch) || (change.baseBranch && !checkoutableBranch(change.baseBranch))) throw new WorkRefused('branch_name', 'This branch has a name Orca cannot open safely. Check it out by hand.');
    const { branch, workItem } = change;
    const { workspace, project, remote } = await this.#placeOf(change);
    const name = workItem.title.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (workspace) {
      const note = change.branchExists ? await this.#update({ branch, remote: remote!, path: workspace.path }) : '';
      await this.#orca.host.call('workspace.open', { workspaceId: workspace.id });
      const unheard = agent ? await this.#launch(workspace, agent, change.prompt) : '';
      return { said: `${agent ? `Started ${agent} on ${branch}.` : `Showing ${branch}.`}${unheard}${note}`, workspace: name || branch };
    }
    if (!project) throw new WorkRefused('no_project', (await this.standing(change)).note);
    await this.#create(project, remote!, change, agent);
    const made = (await this.list()).find(entry => entry.branch === branch);
    const note = !made ? ` Orca gave it a branch name of its own, because ${branch} is already checked out elsewhere.` : change.branchExists ? followed[await this.#follow({ branch, remote: remote!, path: made.path })] : '';
    if (made && name) await this.#orca.host.call('workspace.rename', { workspaceId: made.id, name }).catch(error => this.#orca.log(`The workspace kept its number as its name: ${failureOf(error)}`));
    return { said: `${agent ? `Opened ${branch} and started ${agent}.` : `Opened ${branch} in its own worktree.`}${note}`, workspace: name || branch };
  }

  async #update(at: Branch): Promise<string> {
    await this.#fetch(at);
    return followed[await this.#follow(at)];
  }

  async #fetch({ branch, remote, path }: Branch): Promise<void> {
    await this.#run('git', ['-C', path, 'fetch', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`], { timeoutMs: 60_000 }).catch(error => { throw new WorkRefused('fetch_failed', `Git could not fetch ${branch} from ${remote}: ${failureOf(error)}`); });
  }

  #follow({ branch, remote, path }: Branch): Promise<FollowResult> {
    return followUpstream((...args) => this.#run('git', ['-C', path, ...args]), `${remote}/${branch}`);
  }

  /** Starts an agent in a workspace that is there already, and answers what the person should know. Only Orca's command line takes a long first message. */
  async #launch({ id, path }: Workspace, agent: string, prompt: string): Promise<string> {
    if (prompt.length > longest.firstMessage) {
      const answer = await this.#run(this.#command, ['agent', 'launch', '--agent', agent, '--worktree', `path:${path}`, '--prompt', prompt, '--surface', 'terminal', '--focus', '--json'], { timeoutMs: createTimeoutMs }).catch(error => { throw new WorkRefused('launch_failed', `Orca could not start ${agent}: ${failureOf(error)}`); });
      return messageArrived(answer) ? '' : ` It did not take its first message. Look at its terminal, for example whether it asks you to sign in, and start it again.`;
    }
    const { terminalId } = await this.#orca.host.call('agent.launch', { workspaceId: id, agent, prompt });
    await this.#orca.host.call('terminal.focus', { terminalId }).catch(error => this.#orca.log(`The agent started in the background: ${failureOf(error)}`));
    return '';
  }

  /** Where a new worktree starts. Orca opens a branch this clone has under its own name only when it starts from that branch itself, and else adds a number. */
  async #startOf({ path }: Project, remote: string, { branch, baseBranch, branchExists }: Change): Promise<string> {
    const asked = (...args: string[]) => this.#run('git', ['-C', path, ...args]).then(said => said.trim(), () => '');
    const kept = await asked('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`);
    const pushed = branchExists || (!kept && await asked('ls-remote', remote, `refs/heads/${branch}`)) ? branch : baseBranch;
    if (pushed) await this.#fetch({ branch: pushed, remote, path });
    return kept ? branch : pushed && `${remote}/${pushed}`;
  }

  /** A folder name no workspace has. For one that is taken Orca adds a number to the branch too, and then nobody finds the branch. */
  async #freeName(wanted: string): Promise<string> {
    const taken = new Set((await this.list()).map(({ path }) => path.split(/[\\/]/).at(-1)));
    let name = wanted;
    for (let number = 2; taken.has(name); number += 1) name = `${wanted}-${number}`;
    return name;
  }

  async #create(project: Project, remote: string, change: Change, agent: string): Promise<void> {
    const { branch, workItem, prompt } = change;
    const start = await this.#startOf(project, remote, change);
    const args = ['worktree', 'create', '--repo', `path:${project.path}`, '--name', await this.#freeName(`work-item-${workItem.id}`), '--branch', branch, ...(start ? ['--base-branch', start] : []), '--no-parent', '--activate', '--json', ...(agent ? ['--agent', agent, '--prompt', prompt] : [])];
    await this.#run(this.#command, args, { timeoutMs: createTimeoutMs }).catch(error => { throw new WorkRefused('open_failed', `Orca could not open ${branch}: ${failureOf(error)}`); });
  }

  async #placeOf({ branch, repository, pullRequest }: Omit<Change, 'prompt'>): Promise<Place> {
    const [, owner = '', repo = ''] = /^(.+)\/([^/]+)$/.exec(repository.slug) ?? [];
    const expected = expectedRepository(pullRequest?.url ?? '', owner, repo);
    const remoteOf = (remotes: Project['remotes']) => remotes.filter(remote => remoteMatches(remote.url, expected)).sort((a, b) => Number(b.name === 'origin') - Number(a.name === 'origin'))[0]?.name;
    for (const workspace of (await this.list()).filter(entry => entry.branch === branch)) {
      const remote = remoteOf(await this.#readRemotes(workspace.path));
      if (remote) return { remote, workspace };
    }
    for (const project of await this.#projects()) {
      const remote = remoteOf(project.remotes);
      if (remote) return { project, remote };
    }
    return {};
  }

  async #projects(): Promise<Project[]> {
    const { projects } = await this.#orca.host.call('project.list') as { projects: Json[] };
    return Promise.all(projects.filter(project => project.kind === 'git' && onThisComputer(project.hostId)).map(async project => ({ path: String(project.path), remotes: await this.#remotesOf(String(project.path)) })));
  }

  async #remotesOf(path: string): Promise<Project['remotes']> {
    const kept = this.#remotes.get(path);
    if (kept && Date.now() - kept.at < remotesKeptMs) return kept.remotes;
    const remotes = await this.#readRemotes(path);
    this.#remotes.set(path, { at: Date.now(), remotes });
    return remotes;
  }

  /** The remotes of a clone or worktree, or none when its folder is gone, which Orca can still list for a moment. */
  async #readRemotes(path: string): Promise<Project['remotes']> {
    const listed = await this.#run('git', ['-C', path, 'config', '--get-regexp', '^remote\\..*\\.url$']).catch(() => '');
    return listed.split('\n').flatMap(line => { const [, name, url] = /^remote\.(.+)\.url (.+)$/.exec(line) ?? []; return name ? [{ name, url }] : []; });
  }
}

/** The Work Item a worktree was made for, which its folder still says after Orca restarted. Orca adds a number to the folder of a second one. */
export const workItemOf = (path: string): string | undefined => /(?:^|[\\/])work-item-([1-9][0-9]{0,19})(?:-[0-9]+)?$/.exec(path)?.[1];
