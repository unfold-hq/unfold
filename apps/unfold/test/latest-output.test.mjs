import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestOutput, planStep } from '../public/core/latest-output.js';

const at = seconds => new Date(Date.UTC(2026, 11, 24, 12, 0, seconds)).toISOString();
const call = (seq, extra) => ({ seq, at: at(seq), kind: 'tool_call', toolCallId: `call-${seq}`, ...extra });
const said = (seq, text) => ({ seq, at: at(seq), kind: 'message', text });
const byId = (...calls) => new Map(calls.map(entry => [entry.toolCallId, entry]));

test('the last output is the command an agent runs, the file it touched or the last line it wrote', () => {
  const command = call(3, { title: 'Run the tests', toolKind: 'execute', input: 'npm test\n--silent' });
  assert.deepEqual(latestOutput([said(1, 'I look first.'), command], byId(command)), { at: at(3), what: 'npm test' });
  const edit = call(4, { title: 'Edit src/cart.ts', toolKind: 'edit', input: '{"path":"src/cart.ts"}' });
  assert.deepEqual(latestOutput([edit], byId(edit)), { at: at(4), what: 'Edit src/cart.ts' });
  assert.deepEqual(latestOutput([said(5, 'Done reading.\n\n## Now I write the check\n```')]), { at: at(5), what: 'Now I write the check' });
});

test('a call the agent is still writing reads in words instead of as the name of its tool', () => {
  const pending = (title, toolKind) => { const entry = call(3, { title, toolKind, input: toolKind === 'execute' ? '{"cwd":"/work/shop"}' : '{}' }); return latestOutput([entry], byId(entry)).what; };
  assert.deepEqual([pending('read', 'read'), pending('write', 'edit'), pending('bash', 'execute')], ['Reading a file', 'Writing a file', 'Running a command']);
  assert.deepEqual([pending('src/cart.js', 'read'), pending('Makefile', 'read')], ['src/cart.js', 'Makefile']);
});

test('output of a call counts as output and keeps the name of that call', () => {
  const command = call(3, { toolKind: 'execute', input: 'npm test' });
  assert.deepEqual(latestOutput([command, { seq: 9, at: at(9), kind: 'tool_output', toolCallId: 'call-3', text: 'ok 1' }], byId(command)), { at: at(9), what: 'npm test' });
  assert.deepEqual(latestOutput([command, { seq: 8, at: at(8), kind: 'thought', text: 'private words' }], byId(command)), { at: at(8), what: 'Thinking' });
});

test('an agent without output starts, and a stopped recording says nothing', () => {
  assert.deepEqual(latestOutput([{ seq: 1, at: at(1), kind: 'stage', text: 'Harness acp started' }]), { at: at(1), what: 'Starting' });
  assert.deepEqual(latestOutput([said(1, 'Ready.'), { seq: 2, at: at(2), kind: 'stage', text: 'Harness finished' }]), { at: at(2), what: 'Ready.' });
  assert.equal(latestOutput([]), null);
  assert.equal(latestOutput([said(1, 'Working.'), { seq: 2, at: at(2), kind: 'truncated' }]), null);
});

test('the step of a plan is the one in progress, else the first that is not done', () => {
  const plan = (...statuses) => statuses.map((status, index) => ({ content: `Step ${'abcd'[index]}\nmore`, status }));
  assert.deepEqual(planStep(plan('completed', 'in_progress', 'pending')), { number: 2, of: 3, text: 'Step b' });
  assert.deepEqual(planStep(plan('completed', 'pending', 'pending')), { number: 2, of: 3, text: 'Step b' });
  assert.equal(planStep(plan('completed', 'completed')), null);
  assert.equal(planStep(null), null);
});
