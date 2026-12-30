import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionWords, changedLines, shortPath, spokenLine } from '../public/core/action-words.js';

const says = call => { const { did, what, more } = actionWords({ status: 'completed', ...call }); return [did, what, more ? `and ${more} more` : ''].filter(Boolean).join(' | '); };
const shell = (input, extra = {}) => says({ toolKind: 'execute', title: 'bash', input, ...extra });

test('a command reads as what it did, not as its line', () => {
  assert.equal(shell('npm test'), 'Ran tests | npm test');
  assert.equal(shell('cat src/cart/total.js'), 'Read | cart/total.js');
  assert.equal(shell('grep -rn "roundHalf" src | head'), 'Searched for | roundHalf');
  assert.equal(shell('find . -name "*.php"'), 'Looked for | *.php');
  assert.equal(shell('rm src/old.js'), 'Removed | src/old.js');
  assert.equal(shell('sleep 30'), 'Waited | 30 s');
  assert.equal(shell('php vendor/bin/drush cr'), 'Ran | php vendor/bin/drush cr');
});

test('of several commands in one call the most telling one leads and the others are counted', () => {
  assert.equal(shell('cd /workspace/shop && npm test'), 'Ran tests | npm test');
  assert.equal(shell('git add -A && git commit -m "fix(cart): round up" && git push origin HEAD'), 'Committed | fix(cart): round up | and 2 more');
});

test('a tool with a path, a pattern or an address names that', () => {
  assert.equal(says({ toolKind: 'read', title: 'Read', input: '/workspace/shop/src/cart/total.js', paths: ['/workspace/shop/src/cart/total.js'] }), 'Read | cart/total.js');
  assert.equal(says({ toolKind: 'edit', title: 'Write', paths: ['src/new.js'], output: 'new file src/new.js\n@@ line 1: -0 +4 @@' }), 'Created | src/new.js');
  assert.equal(says({ toolKind: 'search', title: 'Grep', input: 'Math.round' }), 'Searched for | Math.round');
  assert.equal(says({ toolKind: 'search', title: 'bash', input: 'grep -nE "^class " app.py' }), 'Searched for | ^class');
  assert.equal(says({ toolKind: 'fetch', title: 'WebFetch', input: 'https://www.example.org/docs/a?b=c' }), 'Opened | example.org');
  assert.equal(says({ toolKind: 'fetch', title: 'WebSearch', input: 'php 8.4 release' }), 'Searched the web for | php 8.4 release');
  assert.equal(says({ toolKind: 'other', title: 'TodoWrite', input: '{}' }), 'Updated its plan');
});

test('a tool of a connected app names the app, the tool and what it was given', () => {
  assert.equal(says({ toolKind: 'other', title: 'mcp__clickup__get_task', input: '{"task_id":"86c"}' }), 'Used ClickUp | Get task · Task id: 86c');
  assert.equal(says({ toolKind: 'other', title: 'mcp__my-notes__find', input: '{}' }), 'Used My notes | Find');
});

test("the agent's own label leads, and one that claims a result stays its own words", () => {
  assert.equal(shell('php x.php', { title: 'Compare both totals' }), 'Compared | both totals');
  assert.equal(says({ toolKind: 'search', title: 'List test classes', input: 'grep -nE "^class " app.py' }), 'Listed | test classes');
  assert.equal(shell('C-c', { title: 'Interrupt stuck process' }), 'Interrupted | stuck process');
  assert.equal(shell('C-c'), 'Interrupted a command');
  assert.equal(shell('php x.php', { title: 'Verify the fix works' }), 'Verify the fix works');
  assert.equal(actionWords({ toolKind: 'execute', title: 'Fix the rounding', input: 'php x.php' }).did, '');
});

test('a failed call was tried, but a command that ran and failed did run', () => {
  assert.equal(says({ toolKind: 'read', title: 'Read', paths: ['a/b.js'], status: 'failed' }), 'Tried to read | a/b.js');
  assert.equal(shell('npm test', { status: 'failed' }), 'Ran tests | npm test');
});

test('a call without a name or input still says something true', () => {
  assert.equal(says({}), 'Used | a tool');
  assert.equal(says({ input: 'go test ./...' }), 'go test ./...');
  assert.equal(says({ toolKind: 'execute' }), 'Ran | a command');
  assert.equal(says({ toolKind: 'read', title: 'read', input: '{}' }), 'Read | a file');
  assert.equal(says({ toolKind: 'fetch', title: 'webfetch', input: '{}' }), 'Opened | a web page');
  assert.equal(says({ toolKind: 'execute', title: 'bash', input: '{"command":"npm' }), 'Ran | a command');
});

test('the same words make one plain line, now or past', () => {
  const words = actionWords({ toolKind: 'execute', title: 'bash', input: 'npm test' });
  assert.equal(spokenLine(words), 'Ran tests: npm test');
  assert.equal(spokenLine(words, { now: true }), 'Running tests: npm test');
  assert.equal(spokenLine(actionWords({ toolKind: 'read', paths: ['src/a.js'] }), { now: true }), 'Reading src/a.js');
});

test('a path is its file and folder, and changed lines are added up from what the edit printed', () => {
  assert.deepEqual([shortPath('/a/b/c/d.js'), shortPath('d.js'), shortPath('')], ['c/d.js', 'd.js', '']);
  assert.deepEqual(changedLines('@@ line 1: -2 +3 @@\n-a\n@@ line 9: -0 +4 @@\n+b'), { added: 7, removed: 2 });
  assert.equal(changedLines('done'), null);
});
