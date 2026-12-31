import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { sandboxes } from '../extensions/claude-code/scripts/computer-sandbox.mjs';
import { mine } from '../extensions/claude-code/scripts/unfold-pickup.mjs';
import { parsed, runStep, toStart, watchOnce } from '../extensions/claude-code/scripts/unfold-work.mjs';
import { computerOrder, fakeDocker, ticket } from './docker-support.ts';

const plugin = fileURLToPath(new URL('../extensions/claude-code/', import.meta.url));
const script = join(plugin, 'scripts/unfold-work.mjs');
const run = promisify(execFile);
const token = 'vle_testtokentesttokentest';
const url = 'https://unfold.example.org';

test('the command reads a step and a Work Item, and refuses what it does not know', () => {
  assert.deepEqual(parsed(['https://unfold.example.org/#work/184']), { step: 'run', id: '184', once: false });
  assert.deepEqual(parsed(['stop', '#184']), { step: 'stop', id: '184', once: false });
  assert.deepEqual(parsed(['watch', '--once']), { step: 'watch', id: '', once: true });
  assert.equal(parsed(['list']).step, 'list');
  for (const typed of [[], ['184; rm -rf /'], ['184', '--force'], ['184', '--once'], ['cluster'], ['184', '--app', 'orca']]) assert.throws(() => parsed(typed), { code: 'usage', exit: 2 });
});

test('the plugin ships /unfold:work, which runs only the work script', async () => {
  const command = await readFile(join(plugin, 'commands/work.md'), 'utf8');
  assert.match(command, /^---\ndescription: .+\nargument-hint: .+\nallowed-tools: Bash\(node:\*\)\n---\n/);
  assert.match(command, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/unfold-work\.mjs" \$ARGUMENTS/);
});

const waits = (id: string, runId: string, fields = {}) => ({ id, waitingForClient: { harness: 'openhands', runsOn: 'own-computer', actsFor: 'op', handedBy: null, runId, ...fields } });

test('only the steps a person chose themselves start by themselves, the oldest first, and the pick-up for Claude Code leaves them alone', () => {
  const items = [waits('3', '30'), waits('1', '9'), waits('2', '8', { actsFor: 'sam' }), waits('4', '7', { handedBy: 'sam' }), waits('5', '6', { harness: 'claude-code', runsOn: undefined }), waits('6', '5'), { id: '7', waitingForClient: null }].map(item => ({ ...item, target: { owner: 'example', repo: 'order-service' } }));
  assert.deepEqual(toStart(items, 'op', ['5']).map(({ id }: { id: string }) => id), ['1', '3']);
  assert.deepEqual(toStart(items, undefined, []), []);
  assert.deepEqual(mine(items, 'op', []).map(({ id }: { id: string }) => id), ['5']);
});

function unfoldWith(items: object[]) {
  const asked: string[] = [], state = { refuse: null as Error | null };
  const api = async (path: string, body?: unknown) => {
    if (body !== undefined) { asked.push(path); if (state.refuse) throw state.refuse; return computerOrder(String(asked.length).repeat(32)); }
    if (path === '/api/bootstrap') return { user: { id: 'op' } };
    return path === '/api/ploeg' ? { teams: [{ id: 'delivery' }] } : { items, nextCursor: null };
  };
  const kept: string[] = [];
  return { api, asked, state, tried: { read: () => [...kept], add: (runId: string) => { kept.push(runId); } } };
}

test('a step starts in closed containers, somebody waits to take them away, and nobody reads the ticket', async () => {
  const engine = fakeDocker(), { api, asked } = unfoldWith([]), said: string[] = [], tended: { session: string; worker: string }[] = [];
  const answer = await runStep({ id: '184', url, api, docker: engine.docker, said: (text: string) => { said.push(text); }, tended: (box: any) => { tended.push(box); } });
  assert.equal(answer, 'The agent of the implementer step works on this computer, in closed containers. Follow it and leave it notes on its page: https://unfold.example.org/#work/184');
  assert.deepEqual(asked, ['/api/ploeg/work-items/184/computer-run']);
  assert.deepEqual(tended.map(({ session, worker }) => [session, worker]), [['1'.repeat(32), 'unfold-184-111111111111-worker']]);
  assert.ok(![...said, answer].join().includes(ticket));
  assert.deepEqual(await sandboxes(engine.docker), [{ session: '1'.repeat(32), workItemId: '184', server: url, worker: 'unfold-184-111111111111-worker', running: true }]);
});

test('watching starts one step at a time, tries what can pass again, and leaves a refusal to the person', async () => {
  const engine = fakeDocker(), { api, asked, state, tried } = unfoldWith([waits('184', '9'), waits('185', '10')]);
  const look = () => watchOnce({ api, url, tried, docker: engine.docker, tended: () => {} });
  engine.state.running = false;
  await assert.rejects(look(), { code: 'docker_off' });
  engine.state.running = true;
  state.refuse = Object.assign(new Error('This Team runs as many agents as it may.'), { code: 'team_full' });
  assert.deepEqual([await look(), tried.read()], [['Work Item 184 did not start: This Team runs as many agents as it may.'], []]);
  state.refuse = Object.assign(new Error('This step cannot run on your computer.'), { code: 'own_computer_not_offered' });
  assert.deepEqual([(await look()).length, tried.read()], [1, ['9']]);
  state.refuse = null;
  assert.match((await look())[0]!, /^Work Item 185: The agent of the implementer step works/);
  assert.deepEqual([await look(), tried.read(), asked.length], [[], ['9', '10'], 3]);
});

/** The command as a person runs it, against a stand-in for Unfold and a `docker` that answers with `docker`. */
async function lab(t: TestContext, docker: string) {
  const dir = await mkdtemp(join(tmpdir(), 'unfold-work-')), calls: string[] = [];
  const server = createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) return void res.writeHead(401, { 'content-type': 'application/json' }).end('{}');
    calls.push(`${req.method} ${req.url}`);
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"runId":"9"}');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert(address && typeof address !== 'string');
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); await rm(dir, { recursive: true, force: true }); });
  const program = join(dir, 'docker'), base = `http://127.0.0.1:${address.port}`;
  await writeFile(program, `#!${process.execPath}\nconst args = process.argv.slice(2), base = ${JSON.stringify(base)};\nrequire('node:fs').appendFileSync(${JSON.stringify(join(dir, 'docker.log'))}, args.join(' ') + '\\n');\n${docker}\n`);
  await chmod(program, 0o755);
  const env = { ...process.env, UNFOLD_URL: base, UNFOLD_TOKEN: token, CLAUDE_PLUGIN_DATA: join(dir, 'data'), UNFOLD_DOCKER_BIN: program };
  const work = (...args: string[]) => run(process.execPath, [script, ...args], { cwd: dir, env }).then(({ stdout }) => ({ stdout, code: 0 }), (error: { stdout: string; code: number }) => ({ stdout: error.stdout, code: error.code }));
  return { work, calls, base, docker: async () => (await readFile(join(dir, 'docker.log'), 'utf8').catch(() => '')).trim().split('\n').filter(Boolean) };
}

test('/unfold:work asks Unfold for nothing while Docker is off, and says what to do', async t => {
  const { work, calls } = await lab(t, "process.stderr.write('Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\\n'); process.exit(1);");
  assert.deepEqual(await work('184'), { stdout: 'Docker is not running. Start Docker, then try again.\n', code: 1 });
  assert.deepEqual(calls, []);
});

test('a person sees what runs here, stops it, and gives a step to the cluster', async t => {
  const labels = "['dev.unfoldhq.computer-run=ab12', 'dev.unfoldhq.work-item=184', 'dev.unfoldhq.server=' + base, 'dev.unfoldhq.part=worker'].join(',')";
  const { work, calls, base, docker } = await lab(t, `if (args[0] === 'ps') process.stdout.write(args.includes('--quiet') ? 'c1\\n' : JSON.stringify({ Names: 'unfold-184-worker', State: 'running', Labels: ${labels} }) + '\\n');`);
  assert.deepEqual(await work('list'), { stdout: `Work Item 184: ${base}/#work/184\n`, code: 0 });
  assert.deepEqual(await work('stop', '185'), { stdout: 'No agent works on Work Item 185 on this computer.\n', code: 1 });
  assert.match((await work('stop', '184')).stdout, /^The agent of Work Item 184 is stopped and its containers are gone\./);
  assert.ok((await docker()).includes('stop --time 90 unfold-184-worker') && (await docker()).includes('rm --force --volumes c1'));
  assert.deepEqual(calls, []);
  assert.deepEqual(await work('cluster', '184'), { stdout: 'The cluster runs this step of Work Item 184.\n', code: 0 });
  assert.deepEqual(calls, ['POST /api/ploeg/work-items/184/computer-run/to-cluster']);
});
