import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.ts';
import { testTimeout } from './timeframes.ts';
import { login, request } from './api-support.ts';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));

test('the supplied live examples configure Ploeg', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'unfold-live-example-'));
  const settings: Record<string, string> = { UNFOLD_DATA_DIR: dataDir, ...Object.fromEntries(['FORGEJO', 'GITHUB', 'GITLAB', 'CLICKUP', 'VIKUNJA', 'JIRA'].map(provider => [`UNFOLD_TASK_${provider}_TOKEN`, 'example-task-token'])) };
  const previous = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  Object.assign(process.env, settings);
  t.after(async () => {
    for (const [name, value] of Object.entries(previous)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await rm(dataDir, { recursive: true, force: true });
  });
  for (const file of ['config/live.example.json', 'config/task-sources.example.json']) {
    const config = loadConfig(['--config', join(repositoryRoot, file)]);
    assert.equal(config.mode, 'live', file);
    assert(config.ploeg?.tokenEnv, file);
  }
});

test('a live Unfold starts without a Ploeg, says so on every screen that needs one, and keeps its own data readable', { timeout: testTimeout(60_000) }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-without-ploeg-'));
  const file = join(directory, 'config.json');
  await writeFile(file, JSON.stringify({ mode: 'live', dataDir: join(directory, 'data'), repositories: [{ id: 'app', name: 'App', description: '', url: 'https://forge.example/app.git', baseBranch: 'main' }] }));
  const env: NodeJS.ProcessEnv = { ...process.env, UNFOLD_ADMIN_PASSWORD: 'a-long-enough-password', UNFOLD_PORT: '0' };
  for (const name of Object.keys(env)) if (name.startsWith('UNFOLD_') && !['UNFOLD_ADMIN_PASSWORD', 'UNFOLD_PORT'].includes(name)) delete env[name];
  const child = spawn(process.execPath, ['src/main.ts', '--config', file], { cwd: repositoryRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => { if (child.exitCode === null) { child.kill('SIGTERM'); await new Promise(done => child.once('exit', done)); } await rm(directory, { recursive: true, force: true }); });
  let output = '';
  const ready = new Promise<string>((resolve, reject) => {
    const read = (chunk: Buffer) => { output += chunk; const [, url] = /"event":"server\.ready".*?"url":"([^"]+)"/.exec(output) ?? []; if (url) resolve(url); };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.once('exit', code => reject(new Error(`exited with ${code}: ${output}`)));
  });
  const url = await ready;
  const { cookie } = await login(url, 'admin', 'a-long-enough-password');
  for (const path of ['/api/ploeg/teams', '/api/ploeg/now', '/api/ploeg/runs?window=7d', '/api/ploeg/events', '/api/ploeg/work-items/42']) {
    const refused = await request(url, path, { cookie });
    assert.deepEqual([path, refused.status, refused.body.error.code], [path, 503, 'ploeg_unconfigured']);
  }
  const status = await request(url, '/api/status', { cookie });
  assert.deepEqual([status.status, status.body.checks.find((check: { id: string }) => check.id === 'ploeg').state, status.body.ploegContract], [200, 'not_used', undefined]);
  assert.equal((await request(url, '/api/client-projects', { cookie })).status, 200);
  assert.doesNotMatch(output, /"level":"error"/, 'nothing in the background fails for want of a Ploeg');
});
