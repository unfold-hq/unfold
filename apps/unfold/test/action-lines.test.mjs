import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionCounts, actionLines, everyLine, latestAction } from '../public/core/action-lines.js';

const at = seconds => new Date(Date.UTC(2026, 11, 30, 9, 0, seconds)).toISOString();
const ms = seconds => Date.parse(at(seconds));
const tool = (seconds, toolKind, input, extra = {}) => ({ type: 'tool', key: `c${seconds}`, id: `call-${seconds}`, at: at(seconds), toolKind, title: toolKind === 'execute' ? 'bash' : toolKind, input, status: 'completed', paths: [], outputs: [], clipped: false, ...extra });
const read = (seconds, path) => tool(seconds, 'read', path, { paths: [path] });
const said = (seconds, text, type = 'message') => ({ type, key: `e${seconds}`, at: at(seconds), text });
const kinds = lines => lines.map(line => line.type);

test('three or more reads and searches after each other are one line that holds them, with the thoughts between', () => {
  const lines = actionLines([read(1, 'a/one.js'), said(2, 'Hm.', 'thought'), read(3, 'a/two.js'), tool(4, 'search', 'total'), tool(5, 'execute', 'npm test')], ms(9));
  assert.deepEqual(kinds(lines), ['group', 'call']);
  assert.equal(lines[0].words.did, 'Read and searched');
  assert.equal(lines[0].words.what, 'a/one.js, a/two.js');
  assert.equal(lines[0].calls, 3);
  assert.equal(lines[0].seconds, 4);
  assert.deepEqual(kinds(everyLine(lines)), ['call', 'thought', 'call', 'call', 'call']);
});

test('two reads stay two lines, and what the agent says breaks a group', () => {
  assert.deepEqual(kinds(actionLines([read(1, 'a.js'), read(2, 'b.js')], ms(3))), ['call', 'call']);
  assert.deepEqual(kinds(actionLines([read(1, 'a.js'), read(2, 'b.js'), said(3, 'Found it.'), read(4, 'c.js')], ms(5))), ['call', 'call', 'said', 'call']);
});

test('calls that say the same are one line with their number, except a failed one', () => {
  const edit = (seconds, extra) => tool(seconds, 'edit', '', { paths: ['src/a.js'], outputs: ['edit src/a.js\n@@ line 1: -1 +2 @@'], ...extra });
  const [group, ...rest] = actionLines([edit(1), edit(2)], ms(3));
  assert.deepEqual([group.type, group.calls, group.lines, rest.length], ['group', 2, { added: 4, removed: 2 }, 0]);
  assert.deepEqual(kinds(actionLines([edit(1), edit(2, { status: 'failed' }), edit(3)], ms(4))), ['call', 'call', 'call']);
});

test('a failed read is never hidden in a group', () => {
  const lines = actionLines([read(1, 'a.js'), read(2, 'b.js'), { ...read(3, 'c.js'), status: 'failed' }, read(4, 'd.js')], ms(5));
  assert.deepEqual(kinds(lines), ['call', 'call', 'call', 'call']);
  assert.deepEqual(actionCounts(lines), { actions: 4, trouble: 1 });
});

test('a test run that printed a failure is trouble, also when its command ended well', () => {
  const [line] = actionLines([tool(1, 'execute', 'npm test', { outputs: ['ℹ tests 3\nℹ pass 2\nℹ fail 1'] })], ms(70));
  assert.deepEqual([line.tests, line.trouble, line.seconds], ['failed', true, 69]);
});

test('only the last call of a working agent runs, and the newest action says so', () => {
  const calls = [tool(1, 'execute', 'npm test', { status: null }), tool(5, 'execute', 'npm test', { status: null })];
  assert.deepEqual(actionLines(calls, ms(9), { working: true }).flatMap(line => line.rows ?? [line]).map(line => line.running), [false, true]);
  assert.equal(latestAction(actionLines(calls, ms(9), { working: true })), 'Running tests: npm test');
  assert.equal(latestAction(actionLines(calls, ms(9))), 'Ran tests: npm test');
  assert.equal(latestAction(actionLines([said(1, 'Hello.')], ms(2))), '');
});

test('an unknown time stays unknown', () => {
  const [line] = actionLines([{ ...read(1, 'a.js'), at: null }], null);
  assert.deepEqual([line.at, line.seconds], [null, null]);
});

test('what did not reach Ploeg is said in its place', () => {
  const lines = actionLines([{ type: 'gap', key: 'g', missing: 1 }, { type: 'truncated', key: 't', text: '' }], null);
  assert.deepEqual(lines.map(line => line.text), ['1 entry did not reach Ploeg here.', 'The recording reached its limit and stopped here.']);
});

test('an input its line does not say in full is kept to open, and a path is not', () => {
  const inputOf = (kind, input, extra) => actionLines([tool(1, kind, input, extra)], ms(2))[0].command;
  assert.equal(inputOf('search', '^class ', { title: 'List test classes' }), '^class');
  assert.equal(inputOf('fetch', 'https://www.example.org/docs/a', { title: 'WebFetch' }), 'https://www.example.org/docs/a');
  assert.equal(inputOf('search', 'total', { title: 'Grep' }), '');
  assert.equal(inputOf('other', '{}', { title: 'TodoWrite' }), '');
  assert.equal(inputOf('read', '/workspace/shop/src/a.js', { paths: ['src/a.js'] }), '');
});
