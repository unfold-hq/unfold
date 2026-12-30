import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionList, actionNow, actionPlan } from '../public/components/action-list.js';
import { actionLines } from '../public/core/action-lines.js';

const at = seconds => new Date(Date.UTC(2026, 11, 30, 9, 0, seconds)).toISOString();
const now = Date.parse(at(600));
const tool = (seconds, toolKind, input, extra = {}) => ({ type: 'tool', key: `c${seconds}`, id: `call-${seconds}`, at: at(seconds), toolKind, title: 'bash', input, status: 'completed', paths: [], outputs: [], clipped: false, ...extra });
const draw = (items, options = {}) => actionList(actionLines(items, now), { id: 'run-1', now, ...options });
const text = html => html.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('a line opens only when there is more to see', () => {
  const plain = draw([tool(1, 'read', 'a/b.js', { paths: ['a/b.js'] })]);
  assert.doesNotMatch(plain, /<details|<svg/);
  const more = draw([tool(1, 'read', 'a/b.js', { paths: ['a/b.js'], outputs: ['one line'] })]);
  assert.match(more, /<details id="run-1-c1"><summary/);
});

test('what went wrong stands open and says so in words', () => {
  const html = draw([tool(1, 'execute', 'make image', { status: 'failed', outputs: ['no space left'] })]);
  assert.match(html, /<li class="action-list-item is-call" data-trouble><details id="run-1-c1" open>/);
  assert.match(text(html), /Failed/);
  assert.match(text(html), /no space left/);
});

test('text of an agent is escaped everywhere it stands', () => {
  const html = draw([tool(1, 'execute', 'echo "<img src=x>"', { outputs: ['<script>1</script>'] }), { type: 'message', key: 'e2', at: at(2), text: '<b>bold</b>' }, { type: 'stage', key: 'e3', at: at(3), text: '<i>stage</i>' }]);
  assert.doesNotMatch(html, /<img|<script|<b>|<i>/);
  assert.doesNotMatch(actionPlan([{ content: '<b>x</b>', status: 'pending' }], { id: 'p' }) + actionNow({ role: '<b>', doing: '<i>' }), /<b>|<i>/);
});

test('an edit shows the lines it added and removed, and leaves out a side with none', () => {
  const edit = hunk => text(draw([tool(1, 'edit', '', { paths: ['a.js'], outputs: [`edit a.js\n${hunk}\n+x`] })]));
  assert.match(edit('@@ line 1: -2 +3 @@'), /3 lines added, 2 lines removed \+3 −2/);
  assert.match(edit('@@ line 1: -0 +1 @@'), /1 line added \+1 /);
  assert.doesNotMatch(edit('@@ line 1: -0 +1 @@'), /−0|removed/);
});

test('a long list folds its earlier lines and says how many of them went wrong', () => {
  const items = Array.from({ length: 100 }, (_, index) => tool(index, 'execute', `./step-${index}`, index === 3 ? { status: 'failed' } : {}));
  assert.match(text(draw(items)), /^Show 40 earlier lines, with 1 error/);
  assert.doesNotMatch(draw(items, { whole: true }), /earlier line/);
});

test('a long output folds to its end, and says when Ploeg kept a part', () => {
  const html = text(draw([tool(1, 'execute', './long', { clipped: true, outputs: [Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join('\n')] })]));
  assert.match(html, /18 earlier lines/);
  assert.match(html, /Ploeg kept only a part of this\./);
});

test('the line of a working agent leaves out what nobody counted', () => {
  assert.equal(text(actionNow({ role: 'Builder', doing: 'Reading src/a.js', actions: 1, since: at(480), now })), 'Builder Reading src/a.js (1 action) 2 min 00 s');
  assert.equal(text(actionNow({ role: 'Builder', actions: 0, now })), 'Builder At work');
});

test('a plan is one line with the step it is at', () => {
  assert.equal(actionPlan([], { id: 'p' }), '');
  const steps = [{ content: 'Read', status: 'completed' }, { content: 'Write', status: 'in_progress' }];
  assert.match(text(actionPlan(steps, { id: 'p' })), /^Plan Write 1 of 2 done/);
  assert.match(text(actionPlan(steps.map(step => ({ ...step, status: 'completed' })), { id: 'p' })), /^Plan every step done 2 of 2 done/);
});
