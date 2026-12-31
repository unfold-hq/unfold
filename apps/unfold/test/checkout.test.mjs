import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkoutCommand, checkoutLink, checkoutTarget, checkoutableBranch, updateCommand, workItemBranch, worktreeFolder, ownBranchCommand } from '../public/core/checkout.js';

const item = (extra = {}) => ({ id: '50', target: { forge: 'forgejo', owner: 'acme', repo: 'shop', baseBranch: 'main' }, latestShift: null, ...extra });

test('a Work Item’s branch is the latest Shift’s, then the newest checkpoint’s, then its newest open pull request’s', () => {
  assert.equal(workItemBranch({ item: item({ latestShift: { branch: 'agent/vik-50' } }), shifts: [{ id: '6', branch: 'agent/old' }], checkpoints: [{ id: '3', branch: 'agent/checkpoint' }] }), 'agent/vik-50');
  assert.equal(workItemBranch({ item: item(), shifts: [{ id: '6', branch: 'agent/six' }, { id: '7', branch: 'agent/seven' }], checkpoints: [] }), 'agent/seven', 'the newest Shift by id, whatever the order Ploeg sent');
  assert.equal(workItemBranch({ item: item(), shifts: [], checkpoints: [{ id: '2', branch: 'agent/two' }, { id: '3', branch: 'agent/three' }] }), 'agent/three');
  const card = { plays: [{ number: 9, state: 'merged', branch: 'agent/merged' }, { number: 8, state: 'open', branch: 'agent/open' }] };
  assert.equal(workItemBranch({ item: item(), shifts: [], checkpoints: [] }, card), 'agent/open', 'an open pull request wins over a newer merged one');
  assert.equal(workItemBranch({ item: item(), shifts: [], checkpoints: [] }), '');
  assert.equal(workItemBranch(null), '');
});

test('only branch names that need no quoting and cannot read as an option are offered', () => {
  for (const name of ['agent/vik-50', 'unfold/42-explain', 'release_1.2', 'a']) assert.equal(checkoutableBranch(name), true, name);
  for (const name of ['', ' ', '-x', '--upload-pack=evil', 'a b', 'a;rm -rf ~', '$(id)', 'a`b`', 'a..b', 'a//b', '/a', 'a/', 'a.', 'a.lock', 'a/.hidden', 'HEAD', 'ä', 'x'.repeat(256), 42, null]) assert.equal(checkoutableBranch(name), false, String(name));
  assert.equal(workItemBranch({ item: item({ latestShift: { branch: 'a;rm -rf ~' } }), shifts: [], checkpoints: [{ id: '1', branch: 'agent/safe' }] }), 'agent/safe', 'an unsafe branch is skipped, not quoted');
});

test('the git command fetches, adds a worktree beside the clone and fast-forwards, and refuses what it cannot write safely', () => {
  assert.equal(checkoutCommand('agent/vik-50', 'origin', 'shop'), 'git fetch origin agent/vik-50 && git worktree add ../shop-agent-vik-50 agent/vik-50 && cd ../shop-agent-vik-50 && git merge --ff-only origin/agent/vik-50');
  assert.equal(checkoutCommand('agent/vik-50', 'forge', 'shop'), 'git fetch forge agent/vik-50 && git worktree add ../shop-agent-vik-50 agent/vik-50 && cd ../shop-agent-vik-50 && git merge --ff-only forge/agent/vik-50');
  assert.equal(checkoutCommand('agent/vik-50'), 'git fetch origin agent/vik-50 && git worktree add ../repo-agent-vik-50 agent/vik-50 && cd ../repo-agent-vik-50 && git merge --ff-only origin/agent/vik-50');
  assert.equal(checkoutCommand('$(id)'), '');
  assert.equal(checkoutCommand('agent/x', '-oops'), '');
  assert.equal(checkoutCommand('agent/x', 'origin', 'my shop'), '');
});

test('the second command brings the worktree to what the agent replaced since, under a person’s own commits', t => {
  assert.equal(updateCommand('agent/vik-50', 'origin', 'shop'), 'cd ../shop-agent-vik-50 && git pull --rebase origin agent/vik-50');
  for (const unsafe of [['$(id)'], ['agent/x', '-oops'], ['agent/x', 'origin', 'my shop']]) assert.equal(updateCommand(...unsafe), '');
  const dir = mkdtempSync(join(tmpdir(), 'unfold-checkout-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.org', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.org' };
  const run = (cwd, command) => execFileSync('sh', ['-c', command], { cwd: join(dir, cwd), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const agent = join(dir, 'agent'), worktree = join(dir, 'shop-agent-vik-50');
  run('.', 'git init -q --bare -b main origin.git && git clone -q origin.git agent');
  writeFileSync(join(agent, 'price.txt'), '50');
  run('agent', 'git switch -q -C main && git add . && git commit -qm base && git push -q origin main && git switch -q -c agent/vik-50');
  const deliver = (price, commit) => { writeFileSync(join(agent, 'price.txt'), price); run('agent', `${commit} && git push -qf origin agent/vik-50`); };
  deliver('60', 'git commit -qam "feat: raise the price"');
  run('.', 'git clone -q origin.git shop');
  run('shop', checkoutCommand('agent/vik-50', 'origin', 'shop'));
  assert.equal(readFileSync(join(worktree, 'price.txt'), 'utf8'), '60');

  deliver('75', 'git commit -qa --amend -m "feat: raise the price to 75"');
  run('shop', updateCommand('agent/vik-50', 'origin', 'shop'));
  assert.equal(readFileSync(join(worktree, 'price.txt'), 'utf8'), '75');
  assert.equal(run('shop-agent-vik-50', 'git rev-parse HEAD'), run('agent', 'git rev-parse HEAD'), 'the replaced commit is gone');

  writeFileSync(join(worktree, 'mine.txt'), 'mine');
  run('shop-agent-vik-50', 'git add mine.txt && git commit -qm "my own commit"');
  deliver('80', 'git commit -qa --amend -m "feat: raise the price to 80"');
  run('shop', updateCommand('agent/vik-50', 'origin', 'shop'));
  assert.equal(run('shop-agent-vik-50', 'git log --format=%s main..'), 'my own commit\nfeat: raise the price to 80\n');
  assert.equal(run('shop', 'git rev-parse --abbrev-ref HEAD'), 'main\n', 'the clone stays on its branch');
});

test('a person’s own branch starts from the base, unless an agent pushed it since the clone last looked', t => {
  const dir = mkdtempSync(join(tmpdir(), 'unfold-own-branch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.org', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.org' };
  const run = (cwd, command) => execFileSync('sh', ['-c', command], { cwd: join(dir, cwd), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  run('.', 'git init -q --bare -b main origin.git && git clone -q origin.git agent');
  run('agent', 'git switch -q -C main && git commit -q --allow-empty -m base && git push -q origin main');
  run('.', 'git clone -q origin.git shop');
  run('agent', 'git switch -q -c agent/vik-50 && git commit -q --allow-empty -m "feat: raise the price" && git push -q origin agent/vik-50');
  const standsOn = branch => { run('shop', ownBranchCommand(branch, 'main')); return run('shop', 'git log -1 --format="%D %s"').trim(); };
  assert.match(standsOn('own/round-half-up'), /^HEAD -> own\/round-half-up.* base$/);
  assert.match(standsOn('agent/vik-50'), /^HEAD -> agent\/vik-50, origin\/agent\/vik-50 feat: raise the price$/);
  assert.match(standsOn('own/round-half-up'), /^HEAD -> own\/round-half-up/, 'the same command goes back to it');
});

test('a worktree folder is the clone’s name and the branch with slashes as dashes, and needs no quoting', () => {
  assert.equal(worktreeFolder('unfold', 'agent/vik-1993'), 'unfold-agent-vik-1993');
  assert.equal(worktreeFolder(' shop ', 'main'), 'shop-main');
  for (const [clone, branch] of [['', 'main'], ['-x', 'main'], ['.git', 'main'], ['a b', 'main'], ['../up', 'main'], ['shop', '$(id)'], ['shop', '']]) assert.equal(worktreeFolder(clone, branch), '', `${clone} ${branch}`);
});

test('the VS Code link carries only the Work Item id and the workbench it came from', () => {
  assert.equal(checkoutLink('50', 'https://unfold.example'), 'vscode://unfold-hq.unfold-workbench/checkout?workItem=50&origin=https%3A%2F%2Funfold.example');
  assert.equal(checkoutLink('50'), 'vscode://unfold-hq.unfold-workbench/checkout?workItem=50');
  assert.equal(checkoutLink('0'), '');
  assert.equal(checkoutLink('50&x=1'), '');
});

test('there is nothing to check out in the demo, without a target repository or without a branch', () => {
  const live = { item: item({ latestShift: { branch: 'agent/vik-50' } }), shifts: [], checkpoints: [] };
  assert.deepEqual(checkoutTarget(live), { branch: 'agent/vik-50', owner: 'acme', repo: 'shop', baseBranch: 'main' });
  assert.equal(checkoutTarget({ ...live, demo: true }), null);
  assert.equal(checkoutTarget(live, { demo: true, plays: [] }), null);
  assert.equal(checkoutTarget({ ...live, item: { ...live.item, target: null } }), null);
  assert.equal(checkoutTarget({ ...live, item: { ...live.item, latestShift: null } }), null);
});

test('a branch no agent can have pushed is not offered', () => {
  const live = runs => ({ item: item({ latestShift: { branch: 'agent/vik-50' } }), shifts: [], checkpoints: [], runs });
  const reader = { writes: false, state: 'finished', outcome: 'no_change_needed' };
  const writer = extra => ({ writes: true, state: 'finished', outcome: 'pr_opened', ...extra });
  assert.equal(checkoutTarget(live([])), null, 'nothing started');
  assert.equal(checkoutTarget(live([reader, writer({ state: 'pending', outcome: '' })])), null, 'the writer waits for a worker');
  assert.equal(checkoutTarget(live([reader, writer({ outcome: 'no_change_needed' })])), null, 'the writer changed nothing');
  assert.ok(checkoutTarget(live([writer({ state: 'running', outcome: '' })])), 'a running writer may have pushed');
  assert.ok(checkoutTarget(live([writer({ outcome: 'failed' })])), 'a failed writer may have pushed');
  assert.ok(checkoutTarget(live([writer({ outcome: 'no_change_needed' }), writer({})])), 'an earlier writer pushed');
  assert.ok(checkoutTarget({ ...live([reader]), checkpoints: [{ id: '1', prUrl: 'https://forge.example/pr/1' }] }), 'its pull request holds the branch');
  assert.ok(checkoutTarget({ ...live([]), item: item({ latestShift: { branch: 'claude/vik-9' } }) }), 'a person brought this branch');
  assert.ok(checkoutTarget({ ...live([reader]), truncated: { runs: true } }), 'Ploeg left out Runs');
});
