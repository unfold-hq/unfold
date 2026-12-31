import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { WorkStep } from '../extensions/orca/src/contract.ts';
import { stepsOf } from '../extensions/orca/src/steps.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { application } from './api-support.ts';
import { computerOrder, fakeDocker } from './docker-support.ts';
import { fakeOrca, plugin } from './orca-support.ts';
import { deadlineAfter } from './timeframes.ts';

type Json = Record<string, any>;
type Sent = { step: string; body: Json; confirmation: string | null };
const me = 'demo-operator', id = '109', title = 'Reject negative quantities in the cart API';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const answered = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

async function until(holds: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = deadlineAfter(10_000);
  while (!await holds()) { assert.ok(Date.now() < deadline, 'it never came about'); await delay(5); }
}

/** Unfold with a Work Item whose building step waits for the computer of `actsFor`, and a stand-in for Docker. */
async function waitingStep(t: test.TestContext, { actsFor = me as string | null, engine = fakeDocker(), orca = fakeOrca(), options = {} as Parameters<typeof plugin>[2], offers = false } = {}) {
  const server = await application('demo');
  t.after(() => server.close());
  const detail = { ...structuredClone(ploegDemo.details[id]), demo: false } as Json, sent: Sent[] = [], refusals: Record<string, Response> = {}, transcript: Json[] = [];
  let starts = 0;
  const waits = (runId = '51') => { Object.assign(detail.item, { state: 'needs_human', waitingForClient: { reason: 'start_from_claude_code', harness: 'openhands', runsOn: 'own-computer', message: '', actsFor, handedBy: null, runId, role: 'implementer', round: 1, writes: true } }); Object.assign(detail, { runs: [], events: [] }); };
  const works = (by = me) => { Object.assign(detail.item, { state: 'leased', waitingForClient: null }); Object.assign(detail, { runs: [{ id: '51', role: 'implementer', round: 1, state: 'running', harness: 'openhands', startedAt: '2026-12-30T08:00:00Z', finishedAt: null, outcome: null }], events: [{ id: '1', at: '2026-12-30T08:00:00Z', action: 'run.started_on_own_computer', detail: { run: 51, actsFor: by } }] }); };
  waits();
  const steps: Record<string, () => Response> = {
    'computer-run': () => answered(200, computerOrder(String(starts += 1).repeat(32), detail.item.waitingForClient.runId)),
    'computer-run/to-cluster': () => { Object.assign(detail.item, { state: 'queued', waitingForClient: null }); return answered(200, { runId: '51' }); },
  };
  const fetcher: typeof fetch = async (input, init) => {
    const { pathname, searchParams } = new URL(String(input));
    if (pathname === '/api/ploeg/now') return answered(200, { ...await (await fetch(input, init)).json() as Json, demo: false, waiting: detail.item.waitingForClient ? [detail.item] : [], running: [] });
    if (pathname === '/api/ploeg/start-options') { const start = await (await fetch(input, init)).json() as Json; return answered(200, { ...start, demo: false, teams: start.teams.map((team: Json) => ({ ...team, steps: [{ role: 'implementer', name: 'the implementer', writes: true, harness: 'openhands', model: '', harnesses: [{ key: 'openhands', name: 'OpenHands', ...(offers ? { ownComputer: true } : {}) }, { key: 'claude-code', name: 'Claude Code' }], models: [] }] })) }); }
    if (pathname === '/api/ploeg/work-items' && init?.method === 'POST') { sent.push({ step: 'start', body: JSON.parse(String(init.body)), confirmation: null }); return answered(201, { workItem: { ...detail.item, state: 'queued' } }); }
    if (/^\/api\/ploeg\/work-items\/109\/runs\/51\/transcript$/.test(pathname)) return answered(200, { entries: transcript.filter(({ seq }) => seq > Number(searchParams.get('after'))), hasMore: false });
    const step = /^\/api\/ploeg\/work-items\/109(?:\/([a-z/-]+))?$/.exec(pathname);
    if (!step) return fetch(input, init);
    if (!step[1]) return answered(200, detail);
    sent.push({ step: step[1], body: JSON.parse(String(init?.body)), confirmation: new Headers(init?.headers).get('x-unfold-confirmation') });
    return refusals[step[1]]?.clone() ?? steps[step[1]]!();
  };
  const started = await plugin(t, orca, { fetch: fetcher, docker: engine.docker, ...options });
  await started.ask('connect', { server: server.url });
  const press = async (kind: 'run-here' | 'stop-here' | 'to-cluster') => { const { token, message } = await started.ask('preview', { id, kind, text: '', questionId: '' }); return { message, said: (await started.ask('confirm', { token })).said }; };
  const page = () => started.ask('work', { id });
  const runs = () => until(async () => (await page()).ownStep?.state === 'running');
  const stays = () => until(async () => { const step = (await page()).ownStep; return step?.state === 'waiting' && Boolean(step.problem); });
  return { ...started, orca, engine, server, detail, transcript, refusals, waits, works, press, page, runs, stays, sent: (step: string) => sent.filter(entry => entry.step === step), notices: () => orca.called('notifications.show').filter(({ title: heading }) => heading.startsWith('Not started')) };
}

test('a step that waits for this computer runs here after a yes, in closed containers, and nothing else of it goes to an agent of the person', async t => {
  const { page, press, runs, sent, engine, orca, server, works } = await waitingStep(t);
  const before = await page();
  assert.deepEqual(before.ownStep, { state: 'waiting', mine: true, sentence: "The implementer step waits for your computer. The cluster's own agent does it there, in closed containers.", progress: '', problem: '' });
  assert.deepEqual([before.state, before.actions.map(({ kind }) => kind)], ['Your turn', ['run-here', 'to-cluster', 'stop']]);
  assert.equal(engine.calls.length, 0, 'Docker is left alone until the person wants something of it');

  const { message, said } = await press('run-here');
  assert.match(message, /^Run the implementer step of .* on this computer\? .*It reaches Ploeg and nothing else: not your files, your sign-ins, your tools or the internet\./);
  assert.match(said, /^The agent starts on this computer\./);
  await runs();
  assert.equal(sent('computer-run').length, 1);
  assert.equal(sent('computer-run')[0]!.confirmation!.split(':')[1], sha(message));
  assert.ok(engine.part('tunnel').args.includes(`PLOEG_TUNNEL_RELAY_URL=http://host.docker.internal:${new URL(server.url).port}/api/ploeg/computer`));
  assert.deepEqual(orca.called('agent.launch'), []);
  works();
  const during = await page();
  assert.deepEqual([during.state, during.sentence, during.actions.map(({ kind }) => kind)], ['Runs here', 'The agent works on this computer, in closed containers.', ['note', 'take-over', 'stop-here', 'stop']]);
});

test('what finished is taken away, and the next Round starts here by itself', async t => {
  const { ask, press, page, runs, sent, engine, waits, works } = await waitingStep(t);
  await press('run-here');
  await runs();
  await ask('refresh');
  assert.equal(sent('computer-run').length, 1, 'a Run that starts is not started twice');
  works();
  engine.finish();
  await ask('refresh');
  assert.equal(engine.things.size, 0);
  waits('58');
  await ask('refresh');
  await runs();
  assert.equal(sent('computer-run').length, 2);
  assert.equal((await page()).ownStep?.state, 'running');
});

test('a stopped agent leaves nothing behind, and its step starts again only when the person says so', async t => {
  const { ask, press, page, runs, sent, engine, waits, works } = await waitingStep(t);
  await press('run-here');
  await runs();
  works();
  const { message, said } = await press('stop-here');
  assert.match(message, /^Stop the agent that works on .* on this computer\?/);
  assert.equal(said, 'The agent of Work Item 109 is stopped and its containers are gone.');
  assert.equal(engine.things.size, 0);
  assert.equal(engine.asked('stop').length, 1);
  waits('58');
  await ask('refresh');
  assert.deepEqual([sent('computer-run').length, (await page()).ownStep?.state], [1, 'waiting']);
});

test('a Docker that is off is told once, and the step starts by itself when it runs', async t => {
  const engine = fakeDocker();
  engine.state.running = false;
  const { ask, press, page, runs, stays, sent, notices } = await waitingStep(t, { engine });
  await press('run-here');
  await stays();
  const { ownStep, actions } = await page();
  assert.deepEqual([ownStep!.problem, actions[0]!.label], ['Docker is not running. Start Docker, then try again.', 'Try again here']);
  await ask('refresh');
  await stays();
  await ask('refresh');
  await stays();
  assert.deepEqual([notices(), sent('computer-run').length], [[{ title: `Not started: ${title}`, body: 'Docker is not running. Start Docker, then try again.' }], 0]);
  engine.state.running = true;
  await ask('refresh');
  await runs();
  assert.equal(sent('computer-run').length, 1);
});

test('a refusal is told and not tried again by itself', async t => {
  const { ask, press, page, stays, sent, engine, refusals, notices } = await waitingStep(t);
  refusals['computer-run'] = answered(409, { error: { code: 'own_computer_off', message: 'This Unfold has no way from your computer to Ploeg.' } });
  await press('run-here');
  await stays();
  await ask('refresh');
  await ask('refresh');
  assert.deepEqual([sent('computer-run').length, notices().length, engine.things.size], [1, 1, 0]);
  assert.equal((await page()).ownStep!.problem, 'This Unfold has no way from your computer to Ploeg.');
});

test('an agent that stopped before it began says why, and does not start in circles', async t => {
  const { ask, press, page, runs, sent, engine, notices } = await waitingStep(t);
  await press('run-here');
  await runs();
  engine.state.log = 'time=1 level=ERROR msg="ploeg-worker exiting" err="claim: the ticket is not known"\n';
  engine.finish();
  await ask('refresh');
  await ask('refresh');
  assert.deepEqual([sent('computer-run').length, engine.things.size], [1, 0]);
  assert.equal((await page()).ownStep!.problem, 'The agent stopped before it began. claim: the ticket is not known');
  assert.equal(notices().length, 1);
});

test('a step given to the cluster does not start here any more', async t => {
  const { ask, press, sent, waits } = await waitingStep(t);
  await press('run-here');
  await until(() => sent('computer-run').length === 1);
  const { message, said } = await press('to-cluster');
  assert.match(message, /^Run the implementer step of .* on the cluster\?/);
  assert.equal(said, 'The cluster runs this step of Work Item 109.');
  waits('58');
  await ask('refresh');
  assert.equal(sent('computer-run').length, 1);
});

test('work started here with the box ticked runs its building step here without another press', async t => {
  const { ask, runs, sent, waits, detail } = await waitingStep(t, { offers: true });
  Object.assign(detail.item, { state: 'queued', waitingForClient: null });
  const form = await ask('start-form'), input = { project: '', repository: form.repositories[0]!, team: form.teams[0]!.id, agent: '', title: 'Round half cents', brief: 'Totals round to even.', here: true, mine: false, target: '', read: false };
  assert.deepEqual(form.teams[0]!.computer, ['', 'OpenHands']);
  await assert.rejects(ask('start-preview', { ...input, agent: 'Claude Code' }), /does not run that agent on your own computer/);
  const { token, message } = await ask('start-preview', input);
  assert.match(message, /The step that changes code runs on your own computer, where the agent works in closed containers\. The other steps run on the cluster\./);
  await ask('confirm', { token });
  assert.equal(sent('start')[0]!.body.runsOn, 'own-computer');
  await ask('refresh');
  assert.equal(sent('computer-run').length, 0, 'the step is not ready yet');
  waits();
  await ask('refresh');
  await runs();
  assert.equal(sent('computer-run').length, 1);
});

test('a Team that keeps its agents on the cluster offers no computer', async t => {
  const { ask, sent } = await waitingStep(t);
  const form = await ask('start-form');
  assert.deepEqual(form.teams.map(team => team.computer), form.teams.map(() => []));
  await assert.rejects(ask('start-preview', { project: '', repository: form.repositories[0]!, team: form.teams[0]!.id, agent: '', title: 'Round half cents', brief: 'Totals round to even.', here: true, mine: false, target: '', read: false }), /does not run that agent on your own computer/);
  assert.equal(sent('start').length, 0);
});

test('the step of another person is theirs, and one of nobody Ploeg knows can still go to the cluster', async t => {
  const sams = await waitingStep(t, { actsFor: 'sam' }), theirs = await sams.page();
  assert.deepEqual([theirs.ownStep!.sentence, theirs.actions.map(({ kind }) => kind)], ['The implementer step waits for the computer of sam.', ['stop']]);
  await assert.rejects(sams.press('run-here'), /No step of Work Item 109 waits for your computer\./);
  sams.works('sam');
  assert.deepEqual((await sams.page()).ownStep, { state: 'elsewhere', mine: false, sentence: 'The agent works on the computer of sam.', progress: '', problem: '' });
  sams.works(me);
  assert.equal((await sams.page()).ownStep!.sentence, 'The agent works on another computer of yours.');
  const nobodys = await (await waitingStep(t, { actsFor: null })).page();
  assert.deepEqual([nobodys.ownStep!.mine, nobodys.actions.map(({ kind }) => kind)], [false, ['to-cluster', 'stop']]);
});

test('an app that starts again still knows what runs here', async t => {
  const engine = fakeDocker(), orca = fakeOrca();
  const first = await waitingStep(t, { engine, orca });
  await first.press('run-here');
  await first.runs();
  first.worker.stop();
  const kept = orca.kept.get('runs-here') as Json[];
  assert.deepEqual(kept.map(({ server, id: item, tried, problem }) => [server, item, tried, problem]), [[first.server.url, id, '51', '']]);
  assert.ok(!JSON.stringify([...orca.kept]).includes(computerOrder().session.ticket), 'the ticket is kept nowhere');
});

test('the panel hears what the agent does while it works', async t => {
  const { page, works, transcript, orca } = await waitingStep(t, { options: { stepsEveryMs: 5 } });
  works();
  transcript.push({ seq: 1, at: '2026-12-30T08:01:00Z', kind: 'message', text: 'I look for the cart.' }, { seq: 2, at: '2026-12-30T08:01:10Z', kind: 'tool_call', toolCallId: 'a', toolKind: 'execute', title: 'Run', input: 'npm test', status: 'in_progress' });
  assert.deepEqual((await page()).steps.map(({ text, tone }) => [text, tone]), [['I look for the cart.', 'neutral'], ['npm test', 'neutral']]);
  transcript.push({ seq: 3, at: '2026-12-30T08:01:20Z', kind: 'tool_call', toolCallId: 'a', status: 'failed' });
  await until(() => orca.posted.some(({ event, payload }) => event === 'steps' && payload.id === id && (payload.steps as WorkStep[]).at(-1)!.tone === 'danger'));
});

test('the last steps of an agent are said in one line each', () => {
  const at = '2026-12-30T08:01:00Z';
  const many = Array.from({ length: 12 }, (_, index) => ({ seq: index + 1, at, kind: 'tool_call', toolCallId: `c${index}`, title: `Read file ${index}` }));
  assert.deepEqual(stepsOf(many).map(({ text }) => text), many.slice(-8).map(({ title: heading }) => heading));
  assert.deepEqual(stepsOf([{ seq: 1, at, kind: 'tool_output', toolCallId: 'x', text: 'secret output' }, { seq: 2, at, kind: 'plan', plan: [] }, { seq: 3, at, kind: 'tool_call', toolCallId: 'y', title: 'Edit\n  cart.ts' }]).map(({ text }) => text), ['Edit cart.ts']);
});
