import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/start-check.ts', import.meta.url));
const operatorToken = 'a-ploeg-consumer-token-of-some-length';

async function startCheck(change: (settings: Record<string, any>) => void = () => {}, environment: Record<string, string> = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-start-check-'));
  const calls: string[] = [];
  const outside = createServer((req, res) => { calls.push(String(req.url)); res.end('{}'); });
  await new Promise<void>(resolve => outside.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
  const settings = { mode: 'live', ploeg: { url: origin, tokenEnv: 'PLOEG_OPERATOR_TOKEN' }, execution: { team: 'delivery' }, litellm: { baseUrl: origin }, flags: { providers: [{ kind: 'ofrep', url: origin }] } };
  change(settings);
  try {
    await writeFile(join(directory, 'config.json'), JSON.stringify(settings));
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', script], { env: { PATH: process.env.PATH, UNFOLD_CONFIG: join(directory, 'config.json'), UNFOLD_DATA_DIR: join(directory, 'data'), UNFOLD_ERROR_OTLP_URL: `${origin}/v1/logs`, PLOEG_OPERATOR_TOKEN: operatorToken, ...environment } });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const status = await new Promise<number | null>(resolve => child.on('close', resolve));
    return { status, line: JSON.parse(output.trim().split('\n').at(-1)!) as Record<string, any>, output, calls };
  } finally {
    outside.close();
    await rm(directory, { recursive: true, force: true });
  }
}
const namesASecret = (settings: Record<string, any>) => { settings.links = { clickup: { clientSecretEnv: 'CLICKUP_SECRET' } }; };

test('settings this version starts with pass, without a call to anything they name', async () => {
  const { status, line, calls } = await startCheck();
  assert.equal(status, 0, line.message);
  assert.equal(line.event, 'start_check.started');
  assert.ok(line.bootMs > 0);
  assert.deepEqual(calls, []);
});

test('settings this version refuses fail with the reason the server gives, and no credential', async () => {
  const { status, line, output } = await startCheck(namesASecret);
  assert.equal(status, 1);
  assert.equal(line.event, 'start_check.refused');
  assert.match(line.message, /links\.clickup\.clientSecretEnv names CLICKUP_SECRET, which is not set to a valid secret\. The upgrade stops here and the running version keeps working\.$/);
  assert.ok(!output.includes(operatorToken));
});

test('a store key that is not a key fails', async () => {
  const { status, line } = await startCheck(undefined, { UNFOLD_STORE_KEY: 'too-short' });
  assert.equal(status, 1);
  assert.match(line.message, /UNFOLD_STORE_KEY must be 32 bytes/);
});

test('a failure while the upgrade still has to create a Secret does not stop the upgrade, and names the variable', async () => {
  const { status, line } = await startCheck(namesASecret, { UNFOLD_START_CHECK_LIMITS: '{"awaited":["CLICKUP_SECRET","PLOEG_OPERATOR_TOKEN"],"unmounted":["/data"]}' });
  assert.equal(status, 0);
  assert.equal(line.event, 'start_check.undecided');
  assert.deepEqual(line.awaited, ['CLICKUP_SECRET']);
});

test('a failure over a folder on the data volume does not stop the upgrade, because the check never mounts it', async () => {
  const themes = (settings: Record<string, any>) => { settings.cardThemes = { directory: '/data/no-such-themes' }; };
  const { status, line } = await startCheck(themes, { UNFOLD_START_CHECK_LIMITS: '{"awaited":[],"unmounted":["/data"]}' });
  assert.equal(status, 0);
  assert.equal(line.event, 'start_check.undecided');
  assert.match(line.message, /That may be because only the workbench mounts \/data\. The upgrade goes on\.$/);
  assert.equal((await startCheck(themes)).status, 1);
});

test('a failure with every awaited Secret present stops the upgrade', async () => {
  const { status, line } = await startCheck(settings => { settings.execution = {}; }, { UNFOLD_START_CHECK_LIMITS: '{"awaited":["PLOEG_OPERATOR_TOKEN"],"unmounted":["/data"]}' });
  assert.equal(status, 1);
  assert.equal(line.event, 'start_check.refused');
});
