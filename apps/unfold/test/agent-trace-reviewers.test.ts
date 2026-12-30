import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { LinkedSessions, parseLinkedEvent, type LinkedPloeg } from '../src/linked-sessions.ts';
import { foreignTool, parseAgentTrace, type AgentTraceRecord } from '../src/agent-trace.ts';
import { aiHunksFirst, attributeHunks } from '../src/agent-trace-hunks.ts';
import type { AppConfig, User } from '../src/types.ts';
import { linkedSessionPage } from '../public/screens/linked-session/page.js';

const owner: User = { id: 'u-ryan', name: 'ryan', role: 'operator' };
const base = 'https://unfold.example.org';
const at = new Date('2026-10-24T10:00:00.000Z');
const shaA = 'a'.repeat(40);
const shaB = 'b'.repeat(40);

const record = (revision: string, fields: Partial<AgentTraceRecord> & { ranges?: { start_line: number; end_line: number }[]; path?: string } = {}) => parseAgentTrace({
  version: '0.1', id: crypto.randomUUID(), timestamp: fields.timestamp ?? '2026-10-24T09:00:00Z', vcs: { type: 'git', revision }, tool: fields.tool ?? { name: 'claude-code', version: '2.1.302' },
  files: [{ path: fields.path ?? 'src/login.ts', conversations: [{ url: `${base}/#linked-session/x`, contributor: { type: 'ai', model_id: 'anthropic/claude-opus-5-5' }, ranges: fields.ranges ?? [{ start_line: 1, end_line: 4 }] }] }],
  ...(fields.metadata ? { metadata: fields.metadata } : {}),
});

function ploegFor(readable: string[] = ['184']): LinkedPloeg {
  return {
    async detail(_user, id) { if (!readable.includes(id)) throw Object.assign(new Error('not found'), { status: 404 }); return { item: { id, title: 'Fix login', provider: 'vikunja', externalId: '2051' } }; },
    async trackerItems() { return { items: [] }; },
  };
}

async function linkedWithTraces() {
  const linked = new LinkedSessions(new DatabaseSync(':memory:'), {} as AppConfig, ploegFor(), { now: () => at });
  const id = '0f6c1c9e-1111-4222-8333-944445555666';
  await linked.report(owner, parseLinkedEvent({ harness: 'claude-code', sessionId: id, event: 'start', workItem: '184', repository: 'git@forgejo.example.org:acme/unfold.git' }, at), base);
  await linked.report(owner, parseLinkedEvent({ harness: 'claude-code', sessionId: id, event: 'commit', commit: { sha: shaA, subject: 'feat: login | form', trailer: true } }, at), base);
  linked.addTrace(owner, id, record(shaA, { metadata: { 'dev.unfoldhq': { session_id: id } } }));
  return { linked, id };
}

test('records from any tool are stored, and a commit names the tool when it is not Unfold’s plugin', async () => {
  const { linked, id } = await linkedWithTraces();
  assert.equal(foreignTool(record(shaA, { metadata: { 'dev.unfoldhq': {} } })), null);
  assert.equal(foreignTool(record(shaA, { tool: { name: 'cursor', version: '2.4.0' } })), 'cursor 2.4.0');
  for (const [name, sha] of [['cursor', shaB], ['opencode', 'c'.repeat(40)], ['git-ai', 'd'.repeat(40)]]) assert.equal(linked.addTrace(owner, id, record(sha, { tool: { name, version: '1.0.0' } })).stored, true);
  const shown = await linked.view(owner, id, base);
  assert.deepEqual(shown.commits.map(commit => commit.tool ?? null), [null, 'cursor 1.0.0', 'opencode 1.0.0', 'git-ai 1.0.0']);
  const html = linkedSessionPage({ session: shown, now: at.getTime() });
  assert.match(html, /<span title="Agent Trace record written by cursor 1\.0\.0, not by Unfold's plugin">recorded by cursor 1\.0\.0<\/span>/);
  assert.doesNotMatch(html, /recorded by claude-code/, 'the plugin’s own records name no tool');
  assert.equal((await linked.tracesFor(owner, shaB))[0].record.tool?.name, 'cursor');
});

test('each hunk of a diff carries its AI-written line count, and AI hunks read first', () => {
  const diff = [
    'diff --git a/src/login.ts b/src/login.ts',
    '--- a/src/login.ts',
    '+++ b/src/login.ts',
    '@@ -1,2 +1,4 @@',
    ' const checked = true;',
    '-export function login() {}',
    '+export function login(user) {',
    '+  return check(user);',
    '+}',
    '@@ -10,2 +11,3 @@ export function logout() {',
    ' const a = 1;',
    '+--- a line that looks like a header',
    ' const b = 2;',
    'diff --git a/README.md b/README.md',
    '--- a/README.md',
    '+++ b/README.md',
    '@@ -5 +5,2 @@',
    '-old',
    '+new',
    '+by a person',
    '\\ No newline at end of file',
    'diff --git a/gone.txt b/gone.txt',
    '--- a/gone.txt',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-bye',
  ].join('\n');
  const records = [
    record(shaA, { ranges: [{ start_line: 2, end_line: 3 }] }),
    record(shaA, { tool: { name: 'cursor', version: '2' }, ranges: [{ start_line: 3, end_line: 4 }, { start_line: 12, end_line: 12 }] }),
    parseAgentTrace({ version: '0.1', id: crypto.randomUUID(), timestamp: '2026-10-24T09:00:00Z', files: [{ path: 'README.md', conversations: [{ contributor: { type: 'human' }, ranges: [{ start_line: 5, end_line: 6 }] }] }] }),
  ];
  const hunks = attributeHunks(diff, records);
  assert.deepEqual(hunks.map(hunk => [hunk.path, hunk.newStart, hunk.added, hunk.removed, hunk.aiLines]), [['src/login.ts', 1, 3, 1, 3], ['src/login.ts', 11, 1, 0, 1], ['README.md', 5, 2, 1, 0], ['gone.txt', 0, 0, 1, 0]], 'a line two tools claim counts once, a human range counts not at all, and an added line starting with --- stays in its hunk');
  assert.deepEqual(aiHunksFirst(hunks).map(hunk => hunk.index), [0, 1, 2, 3]);
  assert.deepEqual(aiHunksFirst([...hunks].reverse()).map(hunk => [hunk.path, hunk.newStart]), [['src/login.ts', 1], ['src/login.ts', 11], ['README.md', 5], ['gone.txt', 0]]);
  assert.deepEqual(attributeHunks('', records), []);
});
