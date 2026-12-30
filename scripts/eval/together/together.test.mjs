import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startGateway, tokensIn } from './gateway.mjs';
import { judge } from './judge.mjs';
import { startScriptedModel } from './scripted-model.mjs';
import { scriptedDelivery } from './scripted-plan.mjs';

function scratch(t) {
  const directory = mkdtempSync(join(tmpdir(), 'unfold-together-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

const freePort = () => new Promise(done => { const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => done(port)); }); });

test('tokens are read from a streamed Anthropic answer and from an OpenAI answer', () => {
  assert.deepEqual(tokensIn('data: {"usage":{"input_tokens":10,"cache_read_input_tokens":90,"output_tokens":1}}\n\ndata: {"usage":{"output_tokens":25}}'), { input: 100, cached: 90, output: 25 });
  assert.deepEqual(tokensIn('{"usage":{"prompt_tokens":120,"completion_tokens":7,"prompt_tokens_details":{"cached_tokens":64}}}'), { input: 120, cached: 64, output: 7 });
});

test('the gateway mints a key, passes calls on to the one model and refuses a blocked key', async t => {
  const directory = scratch(t);
  const [port, modelPort] = [await freePort(), await freePort()];
  const model = await startScriptedModel({ port: modelPort, log: join(directory, 'model.jsonl'), plan: () => 'echo hello' });
  const gateway = await startGateway({ port, masterKey: 'sk-master', log: join(directory, 'calls.jsonl'), upstream: { url: `http://127.0.0.1:${modelPort}/v1`, key: 'none', model: 'real-name' } });
  t.after(() => Promise.all([gateway.close(), model.close()]));
  const ask = (path, key, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}` }, body: body && JSON.stringify(body) });

  assert.equal((await ask('/key/generate', 'sk-wrong', { key_alias: 'run-1' })).status, 401);
  const { key, token } = await (await ask('/key/generate', 'sk-master', { key_alias: 'run-1', max_budget: 1 })).json();
  const answer = await (await ask('/v1/messages', key, { model: 'trial', stream: true, tools: [{ name: 'Bash' }], messages: [{ role: 'user', content: 'Say hello' }] })).text();
  assert.match(answer, /echo hello/);
  assert.match(answer, /"model":"real-name"/);
  assert.deepEqual(gateway.calls.map(({ alias, status, output }) => ({ alias, status, output })), [{ alias: 'run-1', status: 200, output: 20 }]);
  assert.ok((await (await ask(`/key/info?key=${token}`, 'sk-master')).json()).info.spend > 0);
  assert.equal((await (await ask(`/spend/logs?api_key=${token}`, 'sk-master')).json()).length, 1);

  await ask('/key/block', 'sk-master', { key: token });
  assert.equal((await ask('/v1/messages', key, { messages: [] })).status, 401);
  const log = readFileSync(join(directory, 'calls.jsonl'), 'utf8');
  assert.ok(!log.includes(key) && !log.includes(token));
});

function forge(directory, deliveries) {
  const bare = join(directory, 'shop.git');
  const work = join(directory, 'work');
  cpSync(join(import.meta.dirname, 'shop'), work, { recursive: true });
  const run = (command, ...args) => execFileSync(command, args, { cwd: work, stdio: 'pipe', env: { PATH: process.env.PATH, HOME: directory, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_CONFIG_NOSYSTEM: '1' } });
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  run('git', 'init', '-qb', 'main');
  run('git', 'add', '.');
  run('git', 'commit', '-qm', 'chore: start');
  run('git', 'push', '-q', bare, 'main');
  deliveries.forEach(({ task, place, format }, index) => {
    run('git', 'checkout', '-q', '-B', task, 'main');
    run('bash', '-c', scriptedDelivery(task, place, format));
    run('git', 'add', '.');
    run('git', 'commit', '-qm', `feat: ${task}`);
    run('git', 'push', '-q', bare, `HEAD:refs/pull/${index + 1}/head`);
  });
  return bare;
}

test('the judge counts a conflict, keeps both sides and tries the commands together', t => {
  const directory = scratch(t);
  const url = forge(directory, [{ task: 'order', place: 'after' }, { task: 'total', place: 'after', format: 'lines' }, { task: 'packing', place: 'before', format: 'lines' }]);
  const verdict = judge({ url, directory, deliveries: [{ task: 'order', number: 1 }, { task: 'total', number: 2 }, { task: 'packing', number: 3 }] });
  assert.deepEqual(verdict.merges.map(({ task, clean, conflicts }) => ({ task, clean, conflicts })), [{ task: 'order', clean: true, conflicts: [] }, { task: 'total', clean: false, conflicts: ['shop.js'] }, { task: 'packing', clean: true, conflicts: [] }]);
  assert.equal(verdict.together, 8);
  assert.equal(verdict.testsPass, true);
});

test('two formats for the same orders do not work together, and a command nobody delivered never holds', t => {
  const directory = scratch(t);
  const url = forge(directory, [{ task: 'order', place: 'after' }, { task: 'total', place: 'before', format: 'list' }]);
  const verdict = judge({ url, directory, deliveries: [{ task: 'order', number: 1 }, { task: 'total', number: 2 }, { task: 'packing' }] });
  assert.ok(verdict.merges.slice(0, 2).every(merge => merge.clean));
  assert.deepEqual(verdict.checks.filter(check => check.holds).map(check => check.name), ['order', 'a second order', 'order refuses', 'total refuses']);
  assert.match(readFileSync(join(directory, 'order.patch'), 'utf8'), /commands\/order\.js/);
});
