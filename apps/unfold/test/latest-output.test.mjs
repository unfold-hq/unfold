import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestOutput, planStep } from '../public/core/latest-output.js';

const at = seconds => new Date(Date.UTC(2026, 11, 24, 12, 0, seconds)).toISOString();
const call = (seq, extra) => ({ seq, at: at(seq), kind: 'tool_call', toolCallId: `call-${seq}`, ...extra });
const said = (seq, text) => ({ seq, at: at(seq), kind: 'message', text });
const byId = (...calls) => new Map(calls.map(entry => [entry.toolCallId, entry]));

test('the last output is what an agent does, in the words of its list, or the last line it wrote', () => {
  const command = call(3, { title: 'bash', toolKind: 'execute', input: 'npm test\n--silent' });
  assert.deepEqual(latestOutput([said(1, 'I look first.'), command], byId(command)), { at: at(3), what: 'Running tests: npm test' });
  const edit = call(4, { title: 'Edit src/cart.ts', toolKind: 'edit', input: '{"path":"src/cart.ts"}' });
  assert.deepEqual(latestOutput([edit], byId(edit)), { at: at(4), what: 'Changing src/cart.ts' });
  assert.deepEqual(latestOutput([said(5, 'Done reading.\n\n## Now I write the check\n```')]), { at: at(5), what: 'Now I write the check' });
});

test('a call the agent is still writing says what it is about to do', () => {
  const pending = (title, toolKind) => { const entry = call(3, { title, toolKind, input: toolKind === 'execute' ? '{"cwd":"/work/shop"}' : '{}' }); return latestOutput([entry], byId(entry)).what; };
  assert.deepEqual([pending('read', 'read'), pending('write', 'edit'), pending('bash', 'execute'), pending('grep', 'search'), pending('webfetch', 'fetch')], ['Reading a file', 'Writing a file', 'Running a command', 'Looking in the code', 'Opening a web page']);
  assert.deepEqual([pending('src/cart.js', 'read'), pending('Makefile', 'read')], ['Reading src/cart.js', 'Reading Makefile']);
});

test('a call with its result is in the past, and one that still prints is not', () => {
  const command = call(3, { toolKind: 'execute', input: 'npm test' });
  const output = status => ({ seq: 9, at: at(9), kind: 'tool_output', toolCallId: 'call-3', text: 'ok 1', ...(status ? { status } : {}) });
  assert.deepEqual(latestOutput([command, output()], byId(command)), { at: at(9), what: 'Ran tests: npm test' });
  assert.equal(latestOutput([command, output('in_progress')], byId(command)).what, 'Running tests: npm test');
  assert.equal(latestOutput([{ ...command, status: 'completed' }], byId({ ...command, status: 'completed' })).what, 'Ran tests: npm test');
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
