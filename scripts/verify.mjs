import { execFileSync } from 'node:child_process';
import { devNull, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { affectedGroups, changedFiles, groupKey, resultCache } from './verify-cache.mjs';
import { runGate } from './verify-gate.mjs';

const root = resolve(import.meta.dirname, '..');

const gate = (scope, command, args, options = {}) => ({ scope, command, args, ...options });
const unfold = task => gate('apps/unfold', 'npm', ['run', ...task.split(' ')]);
const site = task => gate('apps/site', 'corepack', ['pnpm', 'run', task]);
const helm = [];
for (const [scope, name, variants] of [
  ['unfold', 'unfold', [['--set', 'ploeg.enabled=false'], ['-f', 'values.live.example.yaml']]],
]) {
  const chart = `ops/helm/${name}`;
  for (const variant of variants) {
    const values = variant[0] === '-f' ? ['-f', `${chart}/${variant[1]}`] : variant;
    helm.push(gate(`apps/${scope}`, 'helm', ['lint', chart, ...values]));
    helm.push(gate(`apps/${scope}`, 'helm', ['template', name, chart, ...values], { discardStdout: true }));
  }
}

const shard = process.env.UNFOLD_TEST_SHARD ?? '';
if (!['', '1', '2'].includes(shard)) throw new Error('Expected Unfold test shard 1 or 2');
const unfoldTasks = shard === '2' ? ['test:suite'] : ['typecheck', 'test:suite', 'check', 'design:check', 'icons:check', 'license:check'];

const groups = [
  { name: 'unfold', inputs: ['apps/unfold', 'docs'], gates: unfoldTasks.map(unfold) },
  { name: 'docs', gates: [gate('.', 'uv', ['run', '--frozen', 'python', 'scripts/docs.py', '--check'])] },
  { name: 'site', inputs: ['apps/site', 'apps/unfold/public', 'apps/unfold/src', 'apps/unfold/changes', 'apps/unfold/examples', 'apps/unfold/scripts/record-replay.ts', 'apps/unfold/scripts/changelog.ts', 'apps/unfold/package.json'], gates: ['format:check', 'lint', 'typecheck', 'test', 'build'].map(site) },
  { name: 'integration', inputs: ['apps/unfold', 'scripts/fake-litellm.mjs'], gates: [gate('apps/unfold', process.execPath, ['scripts/unified-demo.ts', '--smoke'])] },
  { name: 'ahp-sdk', inputs: ['apps/unfold'], gates: ['ahp:e2e'].map(unfold) },
  { name: 'unfold-extension', inputs: ['apps/unfold'], gates: ['extension:build', 'extension:test', 'extension:package', 'extension:verify'].map(unfold) },
  {
    name: 'ploeg',
    inputs: ['apps/unfold/ploeg-release.json', 'apps/unfold/scripts/unified-demo', 'apps/unfold/ops/helm/unfold/Chart.yaml', 'apps/unfold/ops/helm/unfold/Chart.lock', 'scripts/ploeg-contract.py', 'scripts/ploeg-contract.test.py', 'scripts/ploeg-range', 'scripts/ploeg-range.mjs', 'apps/unfold/src/ploeg-expectations.json', 'apps/unfold/src/ploeg-features.json', 'apps/unfold/src/ploeg-features.ts'],
    gates: [
      gate('.', 'python3', ['scripts/ploeg-contract.py', 'check']),
      gate('.', 'python3', ['scripts/ploeg-contract.test.py']),
      gate('apps/unfold/scripts/unified-demo', 'go', ['build', '-o', devNull, 'github.com/ploeg-hq/ploeg/cmd/ploegd']),
      gate('scripts/ploeg-range', 'go', ['vet', '.']),
      gate('scripts/ploeg-range', 'go', ['test', '.']),
      gate('.', process.execPath, ['--test', 'scripts/ploeg-range/releases.test.mjs']),
      gate('.', process.execPath, ['scripts/ploeg-range.mjs']),
    ],
  },
  { name: 'site-film', inputs: ['apps/site', 'apps/unfold/public', 'apps/unfold/src', 'apps/unfold/examples', 'apps/unfold/package.json'], gates: [site('validate:film')] },
  {
    name: 'release',
    gates: [
      gate('.', 'python3', ['scripts/verify-import.py']),
      gate('.', 'uv', ['run', '--frozen', 'python', 'scripts/compatibility.py']),
      gate('.', 'uv', ['run', '--frozen', 'python', '-m', 'unittest', 'discover', '-s', 'scripts', '-p', 'test_release*.py']),
      gate('.', process.execPath, ['--test', 'scripts/fake-litellm.test.mjs', 'scripts/eval/eval.test.mjs', 'scripts/eval/together/together.test.mjs', 'scripts/verify-cache.test.mjs', 'scripts/verify-gate.test.mjs', 'scripts/ci-warnings.test.mjs', 'scripts/scheduled-ci.test.mjs', 'scripts/release-stamp.test.mjs', 'scripts/release-floors.test.cjs', 'scripts/dns-apply-guard.test.mjs']),
    ],
  },
  { name: 'openspec', inputs: ['openspec'], gates: [gate('.', 'openspec', ['validate', '--all', '--strict', '--no-interactive'])] },
  { name: 'helm', inputs: ['apps/unfold/ops/helm'], gates: helm },
  { name: 'brand', inputs: ['scripts/build-brand.mjs', 'docs/brand', 'apps/site/src/brand', 'apps/site/src/styles/brand.css', 'README.md', 'apps/unfold/public/core/brand.js', 'apps/unfold/public/favicon.svg', 'apps/unfold/public/index.html'], gates: [gate('.', process.execPath, ['scripts/build-brand.mjs', '--check'])] },
];

const allGroups = [...groups];
const groupList = name => (process.env[name] ?? '').split(',').map(entry => entry.trim()).filter(Boolean);
const only = groupList('UNFOLD_VERIFY_ONLY');
const except = groupList('UNFOLD_VERIFY_EXCEPT');
const unknown = [...only, ...except].filter(name => !groups.some(group => group.name === name));
if (unknown.length) throw new Error(`UNFOLD_VERIFY_ONLY and UNFOLD_VERIFY_EXCEPT name unknown gate groups: ${unknown.join(', ')}`);
for (let index = groups.length - 1; index >= 0; index--) {
  if ((only.length && !only.includes(groups[index].name)) || except.includes(groups[index].name)) groups.splice(index, 1);
}

const cpus = process.env.UNFOLD_VERIFY_CPUS;
const parallelism = cpus ? { GOMAXPROCS: cpus, GOFLAGS: `${process.env.GOFLAGS ?? ''} -p=${cpus}`.trim(), UNFOLD_TEST_CONCURRENCY: cpus } : {};
const locale = process.env.LC_ALL || process.env.LANG ? {} : { LC_ALL: 'C.UTF-8' };
const compileCache = process.env.NODE_COMPILE_CACHE ? {} : { NODE_COMPILE_CACHE: join(tmpdir(), 'unfold-node-compile-cache') };

const resultsDirectory = process.env.UNFOLD_VERIFY_RESULTS ?? (process.env.CI ? undefined : '~/.cache/unfold-verify');
const reuseResults = (process.env.UNFOLD_VERIFY_REUSE ?? (process.env.UNFOLD_VERIFY_RESULTS ? 'false' : 'true')) === 'true';
const results = resultsDirectory ? resultCache(resultsDirectory, { reuse: reuseResults }) : undefined;
const toolVersions = scope => Object.fromEntries(Object.entries(JSON.parse(execFileSync('mise', ['-C', scope, 'ls', '--current', '--json'], { cwd: root, encoding: 'utf8' }))).map(([tool, installs]) => [tool, installs.map(install => install.version)]));
const shared = results && {
  paths: ['mise.toml', 'apps/unfold/mise.toml', 'apps/site/mise.toml', 'scripts/verify.mjs', 'scripts/verify-cache.mjs'],
  tools: Object.fromEntries(['.', 'apps/unfold', 'apps/site'].map(scope => [scope, toolVersions(scope)])),
  env: { UNFOLD_TEST_SHARD: shard, GOFLAGS: process.env.GOFLAGS ?? '', UNFOLD_TEST_TIMEOUT_SCALE: process.env.UNFOLD_TEST_TIMEOUT_SCALE ?? '' },
};
if (shared) {
  if (process.env.CI) {
    const files = changedFiles(root, process.env.UNFOLD_VERIFY_BASE);
    console.log('Predicted affected groups:', affectedGroups(allGroups, files, shared.paths).join(', ') || 'none');
    shared.env.tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { cwd: root, encoding: 'utf8' }).trim();
    shared.env.image = process.env.ImageVersion;
    shared.env.cpus = cpus;
  }
  for (const group of groups) group.key = groupKey(root, group, shared);
}

const running = new Set();
let failed = false;

function execute(step, cached) {
  step.label = `${step.command === process.execPath ? 'node' : step.command} ${step.args.join(' ')}`;
  if (failed) {
    step.status = 'skipped';
    return Promise.resolve();
  }
  if (cached) {
    step.status = 'cached';
    step.seconds = 0;
    return Promise.resolve();
  }
  const started = performance.now();
  const gate = runGate('mise', ['exec', '--', step.command, ...step.args], {
    cwd: resolve(root, step.scope),
    env: { ...process.env, ...locale, ...compileCache, ...parallelism, ...step.env },
    keepStdout: !step.discardStdout,
    captureStdout: step.emptyStdout,
  });
  step.gate = gate;
  running.add(gate);
  return gate.done.then(({ status, error, output, stdout, orphaned }) => {
    running.delete(gate);
    step.seconds = (performance.now() - started) / 1000;
    step.output = output;
    if (step.emptyStdout && stdout.trim()) step.output += `${step.label} reported files that need formatting\n`;
    if (step.status !== 'cancelled') step.status = status === 0 && !error && !orphaned && !(step.emptyStdout && stdout.trim()) ? 'passed' : 'failed';
    if (step.status === 'failed' && !failed) cancel();
  });
}

function cancel() {
  failed = true;
  for (const group of groups) for (const step of group.gates) {
    if (step.gate && running.has(step.gate)) {
      step.status = 'cancelled';
      step.gate.stop();
    }
  }
}

async function runGroup(group) {
  const started = performance.now();
  const cached = group.key && results.passed(group.key);
  for (const step of group.gates) await execute(step, cached);
  if (group.key && group.gates.every(step => step.status === 'passed')) results.record(group.key, group.name);
  group.seconds = (performance.now() - started) / 1000;
}

function report(group) {
  const lines = [`=== ${group.name} (${group.seconds.toFixed(1)}s)`];
  for (const step of group.gates) {
    const time = step.seconds === undefined ? '' : ` (${step.seconds.toFixed(1)}s)`;
    lines.push(`--- ${step.status.toUpperCase()} ${step.scope}: ${step.label}${time}`);
    if (step.output && step.status !== 'cancelled') lines.push(step.output.replace(/\n?$/, ''));
  }
  return `${lines.join('\n')}\n`;
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  cancel();
  process.exitCode = 130;
});

const slots = Math.max(1, Math.min(groups.length, Number.parseInt(process.env.UNFOLD_VERIFY_GROUPS ?? '', 10) || groups.length));
let free = slots;
const queued = [];
const acquire = () => free > 0 ? (free--, Promise.resolve()) : new Promise(resolve => queued.push(resolve));
const release = () => { const next = queued.shift(); if (next) next(); else free++; };
const started = performance.now();
const finished = groups.map(async group => { await acquire(); try { await runGroup(group); } finally { release(); } });
for (const [index, group] of groups.entries()) {
  await finished[index];
  process.stdout.write(report(group));
}
const total = ((performance.now() - started) / 1000).toFixed(1);
const failures = groups.flatMap(group => group.gates.filter(step => step.status === 'failed').map(step => `${group.name}: ${step.scope}: ${step.label}`));
console.log(`\n=== Summary (${total}s wall)`);
for (const group of groups) {
  const counts = {};
  for (const step of group.gates) counts[step.status] = (counts[step.status] || 0) + 1;
  console.log(`${group.name.padEnd(16)} ${group.seconds.toFixed(1).padStart(6)}s  ${Object.entries(counts).map(([status, count]) => `${count} ${status}`).join(', ')}`);
}
if (failures.length) {
  console.log(`\nFailed gates:\n${failures.map(line => `  ${line}`).join('\n')}`);
  process.exitCode = 1;
} else if (!process.exitCode) console.log('\nAll gates passed.');
