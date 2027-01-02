import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { publishedReleases, releaseAt, releasesToCheck } from './ploeg-range/releases.mjs';

const root = resolve(import.meta.dirname, '..');
const checker = join(root, 'scripts/ploeg-range');
const source = join(root, 'apps/unfold/src');
const module = 'github.com/ploeg-hq/ploeg';
const run = promisify(execFile);

async function go(args, modfile) {
  const flags = [process.env.GOFLAGS, modfile && `-modfile=${modfile}`].filter(Boolean).join(' ');
  return (await run('go', args, { cwd: checker, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GOFLAGS: flags } })).stdout.trim();
}

async function check(version, oldest) {
  const directory = await mkdtemp(join(tmpdir(), 'ploeg-range-'));
  try {
    let modfile;
    if (version !== oldest) {
      modfile = join(directory, 'go.mod');
      for (const file of ['go.mod', 'go.sum']) await cp(join(checker, file), join(directory, file));
      await go(['get', `${module}@v${version}`], modfile);
    }
    const { Dir: downloaded } = JSON.parse(await go(['mod', 'download', '-json', module], modfile));
    const contracts = join(downloaded, 'docs/contracts');
    const binary = join(directory, 'check');
    await go(['build', '-o', binary, '.'], modfile);
    const { stdout } = await run(binary, ['-expectations', join(source, 'ploeg-expectations.json'), '-features', join(source, 'ploeg-features.json'), '-contracts', contracts]);
    return { version, ok: true, text: stdout.trim() };
  } catch (error) {
    return { version, ok: false, text: `Ploeg ${version}: ${String(error.stderr || error.message).trim()}` };
  } finally { await rm(directory, { recursive: true, force: true }); }
}

async function main(args) {
  const oldest = releaseAt(await readFile(join(checker, 'go.mod'), 'utf8'));
  const pinned = releaseAt(await readFile(join(root, 'apps/unfold/scripts/unified-demo/go.mod'), 'utf8'));
  const { features } = JSON.parse(await readFile(join(source, 'ploeg-features.json'), 'utf8'));
  const published = args.includes('--published') ? publishedReleases(await go(['list', '-m', '-versions', module])) : [];
  const named = args.filter(argument => !argument.startsWith('--'));
  const waiting = named.length ? named : releasesToCheck({ oldest, pinned, features, published });
  const results = [];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2))) }, async () => {
    for (let version = waiting.shift(); version; version = waiting.shift()) {
      const result = await check(version, oldest);
      results.push(result);
      (result.ok ? console.log : console.error)(result.text);
    }
  }));
  if (results.some(result => !result.ok)) process.exitCode = 1;
}

await main(process.argv.slice(2));
