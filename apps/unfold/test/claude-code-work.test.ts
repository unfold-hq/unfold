import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { mentionsIn } from '../extensions/claude-code/scripts/mentions.mjs';
import { mine } from '../extensions/claude-code/scripts/unfold-pickup.mjs';
import { agentTask, chosenApp, parsed, toStart } from '../extensions/claude-code/scripts/unfold-work.mjs';
import { orcaCommand, workspaceName } from '../extensions/claude-code/scripts/work-apps.mjs';

const plugin = fileURLToPath(new URL('../extensions/claude-code/', import.meta.url));
const script = join(plugin, 'scripts/unfold-work.mjs');
const run = promisify(execFile);
const token = 'vle_testtokentesttokentest';

test('the command reads a step, a Work Item and its options, and refuses what it does not know', () => {
  assert.deepEqual(parsed(['https://unfold.example.org/#work/184', '--app', 'here']), { step: 'take', id: '184', app: 'here', report: '', toAgent: false, once: false });
  assert.deepEqual(parsed(['give-back', '#184', '--to-agent']), { step: 'give-back', id: '184', app: '', report: '', toAgent: true, once: false });
  assert.equal(parsed(['watch', '--once']).step, 'watch');
  for (const typed of [[], ['184; rm -rf /'], ['184', '--force'], ['184', '--app'], ['184', '--app', 'emacs']]) assert.throws(() => parsed(typed), { code: 'usage', exit: 2 });
  assert.equal(chosenApp('', {}), 'orca');
  assert.equal(chosenApp('', { UNFOLD_WORK_APP: 't3-code' }), 't3-code');
  assert.equal(chosenApp('', { T3CODE_THREAD_ID: 'mcp:1' }), 't3-code', 'a person who types it in T3 Code stays there');
  assert.equal(chosenApp('', { T3CODE_THREAD_ID: 'mcp:1', UNFOLD_WORK_APP: 'here' }), 'here');
  assert.throws(() => chosenApp('', { UNFOLD_WORK_APP: 'emacs' }), { code: 'usage' });
});

test('Orca’s command line is found inside the app on macOS, and on Linux it is never the screen reader', () => {
  assert.equal(orcaCommand({}, 'darwin', path => path === '/Applications/Orca.app/Contents/Resources/bin/orca'), '/Applications/Orca.app/Contents/Resources/bin/orca');
  assert.equal(orcaCommand({}, 'linux', () => true), 'orca-ide');
  assert.equal(orcaCommand({ UNFOLD_ORCA_BIN: '/opt/orca' }, 'darwin', () => true), '/opt/orca');
});

test('the task names its Work Item, so that the agent’s session is linked to it, and ends with the command that hands in, quoted for a shell and without a token', () => {
  const task = agentTask('Do it.\n', { id: '184', url: 'https://unfold.example.org', env: { CLAUDE_PLUGIN_DATA: "/home/o'neil/data", UNFOLD_TOKEN: token }, node: '/usr/bin/node' });
  assert.ok(task.startsWith('Do it.\n\n## Hand it in\n'));
  assert.deepEqual(mentionsIn(task, ['VIK'], 'https://unfold.example.org')?.workItems, ['184']);
  assert.ok(task.includes(`CLAUDE_PLUGIN_DATA='/home/o'\\''neil/data' UNFOLD_URL='https://unfold.example.org' '/usr/bin/node' '${script}' hand-in 184`));
  assert.ok(!task.includes(token));
});

test('only the steps a person chose themselves start by themselves, the oldest first, and the pick-up for Claude Code leaves them alone', () => {
  const item = (id: string, runId: string, fields = {}) => ({ id, target: { owner: 'example', repo: 'order-service' }, waitingForClient: { harness: 'own-computer', actsFor: 'op', handedBy: null, runId, ...fields } });
  const items = [item('3', '30'), item('1', '9'), item('2', '8', { actsFor: 'sam' }), item('4', '7', { handedBy: 'sam' }), item('5', '6', { harness: undefined }), item('6', '5'), { id: '7', waitingForClient: null }];
  assert.deepEqual(toStart(items, 'op', ['5']).map(({ id }: { id: string }) => id), ['1', '3']);
  assert.deepEqual(toStart(items, undefined, []), []);
  assert.deepEqual(mine(items, 'op', []).map(({ id }: { id: string }) => id), ['5']);
});

test('the plugin ships /unfold:work, which runs only the work script', async () => {
  const command = await readFile(join(plugin, 'commands/work.md'), 'utf8');
  assert.match(command, /^---\ndescription: .+\nargument-hint: .+\nallowed-tools: Bash\(node:\*\)\n---\n/);
  assert.match(command, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/unfold-work\.mjs" \$ARGUMENTS/);
});

const git = (path: string, ...args: string[]) => execFileSync('git', ['-C', path, '-c', 'user.name=Lab', '-c', 'user.email=lab@example.org', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

async function lab(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'unfold-work-'));
  const origin = join(dir, 'forge/example/order-service.git'), clone = join(dir, 'clone');
  await mkdir(origin, { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, clone], { stdio: 'ignore' });
  git(clone, 'switch', '-q', '-c', 'main');
  git(clone, 'commit', '-q', '--allow-empty', '-m', 'chore: start');
  git(clone, 'push', '-q', '-u', 'origin', 'main');
  const state = { waits: true, taken: false, branchExists: false, refuse: '', calls: [] as { path: string; body: any }[] };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString('utf8'), path = req.url!.replace('/api/ploeg/work-items/184', '') || 'item';
    const send = (data: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    if (req.headers.authorization !== `Bearer ${token}`) return send({}, 401);
    if (req.method === 'POST') state.calls.push({ path, body: JSON.parse(text) });
    const item = { id: '184', target: { owner: 'example', repo: 'order-service' }, waitingForClient: state.waits ? { harness: 'own-computer', actsFor: 'op', handedBy: null, runId: '9001' } : null };
    if (path === 'item') return send({ item });
    if (path === '/api/bootstrap') return send({ user: { id: 'op' } });
    if (path === '/api/ploeg') return send({ teams: [{ id: 'delivery' }] });
    if (path.startsWith('/api/ploeg/work-items?')) return send({ items: [item], nextCursor: null });
    if (state.refuse && req.method === 'POST') return send({ error: { code: state.refuse, message: `Unfold says ${state.refuse}.` } }, 409);
    if (path === '/take') { const alreadyTaken = state.taken; state.taken = true; state.waits = false; return send({ run: { id: '9001', role: 'builder', round: 1 }, alreadyTaken, work: { branch: 'agent/vik-184', ref: 'main', branchExists: state.branchExists, title: 'Fix the rounding', prompt: "Do the work; don't stop." } }); }
    if (path === '/hand-in') { state.taken = false; return send({ runId: '9001', outcome: 'pr_opened', summary: '', stuckReason: null, pullRequest: 'https://forge.example.org/example/order-service/pulls/7' }); }
    if (path === '/give-back') return send({ runId: '9001', toAgent: JSON.parse(text).toAgent === true });
    send({}, 404);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert(address && typeof address !== 'string');
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); await rm(dir, { recursive: true, force: true }); });
  const program = async (name: string, body: string) => {
    const file = join(dir, name);
    await writeFile(file, `#!${process.execPath}\nconst { appendFileSync } = require('node:fs');\nconst { execFileSync } = require('node:child_process');\nconst args = process.argv.slice(2);\nappendFileSync(${JSON.stringify(join(dir, `${name}.log`))}, JSON.stringify(args) + '\\n');\nconst answer = result => process.stdout.write(JSON.stringify(result));\n${body}`);
    await chmod(file, 0o755);
    return file;
  };
  const env = { ...process.env, T3CODE_THREAD_ID: '', CLAUDE_CODE_ENTRYPOINT: '', CODEX_INTERNAL_ORIGINATOR_OVERRIDE: '', UNFOLD_URL: `http://127.0.0.1:${address.port}`, UNFOLD_TOKEN: token, CLAUDE_PLUGIN_DATA: join(dir, 'data') };
  const work = (args: string[], more: Record<string, string> = {}, cwd = clone) => run(process.execPath, [script, ...args], { cwd, env: { ...env, ...more } }).catch(error => error as { stdout: string; code?: number });
  const asked = async (name: string): Promise<string[][]> => (await readFile(join(dir, `${name}.log`), 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  return { dir, origin, clone, state, program, work, asked, url: env.UNFOLD_URL };
}

const flag = (args: string[], name: string) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;

test('/unfold:work starts the person’s agent in a workspace of Orca, goes on in it the next round, and hands in what was pushed', async t => {
  const { dir, clone, state, program, work, asked } = await lab(t);
  const tree = join(dir, 'workspaces/unfold-184');
  const UNFOLD_ORCA_BIN = await program('orca', `const trees = () => execFileSync('git', ['-C', ${JSON.stringify(clone)}, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' }).trim().split('\\n\\n').map((entry, at) => ({ path: /^worktree (.+)$/m.exec(entry)[1], branch: /^branch (.+)$/m.exec(entry)?.[1], isMainWorktree: at === 0 }));
if (args[0] === 'status') answer({ result: { runtime: { reachable: true } } });
if (args[0] === 'repo') answer({ result: { repos: [{ id: 'other', path: '/elsewhere', gitRemoteIdentity: { remoteUrl: 'https://forge.example.org/example/webshop.git' } }, { id: 'r1', path: ${JSON.stringify(clone)}, gitRemoteIdentity: { remoteUrl: 'git@forge.example.org:example/order-service.git' } }] } });
if (args[0] === 'worktree' && args[1] === 'list') answer({ result: { worktrees: trees() } });
if (args[0] === 'agent') answer({ result: {} });
if (args[1] === 'create') {
  const value = name => args[args.indexOf(name) + 1];
  execFileSync('git', ['-C', ${JSON.stringify(clone)}, 'worktree', 'add', '-q', '-b', value('--branch'), ${JSON.stringify(tree)}, value('--base-branch')], { stdio: 'ignore' });
  answer({ result: { worktree: { path: ${JSON.stringify(tree)}, branch: 'refs/heads/' + value('--branch') } } });
}`);
  const started = await work(['184'], { UNFOLD_ORCA_BIN }, dir);
  assert.match(started.stdout, /Started: your agent works on Work Item 184 in Orca, on branch agent\/vik-184 in .*unfold-184/);
  const create = (await asked('orca')).find(args => args[1] === 'create')!;
  assert.deepEqual([flag(create, '--repo'), flag(create, '--branch'), flag(create, '--base-branch'), flag(create, '--agent')], ['id:r1', 'agent/vik-184', 'origin/main', 'claude']);
  assert.equal(flag(create, '--name'), '184-fix-the-rounding');
  assert.match(flag(create, '--prompt')!, /^Do the work; don't stop\.\n\n## Hand it in\n[\s\S]*unfold-work\.mjs' hand-in 184\n/);
  assert.ok(!JSON.stringify(await asked('orca')).includes(token), 'the app never gets the token');

  git(tree, 'commit', '-q', '--allow-empty', '-m', 'fix: round half up');
  git(tree, 'push', '-q', '-u', 'origin', 'agent/vik-184');
  git(tree, 'commit', '-q', '--allow-empty', '-m', 'fix: one more');
  const early = await work(['hand-in', '184'], {}, dir);
  assert.match(early.stdout, /The newest commits of agent\/vik-184 are not pushed\. Run git push/);
  assert.deepEqual(state.calls.map(({ path }) => path), ['/take'], 'Ploeg is not asked while commits are missing on the forge');
  git(tree, 'push', '-q');
  const report = join(git(tree, 'rev-parse', '--absolute-git-dir'), 'ploeg-outcome.json');
  await writeFile(report, '{"outcome":"completed"}');
  const handedIn = await work(['hand-in', '184'], {}, dir);
  assert.match(handedIn.stdout, /Handed in: Work Item 184, pull request https:\/\/forge\.example\.org\/example\/order-service\/pulls\/7\./);
  assert.deepEqual(state.calls.at(-1), { path: '/hand-in', body: { runId: '9001', report: '{"outcome":"completed"}' } });
  assert.equal(existsSync(report), false, 'the next round starts without the report of this one');

  Object.assign(state, { waits: true, branchExists: true });
  await writeFile(report, '{"outcome":"old"}');
  const next = await work(['watch', '--once'], { UNFOLD_ORCA_BIN }, dir);
  assert.match(next.stdout, /Started Work Item 184 in Orca, on agent\/vik-184\./);
  const launch = (await asked('orca')).find(args => args[0] === 'agent')!;
  assert.equal(flag(launch, '--worktree'), `path:${tree}`);
  assert.equal(existsSync(report), false);
  await writeFile(report, '{"outcome":"completed"}');
  assert.match((await work(['watch', '--once'], { UNFOLD_ORCA_BIN }, dir)).stdout, /Handed in: Work Item 184/, 'what an agent finished without handing in is handed in for it');
  assert.equal((await work(['watch', '--once'], { UNFOLD_ORCA_BIN }, dir)).stdout, '');
});

test('a workspace is named after its task, so that Work Item 1 of two Unfolds are two workspaces', () => {
  assert.equal(workspaceName({ id: '1', title: 'Say what an order costs, in € (net)' }), '1-say-what-an-order-costs-in-net');
  assert.equal(workspaceName({ id: '184', title: '注文' }), '184');
  assert.equal(workspaceName({ id: '184', title: 'a'.repeat(200) }).length, 48);
  assert.equal(workspaceName({ id: '184', title: `${'a'.repeat(43)} next` }), `184-${'a'.repeat(43)}`);
});

test('of a forge and its mirror Orca gets the clone the person stands in, and elsewhere nothing is taken', async t => {
  const { dir, origin, clone, state, program, work, asked } = await lab(t);
  const mirror = join(dir, 'mirror');
  execFileSync('git', ['clone', '-q', origin, mirror], { stdio: 'ignore' });
  const repos = [['mirror', mirror], ['forge', clone]].map(([id, path]) => ({ id, path, gitRemoteIdentity: { remoteUrl: `https://${id}.example.org/example/order-service.git` } }));
  const UNFOLD_ORCA_BIN = await program('orca', `if (args[0] === 'status') answer({ result: { runtime: { reachable: true } } });
else if (args[0] === 'repo') answer({ result: { repos: ${JSON.stringify(repos)} } });
else if (args[1] === 'list') answer({ result: { worktrees: [] } });
else answer({ result: { worktree: { path: ${JSON.stringify(clone)}, branch: 'refs/heads/agent/vik-184' } } });`);
  const elsewhere = await work(['184'], { UNFOLD_ORCA_BIN }, dir);
  assert.match(elsewhere.stdout, /Orca has 2 clones of example\/order-service: .*mirror, .*clone\. Run this in the one Ploeg works with\. Nothing was taken\./);
  assert.deepEqual(state.calls, []);
  git(clone, 'worktree', 'add', '-q', '-b', 'mine', join(dir, 'mine'));
  assert.match((await work(['184'], { UNFOLD_ORCA_BIN }, join(dir, 'mine'))).stdout, /Started: your agent works on Work Item 184 in Orca/);
  assert.equal(flag((await asked('orca')).find(args => args[1] === 'create')!, '--repo'), 'id:forge');
});

test('a step taken from one Unfold is not handed in for the Work Item with that number of another', async t => {
  const { state, work, url } = await lab(t);
  await work(['184', '--app', 'here']);
  await work(['hand-in', '184'], { UNFOLD_URL: url.replace('127.0.0.1', 'localhost') });
  assert.deepEqual(state.calls.at(-1), { path: '/hand-in', body: {} });
  await work(['hand-in', '184']);
  assert.deepEqual(state.calls.at(-1), { path: '/hand-in', body: { runId: '9001' } });
});

test('nothing is taken when the app does not have the repository, and a step whose agent did not start says how to go on', async t => {
  const { dir, clone, state, program, work } = await lab(t);
  const empty = await program('orca', "answer({ result: args[0] === 'status' ? { runtime: { reachable: true } } : { repos: [] } });");
  const absent = await work(['184'], { UNFOLD_ORCA_BIN: empty });
  assert.match(absent.stdout, /Orca does not have example\/order-service yet\. Add it in Orca as a project.*Nothing was taken\./);
  assert.match((await work(['184'], { UNFOLD_ORCA_BIN: join(dir, 'gone') })).stdout, /Orca: its command line is not on this machine\./);
  assert.match((await work(['184', '--app', 'here'], {}, dir)).stdout, /not a clone of example\/order-service.*Nothing was taken\./);
  assert.deepEqual(state.calls, []);
  const broken = await program('orca', `if (args[0] === 'status') answer({ result: { runtime: { reachable: true } } });
else if (args[0] === 'repo') answer({ result: { repos: [{ id: 'r1', path: ${JSON.stringify(clone)}, gitRemoteIdentity: { remoteUrl: 'https://forge.example.org/example/order-service.git' } }] } });
else if (args[1] === 'list') answer({ result: { worktrees: [] } });
else { answer({ ok: false, error: { message: 'No agent named claude' } }); process.exitCode = 1; }`);
  assert.match((await work(['184'], { UNFOLD_ORCA_BIN: broken })).stdout, /Orca: No agent named claude\. The step is yours, but no agent works on it\. Run this again, or give it back/);
  state.refuse = 'not_your_run';
  const refused = await work(['give-back', '184', '--to-agent']);
  assert.deepEqual([refused.stdout.trim(), (refused as { code?: number }).code], ['Unfold says not_your_run.', 1]);
});

test('/unfold:work starts a thread of T3 Code, sends the next round to it, and never drops commits that are not pushed', async t => {
  const { dir, clone, state, program, work, asked } = await lab(t);
  const tree = join(dir, 'worktrees/agent-vik-184');
  const UNFOLD_T3_BIN = await program('t3', `const value = name => args[args.indexOf(name) + 1];
if (args[1] === 'list') answer([{ threadId: 'mcp:1', title: 'Fix the rounding (#184)' }, { threadId: 'mcp:2', title: 'Another (#18)' }]);
if (args[1] === 'send') answer({});
if (args[1] === 'start') { execFileSync('git', ['-C', ${JSON.stringify(clone)}, 'worktree', 'add', '-q', '-b', value('--branch'), ${JSON.stringify(tree)}, value('--worktree')], { stdio: 'ignore' }); answer({ threadId: 'mcp:1' }); }`);
  git(clone, 'branch', 'agent/vik-184');
  git(clone, 'push', '-q', 'origin', 'agent/vik-184');
  state.branchExists = true;
  const started = await work(['184', '--app', 't3-code'], { UNFOLD_T3_BIN, UNFOLD_T3_MODEL: 'claudeAgent/some-model' });
  assert.match(started.stdout, /in T3 Code, on branch agent\/vik-184 in .*agent-vik-184/);
  const start = (await asked('t3')).find(args => args[1] === 'start')!;
  assert.deepEqual([flag(start, '--worktree'), flag(start, '--title'), flag(start, '--provider'), flag(start, '--model')], ['origin/agent/vik-184', 'Fix the rounding (#184)', 'claudeAgent', 'some-model']);
  await work(['184', '--app', 't3-code'], { UNFOLD_T3_BIN });
  assert.deepEqual((await asked('t3')).find(args => args[1] === 'send')!.slice(0, 3), ['thread', 'send', 'mcp:1']);

  git(clone, 'worktree', 'remove', '--force', tree);
  git(clone, 'switch', '-q', 'agent/vik-184');
  git(clone, 'commit', '-q', '--allow-empty', '-m', 'wip');
  git(clone, 'switch', '-q', 'main');
  assert.match((await work(['184', '--app', 't3-code'], { UNFOLD_T3_BIN })).stdout, /has a branch agent\/vik-184 with commits that are not pushed/);
  assert.match(git(clone, 'log', '-1', '--format=%s', 'agent/vik-184'), /^wip$/);
});

test('T3 Code runs the agent of the thread the person is in, else the project’s default, else the one of its newest thread that writes code', async t => {
  const { dir, clone, state, program, work, asked } = await lab(t);
  const t3 = (threads: object[], hasDefault = false) => program('t3', `const value = name => args[args.indexOf(name) + 1];
if (args[1] === 'list') answer(${JSON.stringify(threads)});
if (args[1] === 'start' && !args.includes('--model') && !${hasDefault}) { process.stderr.write('Pass modelSelection: the project has no default model.\\n'); process.exitCode = 1; }
else if (args[1] === 'start') { execFileSync('git', ['-C', ${JSON.stringify(clone)}, 'worktree', 'add', '-q', '-b', value('--branch'), ${JSON.stringify(join(dir, 'tree'))}, value('--worktree')], { stdio: 'ignore' }); answer({}); }`);
  const threads = [{ threadId: 'mcp:3', title: 'Ask', providerInstanceId: 'unfold', model: 'default' }, { threadId: 'mcp:2', title: 'New', providerInstanceId: 'codex', model: 'gpt' }, { threadId: 'mcp:1', title: 'Old', providerInstanceId: 'claudeAgent', model: 'sonnet' }];
  const models = async () => (await asked('t3')).filter(args => args[1] === 'start').map(args => flag(args, '--model'));
  const again = async () => { git(clone, 'worktree', 'remove', '--force', join(dir, 'tree')); git(clone, 'branch', '-q', '-D', 'agent/vik-184'); await rm(join(dir, 't3.log')); };

  const inThread = await work(['184'], { UNFOLD_T3_BIN: await t3(threads), T3CODE_THREAD_ID: 'mcp:1' });
  assert.match(inThread.stdout, /Started: your agent works on Work Item 184 in T3 Code/);
  assert.deepEqual(await models(), ['sonnet']);
  await again();
  await work(['184', '--app', 't3-code'], { UNFOLD_T3_BIN: await t3(threads, true) });
  assert.deepEqual(await models(), [undefined]);
  await again();
  await work(['184', '--app', 't3-code'], { UNFOLD_T3_BIN: await t3(threads) });
  assert.deepEqual(await models(), [undefined, 'gpt']);
  await again();
  assert.match((await work(['184', '--app', 't3-code'], { UNFOLD_T3_BIN: await t3([]) })).stdout, /does not know which model to use in this project\. Choose a default model/);

  state.calls.length = 0;
  const unknown = await program('t3', "process.stderr.write(\"No T3 Code project matches '.'. Pass a project id or a path inside a project.\\n\"); process.exitCode = 1;");
  assert.match((await work(['184', '--app', 't3-code'], { UNFOLD_T3_BIN: unknown })).stdout, /T3 Code does not have .*clone yet\. Add it there as a project, then run this again\. Nothing was taken\./);
  assert.deepEqual(state.calls, []);
});

test('--app here checks the branch out in this checkout and prints the task for the agent that asked', async t => {
  const { clone, state, work } = await lab(t);
  await writeFile(join(clone, 'draft.txt'), 'mine');
  git(clone, 'add', 'draft.txt');
  assert.match((await work(['184', '--app', 'here'])).stdout, /changes that are not committed/);
  assert.deepEqual(state.calls, []);
  git(clone, 'commit', '-q', '-m', 'chore: draft');
  const taken = await work(['184', '--app', 'here']);
  assert.match(taken.stdout, /Work Item 184 is yours, on branch agent\/vik-184[\s\S]*Carry out the task below now[\s\S]*Do the work; don't stop\./);
  assert.equal(git(clone, 'branch', '--show-current'), 'agent/vik-184');
  assert.equal(git(clone, 'log', '-1', '--format=%s'), 'chore: start', 'the branch starts from what is on the forge');
  assert.match((await work(['give-back', '184'])).stdout, /waits for you again/);
  assert.deepEqual(state.calls.at(-1), { path: '/give-back', body: { runId: '9001' } });
});
