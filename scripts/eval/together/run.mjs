import { spawnSync } from 'node:child_process';
import { chownSync, cpSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { startGateway } from './gateway.mjs';
import { judge } from './judge.mjs';
import { startScriptedModel } from './scripted-model.mjs';
import { scriptedPlan } from './scripted-plan.mjs';
import { addresses, bring, installation, ports } from './stack.mjs';

export const arms = {
  plain: { team: {}, talk: false },
  fit: { team: { fitOpenPullRequests: true }, talk: false },
  talk: { team: {}, talk: true },
};

const read = name => JSON.parse(readFileSync(join(import.meta.dirname, name), 'utf8'));
const settled = item => !['ingested', 'proposed', 'queued', 'active'].includes(item.state);

const { values } = parseArgs({ options: {
  arm: { type: 'string' },
  out: { type: 'string', default: '.build/together' },
  tools: { type: 'string', default: join(tmpdir(), 'unfold-together-tools') },
  agents: { type: 'string', default: '2' },
  minutes: { type: 'string', default: '50' },
  user: { type: 'string', default: '1000' },
} });
const arm = arms[values.arm];
if (!arm) throw new Error(`--arm is one of ${Object.keys(arms).join(', ')}`);
const out = resolve(values.out);
const tools = resolve(values.tools);
for (const directory of [out, tools]) mkdirSync(directory, { recursive: true });

if (process.getuid() === 0) {
  const user = Number(values.user);
  for (const directory of [out, tools]) chownSync(directory, user, user);
  const own = ['--reuid', values.user, '--regid', values.user, '--clear-groups', '--inh-caps=-all', '--bounding-set=-all', process.execPath, ...process.argv.slice(1)];
  process.exit(spawnSync('setpriv', own, { stdio: 'inherit', env: { ...process.env, HOME: tools } }).status ?? 1);
}

const live = process.env.UNFOLD_EVAL_MODEL_URL;
const upstream = live
  ? { url: live, key: process.env.UNFOLD_EVAL_MODEL_KEY ?? '', model: process.env.UNFOLD_EVAL_MODEL, extra: JSON.parse(process.env.UNFOLD_EVAL_MODEL_EXTRA || '{}') }
  : { url: addresses.model, key: 'none', model: 'scripted' };
if (live && !upstream.model) throw new Error('UNFOLD_EVAL_MODEL names the model behind UNFOLD_EVAL_MODEL_URL');

const say = line => console.log(`${new Date().toISOString().slice(11, 19)} ${line}`);
const home = mkdtempSync(join(tmpdir(), 'together-'));
const limit = Number(values.minutes);
await bring(tools, read('versions.json'));
const installed = installation({ home, tools, arm, model: 'trial', agents: Number(values.agents), logs: join(out, 'logs'), taskMinutes: limit });
const scripted = live ? undefined : await startScriptedModel({ port: ports.model, log: join(out, 'scripted-model.jsonl'), plan: scriptedPlan(values.arm) });
const gateway = await startGateway({ port: ports.gateway, masterKey: installed.secrets.gateway, log: join(out, 'model-calls.jsonl'), upstream });

let session = '';
async function call(address, method, path, body, headers = {}) {
  const answer = await fetch(address + path, { method, headers: { 'content-type': 'application/json', 'x-unfold-request': '1', cookie: session, ...headers }, body: body && JSON.stringify(body) });
  if (!answer.ok) throw new Error(`${method} ${path} answered ${answer.status}: ${(await answer.text()).slice(0, 600)}`);
  const cookie = answer.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  if (cookie) session = cookie;
  return answer.json();
}
const unfold = (method, path, body) => call(addresses.unfold, method, path, body);
const ploeg = path => call(addresses.ploeg, 'GET', path, undefined, { authorization: `Bearer ${installed.secrets.operator}`, 'x-ploeg-actor': 'trial', 'x-ploeg-acting-user': 'trial' });

async function assign() {
  await unfold('POST', '/api/login', { name: 'admin', password: installed.secrets.admin });
  const { project } = await unfold('POST', '/api/client-projects', { name: 'Shop', goal: 'The shop takes orders on the command line.', brief: 'The three commands work on the same orders.', targets: ['shop'], team: 'builders' });
  if (arm.talk) await unfold('PUT', `/api/client-projects/${project.id}/coordination`, { mode: 'answer' });
  const { projects } = await unfold('GET', '/api/ploeg/start-options');
  const { revision } = projects.find(({ id }) => id === project.id);
  const items = [];
  for (const task of read('tasks.json')) {
    const { workItem } = await unfold('POST', '/api/ploeg/work-items', { team: 'builders', target: 'shop', title: task.title, brief: task.brief, project: project.id, projectRevision: revision });
    items.push({ task: task.id, id: workItem.id });
  }
  return { project, items };
}

const details = items => Promise.all(items.map(({ id }) => ploeg(`/api/v1/operator/work-items/${id}`)));

async function finish(items) {
  const until = Date.now() + limit * 60000;
  let shown = '';
  for (;;) {
    const found = await details(items);
    const state = found.map((detail, index) => `${items[index].task} ${detail.item.state}${detail.item.pullRequest ? ` #${detail.item.pullRequest.number}` : ''}`).join(', ');
    if (state !== shown) say(shown = state);
    if (found.every(({ item, runs }) => settled(item) && runs.every(run => run.finishedAt))) return { found, inTime: true };
    if (Date.now() > until) return { found, inTime: false };
    await pause(5000);
  }
}

const tokensOf = calls => ({ calls: calls.length, input: calls.reduce((sum, call) => sum + call.input, 0), cached: calls.reduce((sum, call) => sum + call.cached, 0), output: calls.reduce((sum, call) => sum + call.output, 0), modelSeconds: Math.round(calls.reduce((sum, call) => sum + call.ms, 0) / 1000), failed: calls.filter(call => call.status >= 400).length });

function keepSessions() {
  for (const file of globSync('agent-*/work/run-*/{outbox.jsonl,home/.claude/projects/*/*.jsonl}', { cwd: home })) {
    const [agent, , run] = file.split('/');
    cpSync(join(home, file), join(out, 'sessions', `${agent}-${run}-${basename(file)}`));
  }
}

let failure;
try {
  say(`Starting Ploeg, Unfold and Forgejo for the arm "${values.arm}" with ${live ? upstream.model : 'a scripted model'}`);
  await installed.start();
  const { project, items } = await assign();
  const started = Date.now();
  installed.work();
  const { found, inTime } = await finish(items);
  const minutes = Math.round((Date.now() - started) / 6000) / 10;
  const said = await unfold('GET', `/api/client-projects/${project.id}/coordination`);
  const deliveries = found.map((detail, index) => ({ task: items[index].task, number: detail.item.pullRequest?.number }));
  const verdict = judge({ url: installed.cloneUrl(), deliveries, directory: out });
  const result = {
    schemaVersion: 1, arm: values.arm, model: live ? upstream.model : 'scripted, no model was called', at: new Date(started).toISOString(), versions: read('versions.json'), inTime, minutes, ...verdict, tokens: tokensOf(gateway.calls),
    tasks: found.map((detail, index) => ({
      task: items[index].task, state: detail.item.state, fit: detail.item.pullRequest?.fit ?? null,
      runs: detail.runs.map(run => ({ outcome: run.outcome, startedAt: run.startedAt, finishedAt: run.finishedAt, stuck: run.stuckReason, summary: run.summary, tokens: tokensOf(gateway.calls.filter(({ alias }) => alias === run.keyAlias)) })),
      messages: detail.messages ?? [], questions: detail.questions ?? [],
    })),
    passedOn: said.messages ?? [],
  };
  writeFileSync(join(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  writeFileSync(join(out, 'work-items.json'), `${JSON.stringify(found, null, 2)}\n`);
  say(`${verdict.together} of ${verdict.of} checks hold together, ${verdict.merges.filter(merge => merge.delivered && !merge.clean).length} conflicts, ${minutes} minutes`);
} catch (error) {
  failure = error;
  console.error(error);
} finally {
  await installed.stop();
  keepSessions();
  rmSync(home, { recursive: true, force: true });
  await gateway.close();
  await scripted?.close();
}
process.exit(failure ? 1 : 0);
