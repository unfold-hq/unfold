import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenCodeRuntime, type RuntimeWorkspaces } from '../src/runtime/opencode.ts';
import type { AppConfig, ExecutionContext, RuntimeEvent, Workspace } from '../src/types.ts';
import { RuntimeFailure } from '../src/failures.ts';
import { executionFixture } from './runtime-fixture.ts';

const workspace: Workspace = { id: 'ws', backend: 'local', directory: '/workspace/repo', endpoint: 'http://agent.test:4096' };
const manager: RuntimeWorkspaces = {
  prepare: async () => ({ ...workspace }), credentials: () => ({ username: 'opencode', password: 'workspace-secret' }),
  executionEnvironment: () => ({}), dispose: async () => {},
};
const config = { models: [{ id: 'coding', providerId: 'litellm', modelId: 'coding', name: 'Coding' }], runtime: { timeoutMs: 3000 } } as AppConfig;
function context(events: RuntimeEvent[], signal = new AbortController().signal): ExecutionContext {
  return executionFixture({ runtime: 'opencode', role: { id: 'reviewer', name: 'Reviewer', mode: 'read', instruction: 'Review the evidence' }, workspace: { ...workspace }, verify: ['npm', 'test'], prompt: 'Review the change', emit: event => { events.push(event); }, signal });
}

function wire(options: { failPrompt?: boolean; waiting?: boolean; incomplete?: boolean; toolCommand?: string; failPermissionList?: number; agentError?: { name: string; message: string } } = {}) {
  const calls: Array<{ path: string; method: string; body: any }> = [];
  let submitted = false;
  let permission = options.waiting ?? false;
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get('directory'), '/workspace/repo');
    assert.equal((init?.headers as any).Authorization, `Basic ${Buffer.from('opencode:workspace-secret').toString('base64')}`);
    assert.equal(init?.redirect, 'error');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path: url.pathname, method: init?.method ?? 'GET', body });
    const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
    if (url.pathname === '/event') return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('data: {"id":"evt_connected","type":"server.connected","properties":{}}\n\n')); controller.close(); } }), { headers: { 'Content-Type': 'text/event-stream' } });
    if (url.pathname === '/session') return json({ id: 'ses_native' });
    if (url.pathname.endsWith('/prompt_async')) {
      assert.deepEqual(body.model, { providerID: 'litellm', modelID: 'coding' });
      assert.equal(body.parts[0].type, 'text');
      submitted = true;
      return options.failPrompt ? new Response('secret-provider-error', { status: 503 }) : new Response(null, { status: 204 });
    }
    if (url.pathname === '/permission/perm_one/reply') { permission = false; return json(true); }
    if (url.pathname === '/session/status') return json(permission ? { ses_native: { type: 'busy' } } : {});
    if (url.pathname === '/permission' && submitted && options.failPermissionList) return new Response('secret-opencode-body', { status: options.failPermissionList });
    if (url.pathname === '/permission') return json(submitted && permission ? [{ id: 'perm_one', sessionID: 'ses_native', permission: 'read', patterns: ['README.md'], always: ['README.md'], metadata: {} }] : []);
    if (url.pathname === '/question' || url.pathname.endsWith('/children')) return json([]);
    if (url.pathname.endsWith('/message') && submitted && options.agentError) return json([{ info: { id: 'msg_failed', role: 'assistant', sessionID: 'ses_native', parentID: 'msg_user', time: { created: 1 }, error: options.agentError }, parts: [] }]);
    if (url.pathname.endsWith('/message')) return json(submitted && !permission ? [{ info: { id: 'msg_answer', role: 'assistant', sessionID: 'ses_native', parentID: 'msg_user', time: { created: 1, completed: 2 }, finish: options.incomplete ? 'tool-calls' : 'stop', cost: 0.02, tokens: { input: 10, output: 20 } }, parts: [{ type: 'text', text: '```json\n{"verdict":"approve","summary":"Inspected the supplied evidence"}\n```' }, ...(options.toolCommand ? [{ type: 'tool', tool: 'bash', state: { status: 'completed', input: { command: options.toolCommand }, output: 'Actual verification output' } }] : [])] }] : []);
    if (url.pathname.endsWith('/diff')) return json([{ file: 'README.md', before: 'before', after: 'after', additions: 1, deletions: 1 }]);
    if (url.pathname.endsWith('/abort')) return json(true);
    throw new Error(`Unexpected wire request ${url.pathname}`);
  }) as typeof fetch;
  return { fetcher, calls };
}

test('OpenCode creates native session, submits once, reconciles final answer and real native diff', async () => {
  const events: RuntimeEvent[] = [];
  const fake = wire();
  const runtime = new OpenCodeRuntime(config, manager, fake.fetcher);
  const result = await runtime.execute(context(events));
  assert.equal(result.nativeId, 'ses_native');
  assert.equal(result.verdict, 'approve');
  assert.equal(result.costUsd, 0.02);
  assert.equal(result.artifacts.find(artifact => artifact.kind === 'diff')?.content.includes('README.md'), true);
  assert.equal(fake.calls.filter(call => call.path.endsWith('/prompt_async')).length, 1);
  assert.deepEqual(events.find(event => event.type === 'native.session')?.data, { nativeId: 'ses_native' });
  assert.equal(fake.calls.find(call => call.path === '/session')?.body.permission.find((rule: any) => rule.permission === 'task').action, 'deny');
});

test('OpenCode exposes native approval identifiers and resumes after actual permission response', async () => {
  const events: RuntimeEvent[] = [];
  const fake = wire({ waiting: true });
  const runtime = new OpenCodeRuntime(config, manager, fake.fetcher);
  const ctx = context(events);
  ctx.emit = event => {
    events.push(event);
    if (event.type === 'permission') void runtime.respond(ctx.workspace, { ...event.data, id: 'local', sessionId: 'session', runId: 'run' } as any, { decision: 'once' });
  };
  const result = await runtime.execute(ctx);
  assert.equal(result.verdict, 'approve');
  assert.equal(events.some(event => event.type === 'permission' && event.data.nativeId === 'perm_one'), true);
  assert.deepEqual(fake.calls.find(call => call.path === '/permission/perm_one/reply')?.body, { reply: 'once' });
});

test('OpenCode never retries an ambiguous paid prompt and excludes raw error bodies', async () => {
  const fake = wire({ failPrompt: true });
  const runtime = new OpenCodeRuntime(config, manager, fake.fetcher);
  await assert.rejects(runtime.execute(context([])), error => error instanceof RuntimeFailure && error.category === 'prompt_acceptance_unknown' && error.promptAcceptance === 'unknown' && !JSON.stringify(error).includes('secret-provider-error'));
  assert.equal(fake.calls.filter(call => call.path.endsWith('/prompt_async')).length, 1);
  assert.equal(fake.calls.some(call => call.path.endsWith('/abort')), true);
});

test('a call that fails during a turn names itself in the failure, without the response body', async () => {
  const runtime = new OpenCodeRuntime(config, manager, wire({ failPermissionList: 500 }).fetcher);
  await assert.rejects(runtime.execute(context([])), error => error instanceof RuntimeFailure && error.category === 'harness_rejected' && error.stage === 'execution' && error.promptAcceptance === 'accepted' && error.httpStatus === 500 && error.detail === 'GET /permission answered HTTP 500' && !JSON.stringify(error).includes('secret-opencode-body'));
});

test('a pending permission OpenCode cannot list arrives through the event stream and the turn finishes after the reply', async () => {
  const events: RuntimeEvent[] = [];
  const asked = { id: 'perm_one', sessionID: 'ses_native', permission: 'grep', patterns: ['Run the unit tests'], always: ['*'], metadata: { pattern: 'Run the unit tests' } };
  let waiting = true;
  let streamed = false;
  let listRefused: () => void = () => {};
  const refused = new Promise<void>(resolve => { listRefused = resolve; });
  const calls: string[] = [];
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? 'GET'} ${url.pathname}`);
    if (url.pathname === '/event') {
      const frames = streamed ? '' : `data: ${JSON.stringify({ id: 'evt_asked', type: 'permission.asked', properties: asked })}\n\n`;
      streamed = true;
      return new Response(frames, { headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (url.pathname === '/session') return json({ id: 'ses_native' });
    if (url.pathname.endsWith('/prompt_async')) return new Response(null, { status: 204 });
    if (url.pathname === '/permission/perm_one/reply') { waiting = false; return json(true); }
    if (url.pathname === '/permission' && waiting) listRefused();
    if (url.pathname === '/permission') return waiting ? new Response('{"name":"BadRequest","data":{"message":"Expected JSON value, got undefined"}}', { status: 400 }) : json([]);
    if (url.pathname === '/session/status') return json(waiting ? { ses_native: { type: 'busy' } } : {});
    if (url.pathname === '/question' || url.pathname.endsWith('/children')) return json([]);
    if (url.pathname === '/session/ses_native/message') return json(waiting || !calls.includes('POST /session/ses_native/prompt_async') ? [] : [{ info: { id: 'msg_answer', role: 'assistant', sessionID: 'ses_native', parentID: 'msg_user', time: { created: 1, completed: 2 }, finish: 'stop', cost: 0.01, tokens: { input: 1, output: 1 } }, parts: [{ type: 'text', text: '```json\n{"verdict":"approve","summary":"Found the line"}\n```' }] }]);
    if (url.pathname.endsWith('/diff')) return json([]);
    if (url.pathname.endsWith('/abort')) return json(true);
    throw new Error(`Unexpected wire request ${url.pathname}`);
  }) as typeof fetch;
  const runtime = new OpenCodeRuntime(config, manager, fetcher);
  const ctx = context(events);
  ctx.emit = event => {
    events.push(event);
    if (event.type === 'permission') void refused.then(() => runtime.respond(ctx.workspace, { ...event.data, id: 'local', sessionId: 'session', runId: 'run' } as any, { decision: 'once' }));
  };
  const logged: string[] = [];
  const original = console.error;
  console.error = (...line: unknown[]) => { logged.push(line.map(String).join(' ')); };
  let result;
  try { result = await runtime.execute(ctx); } finally { console.error = original; }
  assert.equal(result.verdict, 'approve');
  assert.equal(events.filter(event => event.type === 'runtime.permission_list_unreadable').length, 1, 'the session records once that the list could not be read');
  assert.equal(logged.filter(line => line.includes('"event":"runtime.permission_list_unreadable"') && line.includes('"session":"session"')).length, 1, logged.join('\n'));
  assert.equal(events.find(event => event.type === 'permission' && event.data.nativeId === 'perm_one')?.data.permission, 'grep', 'the request names which permission it asks for');
  assert.equal(calls.includes('POST /permission/perm_one/reply'), true);
  assert.ok(calls.indexOf('GET /permission') < calls.indexOf('POST /permission/perm_one/reply'));
});

test('an error OpenCode reports on the assistant message is kept in the failure', async () => {
  const runtime = new OpenCodeRuntime(config, manager, wire({ agentError: { name: 'UnknownError', message: 'tool grep failed' } }).fetcher);
  await assert.rejects(runtime.execute(context([])), error => error instanceof RuntimeFailure && error.category === 'harness_rejected' && error.promptAcceptance === 'accepted' && error.detail === 'UnknownError: tool grep failed');
});

test('OpenCode interruption aborts native run and does not turn cancellation into retry', async () => {
  const fake = wire({ waiting: true });
  const controller = new AbortController();
  const runtime = new OpenCodeRuntime(config, manager, fake.fetcher);
  const ctx = context([], controller.signal);
  ctx.emit = event => { if (event.type === 'permission') controller.abort(); };
  await assert.rejects(runtime.execute(ctx), { name: 'AbortError' });
  assert.equal(fake.calls.filter(call => call.path.endsWith('/prompt_async')).length, 1);
});

test('OpenCode cannot complete on HTTP acceptance or a completed tool-call message', async () => {
  const fake = wire({ incomplete: true });
  const runtime = new OpenCodeRuntime({ ...config, runtime: { ...config.runtime, timeoutMs: 80 } }, manager, fake.fetcher);
  await assert.rejects(runtime.execute(context([])), /configured time limit/);
  assert.equal(fake.calls.some(call => call.path.endsWith('/diff')), false);
});

test('OpenCode supplies verification argv and captures only its actual completed tool output', async () => {
  for (const [toolCommand, expected] of [['npm test', true], ['npm', false], ['echo npm test', false]] as const) {
    const fake = wire({ toolCommand });
    const runtime = new OpenCodeRuntime(config, manager, fake.fetcher);
    const ctx = context([]);
    ctx.role.mode = 'write';
    const result = await runtime.execute(ctx);
    assert.equal(result.artifacts.some(artifact => artifact.kind === 'test' && artifact.content === 'Actual verification output'), expected);
    assert.match(fake.calls.find(call => call.path.endsWith('/prompt_async'))!.body.parts[0].text, /\["npm","test"\]/);
  }
});

test('OpenCode recovery releases managed workers when their in-memory native credentials are unavailable', async () => {
  let released = 0;
  const recoveredManager = { ...manager, credentials: () => undefined, dispose: async () => { released++; } };
  const runtime = new OpenCodeRuntime(config, recoveredManager, (async () => { throw new Error('Unauthenticated abort must not be attempted'); }) as typeof fetch);
  await runtime.interrupt({ ...workspace, nativeSessionId: 'ses_recovered' });
  assert.equal(released, 1);
});

test('OpenCode interruption reports native abort failures to the controller', async () => {
  const runtime = new OpenCodeRuntime(config, manager, (async () => new Response('private-error', { status: 503 })) as typeof fetch);
  await assert.rejects(runtime.interrupt({ ...workspace, nativeSessionId: 'ses_native' }), error => error instanceof RuntimeFailure && error.category === 'harness_rejected' && error.httpStatus === 503);
});

test('automatic approval creates the native session with allow rules and keeps the read-role denials', async () => {
  const events: RuntimeEvent[] = [];
  const fake = wire();
  const runtime = new OpenCodeRuntime(config, manager, fake.fetcher);
  const ctx = context(events);
  ctx.session = { ...ctx.session, approval: 'auto' };
  await runtime.execute(ctx);
  const rules = fake.calls.find(call => call.path === '/session')?.body.permission;
  assert.equal(rules.find((rule: any) => rule.permission === '*').action, 'allow');
  assert.equal(rules.find((rule: any) => rule.permission === 'edit').action, 'deny');
  assert.equal(rules.find((rule: any) => rule.permission === 'bash').action, 'deny');
  const writer = context(events);
  writer.session = { ...writer.session, approval: 'auto' };
  writer.role = { id: 'builder', name: 'Builder', mode: 'write', instruction: 'Build' };
  const second = wire();
  await new OpenCodeRuntime(config, manager, second.fetcher).execute(writer);
  const writerRules = second.calls.find(call => call.path === '/session')?.body.permission;
  assert.deepEqual(writerRules, [{ permission: '*', pattern: '*', action: 'allow' }, { permission: 'external_directory', pattern: '*', action: 'deny' }]);
});

test('the report drops the verdict block, the transcript keeps every part, and tool events carry their input and error', async () => {
  const { withoutVerdictBlock, transcript } = await import('../src/runtime/opencode.ts');
  assert.equal(withoutVerdictBlock('Found it in a.ts:12.\n\n```json\n{"verdict":"approve","summary":"ok"}\n```'), 'Found it in a.ts:12.');
  assert.equal(withoutVerdictBlock('{"verdict":"inconclusive","summary":"Nothing to review."}'), 'Nothing to review.');
  assert.equal(withoutVerdictBlock('plain text'), 'plain text');
  const text = transcript('Analyst', [{ info: { id: 'm1', role: 'assistant', sessionID: 's', time: { created: 0 }, modelID: 'claude-sonnet-5', providerID: 'gateway' }, parts: [
    { type: 'reasoning', text: 'think first' },
    { type: 'tool', tool: 'grep', state: { status: 'error', input: { pattern: 'litellm' }, error: 'ripgrep failed with code 127' } },
    { type: 'tool', tool: 'read', state: { status: 'completed', input: { filePath: 'a.yaml' }, output: 'tag: v1.100.0', title: 'a.yaml' } },
    { type: 'text', text: 'The tag is v1.100.0.' },
  ] }] as any);
  assert.ok(text.includes('# Analyst transcript'));
  assert.ok(text.includes('gateway/claude-sonnet-5'));
  assert.ok(text.includes('> think first'));
  assert.ok(text.includes('### tool grep · error'));
  assert.ok(text.includes('Error: ripgrep failed with code 127'));
  assert.ok(text.includes('### tool read · completed · a.yaml'));
  assert.ok(text.includes('tag: v1.100.0'));
  const events: RuntimeEvent[] = [];
  const fake = wire({ toolCommand: 'npm test' });
  const result = await new OpenCodeRuntime(config, manager, fake.fetcher).execute(context(events));
  assert.ok(result.artifacts.some(artifact => artifact.kind === 'transcript' && artifact.content.includes('# Reviewer transcript')));
  assert.equal(result.summary.includes('"verdict"'), false);
});

function continuingWire(messages: unknown[]) {
  const calls: string[] = [];
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? 'GET'} ${url.pathname}`);
    const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
    if (url.pathname === '/event') return new Response(new ReadableStream({ start(controller) { controller.close(); } }), { headers: { 'Content-Type': 'text/event-stream' } });
    if (url.pathname === '/session/status') return json({});
    if (url.pathname === '/permission' || url.pathname === '/question' || url.pathname.endsWith('/children') || url.pathname.endsWith('/diff')) return json([]);
    if (url.pathname === '/session/ses_native/message') return json(messages);
    if (url.pathname.endsWith('/abort')) return json(true);
    throw new Error(`Unexpected wire request ${url.pathname}`);
  }) as typeof fetch;
  return { fetcher, calls };
}

const answeredBeforeRestart = { info: { id: 'msg_before', role: 'assistant', sessionID: 'ses_native', time: { created: 1, completed: 2 }, finish: 'stop', cost: 0.5 }, parts: [{ type: 'text', text: 'An answer to an earlier prompt' }] };
const latestPrompt = { info: { id: 'msg_prompt', role: 'user', sessionID: 'ses_native', time: { created: 3 } }, parts: [{ type: 'text', text: 'Review the change' }] };
const answeredAfterRestart = { info: { id: 'msg_after', role: 'assistant', sessionID: 'ses_native', parentID: 'msg_prompt', time: { created: 4, completed: 5 }, finish: 'stop', cost: 0.03 }, parts: [{ type: 'text', text: '```json\n{"verdict":"approve","summary":"Finished while the workbench restarted"}\n```' }] };

test('a continuing turn observes the accepted prompt to its answer and never prompts again', async () => {
  const events: RuntimeEvent[] = [];
  const fake = continuingWire([answeredBeforeRestart, latestPrompt, answeredAfterRestart]);
  const runtime = new OpenCodeRuntime(config, manager, fake.fetcher);
  const turn = context(events);
  turn.run.nativeId = 'ses_native';
  const result = await runtime.execute({ ...turn, continuing: true });
  assert.equal(result.summary, 'Finished while the workbench restarted');
  assert.equal(result.costUsd, 0.03, 'an answer from before the latest prompt is not this turn\'s');
  assert.equal(fake.calls.some(call => call.endsWith('/prompt_async') || call === 'POST /session'), false);
  assert.equal(events.some(event => event.type === 'native.session' && event.data.prompted === true), false);
});

test('a continuing turn without a native session or an accepted prompt is refused instead of guessed', async () => {
  const runtime = new OpenCodeRuntime(config, manager, continuingWire([answeredBeforeRestart]).fetcher);
  const unprompted = context([]);
  unprompted.run.nativeId = 'ses_native';
  await assert.rejects(runtime.execute({ ...unprompted, continuing: true }), (error: RuntimeFailure) => error.category === 'harness_rejected');
  await assert.rejects(runtime.execute({ ...context([]), continuing: true }), (error: RuntimeFailure) => error.category === 'harness_rejected');
});

test('a new turn records that its prompt was accepted, so a restart knows it may continue it', async () => {
  const events: RuntimeEvent[] = [];
  await new OpenCodeRuntime(config, manager, wire().fetcher).execute(context(events));
  assert.deepEqual(events.filter(event => event.type === 'native.session').map(event => event.data), [{ nativeId: 'ses_native' }, { nativeId: 'ses_native', prompted: true }]);
});

function answerAfter(ms: number, signal: AbortSignal | null | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = Number.isFinite(ms) ? setTimeout(resolve, ms) : undefined;
    signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}

function coldStart(delays: { session?: number; firstMessages?: number }): { fetcher: typeof fetch } {
  const fake = wire();
  let messagesRead = false;
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path === '/session' && delays.session) await answerAfter(delays.session, init?.signal);
    if (path.endsWith('/message') && !messagesRead && delays.firstMessages) { messagesRead = true; await answerAfter(delays.firstMessages, init?.signal); }
    return fake.fetcher(input, init);
  }) as typeof fetch;
  return { fetcher };
}

const coldLimits = { requestMs: 100, sessionOpenMs: 600 };

test('a fresh OpenCode that bootstraps its directory for longer than an ordinary request still opens the session and finishes', async () => {
  const runtime = new OpenCodeRuntime(config, manager, coldStart({ session: 350 }).fetcher, coldLimits);
  const result = await runtime.execute(context([]));
  assert.equal(result.nativeId, 'ses_native');
  assert.equal(result.verdict, 'approve');
});

test('a session open that never answers fails as a runtime timeout whose detail names the timer and the elapsed time', async () => {
  const runtime = new OpenCodeRuntime(config, manager, coldStart({ session: Infinity }).fetcher, coldLimits);
  await assert.rejects(runtime.execute(context([])), (error: unknown) => {
    assert.ok(error instanceof RuntimeFailure);
    assert.equal(error.category, 'timeout');
    assert.equal(error.stage, 'runtime');
    assert.equal(error.promptAcceptance, 'not_submitted');
    assert.match(error.detail ?? '', /^opencode\.session_open fired: POST \/session got no answer after \d+ ms against a limit of 600 ms$/);
    return true;
  });
});

test('opening the session and reading its first messages share one deadline instead of each getting their own', async () => {
  const runtime = new OpenCodeRuntime(config, manager, coldStart({ session: 400, firstMessages: Infinity }).fetcher, coldLimits);
  const started = Date.now();
  await assert.rejects(runtime.execute(context([])), (error: unknown) => {
    assert.ok(error instanceof RuntimeFailure);
    const elapsed = Number(/after (\d+) ms/.exec(error.detail ?? '')?.[1]);
    assert.match(error.detail ?? '', /^opencode\.session_open fired: GET \/session\/ses_native\/message got no answer/);
    assert.ok(elapsed >= 590 && elapsed < 900, `elapsed ${elapsed} ms`);
    return true;
  });
  assert.ok(Date.now() - started < 900);
});

test('a workspace that stops answering during the turn fails as lost, not as a turn that ran too long', async () => {
  const fake = wire();
  let prompted = false;
  const lost = (async (input: URL | RequestInfo, init?: RequestInit) => {
    if (prompted) await answerAfter(Infinity, init?.signal);
    prompted ||= new URL(String(input)).pathname.endsWith('/prompt_async');
    return fake.fetcher(input, init);
  }) as typeof fetch;
  const runtime = new OpenCodeRuntime({ ...config, runtime: { ...config.runtime, timeoutMs: 600 } }, manager, lost, coldLimits);
  await assert.rejects(runtime.execute(context([])), (error: unknown) => {
    assert.ok(error instanceof RuntimeFailure);
    assert.deepEqual([error.category, error.stage, error.promptAcceptance], ['connectivity', 'execution', 'accepted']);
    assert.equal(error.message, 'The workspace stopped answering while the agent worked.');
    assert.match(error.detail ?? '', /^opencode\.request fired: GET /);
    return true;
  });
});

test('an ordinary request that outlasts its own limit names opencode.request in the failure', async () => {
  const silent = (async (_input: URL | RequestInfo, init?: RequestInit) => { await answerAfter(Infinity, init?.signal); return new Response(null, { status: 204 }); }) as typeof fetch;
  const runtime = new OpenCodeRuntime(config, manager, silent, coldLimits);
  await assert.rejects(runtime.respond({ ...workspace }, { id: 'local', sessionId: 'session', runId: 'run', nativeId: 'perm_one', kind: 'permission', title: 'Allow', detail: '' }, { decision: 'once' }), (error: unknown) => {
    assert.ok(error instanceof RuntimeFailure);
    assert.match(error.detail ?? '', /^opencode\.request fired: POST \/permission\/perm_one\/reply got no answer after \d+ ms against a limit of 100 ms$/);
    return true;
  });
});
