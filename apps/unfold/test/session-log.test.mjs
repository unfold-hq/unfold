import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionCounts, actionLines } from '../public/core/action-lines.js';
import { actionList } from '../public/components/index.js';
import { sessionLog } from '../public/core/session-log.js';
import { roleStatus, sessionNow, workspaceWait } from '../public/core/session-now.js';
import { logPanel } from '../public/screens/session/log.js';
import { stepsPart } from '../public/screens/session/steps.js';
import { words } from './markup-support.mjs';

const at = seconds => new Date(Date.UTC(2026, 11, 30, 9, 0, seconds)).toISOString();
const event = (id, type, data = {}, runId) => ({ id, type, at: at(id), data, ...(runId ? { runId } : {}) });
const started = (id, runId, role, extra = {}) => event(id, 'run.started', { role, mode: 'write', prompt: { objective: 'Fix the rounding.' }, ...extra }, runId);
const roleOf = events => sessionLog(events).find(({ type }) => type === 'role');

test('what one role said and did is one entry, in order, with a message in parts as one item and a call once', () => {
  const [role, ...rest] = sessionLog([
    started(1, 'r1', 'Implementer', { model: { modelId: 'coding' } }),
    event(2, 'message', { partId: 'm1', text: 'I read ' }, 'r1'), event(3, 'message', { partId: 'm1', text: 'the test first.' }, 'r1'),
    event(4, 'tool', { partId: 't1', name: 'bash', command: 'npm test', status: 'running' }, 'r1'), event(5, 'tool.updated', { partId: 't2', name: 'read', input: '{"filePath":"src/order.js"}', status: 'completed' }, 'r1'),
    event(6, 'tool', { partId: 't1', status: 'completed', output: '3 passed' }, 'r1'),
    event(7, 'run.finished', { summary: 'Rounded half up.', verdict: 'approve' }, 'r1'),
  ]);
  assert.deepEqual(rest, []);
  assert.deepEqual([role.name, role.kind, role.model, role.summary, role.verdict, role.endedAt], ['Implementer', 'Implementation', 'coding', 'Rounded half up.', 'approve', at(7)]);
  assert.deepEqual(role.items.map(({ type }) => type), ['message', 'tool', 'tool']);
  assert.equal(role.items[0].text, 'I read the test first.');
  assert.deepEqual([role.items[1].input, role.items[1].status, role.items[1].outputs, role.items[1].at], ['npm test', 'completed', ['3 passed'], at(4)]);
  assert.deepEqual([role.items[2].toolKind, role.items[2].paths], ['read', ['src/order.js']]);
});

test('three uneventful lines of the workbench stand behind one, a milestone never does, and noise is left out', () => {
  const log = sessionLog([event(1, 'session.created'), event(2, 'workspace.requested'), event(3, 'heartbeat'), event(4, 'workspace.ready', { backend: 'demo' }), event(5, 'budget.increased', { amountUsd: 2 }), event(6, 'usage'), event(7, 'session.paused')]);
  assert.deepEqual(log.map(({ type }) => type), ['quiet', 'event', 'event']);
  assert.equal(log[0].entries.length, 3);
  assert.equal(log[0].entries.at(-1).title, 'Workspace ready, demo');
  assert.match(log[1].title, /^Additional authorization: /);
});

test('a person’s instruction stands as theirs, a question stands with the role that asked, and a stop ends the role', () => {
  const log = sessionLog([started(1, 'r1', 'Reviewer', { reviewer: true }), event(2, 'permission', { kind: 'question', title: 'Which mode?', detail: 'Half up or to even?' }, 'r1'), event(3, 'message', { role: 'operator', text: 'Half up.', applies: 'next_execution' }), event(4, 'session.interrupted', { message: 'The runtime stopped.' })]);
  assert.deepEqual(log.map(({ type }) => type), ['role', 'said', 'event']);
  assert.deepEqual([log[0].kind, log[0].endedAt], ['Independent review', at(4)]);
  assert.deepEqual([log[0].items[0].type, log[0].items[0].text, log[0].items[0].detail], ['note', 'Asked you a question', 'Half up or to even?']);
  assert.equal(words(actionList(actionLines(log[0].items, Date.parse(at(59))), { id: 'r' })), 'Asked you a question Half up or to even?', 'waiting for a person is no time an agent worked');
  assert.deepEqual([log[1].text, log[1].next], ['Half up.', true]);
  assert.deepEqual([log[2].tone, log[2].title], ['danger', 'The runtime stopped.']);
});

test('a missed heartbeat says why and that the Run continues, and a lost authority says it is lost', () => {
  const [missed, lost] = sessionLog([event(1, 'execution.heartbeat_missed', { cause: 'timeout', leaseLeftMs: 42000 }), event(2, 'execution.authority_lost', { cause: 'http', status: 409 })]);
  assert.deepEqual([missed.tone, missed.title, missed.text], ['attention', 'Heartbeat to Ploeg missed: Ploeg did not answer in time', 'The Run continues. Lease 42 s left.']);
  assert.deepEqual([lost.tone, lost.title], ['danger', 'Execution authority lost: Ploeg answered 409']);
});

test('a test that fails as it should is no trouble, and a failed one that should pass is', () => {
  const run = (partId, extra) => event(2, 'tool', { partId, name: 'bash', command: 'npm test', status: 'failed', ...extra }, 'r1');
  const counts = extra => actionCounts(actionLines(roleOf([started(1, 'r1', 'Implementer'), run('t1', extra)]).items, Date.parse(at(9)))).trouble;
  assert.equal(counts({ expectedFailure: true }), 0);
  assert.equal(counts({}), 1);
  assert.equal(counts({ expectedFailure: true, status: 'completed' }), 0);
});

const session = (status, runStatus, extra = {}) => ({ id: 's1', status, updatedAt: at(9), runs: [{ id: 'r1', roleName: 'Implementer', mode: 'write', status: 'completed', startedAt: at(1), finishedAt: at(3) }, { id: 'r2', roleName: 'Reviewer', mode: 'read', status: runStatus, startedAt: at(4) }], ...extra });

test('what a session is at names the role and its newest action, or what it waits for', () => {
  const events = [started(4, 'r2', 'Reviewer'), event(5, 'tool', { partId: 't', name: 'bash', command: 'npm test', status: 'running' }, 'r2')];
  const now = sessionNow(session('running', 'running'), events);
  assert.equal(now.head, 'Reviewer is working');
  assert.match(now.sub, /npm test/);
  assert.equal(sessionNow(session('completed', 'completed'), events), null);
  const waiting = [event(6, 'workspace.waiting', { phase: 'reconnecting' })];
  assert.equal(sessionNow(session('running', 'running'), [...events, ...waiting]).head, 'Reviewer waits for its workspace');
  assert.equal(workspaceWait(session('running', 'running'), [...waiting, event(7, 'workspace.reconnected')]), null);
  assert.equal(sessionNow(session('exporting', 'completed'), events).head, 'Preparing the repository handoff');
});

test('a role never reads as working in a session that is paused, stopped or failed', () => {
  const events = [started(4, 'r2', 'Reviewer')];
  for (const [status, said] of [['paused', 'Paused'], ['interrupted', 'Stopped'], ['failed', 'Failed']]) {
    const model = { session: session(status, 'running'), events, now: Date.parse(at(60)), bootstrap: {} };
    assert.equal(roleStatus(model.session.runs[1], model.session), status);
    for (const html of [stepsPart(model), logPanel(model)]) {
      assert.match(words(html), new RegExp(`Reviewer.*${said}`), status);
      assert.doesNotMatch(words(html), /Working/, status);
    }
  }
  assert.match(words(logPanel({ session: session('running', 'running'), events, now: Date.parse(at(60)) })), /Reviewer Working/);
});
