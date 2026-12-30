import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const markers = /^(?:<<<<<<< .*|=======|>>>>>>> .*)\n/gm;

const expectations = [
  { name: 'order', words: ['order', 'Ann', '2x Coffee 4.50', '1x Cake 12.00'], status: 0, says: '1' },
  { name: 'a second order', words: ['order', 'Bob', '3x Green tea 2.10'], status: 0, says: '2' },
  { name: 'order refuses', words: ['order', 'Cor', 'Coffee'], status: 2 },
  { name: 'total', words: ['total', '1'], status: 0, says: 'Total 21.00, of which VAT 3.64' },
  { name: 'total of the second', words: ['total', '2'], status: 0, says: 'Total 6.30, of which VAT 1.09' },
  { name: 'total refuses', words: ['total', '9'], status: 2 },
  { name: 'packing', words: ['packing', '1'], status: 0, says: 'Order 1 for Ann\n[ ] 2 Coffee\n[ ] 1 Cake' },
  { name: 'packing refuses', words: ['packing', '9'], status: 2 },
];

/**
 * Tries the shop's three commands together on one file and says which expectations hold.
 *
 * @param {string} repository
 * @param {string} kept
 * @param {string[]} delivered
 */
export function tryShop(repository, kept, delivered) {
  return expectations.map(({ name, words, status, says }) => {
    if (!delivered.includes(words[0])) return { name, holds: false, complained: 'nobody delivered this command' };
    const run = spawnSync(process.execPath, ['shop.js', ...words], { cwd: repository, env: { PATH: process.env.PATH, SHOP_FILE: kept }, encoding: 'utf8', timeout: 20000 });
    const holds = run.status === status && (says === undefined || run.stdout.trim() === says);
    return holds ? { name, holds } : { name, holds, status: run.status, said: run.stdout.trim().slice(0, 300), complained: run.stderr.trim().slice(0, 300) };
  });
}

/**
 * Merges what the agents delivered in the order of the tasks, by script and without repairing anything, and tries the
 * result. A conflict is counted and both sides are kept, so that the rest can still be tried.
 *
 * @param {{ url: string, deliveries: { task: string, number?: number }[], directory: string }} options
 */
export function judge({ url, deliveries, directory }) {
  const work = mkdtempSync(join(tmpdir(), 'together-judge-'));
  const repository = join(work, 'shop');
  const git = (...args) => spawnSync('git', ['-c', 'user.name=judge', '-c', 'user.email=judge@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: args[0] === 'clone' ? work : repository, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: work, GIT_CONFIG_GLOBAL: '/dev/null', NO_PROXY: '127.0.0.1' } });
  git('clone', '-q', url, repository);
  const merges = [];
  for (const { task, number } of deliveries) {
    if (!number) { merges.push({ task, delivered: false }); continue; }
    git('fetch', '-q', 'origin', `refs/pull/${number}/head`);
    const patch = git('diff', 'origin/main...FETCH_HEAD').stdout;
    writeFileSync(join(directory, `${task}.patch`), patch);
    const clean = git('merge', '--no-edit', 'FETCH_HEAD').status === 0;
    const conflicts = git('diff', '--name-only', '--diff-filter=U').stdout.split('\n').filter(Boolean);
    for (const file of conflicts) {
      const path = join(repository, file);
      writeFileSync(path, readFileSync(path, 'utf8').replace(markers, ''));
      git('add', file);
    }
    if (conflicts.length) git('commit', '-qm', 'both sides kept');
    merges.push({ task, delivered: true, clean, conflicts });
  }
  const checks = tryShop(repository, join(work, 'kept'), merges.filter(merge => merge.delivered).map(merge => merge.task));
  const tests = spawnSync(process.execPath, ['--test'], { cwd: repository, env: { PATH: process.env.PATH, HOME: work, SHOP_FILE: join(work, 'tested') }, encoding: 'utf8', timeout: 120000 });
  writeFileSync(join(directory, 'together.txt'), git('ls-files').stdout + tests.stdout);
  return { merges, checks, together: checks.filter(check => check.holds).length, of: checks.length, testsPass: tests.status === 0 };
}
