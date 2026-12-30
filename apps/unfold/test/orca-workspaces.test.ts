import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Change } from '../extensions/orca/src/contract.ts';
import { runProgram, Workspaces, type Run } from '../extensions/orca/src/workspaces.ts';
import { workToOpen } from '../public/core/open-in.js';
import { fakeOrca } from './orca-support.ts';

const branch = 'agent/round-half-cents';
const item = { id: '105', title: 'Round half cents\nconsistently', state: 'awaiting_review', target: { owner: 'example', repo: 'order-service', baseBranch: 'main' }, latestShift: { branch }, pullRequest: { url: 'https://github.com/example/order-service/pull/7' } };
const change: Change = workToOpen({ item, shifts: [{ branch }], runs: [], checkpoints: [] })!;
const untouched: Change = workToOpen({ item: { ...item, state: 'needs_human', latestShift: null, pullRequest: null }, shifts: [], runs: [], checkpoints: [] })!;
const git = (path: string, ...args: string[]) => execFileSync('git', ['-C', path, '-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A forge with an agent's branch, a clone of it, and an Orca whose command line makes real worktrees. */
async function setup(t: test.TestContext) {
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
  const run: Run = async (command, args, options) => {
    if (command === 'git' && args.includes('--get-regexp')) return git(args[1], 'rev-parse', '--git-dir') && 'remote.origin.url git@github.com:Example/order-service.git\n';
    if (command === 'git') return runProgram(command, args, options);
    made.push(args);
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
  return { orca, made, forge, clone, tree, agentPushes, workspaces: new Workspaces(orca.host, run, 'orca') };
}

test('an agent\'s branch opens in a worktree of its own, named after the work, with the person\'s agent in it', async t => {
  const { workspaces, orca, made, forge, clone, tree } = await setup(t);
  assert.deepEqual(await workspaces.standing(change), { state: 'can-open', note: `Opens ${branch} in a worktree of its own.` });
  assert.deepEqual(await workspaces.open(change, 'claude'), { said: `Opened ${branch} and started claude.`, workspace: 'Round half cents consistently' });
  assert.deepEqual(made, [['worktree', 'create', '--repo', `path:${clone}`, '--name', 'work-item-105', '--branch', branch, '--base-branch', `origin/${branch}`, '--no-parent', '--activate', '--json', '--agent', 'claude', '--prompt', change.prompt]]);
  assert.equal(git(tree, 'rev-parse', 'HEAD'), git(forge, 'rev-parse', branch));
  assert.deepEqual(orca.called('workspace.rename'), [{ workspaceId: 'identity:7', name: 'Round half cents consistently' }]);
  assert.equal((await workspaces.standing(change)).state, 'open');
});

test('an open branch is shown again with what the agents pushed since, but never over the person\'s own work', async t => {
  const { workspaces, orca, made, tree, agentPushes } = await setup(t);
  await workspaces.open(change);
  const newest = await agentPushes('half up');
  assert.equal((await workspaces.open(change)).said, `Showing ${branch}.`);
  assert.equal(git(tree, 'rev-parse', 'HEAD'), newest);
  assert.deepEqual([made.length, orca.called('workspace.open'), orca.called('agent.launch')], [1, [{ workspaceId: 'identity:7' }], []]);
  await writeFile(join(tree, 'rounding.txt'), 'mine');
  await agentPushes('half even');
  assert.match((await workspaces.open(change, 'codex')).said, /^Started codex on .*\. It holds edits you did not commit/);
  assert.deepEqual(orca.called('agent.launch'), [{ workspaceId: 'identity:7', agent: 'codex', prompt: change.prompt }]);
  assert.deepEqual(orca.called('terminal.focus'), [{ terminalId: 'terminal-1' }]);
  assert.equal(git(tree, 'rev-parse', 'HEAD'), newest);
  git(tree, 'commit', '-q', '-a', '-m', 'fix: mine');
  assert.match((await workspaces.open(change)).said, /It holds commits of your own/);
});

test('a branch that cannot open says what is missing', async t => {
  const { workspaces, orca, forge } = await setup(t);
  assert.equal((await workspaces.standing(null)).state, 'no-branch');
  await assert.rejects(workspaces.open(null), /No agent pushed a branch/);
  const elsewhere = { ...change, pullRequest: { number: 7, url: 'https://gitlab.com/example/order-service/-/merge_requests/7' } };
  assert.deepEqual(await workspaces.standing(elsewhere), { state: 'no-project', note: 'Add example/order-service to Orca as a project to open this work here.' });
  await assert.rejects(workspaces.open(elsewhere), /Add example\/order-service to Orca/);
  await assert.rejects(workspaces.open({ ...change, branch: '--upload-pack=touch' }), /cannot open safely/);
  git(forge, 'branch', '-D', branch);
  await assert.rejects(workspaces.open(change), /Git could not fetch agent\/round-half-cents from origin: fatal: couldn't find remote ref/);
  orca.projects.length = 0;
  assert.equal((await workspaces.standing(change)).state, 'no-project');
});

test('what Orca says about a worktree it could not make reaches the person', async t => {
  const { orca, clone } = await setup(t);
  const run: Run = async (command, args, options) => {
    if (command !== 'git') throw Object.assign(new Error('Command failed'), { stdout: JSON.stringify({ ok: false, error: { code: 'busy', message: 'The disk is full.' } }) });
    return args.includes('--get-regexp') ? 'remote.origin.url https://github.com/example/order-service.git\n' : runProgram(command, args, options);
  };
  await assert.rejects(new Workspaces(orca.host, run, 'orca').open(change), /Orca could not open agent\/round-half-cents: The disk is full\./);
  assert.equal(git(clone, 'worktree', 'list').split('\n').length, 1);
});

test('work no agent pushed a branch for opens on a new branch of the person, from the newest base, and stays theirs', async t => {
  const { workspaces, orca, made, forge, tree } = await setup(t);
  const own = 'own/work-item-105-round-half-cents-consistently';
  assert.deepEqual(await workspaces.standing(untouched), { state: 'can-open', note: `No agent pushed a branch yet. Starts a new one for you, ${own}, from main.` });
  git(forge, 'commit', '-q', '--allow-empty', '-m', 'chore: move on');
  assert.equal((await workspaces.open(untouched)).said, `Opened ${own} in its own worktree.`);
  assert.deepEqual(made[0].slice(6, 10), ['--branch', own, '--base-branch', 'origin/main']);
  assert.equal(git(tree, 'rev-parse', 'HEAD'), git(forge, 'rev-parse', 'main'));
  git(tree, 'commit', '-q', '--allow-empty', '-m', 'fix: mine');
  const mine = git(tree, 'rev-parse', 'HEAD');
  assert.equal((await workspaces.open(untouched)).said, `Showing ${own}.`);
  assert.deepEqual([made.length, git(tree, 'rev-parse', 'HEAD'), orca.called('workspace.open')], [1, mine, [{ workspaceId: 'identity:7' }]]);
});

test('a branch whose worktree is gone opens again with the commits the person made on it', async t => {
  const { workspaces, made, clone, tree, agentPushes } = await setup(t);
  await workspaces.open(change);
  git(tree, 'commit', '-q', '--allow-empty', '-m', 'fix: mine');
  const mine = git(tree, 'rev-parse', 'HEAD');
  git(clone, 'worktree', 'remove', '--force', tree);
  await agentPushes('half up');
  assert.match((await workspaces.open(change)).said, /^Opened .* It holds commits of your own/);
  assert.equal(made.at(-1)![9], branch, 'Orca would add a number to a branch that starts anywhere else');
  assert.equal(git(tree, 'rev-parse', 'HEAD'), mine);
});

test('a branch that is checked out where Orca does not look opens under another name, and says so', async t => {
  const { orca, clone } = await setup(t);
  const run: Run = async (command, args, options) => command !== 'git' ? '{}' : args.includes('--get-regexp') ? 'remote.origin.url https://github.com/example/order-service.git\n' : runProgram(command, args, options);
  const { said } = await new Workspaces(orca.host, run, 'orca').open(change);
  assert.match(said, /Orca gave it a branch name of its own, because agent\/round-half-cents is already checked out elsewhere\.$/);
  assert.equal(git(clone, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
});
