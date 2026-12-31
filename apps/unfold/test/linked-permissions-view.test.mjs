import test from 'node:test';
import assert from 'node:assert/strict';
import { permissionsBySession, secondsLeft } from '../public/core/linked-permissions.js';
import { linkedStanding, permissionRow } from '../public/screens/linked-session/standing.js';
import { alsoRows } from '../public/screens/now/also.js';
import { words } from './markup-support.mjs';

const now = Date.parse('2026-10-24T10:00:00.000Z');
const ago = minutes => new Date(now - minutes * 60_000).toISOString();
const session = (id, fields = {}) => ({ id, harness: 'claude-code', ownerName: 'ryan', mine: true, title: `Session ${id}`, repository: 'https://forgejo.example.org/acme/unfold.git', branch: `feat/${id}`, state: 'waiting', waitingFor: 'permission_prompt', remoteUrl: '', startedAt: ago(60), lastSeenAt: ago(2), workItems: [], commits: [], aiLines: 0, resume: `claude --resume ${id}`, ...fields });
const prompt = (fields = {}) => ({ id: '7d1f0c2a-3b4c-4d5e-8f60-718293a4b5c6', sessionId: 'aaaaaaaa1', tool: 'Bash', summary: 'Remove <b>node_modules</b>', detail: 'Runs rm', createdAt: ago(1), expiresAt: new Date(now + 90_000).toISOString(), state: 'pending', ...fields });

test('a waiting prompt shows its tool and the agent’s summary as text, how long it still waits here, and Approve and Deny', () => {
  const html = permissionRow(prompt(), { now });
  assert.match(html, /<p class="row-text">Bash · Runs rm<\/p>/);
  assert.match(html, /Remove &lt;b&gt;node_modules&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>/, 'the summary is data from the agent, never markup');
  assert.match(html, /Waits for an answer here for 1 min more, until \d\d:\d\d;/);
  assert.match(html, /data-action="linked-permission-allow"/);
  assert.match(html, /data-action="linked-permission-deny"/);
  assert.match(html, /data-tool="Bash"/);
  assert.doesNotMatch(html, /always/i);
  const expired = permissionRow(prompt({ expiresAt: ago(1) }), { now });
  assert.match(expired, /Answer it in your terminal/);
  assert.doesNotMatch(expired, /linked-permission-allow/);
  assert.equal(secondsLeft(prompt(), now), 90);
  const asks = (fields, permissions) => linkedStanding({ session: session('aaaaaaaa1', fields), permissions, now });
  assert.doesNotMatch(asks({ mine: false }, [prompt()]), /linked-permission-|node_modules/, 'only the owner sees the prompt');
  assert.doesNotMatch(asks({}, []), /Waiting for your answer/);
  assert.match(asks({}, [prompt()]), /Claude Code asks for a permission[\s\S]*Waiting for your answer/);
  assert.equal((asks({ remoteUrl: 'https://claude.ai/code/session_1' }, [prompt()]).match(/class="button primary/g) ?? []).length, 1, 'the answer is the one primary button while a prompt waits');
  assert.deepEqual([...permissionsBySession([prompt(), prompt({ id: 'x', sessionId: 'bbbbbbbb2' }), null]).keys()], ['aaaaaaaa1', 'bbbbbbbb2']);
});

test('Now offers Approve and Deny on a session that asked Unfold, and the way back to the session on one that did not', () => {
  const sessions = [session('aaaaaaaa1'), session('bbbbbbbb2', { lastSeenAt: ago(1) })];
  const [asked, other] = alsoRows({ linked: sessions, permissions: [prompt()] }, { now, openRow: 'l-aaaaaaaa1' });
  assert.match(words(asked), /Your Claude Code session asks to use Bash: Remove <b>node_modules<\/b> \(Runs rm\)\..* Approve Deny/);
  assert.doesNotMatch(asked, /<b>node_modules/);
  assert.match(asked, /id="now-linked-aaaaaaaa1-7d1f0c2a-3b4c-4d5e-8f60-718293a4b5c6-allow"/);
  assert.match(asked, /Copy resume command/, 'the resume command stays');
  assert.match(words(other), /waits for you to approve a tool\..* Copy resume command$/);
  assert.doesNotMatch(alsoRows({ linked: sessions }, { now }).join(''), /linked-permission-allow/);
});
