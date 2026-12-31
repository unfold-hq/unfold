import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import seconds from './test-seconds.json' with { type: 'json' };

export function divideTests(files, timings) {
  const weight = file => timings[file] ?? 1;
  const groups = [[], []];
  const totals = [0, 0];
  for (const file of files.toSorted().sort((a, b) => weight(b) - weight(a))) {
    const index = totals[0] <= totals[1] ? 0 : 1;
    groups[index].push(file);
    totals[index] += weight(file);
  }
  return groups;
}

if (import.meta.main) {
  const files = globSync(['*.test.ts', '*.test.mjs'], { cwd: 'test' });
  const { UNFOLD_TEST_SHARD: shard, UNFOLD_TEST_CONCURRENCY: concurrency } = process.env;
  const selected = shard ? divideTests(files, seconds)[Number(shard) - 1] : files;
  if (!selected?.length) throw new Error('No tests selected for this shard');
  const result = spawnSync(process.execPath, [
    '--test', '--test-timeout=120000', '--test-force-exit',
    ...(concurrency ? ['--test-concurrency=' + concurrency] : []),
    ...selected.map(file => 'test/' + file),
  ], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
