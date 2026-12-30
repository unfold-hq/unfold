import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, managedExecutionGuide, requirePloeg } from '../src/config.ts';
import { testTimeout } from './timeframes.ts';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const ploeg = { url: 'https://ploeg.example', tokenEnv: 'PLOEG_OPERATOR_UNFOLD_TOKEN' };

test('live mode without Ploeg is refused and the error names what to configure', () => {
  assert.throws(() => requirePloeg({ mode: 'live' }), (error: Error) => {
    assert.match(error.message, /Live mode needs Ploeg/);
    assert.match(error.message, /Configure ploeg\.url and ploeg\.tokenEnv /);
    assert(error.message.includes(managedExecutionGuide));
    return true;
  });
  assert.throws(() => requirePloeg({ mode: 'live', ploeg: { url: ploeg.url } }), /Configure ploeg\.tokenEnv /);
});

test('live mode with Ploeg starts, and demo mode never needs Ploeg', () => {
  assert.doesNotThrow(() => requirePloeg({ mode: 'live', ploeg }));
  assert.doesNotThrow(() => requirePloeg({ mode: 'demo' }));
  assert.doesNotThrow(() => requirePloeg({ mode: 'demo', ploeg: { url: ploeg.url, demo: true } }));
});

test('the supplied live examples configure Ploeg', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'unfold-live-example-'));
  const settings: Record<string, string> = { UNFOLD_DATA_DIR: dataDir, ...Object.fromEntries(['FORGEJO', 'GITHUB', 'GITLAB', 'CLICKUP', 'VIKUNJA', 'JIRA'].map(provider => [`UNFOLD_TASK_${provider}_TOKEN`, 'example-task-token'])) };
  const previous = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  Object.assign(process.env, settings);
  t.after(async () => {
    for (const [name, value] of Object.entries(previous)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await rm(dataDir, { recursive: true, force: true });
  });
  for (const file of ['config/live.example.json', 'ops/local/config.live.example.json', 'config/unified.example.json', 'config/task-sources.example.json']) {
    const config = loadConfig(['--config', join(repositoryRoot, file)]);
    assert.equal(config.mode, 'live', file);
    assert.doesNotThrow(() => requirePloeg(config), file);
  }
});

test('the server process refuses to start live without Ploeg before it opens a store', { timeout: testTimeout(30_000) }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-live-refusal-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const dataDir = join(directory, 'data');
  const file = join(directory, 'config.json');
  await writeFile(file, JSON.stringify({
    mode: 'live', dataDir,
    repositories: [{ id: 'app', name: 'App', description: '', url: 'https://forge.example/app.git', baseBranch: 'main' }],
  }));
  const env: NodeJS.ProcessEnv = { ...process.env, UNFOLD_ADMIN_PASSWORD: 'a-long-enough-password', UNFOLD_PORT: '0' };
  for (const name of Object.keys(env)) if (name.startsWith('UNFOLD_') && !['UNFOLD_ADMIN_PASSWORD', 'UNFOLD_PORT'].includes(name)) delete env[name];
  const child = spawn(process.execPath, ['src/main.ts', '--config', file], { cwd: repositoryRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const code = await new Promise<number | null>(resolve => child.once('exit', resolve));
  assert.equal(code, 1, output);
  assert.match(output, /"event":"startup.failed"/);
  assert.match(output, /Live mode needs Ploeg/);
  assert.doesNotMatch(output, /server\.ready/);
  assert.deepEqual(await readdir(dataDir), []);
});
