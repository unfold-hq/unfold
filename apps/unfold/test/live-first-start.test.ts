import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { login, repositoryRoot, request } from './api-support.ts';
import { testTimeout } from './timeframes.ts';

test('a live installation without a configured repository starts, and its first Admin lands on the onboarding checklist', { timeout: testTimeout(30_000) }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-first-start-'));
  const file = join(directory, 'config.json');
  await writeFile(file, JSON.stringify({
    mode: 'live', dataDir: join(directory, 'data'), repositories: [],
    models: [{ id: 'coding', name: 'Coding', providerId: 'gateway', modelId: 'coding' }],
    runtime: { kind: 'opencode', backend: 'local', timeoutMs: 60000 },
    litellm: { baseUrl: 'http://127.0.0.1:9/v1' }, ploeg: { url: 'http://127.0.0.1:9', tokenEnv: 'PLOEG_OPERATOR_UNFOLD_TOKEN' }, execution: { team: 'delivery' },
  }));
  const kept = Object.entries(process.env).filter(([name]) => !name.startsWith('UNFOLD_'));
  const env = { ...Object.fromEntries(kept), UNFOLD_ADMIN_PASSWORD: 'test-admin-password-314159', UNFOLD_HOST: '127.0.0.1', UNFOLD_PORT: '0', PLOEG_OPERATOR_UNFOLD_TOKEN: 'operator-token' };
  const child = spawn(process.execPath, ['src/main.ts', '--config', file], { cwd: repositoryRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => {
    if (child.exitCode === null) { const exited = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGKILL'); await exited; }
    await rm(directory, { recursive: true, force: true });
  });
  let output = '';
  const url = await new Promise<string>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk;
      const ready = output.split('\n').filter(line => line.includes('"server.ready"')).at(0);
      if (ready) resolve((JSON.parse(ready) as { url: string }).url);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', code => reject(new Error(`the server exited with ${code}: ${output}`)));
  });
  const { cookie } = await login(url);
  const bootstrap = await request(url, '/api/bootstrap', { cookie });
  assert.deepEqual(bootstrap.body.repositories, []);
  assert.deepEqual(bootstrap.body.onboarding, { land: true });
});
