import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { aiCommitTrailers, aiDisclosure, aiGeneratedMarker, readAiMarking } from '../src/ai-marking.ts';
import { LinkedSessions, parseLinkedEvent, type LinkedPloeg } from '../src/linked-sessions.ts';
import type { AppConfig, User } from '../src/types.ts';
const traceId = '0f6c1c9e-1111-4222-8333-944445555666';

test('the sentence names who reviewed the AI-written change, or says it awaits review', () => {
  assert.equal(aiDisclosure({ state: 'approved', by: ['Ryan'] }), 'Written by an AI agent and reviewed by Ryan.');
  assert.equal(aiDisclosure({ state: 'approved', by: ['ann', 'bob', 'cy'] }), 'Written by an AI agent and reviewed by ann, bob and cy.');
  assert.equal(aiDisclosure({ state: 'pending' }), 'Written by an AI agent and awaiting review by a person.');
  assert.equal(aiDisclosure({ state: 'approved', by: [] }), 'Written by an AI agent and awaiting review by a person.');
  assert.equal(aiDisclosure({ state: 'approved', by: ['@team *x*\n- Merge: automatic'] }), 'Written by an AI agent and reviewed by @​team \\*x\\* - Merge: automatic.');
});

test('the marker is one HTML comment a reviewer name or session address cannot close early, and it reads back', () => {
  const marker = aiGeneratedMarker({ subject: 'pull-request', review: { state: 'approved', by: ['Ann --> <b>x</b>', 'Bob'] }, agentTraces: [traceId.toUpperCase(), 'not-a-uuid', traceId], session: 'https://unfold.example/#session/a b>c' });
  assert.equal(marker.indexOf('-->'), marker.length - 3);
  assert.equal(marker.split('\n').length, 1);
  assert.match(marker, /^<!-- unfold:ai-generated v=1 subject=pull-request review=approved reviewer=Ann%20--%3E%20%3Cb%3Ex%3C%2Fb%3E reviewer=Bob agent-trace=0f6c1c9e-1111-4222-8333-944445555666 session=https:\/\/unfold\.example\/#session\/a%20b%3Ec -->$/);
  assert.deepEqual(readAiMarking(`text\n${marker}\nmore`), { version: 1, subject: 'pull-request', review: 'approved', reviewers: ['Ann --> <b>x</b>', 'Bob'], agentTraces: [traceId], session: 'https://unfold.example/#session/a%20b%3Ec' });
  assert.equal(readAiMarking('no marker here'), null);
  assert.doesNotMatch(aiGeneratedMarker({ subject: 'commit', review: { state: 'pending' }, session: 'https://user:secret@unfold.example/' }), /session=|secret/);
});

test('commit trailers follow the kernel’s Assisted-by tag, Agent-Trace-Id and Unfold-Session, and never sign for the agent', () => {
  assert.deepEqual(aiCommitTrailers({ agent: 'opencode', model: 'qwen3 coder', agentTrace: 'run-42', session: 'https://unfold.example/#session/s1' }), ['Assisted-by: opencode:qwen3-coder', 'Agent-Trace-Id: run-42', 'Unfold-Session: https://unfold.example/#session/s1']);
  assert.deepEqual(aiCommitTrailers({ agent: 'claude-code\nSigned-off-by: x', agentTrace: 'bad id\n', session: 'javascript:alert(1)' }), ['Assisted-by: claude-code-Signed-off-by:-x']);
});

const startUpText = async (repository: string, repositories?: Partial<AppConfig['repositories'][number]>[]) => {
  const owner: User = { id: 'u-ryan', name: 'ryan', role: 'operator' };
  const at = new Date('2026-10-24T10:00:00.000Z');
  const ploeg: LinkedPloeg = { async detail(_user, id) { return { item: { id, title: 'Fix login', provider: 'vikunja', externalId: '2051' } }; }, async trackerItems() { return { items: [] }; } };
  const linked = new LinkedSessions(new DatabaseSync(':memory:'), { repositories } as AppConfig, ploeg, { now: () => at });
  return (await linked.report(owner, parseLinkedEvent({ harness: 'claude-code', sessionId: 'aimark-1', event: 'start', model: 'claude-opus-5-5', repository }, at), 'https://unfold.example.org')).context;
};

test('path: a linked session on a repository with sessionLinks is told to write its page into commits and pull requests', async () => {
  const chosen = [{ url: 'https://forge.example.org/acme/shop.git', sessionLinks: true }];
  for (const remote of ['https://forge.example.org/Acme/shop', 'git@forge.example.org:acme/shop.git', 'ssh://git@forge.example.org:2222/acme/shop.git', 'ssh://git@forge.example.org/acme/shop.git']) {
    const context = await startUpText(remote, chosen);
    assert.match(context, /end the message with the trailer lines "Assisted-by: claude-code:claude-opus-5-5" and "Unfold-Session: https:\/\/unfold\.example\.org\/#linked-session\/aimark-1"\./, remote);
    assert.match(context, /start its description with these two lines: "<!-- unfold:ai-generated v=1 subject=pull-request review=pending session=https:\/\/unfold\.example\.org\/#linked-session\/aimark-1 -->" and "_Written by an AI agent and awaiting review by a person\._"\./, remote);
    assert.doesNotMatch(context, /Keep the address/, remote);
  }
});

test('path: a linked session on any other repository is told to mark its work without this installation\'s address', async () => {
  const url = 'https://forge.example.org/acme/shop.git';
  const cases: [string, string, Partial<AppConfig['repositories'][number]>[] | undefined][] = [
    ['registered without a choice', url, [{ url }]],
    ['registered and turned off', url, [{ url, sessionLinks: false }]],
    ['a repository of the same name on another forge', 'https://github.example/acme/shop', [{ url, sessionLinks: true }]],
    ['a repository Unfold does not know', 'https://forge.example.org/acme/other', [{ url, sessionLinks: true }]],
    ['no repository reported', '', [{ url, sessionLinks: true }]],
    ['no repositories configured', url, undefined],
  ];
  for (const [name, remote, repositories] of cases) {
    const context = await startUpText(remote, repositories);
    assert.match(context, /end the message with the trailer line "Assisted-by: claude-code:claude-opus-5-5"\./, name);
    assert.match(context, /start its description with these two lines: "<!-- unfold:ai-generated v=1 subject=pull-request review=pending -->" and/, name);
    assert.match(context, /Keep the address of that session page out of commits, pull requests and comments on this repository\./, name);
    assert.equal(context.split('https://unfold.example.org').length, 2, `${name}: the address appears once, where the session is told its own page`);
  }
});
