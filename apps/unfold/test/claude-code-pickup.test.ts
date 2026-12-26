import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { cloneUrl, mine } from '../extensions/claude-code/scripts/unfold-pickup.mjs';

const script = fileURLToPath(new URL('../extensions/claude-code/scripts/unfold-pickup.mjs', import.meta.url));
const run = promisify(execFile);
const target = { forge: 'gitlab', owner: 'example/platform', repo: 'order-service' };
const waitsFor = (id: string, runId: string, actsFor: string | null) => ({ id, target, waitingForClient: { reason: 'start_from_claude_code', actsFor, runId } });

test('only Runs that act for the person and were not tried are picked up, the oldest first', () => {
  const items = [waitsFor('3', '30', 'op'), waitsFor('1', '9', 'op'), waitsFor('2', '8', 'colleague'), waitsFor('4', '7', null), { id: '5', target, waitingForClient: null }, waitsFor('6', '6', 'op')];
  assert.deepEqual(mine(items, 'op', ['6']).map((item: { id: string }) => item.id), ['1', '3']);
  assert.deepEqual(mine(items, undefined, []), []);
});

test('a clone address stays on the configured forge', () => {
  assert.equal(cloneUrl('https://gitlab.example.org/', target), 'https://gitlab.example.org/example/platform/order-service.git');
  assert.throws(() => cloneUrl('http://gitlab.example.org', target), /https/);
  assert.throws(() => cloneUrl('https://a:b@gitlab.example.org', target), /user name/);
  assert.throws(() => cloneUrl('https://gitlab.example.org', { owner: '../..', repo: 'x' }), /cannot clone/);
  assert.throws(() => cloneUrl('https://gitlab.example.org', { owner: '--upload-pack=x', repo: 'x' }), /cannot clone/);
});

async function unfold(items: unknown[]) {
  const calls: string[] = [];
  const server = createServer((req, res) => {
    req.resume();
    const url = new URL(req.url!, 'http://unfold');
    calls.push(`${req.method} ${url.pathname}`);
    const send = (data: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    if (url.pathname === '/api/bootstrap') return send({ user: { id: 'op' } });
    if (url.pathname === '/api/ploeg') return send({ teams: [{ id: 'claude' }] });
    if (url.pathname === '/api/ploeg/work-items') {
      assert.equal(url.searchParams.get('state'), 'needs_human');
      return url.searchParams.get('cursor') === '0' ? send({ items: items.slice(0, 1), nextCursor: '1' }) : send({ items: items.slice(1), nextCursor: null });
    }
    if (url.pathname === '/api/ploeg/work-items/184') return send({ item: waitsFor('184', '9001', 'op') });
    if (url.pathname === '/api/ploeg/work-items/184/claim') return send({ run: { id: '9001', role: 'implementer', round: 1 }, dispatch: { environmentId: 'ccpool_team', ref: 'main', branch: 'claude/x', prompt: 'Do the work.' }, deadline: '2026-10-24T11:00:00Z' });
    if (url.pathname === '/api/ploeg/work-items/184/claude-session') return send({ recorded: true });
    res.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert(address && typeof address !== 'string');
  return { url: `http://127.0.0.1:${address.port}`, calls, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}

async function machine(dispatch: string) {
  const dir = await mkdtemp(join(tmpdir(), 'unfold-pickup-test-'));
  const forge = join(dir, 'forge/example/platform');
  await mkdir(forge, { recursive: true });
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...args]);
  git('init', '-q', '-b', 'main', join(dir, 'source'));
  git('-C', join(dir, 'source'), 'commit', '-q', '--allow-empty', '-m', 'first');
  git('clone', '-q', '--bare', join(dir, 'source'), join(forge, 'order-service.git'));
  const claude = join(dir, 'claude.mjs');
  await writeFile(claude, `#!/usr/bin/env node\nimport { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(join(dir, 'dispatches'))}, 'x');\nprocess.stdout.write(${JSON.stringify(dispatch)});\n`);
  await chmod(claude, 0o755);
  const env = { ...process.env, UNFOLD_TOKEN: 'vle_test', UNFOLD_CLAUDE_BIN: claude, CLAUDE_PLUGIN_DATA: join(dir, 'data'), UNFOLD_PICKUP_GIT_URL: 'https://gitlab.example.org', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.file://${join(dir, 'forge')}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://gitlab.example.org/' };
  return { dir, env, dispatches: async () => (await readFile(join(dir, 'dispatches'), 'utf8').catch(() => '')).length };
}

test('a waiting Run starts by itself, once, and a colleague’s Run is left alone', async t => {
  const server = await unfold([waitsFor('183', '9000', 'colleague'), waitsFor('184', '9001', 'op')]);
  const { dir, env, dispatches } = await machine('{"ok":true,"session_id":"session_01abcdef"}\n');
  t.after(async () => { await server.close(); await rm(dir, { recursive: true, force: true }); });
  const pass = () => run(process.execPath, [script, '--once'], { env: { ...env, UNFOLD_URL: server.url } });
  assert.match((await pass()).stdout, /Started: session session_01abcdef runs Work Item 184/);
  assert.deepEqual(server.calls.filter(call => call.startsWith('POST')), ['POST /api/ploeg/work-items/184/claim', 'POST /api/ploeg/work-items/184/claude-session']);
  assert.equal((await pass()).stdout, '');
  assert.equal(await dispatches(), 1);
});

test('a refused dispatch is said once and not repeated', async t => {
  const server = await unfold([waitsFor('184', '9001', 'op')]);
  const { dir, env, dispatches } = await machine('{"ok":false,"error":"no seat"}');
  t.after(async () => { await server.close(); await rm(dir, { recursive: true, force: true }); });
  const pass = () => run(process.execPath, [script, '--once'], { env: { ...env, UNFOLD_URL: server.url } });
  assert.match((await pass()).stdout, /Work Item 184 did not start:.*\n?.*no seat/s);
  assert.equal((await pass()).stdout, '');
  assert.equal(await dispatches(), 1);
});
