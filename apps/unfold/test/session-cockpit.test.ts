import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cockpitOf } from '../extensions/claude-code/scripts/cockpit.mjs';
import { presentedCockpit, reportedCockpit } from '../src/session-cockpit.ts';
import { sessionOpens } from '../public/core/linked-sessions.js';
import { linkedMeta, linkedSessionPage } from '../public/screens/linked-session/page.js';
import { linkedSessionsPart } from '../public/screens/work/linked.js';

const now = Date.parse('2026-12-30T10:00:00.000Z');
const thread = 'https://app.t3.codes/threads/env-1/mcp%3Athread-1';
const session = {
  id: 'abcd1234-session', harness: 'claude-code', harnessVersion: '2.1.358', ownerName: 'sam', mine: true, title: 'Fix login', repository: 'https://forge.example.org/acme/shop.git', branch: 'feat/login', model: '',
  state: 'working', waitingFor: '', remoteUrl: '', startedAt: '2026-12-30T09:00:00.000Z', lastSeenAt: '2026-12-30T09:59:00.000Z', workItems: [{ id: '184', how: 'mention', linkedAt: '2026-12-30T09:00:00.000Z' }], pullRequests: [], commits: [], aiLines: 0, resume: 'claude --resume abcd1234-session', link: '',
};

test('the cockpit is read from what the app gives its agents, and a plain terminal has none', async t => {
  const home = await mkdtemp(join(tmpdir(), 'unfold-cockpit-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  assert.equal(cockpitOf({ CLAUDE_CODE_ENTRYPOINT: 'cli', TERM_PROGRAM: 'vscode' }, home), null);
  assert.deepEqual(cockpitOf({ ORCA_WORKTREE_ID: 'wt-1' }, home), { app: 'orca' });
  assert.deepEqual(cockpitOf({ CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'T3 Code' }, home), { app: 't3-code' });
  assert.deepEqual(cockpitOf({ T3CODE_THREAD_ID: 'mcp:thread-1' }, home), { app: 't3-code' }, 'without the environment there is no address to open');
  await mkdir(join(home, '.t3', 'userdata'), { recursive: true });
  await writeFile(join(home, '.t3', 'userdata', 'environment-id'), 'env-1\n');
  assert.deepEqual(cockpitOf({ T3CODE_THREAD_ID: 'mcp:thread-1' }, home), { app: 't3-code', url: thread });
  assert.deepEqual(cockpitOf({ T3CODE_THREAD_ID: "it's.(1)" }, home), { app: 't3-code', url: 'https://app.t3.codes/threads/env-1/it%27s%2E%281%29' }, 'the address holds nothing a page could misread');
});

test('Unfold keeps a cockpit it knows with an address of that app, and drops every other address', () => {
  assert.deepEqual(reportedCockpit({ app: 't3-code', url: thread }), { app: 't3-code', url: thread });
  for (const url of ['https://example.org/threads/a/b', 'https://app.t3.codes.example.org/threads/a/b', 'javascript:alert(1)', `${thread}?next=https://example.org`, `${thread}\nhttps://example.org`, 7]) {
    assert.deepEqual(reportedCockpit({ app: 't3-code', url }), { app: 't3-code', url: '' }, String(url));
  }
  assert.deepEqual(reportedCockpit({ app: 'orca', url: thread }), { app: 'orca', url: '' }, 'an app without addresses of its own opens nothing');
  for (const value of [undefined, null, 'orca', [], {}, { app: 'unknown' }, { app: 'constructor' }]) assert.equal(reportedCockpit(value), null);
});

test('only the owner of a session gets the address that opens it', () => {
  const cockpit = { app: 't3-code', url: thread } as const;
  assert.deepEqual(presentedCockpit(cockpit, true), { app: 't3-code', name: 'T3 Code', url: thread });
  assert.deepEqual(presentedCockpit(cockpit, false), { app: 't3-code', name: 'T3 Code', url: '' });
});

test('a session page says which cockpit it runs in and opens its thread there, unless Claude has it under Remote Control', () => {
  const inT3 = { ...session, cockpit: { app: 't3-code', name: 'T3 Code', url: thread } };
  const page = linkedSessionPage({ session: inT3, now });
  assert.match(linkedMeta(inT3).join(''), /Claude Code in T3 Code/);
  assert.match(page, /Runs in[\s\S]*T3 Code/);
  assert.match(page, /href="https:\/\/app\.t3\.codes\/threads\/env-1\/mcp%3Athread-1"[^>]*>[\s\S]*Open in T3 Code/);
  assert.match(linkedSessionsPart({ item: { id: '184' } }, { sessions: [inT3] }, { now }), /Claude Code in T3 Code/);
  assert.deepEqual(sessionOpens({ ...inT3, remoteUrl: 'https://claude.ai/code/session_0123456789' }), { app: 'Claude', url: 'https://claude.ai/code/session_0123456789' });
  const orca = { ...session, cockpit: { app: 'orca', name: 'Orca', url: '' } };
  const inOrca = linkedSessionPage({ session: orca, now });
  assert.match(linkedMeta(orca).join(''), /Claude Code in Orca/);
  assert.doesNotMatch(inOrca, /Open in Orca/);
  assert.doesNotMatch(linkedSessionPage({ session, now }), /Runs in/);
});
