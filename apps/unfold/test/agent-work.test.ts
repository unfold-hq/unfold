import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { AgentWorkError, parseAgentsWork, parseRunSteps, runStepLimits, withStepText } from '../src/agent-work.ts';
import { PloegClient, PloegError } from '../src/ploeg.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { createMcpServer } from '../src/mcp.ts';
import type { TranscriptEntry } from '../src/run-transcript.ts';
import { application, configuration } from './api-support.ts';

const admin = { id: 'admin', name: 'admin', role: 'admin' as const };
const operator = { id: 'operator', name: 'operator', role: 'operator' as const };
const both = { id: 'both', name: 'both', role: 'operator' as const };

const call = (seq: number, extra: Record<string, unknown> = {}) => ({ seq, startedAt: '2026-10-11T10:00:00Z', finishedAt: '2026-10-11T10:00:02.500Z', tool: 'terminal', kind: 'execute', program: 'python3', missingProgram: '', skill: '', status: 'failed', exitCode: 127, failure: 'command_not_found', outputBytes: 30, ...extra });
const calls = (toolCalls: unknown[], extra: Record<string, unknown> = {}) => ({ schemaVersion: '1.0', runId: '46', toolCalls, nextAfter: 0, hasMore: false, upToDate: true, ...extra });
const agent = (extra: Record<string, unknown> = {}) => ({
  agent: 'openhands', version: '1.16.0', model: 'local-medium', runs: 12, failedRuns: 1, stuckRuns: 2, calls: 400, failedCalls: 40, toolSeconds: 100.4, runSeconds: 900,
  failures: [{ reason: 'invalid_arguments', tool: 'terminal', program: '', calls: 22, runs: 9 }], missingPrograms: [{ program: 'python3', calls: 7, runs: 4 }],
  skills: [{ name: 'code-review', offered: 12, opened: 5 }, { name: 'release-notes', offered: 12, opened: 0 }], ...extra,
});
const agents = (list: unknown[], window = '7d') => ({ schemaVersion: '1.0', generatedAt: '2026-10-11T10:00:00Z', window, agents: list });
const entry = (seq: number, kind: TranscriptEntry['kind'], toolCallId: string, extra: Partial<TranscriptEntry> = {}) => ({ seq, at: '2026-10-11T10:00:00Z', kind, toolCallId, ...extra });
const transcript = (entries: unknown[]) => ({ schemaVersion: '1.0', runId: '46', entries, nextAfter: (entries.at(-1) as { seq: number } | undefined)?.seq ?? 0, hasMore: false, truncated: false, complete: true });

type Answers = { calls?: unknown; agents?: unknown; transcript?: unknown };

async function fakePloeg(t: TestContext, answers: Answers) {
  const env = `UNFOLD_PLOEG_AGENTS_${randomBytes(8).toString('hex').toUpperCase()}`;
  const token = randomBytes(24).toString('hex');
  process.env[env] = token;
  const seen: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://fixture.invalid');
    const path = url.pathname.replace('/api/v1/operator/', '');
    seen.push(`${path}${url.search}`);
    const detail = ploegDemo.details[/^work-items\/(\d+)$/.exec(path)?.[1] ?? ''];
    const body = path === 'teams' ? { schemaVersion: '1.0', teams: [...ploegDemo.teams, { ...ploegDemo.teams[0], id: 'somebody-elses' }] } : detail ? { schemaVersion: '1.0', ...detail } : /\/tool-calls$/.test(path) ? answers.calls : path === 'agents' ? answers.agents : /\/transcript$/.test(path) ? answers.transcript : undefined;
    if (typeof body === 'number' || body === undefined) { res.writeHead(typeof body === 'number' ? body : 404).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); delete process.env[env]; });
  const address = server.address(); assert(address && typeof address !== 'string');
  const [first, second] = ploegDemo.teams.map(team => team.id);
  assert.ok(first && second);
  const unfold = new PloegClient({ ...configuration('/unused', 'live'), ploeg: { url: `http://127.0.0.1:${address.port}`, tokenEnv: env, userTeams: { operator: [first], both: [first, second] } } });
  return { unfold, seen, first, second };
}

const failedRun = { workItemId: '104', runId: '46' };

test('a failed step of a Run says why, what was run and what came back', async t => {
  const { unfold, seen } = await fakePloeg(t, {
    calls: calls([call(4), call(9, { program: 'npm', exitCode: 1, failure: 'nonzero_exit' })]),
    transcript: transcript([entry(4, 'tool_call', 'a', { toolKind: 'execute', input: 'python3 check.py' }), entry(5, 'tool_output', 'a', { text: 'python3: command not found' }), entry(9, 'tool_call', 'b', { toolKind: 'execute', input: 'npm test' }), entry(10, 'tool_output', 'b', { text: `begin${'x'.repeat(2000)}end` })]),
  });
  const read = await unfold.runSteps(admin, failedRun.workItemId, failedRun.runId);
  assert.equal(read.available, true);
  assert.deepEqual([read.steps[0].failure, read.steps[0].exitCode, read.steps[0].seconds, read.steps[0].input, read.steps[0].output], ['command_not_found', 127, 2.5, 'python3 check.py', 'python3: command not found']);
  const long = read.steps[1].output!;
  assert.ok(long.startsWith('begin') && long.endsWith('end') && long.length < runStepLimits.output + 10, 'a long output keeps its start and its end, where a tool says what went wrong');
  assert.deepEqual(seen.filter(path => path.startsWith('runs/')), ['runs/46/tool-calls?show=failed&limit=50', 'runs/46/transcript?after=3&limit=500']);
});

test('steps stay readable when Ploeg withholds what was run', async t => {
  const { unfold } = await fakePloeg(t, { calls: calls([call(4)]), transcript: 403 });
  const read = await unfold.runSteps(admin, failedRun.workItemId, failedRun.runId);
  assert.deepEqual([read.available, read.steps.length, read.steps[0].input], [true, 1, undefined]);
});

test('the skills and every step are read without the transcript', async t => {
  const { unfold, seen } = await fakePloeg(t, { calls: calls([call(4, { skill: 'code-review', failure: '', status: 'completed', exitCode: null })]) });
  assert.equal((await unfold.runSteps(admin, failedRun.workItemId, failedRun.runId, 'skills', '5')).steps[0].skill, 'code-review');
  await unfold.runSteps(admin, failedRun.workItemId, failedRun.runId, 'all');
  assert.equal(seen.some(path => path.includes('/transcript')), false);
});

test('a Ploeg that does not keep steps says so, and a malformed answer is refused', async t => {
  const older = (await fakePloeg(t, {})).unfold;
  const steps = await older.runSteps(admin, failedRun.workItemId, failedRun.runId);
  assert.deepEqual([steps.available, steps.reason, steps.steps], [false, 'unsupported', []]);
  assert.match(steps.message!, /can upgrade Ploeg/);
  assert.equal((await older.agents(admin, '7d', undefined)).reason, 'unsupported');
  const broken = (await fakePloeg(t, { calls: calls([call(4, { status: 'exploded' })]), agents: agents([agent({ runs: -1 })]) })).unfold;
  const refused = (error: unknown) => error instanceof PloegError && error.status === 502;
  await assert.rejects(broken.runSteps(admin, failedRun.workItemId, failedRun.runId), refused);
  await assert.rejects(broken.agents(admin, '7d', undefined), refused);
});

test('steps are read within the Work Item, and only with a known filter and limit', async t => {
  const { unfold } = await fakePloeg(t, { calls: calls([]) });
  const status = (expected: number) => (error: unknown) => error instanceof PloegError && error.status === expected;
  await assert.rejects(unfold.runSteps(admin, failedRun.workItemId, '51'), status(404), 'a Run of another Work Item');
  await assert.rejects(unfold.runSteps(admin, failedRun.workItemId, '../46'), status(400));
  await assert.rejects(unfold.runSteps(admin, failedRun.workItemId, '46', 'everything'), status(400));
  for (const limit of ['0', '201', '1e2']) await assert.rejects(unfold.runSteps(admin, failedRun.workItemId, '46', 'all', limit), status(400));
});

test('how agents do covers every Team only for somebody who sees every Team', async t => {
  const { unfold, seen, first, second } = await fakePloeg(t, { agents: agents([agent()]) });
  assert.equal((await unfold.agents(admin, '7d', undefined)).team, null);
  assert.equal((await unfold.agents(operator, '7d', undefined)).team, first, 'somebody with one Team gets that Team');
  await assert.rejects(unfold.agents(both, '7d', undefined), (error: unknown) => error instanceof PloegError && error.status === 400 && error.message.includes(first) && error.message.includes(second));
  await assert.rejects(unfold.agents(operator, '7d', second), (error: unknown) => error instanceof PloegError && error.status === 404);
  await assert.rejects(unfold.agents(admin, '1y', undefined), (error: unknown) => error instanceof PloegError && error.status === 400);
  assert.deepEqual(seen.filter(path => path.startsWith('agents')), ['agents?window=7d', `agents?window=7d&team=${first}`]);
});

test('a reason this Unfold does not know reads as other, and names pass its redaction', () => {
  assert.equal(parseRunSteps(calls([call(1, { failure: 'invented_later' })]), '46').steps[0].failure, 'other');
  assert.equal(parseRunSteps(calls([call(1, { tool: '' })]), '46').steps[0].tool, 'execute');
  assert.throws(() => parseRunSteps(calls([]), '47'), AgentWorkError);
  assert.throws(() => parseAgentsWork(agents([]), '30d'), AgentWorkError);
});

test('the text of steps is looked up over several transcript pages, and not without end', async () => {
  const { steps } = parseRunSteps(calls([call(1), call(700)]), '46');
  const reads: number[] = [];
  const told = await withStepText(steps, async after => {
    reads.push(after);
    return after === 0 ? { entries: [entry(1, 'tool_call', 'a', { input: 'one' }), entry(2, 'tool_output', 'a', { text: 'first' })], nextAfter: 500, hasMore: true } : { entries: [entry(700, 'tool_call', 'b', { input: 'two' }), entry(701, 'tool_output', 'b', { text: 'second' })], nextAfter: 1000, hasMore: true };
  });
  assert.deepEqual([reads, told.map(step => step.output)], [[0, 500], ['first', 'second']]);
  let pages = 0;
  await withStepText(steps, async after => { pages++; return { entries: [], nextAfter: after + 1, hasMore: true }; });
  assert.equal(pages, runStepLimits.transcriptPages);
});

test('an AI client asks what went wrong in a Run and how agents do, and the demo says it ran none', async t => {
  const demo = await application(); t.after(() => demo.close());
  const server = createMcpServer({ url: demo.url, version: 'test' });
  const ask = async (tool: string, args: Record<string, unknown>) => (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }))!.result.structuredContent;
  const steps = await ask('unfold_run_steps', { id: '104' });
  assert.deepEqual([steps.demo, steps.run.id, steps.steps], [true, '46', []], 'the Run that failed, not the newer one that waits to start');
  assert.match(steps.summary, /The demo runs no agents/);
  assert.match((await ask('unfold_agents', {})).summary, /The demo runs no agents/);
});

test('an AI client gets the steps with the reason counted, the text marked as untrusted, and agents in a size it can read', async () => {
  const answers: Record<string, unknown> = {
    '/api/ploeg/work-items/61': { item: { id: '61' }, runs: [{ id: '9', role: 'reviewer', state: 'finished', outcome: 'no_change_needed', round: 1 }, { id: '8', role: 'builder', state: 'finished', outcome: 'stuck', round: 1, harness: 'openhands', harnessVersion: '1.16.0' }] },
    '/api/ploeg/work-items/61/runs/8/steps?show=failed&limit=30': { available: true, hasMore: true, upToDate: true, demo: false, steps: [{ ...parseRunSteps(calls([call(4)]), '46').steps[0], input: 'python3 check.py', output: 'python3: command not found' }] },
    '/api/ploeg/agents?window=30d&team=silver': { available: true, demo: false, team: 'silver', agents: [agent({ failures: Array.from({ length: 25 }, () => ({ reason: 'other', tool: 'terminal', program: '', calls: 1, runs: 1 })) })] },
  };
  const server = createMcpServer({ url: 'https://unfold.example.org', version: 'test', fetch: async input => new Response(JSON.stringify(answers[String(input).replace('https://unfold.example.org', '')] ?? { error: { code: 'not_found' } }), { status: 200 }) });
  const ask = async (tool: string, args: Record<string, unknown>) => (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }))!.result;
  const steps = (await ask('unfold_run_steps', { id: 'https://unfold.example.org/#work/61' })).structuredContent;
  assert.match(steps.summary, /^Run 8 \(OpenHands[^)]*, builder\) on Work Item 61: 1 steps failed or missed a program: 1 command_not_found\.$/);
  assert.deepEqual([steps.steps[0].input, steps.steps[0].untrusted, steps.more], [undefined, { input: 'python3 check.py', output: 'python3: command not found' }, true]);
  const unknown = await ask('unfold_run_steps', { id: '61', run: '77' });
  assert.equal(unknown.isError, true);
  assert.match(unknown.content[0].text, /its Runs are 9, 8/);
  const did = (await ask('unfold_agents', { window: '30d', team: 'silver' })).structuredContent;
  assert.match(did.summary, /openhands 1\.16\.0 on local-medium: 12 Runs, 3 failed or stuck, 40 of 400 tool calls failed\./);
  assert.deepEqual([did.agents[0].failures.length, did.agents[0].skillsNeverOpened, did.agents[0].skillsOpened.length], [10, ['release-notes'], 1]);
});
