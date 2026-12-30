import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChannel } from '../src/ahp/host.ts';
import { parseRunChannel, runChatChannel } from '../src/ahp/runs.ts';

test('a Run\'s chat is spelled as VS Code derives a subagent\'s chat, and parses back to its session and tool call', () => {
  const session = 'unfold:/059675b9-modelled';
  const channel = runChatChannel(session, 'run-run-impl');
  assert.equal(channel, `ahp-chat://subagent/${Buffer.from(session).toString('base64url')}/run-run-impl`);
  assert.deepEqual(parseRunChannel(channel), { id: '059675b9-modelled', run: 'run-run-impl' });
  assert.deepEqual(parseChannel(channel), { kind: 'chat', id: '059675b9-modelled', run: 'run-run-impl' });
  assert.deepEqual(parseRunChannel(runChatChannel('ahp-session:/059675b9-modelled', 'run-run-impl')), { id: '059675b9-modelled', run: 'run-run-impl' }, 'both session spellings name the same Run chat');
  assert.equal(parseRunChannel(runChatChannel('file:///etc/passwd', 'run-a')), undefined);
  assert.equal(parseRunChannel(`ahp-chat://subagent/${Buffer.from(session).toString('base64url')}/${encodeURIComponent('../x y')}`), undefined);
});
