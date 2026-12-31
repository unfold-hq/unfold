import test from 'node:test';
import assert from 'node:assert/strict';
import { channelLabel } from '../public/core/channel-label.js';
import { preparedStartNote } from '../public/core/prepared-start.js';
import { alsoRows } from '../public/screens/now/also.js';
import { words } from './markup-support.mjs';
import { startBody } from '../public/core/start-work.js';
import { startWorkMarkup } from '../public/screens/start-work/sheet.js';

const start = (fields = {}) => ({ id: 'ps-00000000000a', title: 'Round <half> up', brief: 'Make totals round half up.', project: { id: 'cp-00000000000a', name: 'Checkout & co' }, repository: 'example/order-service', channel: 'mcp:claude-code 2.1.296', preparedAt: '2026-12-25T10:00:00Z', ...fields });
const now = Date.parse('2026-12-25T10:12:00Z');

test('a known client goes by the name people know, without its version', () => {
  assert.deepEqual(['mcp:claude-code 2.1.296', 'mcp:claude-ai 0.1.0', 'mcp:Anthropic/ClaudeAI 1.0.0', 'mcp:Claude 1.0', 'mcp:cursor 3.2', 'mcp:unnamed client', 'browser', 'unfold-mcp on ryan-pc'].map(channelLabel), ['Claude Code', 'Claude', 'Claude', 'Claude', 'cursor 3.2', 'an MCP client', 'the browser', 'unfold-mcp on ryan-pc']);
});

test('Now lists what waits for the person to start, with who asked and a link to read it', () => {
  const rowsOf = prepared => alsoRows({ prepared }, { now });
  assert.deepEqual([rowsOf(null), rowsOf([])], [[], []]);
  const [one, two] = rowsOf([start(), start({ id: 'ps-00000000000b', channel: 'mcp:unnamed client' })]);
  assert.equal(words(one), 'Round <half> up Claude Code prepared this. Nothing starts until you say so. 12 min ago Review');
  assert.doesNotMatch(one, /<half>/);
  assert.match(one, /href="#start\/ps-00000000000a"/);
  assert.match(words(two), /An MCP client prepared this\./);
});

test('the sheet says who prepared the work, that nothing runs yet and how to refuse it', () => {
  const note = preparedStartNote(start({ channel: 'mcp:unnamed client' }));
  assert.match(note, /An MCP client prepared this/);
  assert.match(note, /Nothing has started and nothing is spent\./);
  assert.match(note, /data-action="start-work-put-away"/);
  assert.match(note, /in Checkout &amp; co without this step, choose <a href="#projects\/cp-00000000000a\/settings">/);
  assert.doesNotMatch(preparedStartNote(start({ project: null })), /Start without asking/);
});

test('a start names what it was prepared as, and other work does not', () => {
  const draft = { brief: 'x', title: 'y', files: [], project: null, prepared: null };
  assert.equal('prepared' in startBody(draft, { team: 'delivery', target: 'order-service' }), false);
  assert.equal(startBody({ ...draft, prepared: start() }, { team: 'delivery', target: 'order-service' }).prepared, 'ps-00000000000a');
  assert.match(startWorkMarkup({ options: null, draft: { ...draft, prepared: start() } }), /Claude Code prepared this/);
  assert.doesNotMatch(startWorkMarkup({ options: null, draft }), /prepared this/);
});
